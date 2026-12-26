-- 018_coins_streaks_functions.sql
-- Authoritative backend logic for Elixer Coins, Streak Protection and Streaks.
--
-- All critical mutations run inside SECURITY DEFINER PostgreSQL functions:
--   * reward crediting is idempotent per task completion
--   * spending is atomic, FIFO by expiry date, and prevents negative balances
--   * protected break purchasing/reservation enforces the weekly limit under a
--     per-user wallet row lock
--   * cancellation only works before the local calendar date starts and refunds
--     into the original batches without resetting their expiry dates
--   * coin expiry is independent of app usage (also scheduled through pg_cron)
--   * streak calculation uses the stored IANA user timezone and Monday weeks
--
-- Supabase CLI runs each migration in its own transaction. This file has no
-- explicit BEGIN/COMMIT.

-- ---------------------------------------------------------------------------
-- 0. Configuration and calendar helpers
-- ---------------------------------------------------------------------------
create or replace function public.elixer_config_int(p_key text)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_value jsonb;
begin
  select value into v_value from public.app_settings where key = p_key;

  if v_value is null then
    raise exception 'Missing Elixer app setting: %', p_key;
  end if;

  return (v_value #>> '{}')::integer;
end;
$function$;

create or replace function public.elixer_config_jsonb(p_key text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_value jsonb;
begin
  select value into v_value from public.app_settings where key = p_key;

  if v_value is null then
    raise exception 'Missing Elixer app setting: %', p_key;
  end if;

  return v_value;
end;
$function$;

-- User timezone lookup. Missing, blank, or unrecognized stored values
-- deterministically fall back to UTC instead of failing maintenance or
-- calendar calculations. Profile writes still validate/reject invalid zones.
create or replace function public.elixer_user_timezone(p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $function$
  select coalesce(
    (
      select up.timezone
      from public.user_profiles up
      where up.user_id = p_user_id
        and up.timezone is not null
        and btrim(up.timezone) <> ''
        and exists (
          select 1
          from pg_timezone_names tz
          where tz.name = up.timezone
        )
    ),
    'UTC'
  );
$function$;

create or replace function public.elixer_local_date(
  p_user_id uuid,
  p_ts timestamptz default now()
)
returns date
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_tz text;
begin
  v_tz := public.elixer_user_timezone(p_user_id);
  return (p_ts at time zone v_tz)::date;
end;
$function$;

-- Per-user transaction-scoped advisory lock. Every operation that reads or
-- mutates a user's coins, tasks, breaks, notifications, or streak state must
-- acquire this lock before taking row locks. This fixes one global lock order
-- and prevents cross-table deadlocks between sync, completion, purchase,
-- cancellation, expiry, and maintenance.
create or replace function public.elixer_lock_user(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if p_user_id is null then
    raise exception 'User is required for per-user serialization.';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('elixer_user:' || p_user_id::text, 0)
  );
end;
$function$;

-- ---------------------------------------------------------------------------
-- 0a. POI selection history (preserves obligations for each historical day)
-- ---------------------------------------------------------------------------

-- Freeze the boundary between untrusted pre-history and trustworthy POI
-- history for a user's streak record. Existing streaks are preserved only as a
-- carried baseline for dates strictly before that boundary; a broken
-- daily_progress record after the last qualifying date disproves the carried
-- streak instead of artificially preserving it. New records without legacy
-- data keep a zero baseline and recalculate normally from their first tracked
-- day.
create or replace function public.elixer_initialize_streak_history_baseline(
  p_user_id uuid,
  p_fallback_start date default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_record public.streak_records%rowtype;
  v_history_start date;
  v_boundary date;
  v_today date;
  v_has_pre_history boolean := false;
  v_carry boolean := false;
  v_carried_current integer := 0;
  v_carried_last date;
  v_trusted_contrib integer := 0;
  v_proven_broken boolean := false;
begin
  if p_user_id is null then
    return;
  end if;

  perform public.elixer_lock_user(p_user_id);

  select *
  into v_record
  from public.streak_records
  where user_id = p_user_id
  for update;

  if not found then
    return;
  end if;

  if v_record.trusted_history_started_on is not null then
    -- Without a carried legacy baseline, an explicitly recorded earlier
    -- history boundary is trustworthy and should not stay artificially frozen
    -- at a later provisional cutover date.
    if coalesce(v_record.carried_current_streak, 0) = 0
      and v_record.carried_last_qualifying_date is null
    then
      select min(h.effective_date)
      into v_history_start
      from public.user_poi_status_history h
      where h.user_id = p_user_id;

      if v_history_start is not null
        and v_history_start < v_record.trusted_history_started_on
      then
        update public.streak_records
        set
          trusted_history_started_on = v_history_start,
          updated_at = now()
        where user_id = p_user_id;
      end if;
    end if;

    return;
  end if;

  v_today := public.elixer_local_date(p_user_id, now());

  select min(h.effective_date)
  into v_history_start
  from public.user_poi_status_history h
  where h.user_id = p_user_id;

  -- A brand-new record with no history and no streak progress has nothing to
  -- preserve yet. Leave its boundary provisional so a later first day of
  -- history or initial tracking date is not frozen prematurely.
  if v_history_start is null
    and p_fallback_start is null
    and coalesce(v_record.current_streak, 0) = 0
    and coalesce(v_record.best_streak, 0) = 0
  then
    return;
  end if;

  v_boundary := coalesce(
    v_history_start,
    p_fallback_start,
    v_record.tracking_started_on,
    v_today
  );

  v_has_pre_history := v_record.tracking_started_on is null
    or v_record.tracking_started_on < v_boundary;

  if coalesce(v_record.current_streak, 0) > 0 and v_has_pre_history then
    if v_record.last_qualifying_date is null then
      v_carry := true;
      v_carried_current := v_record.current_streak;
      v_carried_last := null;
    elsif v_record.last_qualifying_date < v_boundary then
      v_carry := true;
      v_carried_current := v_record.current_streak;
      v_carried_last := v_record.last_qualifying_date;
    else
      -- Stored current streak already includes at least one day at/after the
      -- trusted boundary. Separate the pre-boundary baseline from days that
      -- will be recalculated, unless a trusted-window broken day already
      -- reset the run.
      if exists (
        select 1
        from public.daily_progress dp
        where dp.user_id = p_user_id
          and dp.progress_date >= v_boundary
          and dp.progress_date <= v_record.last_qualifying_date
          and dp.status = 'broken'
      ) then
        v_carry := false;
      else
        select count(*)
        into v_trusted_contrib
        from public.daily_progress dp
        where dp.user_id = p_user_id
          and dp.progress_date >= v_boundary
          and dp.progress_date <= v_record.last_qualifying_date
          and dp.status in ('completed', 'protected');

        v_carried_current := greatest(
          v_record.current_streak - v_trusted_contrib,
          0
        );
        v_carried_last := null;

        select max(dp.progress_date)
        into v_carried_last
        from public.daily_progress dp
        where dp.user_id = p_user_id
          and dp.progress_date < v_boundary
          and dp.status in ('completed', 'protected');

        if v_carried_current = 0 then
          v_carried_last := null;
        end if;

        v_carry := true;
      end if;
    end if;
  end if;

  if v_carry then
    select exists (
      select 1
      from public.daily_progress dp
      where dp.user_id = p_user_id
        and dp.status = 'broken'
        and dp.progress_date < v_boundary
        and (
          v_carried_last is null
          or dp.progress_date > v_carried_last
        )
    )
    into v_proven_broken;

    if v_proven_broken then
      v_carry := false;
      v_carried_current := 0;
      v_carried_last := null;
    end if;
  end if;

  if not v_carry then
    v_carried_current := 0;
    v_carried_last := null;
  end if;

  update public.streak_records
  set
    trusted_history_started_on = v_boundary,
    carried_current_streak = v_carried_current,
    carried_last_qualifying_date = v_carried_last,
    updated_at = now()
  where user_id = p_user_id;
end;
$function$;

create or replace function public.elixer_record_user_poi_history()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_effective_date date;
begin
  if tg_op = 'DELETE' then
    perform public.elixer_lock_user(old.user_id);
    v_effective_date := public.elixer_local_date(old.user_id, now());

    -- Auth account deletion cascades to user_pois and then on to history.
    -- Do not attempt to record a new history row for an account that no
    -- longer exists (the history FK would reject it).
    if exists (
      select 1 from auth.users where id = old.user_id
    ) then
      insert into public.user_poi_status_history (
        user_id,
        poi_id,
        status,
        effective_date
      )
      values (old.user_id, old.poi_id, 'removed', v_effective_date);
    end if;

    return old;
  end if;

  if tg_op = 'UPDATE'
    and old.user_id is distinct from new.user_id
  then
    -- Lock both users in stable UUID order when a selection moves ownership.
    if old.user_id < new.user_id then
      perform public.elixer_lock_user(old.user_id);
      perform public.elixer_lock_user(new.user_id);
    else
      perform public.elixer_lock_user(new.user_id);
      perform public.elixer_lock_user(old.user_id);
    end if;
  else
    perform public.elixer_lock_user(new.user_id);
  end if;

  if tg_op = 'UPDATE'
    and old.user_id is not distinct from new.user_id
    and old.poi_id is not distinct from new.poi_id
    and old.status is not distinct from new.status
  then
    return new;
  end if;

  v_effective_date := public.elixer_local_date(new.user_id, now());

  insert into public.user_poi_status_history (
    user_id,
    poi_id,
    status,
    effective_date
  )
  values (new.user_id, new.poi_id, new.status, v_effective_date);

  if tg_op = 'UPDATE'
    and (
      old.user_id is distinct from new.user_id
      or old.poi_id is distinct from new.poi_id
    )
  then
    insert into public.user_poi_status_history (
      user_id,
      poi_id,
      status,
      effective_date
    )
    values (
      old.user_id,
      old.poi_id,
      'removed',
      public.elixer_local_date(old.user_id, now())
    );
  end if;

  return new;
end;
$function$;

drop trigger if exists elixer_record_user_poi_history on public.user_pois;

create trigger elixer_record_user_poi_history
after insert or update of status, poi_id, user_id or delete
on public.user_pois
for each row execute function public.elixer_record_user_poi_history();

-- Backfill existing selections once so pre-existing rows have a history event.
-- Historical information before this migration is unknown, so backfilled rows
-- are explicitly marked and become effective on the migration's local date
-- instead of inventing a transition at updated_at/created_at.
create or replace function public.elixer_backfill_poi_history()
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_inserted integer := 0;
  v_rows integer;
  v_user_id uuid;
begin
  for v_user_id in
    select distinct up.user_id
    from public.user_pois up
    where not exists (
      select 1
      from public.user_poi_status_history h
      where h.user_id = up.user_id
        and h.poi_id = up.poi_id
    )
    order by up.user_id
  loop
    perform public.elixer_lock_user(v_user_id);

    insert into public.user_poi_status_history (
      user_id,
      poi_id,
      status,
      effective_date,
      source,
      recorded_at
    )
    select
      up.user_id,
      up.poi_id,
      up.status,
      public.elixer_local_date(up.user_id, now()),
      'backfill',
      now()
    from public.user_pois up
    where up.user_id = v_user_id
      and not exists (
        select 1
        from public.user_poi_status_history h
        where h.user_id = up.user_id
          and h.poi_id = up.poi_id
      );

    get diagnostics v_rows = row_count;
    v_inserted := v_inserted + v_rows;
  end loop;

  -- Freeze any pre-existing streak records against this history boundary.
  for v_user_id in
    select distinct up.user_id
    from public.user_pois up
    where exists (
      select 1
      from public.user_poi_status_history h
      where h.user_id = up.user_id
        and h.poi_id = up.poi_id
        and h.source = 'backfill'
    )
    order by up.user_id
  loop
    perform public.elixer_initialize_streak_history_baseline(
      v_user_id,
      null
    );
  end loop;

  return v_inserted;
end;
$function$;

select public.elixer_backfill_poi_history();

-- Existing streak records without POI selections (and therefore without
-- backfilled history rows) still receive a cutover boundary at their local
-- migration date, preserving any existing streak/best-streak values.
do $initialize_streak_baselines$
declare
  v_user_id uuid;
begin
  for v_user_id in
    select user_id
    from public.streak_records
    where trusted_history_started_on is null
  loop
    perform public.elixer_initialize_streak_history_baseline(
      v_user_id,
      public.elixer_local_date(v_user_id, now())
    );
  end loop;
end
$initialize_streak_baselines$;

create or replace function public.elixer_assert_poi_history_complete(
  p_user_id uuid
)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $function$
begin
  if p_user_id is null then
    raise exception 'User is required to verify POI status history.';
  end if;

  if exists (
    select 1
    from public.user_pois up
    where up.user_id = p_user_id
      and not exists (
        select 1
        from public.user_poi_status_history h
        where h.user_id = up.user_id
          and h.poi_id = up.poi_id
      )
  ) then
    raise exception
      'POI status history is missing for at least one user selection. Repair history before generating tasks or recalculating streaks.';
  end if;

  if exists (
    select 1
    from public.user_pois up
    join lateral (
      select h.status, h.effective_date
      from public.user_poi_status_history h
      where h.user_id = up.user_id
        and h.poi_id = up.poi_id
      order by h.effective_date desc, h.id desc
      limit 1
    ) latest on true
    where up.user_id = p_user_id
      and latest.status is distinct from up.status
  ) then
    raise exception
      'POI status history is inconsistent with the current POI selection. Repair history before generating tasks or recalculating streaks.';
  end if;
end;
$function$;

-- ---------------------------------------------------------------------------
-- 1. Wallet / streak record bootstrap
-- ---------------------------------------------------------------------------
create or replace function public.elixer_ensure_wallet(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  insert into public.coin_wallets (user_id)
  values (p_user_id)
  on conflict (user_id) do nothing;
end;
$function$;

create or replace function public.elixer_ensure_streak_record(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  insert into public.streak_records (user_id)
  values (p_user_id)
  on conflict (user_id) do nothing;
end;
$function$;

-- ---------------------------------------------------------------------------
-- 2. Coin expiry (server-side, also invoked on every wallet mutation)
-- ---------------------------------------------------------------------------
create or replace function public.elixer_expire_coins(p_user_id uuid default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid;
  v_batch record;
  v_balance integer;
  v_count integer := 0;
begin
  -- Acquire per-user serialization before wallet/batch row locks. Bulk
  -- maintenance processes users in ascending UUID order so simultaneous
  -- maintenance and user operations cannot deadlock.
  if p_user_id is not null then
    perform public.elixer_lock_user(p_user_id);
  end if;

  for v_user_id in
    select distinct cb.user_id
    from public.coin_batches cb
    where cb.status = 'active'
      and cb.expires_at <= now()
      and (p_user_id is null or cb.user_id = p_user_id)
    order by cb.user_id
  loop
    perform public.elixer_lock_user(v_user_id);

    perform 1
    from public.coin_wallets
    where user_id = v_user_id
    for update;

    for v_batch in
      select *
      from public.coin_batches cb
      where cb.user_id = v_user_id
        and cb.status = 'active'
        and cb.expires_at <= now()
      order by cb.expires_at asc, cb.id asc
      for update
    loop
      if v_batch.remaining_amount > 0 then
        update public.coin_wallets
        set
          available_balance = available_balance - v_batch.remaining_amount,
          total_expired = total_expired + v_batch.remaining_amount,
          updated_at = now()
        where user_id = v_batch.user_id
          and available_balance >= v_batch.remaining_amount
        returning available_balance into v_balance;

        if not found then
          raise exception 'Wallet balance is inconsistent with coin batches during expiry.';
        end if;

        update public.coin_batches
        set
          remaining_amount = 0,
          status = 'expired',
          expired_at = now()
        where id = v_batch.id;

        insert into public.coin_transactions (
          user_id,
          transaction_type,
          amount,
          balance_after,
          source_type,
          source_id,
          description,
          metadata
        )
        values (
          v_batch.user_id,
          'coin_expiry',
          -v_batch.remaining_amount,
          v_balance,
          'coin_batch',
          v_batch.id,
          format(
            'Expired %s coins from batch earned %s',
            v_batch.remaining_amount,
            to_char(v_batch.earned_at at time zone 'UTC', 'YYYY-MM-DD')
          ),
          jsonb_build_object(
            'batch_id', v_batch.id,
            'expired_coins', v_batch.remaining_amount,
            'expires_at', v_batch.expires_at
          )
        );
      else
        update public.coin_batches
        set status = 'expired', expired_at = now()
        where id = v_batch.id;
      end if;

      v_count := v_count + 1;
    end loop;
  end loop;

  return v_count;
end;
$function$;

-- ---------------------------------------------------------------------------
-- 3. Protected break date activation
-- ---------------------------------------------------------------------------
create or replace function public.elixer_apply_due_protected_breaks(
  p_user_id uuid default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid;
  v_rows integer;
  v_count integer := 0;
begin
  for v_user_id in
    select distinct pb.user_id
    from public.protected_breaks pb
    where pb.status = 'scheduled'
      and pb.break_date <= public.elixer_local_date(pb.user_id, now())
      and (p_user_id is null or pb.user_id = p_user_id)
    order by pb.user_id
  loop
    perform public.elixer_lock_user(v_user_id);

    update public.protected_breaks pb
    set
      status = 'used',
      used_at = coalesce(pb.used_at, now())
    where pb.user_id = v_user_id
      and pb.status = 'scheduled'
      and pb.break_date <= public.elixer_local_date(pb.user_id, now());

    get diagnostics v_rows = row_count;
    v_count := v_count + v_rows;
  end loop;

  return v_count;
end;
$function$;

-- ---------------------------------------------------------------------------
-- 4. Coin expiry notifications (3, 2, 1, 0 days before local expiry date)
-- ---------------------------------------------------------------------------
create or replace function public.elixer_send_coin_expiry_notifications(
  p_user_id uuid default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid;
  v_batch record;
  v_tz text;
  v_local_today date;
  v_local_expiry date;
  v_days_until integer;
  v_offset jsonb;
  v_offset_int integer;
  v_price integer;
  v_dedupe_key text;
  v_title text;
  v_body text;
  v_rows integer;
  v_count integer := 0;
begin
  -- Never notify about already-expired or zero-balance batches.
  perform public.elixer_expire_coins(p_user_id);

  v_price := public.elixer_config_int('protected_break_price_coins');

  for v_user_id in
    select distinct cb.user_id
    from public.coin_batches cb
    where cb.status = 'active'
      and cb.remaining_amount > 0
      and cb.expires_at > now()
      and (p_user_id is null or cb.user_id = p_user_id)
    order by cb.user_id
  loop
    perform public.elixer_lock_user(v_user_id);

    for v_batch in
      select *
      from public.coin_batches
      where user_id = v_user_id
        and status = 'active'
        and remaining_amount > 0
        and expires_at > now()
      order by expires_at asc, id asc
    loop
      v_tz := public.elixer_user_timezone(v_batch.user_id);
      v_local_today := (now() at time zone v_tz)::date;
      v_local_expiry := (v_batch.expires_at at time zone v_tz)::date;
      v_days_until := v_local_expiry - v_local_today;

      for v_offset in
        select jsonb_array_elements(
          public.elixer_config_jsonb('coin_expiry_notification_days')
        )
      loop
        v_offset_int := (v_offset #>> '{}')::integer;

        if v_days_until = v_offset_int then
          v_dedupe_key := 'coin_expiry:'
            || v_batch.id::text
            || ':' || v_offset_int::text;

          if v_offset_int = 0 then
            v_title := 'Your coins expire today';
            v_body := format(
              '%s coins expire today (%s). They are usable until %s (%s) and will expire automatically afterward. Use them to purchase a protected break day for %s coins.',
              v_batch.remaining_amount,
              to_char(v_local_expiry, 'YYYY-MM-DD'),
              to_char(v_batch.expires_at at time zone v_tz, 'YYYY-MM-DD HH24:MI'),
              v_tz,
              v_price
            );
          else
            v_title := 'Coins expiring soon';
            v_body := format(
              '%s coins expire on %s (%s day%s left). They are usable until %s (%s) and will expire automatically afterward. Use them to purchase a protected break day for %s coins.',
              v_batch.remaining_amount,
              to_char(v_local_expiry, 'YYYY-MM-DD'),
              v_offset_int,
              case when v_offset_int = 1 then '' else 's' end,
              to_char(v_batch.expires_at at time zone v_tz, 'YYYY-MM-DD HH24:MI'),
              v_tz,
              v_price
            );
          end if;

          insert into public.notifications (
            user_id,
            notification_type,
            title,
            body,
            data,
            dedupe_key,
            scheduled_for,
            delivered_at
          )
          values (
            v_batch.user_id,
            'coin_expiry_reminder',
            v_title,
            v_body,
            jsonb_build_object(
              'batch_id', v_batch.id,
              'remaining_coins', v_batch.remaining_amount,
              'expiry_date', v_local_expiry,
              'expires_at', v_batch.expires_at,
              'timezone', v_tz,
              'days_before_expiry', v_offset_int,
              'break_price_coins', v_price
            ),
            v_dedupe_key,
            now(),
            now()
          )
          on conflict (dedupe_key) do nothing;

          get diagnostics v_rows = row_count;
          v_count := v_count + v_rows;
        end if;
      end loop;
    end loop;
  end loop;

  return v_count;
end;
$function$;

-- ---------------------------------------------------------------------------
-- 5. Daily task generation and streak engine
-- ---------------------------------------------------------------------------
create or replace function public.elixer_ensure_tasks_for_date(
  p_user_id uuid,
  p_date date
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_today date;
begin
  if p_user_id is null or p_date is null then
    raise exception 'User and date are required to generate daily tasks.';
  end if;

  perform public.elixer_lock_user(p_user_id);
  perform public.elixer_assert_poi_history_complete(p_user_id);

  v_today := public.elixer_local_date(p_user_id, now());

  perform public.elixer_ensure_wallet(p_user_id);
  perform public.elixer_ensure_streak_record(p_user_id);

  insert into public.user_daily_tasks (
    user_id,
    task_definition_id,
    task_date,
    title,
    is_mandatory,
    reward_coins
  )
  select
    p_user_id,
    td.id,
    p_date,
    td.title,
    td.is_mandatory,
    td.reward_coins
  from public.task_definitions td
  join (
    select distinct on (h.poi_id)
      h.poi_id,
      h.status
    from public.user_poi_status_history h
    where h.user_id = p_user_id
      and h.effective_date <= p_date
    order by h.poi_id, h.effective_date desc, h.id desc
  ) selection
    on selection.poi_id = td.poi_id
    and selection.status in ('selected', 'active')
  where td.is_active = true
  on conflict (user_id, task_definition_id, task_date) do nothing;

  -- Reconcile only today's uncompleted optional assignments after same-day POI
  -- changes. Already-assigned mandatory obligations, completed tasks, and all
  -- historical assignments remain untouched so POI changes cannot bypass the
  -- mandatory-task streak rule.
  if p_date = v_today then
    delete from public.user_daily_tasks ut
    where ut.user_id = p_user_id
      and ut.task_date = p_date
      and ut.is_mandatory = false
      and not exists (
        select 1
        from public.task_completions tc
        where tc.user_daily_task_id = ut.id
      )
      and not exists (
        select 1
        from public.task_definitions td
        join (
          select distinct on (h.poi_id)
            h.poi_id,
            h.status
          from public.user_poi_status_history h
          where h.user_id = p_user_id
            and h.effective_date <= p_date
          order by h.poi_id, h.effective_date desc, h.id desc
        ) selection
          on selection.poi_id = td.poi_id
          and selection.status in ('selected', 'active')
        where td.id = ut.task_definition_id
          and td.is_active = true
      );
  end if;

  update public.streak_records
  set
    tracking_started_on = coalesce(tracking_started_on, p_date),
    last_task_generation_date = greatest(
      coalesce(last_task_generation_date, p_date),
      p_date
    ),
    updated_at = now()
  where user_id = p_user_id;
end;
$function$;

create or replace function public.elixer_ensure_tasks_up_to_today(p_user_id uuid)
returns date
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_today date;
  v_start date;
  v_last date;
  v_day date;
begin
  if p_user_id is null then
    raise exception 'User is required to generate daily tasks.';
  end if;

  perform public.elixer_lock_user(p_user_id);
  perform public.elixer_ensure_wallet(p_user_id);
  perform public.elixer_ensure_streak_record(p_user_id);

  v_today := public.elixer_local_date(p_user_id, now());

  select tracking_started_on, last_task_generation_date
  into v_start, v_last
  from public.streak_records
  where user_id = p_user_id
  for update;

  if v_start is null then
    perform public.elixer_ensure_tasks_for_date(p_user_id, v_today);
  else
    v_last := coalesce(v_last, v_start);

    if v_last < v_today then
      v_day := v_last + 1;
      while v_day <= v_today loop
        perform public.elixer_ensure_tasks_for_date(p_user_id, v_day);
        v_day := v_day + 1;
      end loop;
    end if;

    -- Always ensure today's assignments (POI selection can change during the day).
    perform public.elixer_ensure_tasks_for_date(p_user_id, v_today);
  end if;

  return v_today;
end;
$function$;

create or replace function public.elixer_recalculate_streak(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_today date;
  v_start date;
  v_day date;
  v_current integer := 0;
  v_best integer := 0;
  v_last_qualifying date;
  v_status text;
  v_qualifies boolean;
  v_mand_total integer;
  v_mand_done integer;
  v_opt_total integer;
  v_opt_done integer;
  v_break_id uuid;
  v_previous_best integer;
  v_stored_start date;
  v_trusted_start date;
  v_carried_current integer := 0;
  v_carried_last date;
begin
  if p_user_id is null then
    raise exception 'User is required to recalculate a streak.';
  end if;

  perform public.elixer_lock_user(p_user_id);
  perform public.elixer_assert_poi_history_complete(p_user_id);
  perform public.elixer_ensure_streak_record(p_user_id);
  perform public.elixer_initialize_streak_history_baseline(p_user_id, null);

  v_today := public.elixer_local_date(p_user_id, now());

  -- A backward timezone change can move local today before previously
  -- generated progress dates. Remove those stale future rows so every stored
  -- daily_progress row remains inside the authoritative recalculation window.
  delete from public.daily_progress
  where user_id = p_user_id
    and progress_date > v_today;

  select
    best_streak,
    tracking_started_on,
    trusted_history_started_on,
    carried_current_streak,
    carried_last_qualifying_date
  into
    v_previous_best,
    v_stored_start,
    v_trusted_start,
    v_carried_current,
    v_carried_last
  from public.streak_records
  where user_id = p_user_id
  for update;

  v_best := greatest(
    coalesce(v_previous_best, 0),
    coalesce(v_carried_current, 0)
  );
  v_current := coalesce(v_carried_current, 0);
  v_last_qualifying := v_carried_last;
  v_start := coalesce(v_stored_start, v_trusted_start, v_today);

  if v_trusted_start is not null and v_trusted_start > v_start then
    v_start := v_trusted_start;
  end if;

  for v_day in
    select (v_start + i)::date
    from generate_series(0, v_today - v_start) as i
  loop
    v_mand_total := 0;
    v_mand_done := 0;
    v_opt_total := 0;
    v_opt_done := 0;
    v_break_id := null;

    select
      count(*) filter (where is_mandatory),
      count(*) filter (where not is_mandatory)
    into v_mand_total, v_opt_total
    from public.user_daily_tasks
    where user_id = p_user_id
      and task_date = v_day;

    select
      count(*) filter (where ut.is_mandatory),
      count(*) filter (where not ut.is_mandatory)
    into v_mand_done, v_opt_done
    from public.user_daily_tasks ut
    join public.task_completions tc
      on tc.user_daily_task_id = ut.id
    where ut.user_id = p_user_id
      and ut.task_date = v_day;

    select pb.id
    into v_break_id
    from public.protected_breaks pb
    where pb.user_id = p_user_id
      and pb.break_date = v_day
      and pb.status in ('scheduled', 'used')
    limit 1;

    if v_break_id is not null then
      v_status := 'protected';
      v_qualifies := true;
    elsif v_mand_total = 0 then
      v_status := 'no_tasks';
      v_qualifies := null;
    elsif v_mand_done >= v_mand_total then
      v_status := 'completed';
      v_qualifies := true;
    elsif v_day = v_today then
      v_status := 'pending';
      v_qualifies := null;
    else
      v_status := 'broken';
      v_qualifies := false;
    end if;

    if v_qualifies is true then
      v_current := v_current + 1;
      if v_current > v_best then
        v_best := v_current;
      end if;
      v_last_qualifying := v_day;
    elsif v_qualifies is false then
      v_current := 0;
      v_last_qualifying := null;
    end if;

    insert into public.daily_progress (
      user_id,
      progress_date,
      status,
      mandatory_total,
      mandatory_completed,
      optional_total,
      optional_completed,
      streak_after,
      protected_break_id,
      updated_at
    )
    values (
      p_user_id,
      v_day,
      v_status,
      v_mand_total,
      v_mand_done,
      v_opt_total,
      v_opt_done,
      v_current,
      v_break_id,
      now()
    )
    on conflict (user_id, progress_date) do update
    set
      status = excluded.status,
      mandatory_total = excluded.mandatory_total,
      mandatory_completed = excluded.mandatory_completed,
      optional_total = excluded.optional_total,
      optional_completed = excluded.optional_completed,
      streak_after = excluded.streak_after,
      protected_break_id = excluded.protected_break_id,
      updated_at = now();
  end loop;

  update public.streak_records
  set
    current_streak = v_current,
    best_streak = v_best,
    last_qualifying_date = v_last_qualifying,
    updated_at = now()
  where user_id = p_user_id;
end;
$function$;

-- ---------------------------------------------------------------------------
-- 6. Client RPC: sync timezone, expire coins, ensure tasks and streak
-- ---------------------------------------------------------------------------
create or replace function public.elixer_sync_state(p_timezone text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_today date;
  v_tz text;
  v_balance integer;
begin
  if v_uid is null then
    raise exception 'Authentication required.';
  end if;

  perform public.elixer_lock_user(v_uid);

  if p_timezone is not null and btrim(p_timezone) <> '' then
    if not exists (
      select 1 from pg_timezone_names where name = p_timezone
    ) then
      raise exception 'Invalid timezone: %', p_timezone;
    end if;

    update public.user_profiles
    set timezone = p_timezone, updated_at = now()
    where user_id = v_uid;
  end if;

  v_tz := public.elixer_user_timezone(v_uid);

  perform public.elixer_ensure_wallet(v_uid);
  perform public.elixer_ensure_streak_record(v_uid);
  perform public.elixer_expire_coins(v_uid);
  perform public.elixer_apply_due_protected_breaks(v_uid);
  perform public.elixer_send_coin_expiry_notifications(v_uid);
  v_today := public.elixer_ensure_tasks_up_to_today(v_uid);
  perform public.elixer_recalculate_streak(v_uid);

  select available_balance into v_balance
  from public.coin_wallets
  where user_id = v_uid;

  return jsonb_build_object(
    'local_date', v_today,
    'timezone', v_tz,
    'balance', coalesce(v_balance, 0),
    'price_coins', public.elixer_config_int('protected_break_price_coins')
  );
end;
$function$;

-- ---------------------------------------------------------------------------
-- 7. Client RPC: complete a task (idempotent reward crediting)
-- ---------------------------------------------------------------------------
create or replace function public.elixer_complete_task(p_task_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_task public.user_daily_tasks%rowtype;
  v_existing public.task_completions%rowtype;
  v_completion_id uuid;
  v_local_today date;
  v_break_id uuid;
  v_batch_id uuid;
  v_txn_id uuid;
  v_balance integer;
  v_reward integer;
  v_expiry_days integer;
  v_transaction_type text;
begin
  if v_uid is null then
    raise exception 'Authentication required.';
  end if;

  perform public.elixer_lock_user(v_uid);
  perform public.elixer_expire_coins(v_uid);
  perform public.elixer_apply_due_protected_breaks(v_uid);

  v_local_today := public.elixer_local_date(v_uid, now());

  select *
  into v_task
  from public.user_daily_tasks
  where id = p_task_id
    and user_id = v_uid
  for update;

  if not found then
    raise exception 'Task not found.';
  end if;

  if v_task.task_date <> v_local_today then
    raise exception 'Only today''s tasks can be completed.';
  end if;

  perform public.elixer_ensure_wallet(v_uid);

  -- Lock the wallet before reading protected breaks or crediting rewards so
  -- completion races with break purchases and expiry are serialized safely.
  select available_balance into v_balance
  from public.coin_wallets
  where user_id = v_uid
  for update;

  select *
  into v_existing
  from public.task_completions
  where user_daily_task_id = p_task_id;

  if found then
    select cb.id into v_batch_id
    from public.coin_batches cb
    where cb.source_type = 'task_completion'
      and cb.source_id = v_existing.id;

    return jsonb_build_object(
      'completed', true,
      'already_completed', true,
      'completion_id', v_existing.id,
      'task_id', p_task_id,
      'reward_coins', v_existing.reward_coins,
      'batch_id', v_batch_id,
      'wallet_balance', coalesce(v_balance, 0),
      'local_date', v_local_today
    );
  end if;

  select pb.id
  into v_break_id
  from public.protected_breaks pb
  where pb.user_id = v_uid
    and pb.break_date = v_task.task_date
    and pb.status in ('scheduled', 'used')
  limit 1;

  if v_break_id is not null then
    raise exception 'This day is protected. Tasks do not award coins on a protected break day.';
  end if;

  insert into public.task_completions (
    user_id,
    user_daily_task_id,
    task_date,
    is_mandatory,
    reward_coins
  )
  values (
    v_uid,
    p_task_id,
    v_task.task_date,
    v_task.is_mandatory,
    v_task.reward_coins
  )
  on conflict (user_daily_task_id) do nothing
  returning id into v_completion_id;

  if v_completion_id is null then
    select *
    into v_existing
    from public.task_completions
    where user_daily_task_id = p_task_id;

    select cb.id into v_batch_id
    from public.coin_batches cb
    where cb.source_type = 'task_completion'
      and cb.source_id = v_existing.id;

    return jsonb_build_object(
      'completed', true,
      'already_completed', true,
      'completion_id', v_existing.id,
      'task_id', p_task_id,
      'reward_coins', v_existing.reward_coins,
      'batch_id', v_batch_id,
      'wallet_balance', coalesce(v_balance, 0),
      'local_date', v_local_today
    );
  end if;

  update public.user_daily_tasks
  set completed_at = now()
  where id = p_task_id;

  v_reward := v_task.reward_coins;

  if v_reward is null then
    perform public.elixer_recalculate_streak(v_uid);

    return jsonb_build_object(
      'completed', true,
      'already_completed', false,
      'completion_id', v_completion_id,
      'task_id', p_task_id,
      'reward_coins', null,
      'batch_id', null,
      'transaction_id', null,
      'wallet_balance', v_balance,
      'local_date', v_local_today
    );
  end if;

  v_expiry_days := public.elixer_config_int('coin_expiry_days');
  v_transaction_type := case
    when v_task.is_mandatory then 'mandatory_task_reward'
    else 'optional_task_reward'
  end;

  update public.coin_wallets
  set
    available_balance = available_balance + v_reward,
    total_earned = total_earned + v_reward,
    updated_at = now()
  where user_id = v_uid
  returning available_balance into v_balance;

  insert into public.coin_batches (
    user_id,
    source_type,
    source_id,
    earned_amount,
    remaining_amount,
    earned_at,
    expires_at
  )
  values (
    v_uid,
    'task_completion',
    v_completion_id,
    v_reward,
    v_reward,
    now(),
    now() + make_interval(days => v_expiry_days)
  )
  returning id into v_batch_id;

  insert into public.coin_transactions (
    user_id,
    transaction_type,
    amount,
    balance_after,
    source_type,
    source_id,
    description,
    metadata
  )
  values (
    v_uid,
    v_transaction_type,
    v_reward,
    v_balance,
    'task_completion',
    v_completion_id,
    case
      when v_task.is_mandatory then 'Mandatory task reward: ' || v_task.title
      else 'Optional task reward: ' || v_task.title
    end,
    jsonb_build_object(
      'task_id', p_task_id,
      'batch_id', v_batch_id,
      'is_mandatory', v_task.is_mandatory,
      'expires_at', (select expires_at from public.coin_batches where id = v_batch_id)
    )
  )
  returning id into v_txn_id;

  perform public.elixer_recalculate_streak(v_uid);

  return jsonb_build_object(
    'completed', true,
    'already_completed', false,
    'completion_id', v_completion_id,
    'task_id', p_task_id,
    'reward_coins', v_reward,
    'batch_id', v_batch_id,
    'transaction_id', v_txn_id,
    'wallet_balance', v_balance,
    'local_date', v_local_today
  );
end;
$function$;

-- ---------------------------------------------------------------------------
-- 8. Client RPC: purchase immediate or scheduled protected break
-- ---------------------------------------------------------------------------
create or replace function public.elixer_purchase_protected_break(
  p_break_date date default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_today date;
  v_date date;
  v_week_start date;
  v_price integer;
  v_limit integer;
  v_count integer;
  v_break_id uuid;
  v_txn_id uuid;
  v_balance integer;
  v_new_balance integer;
  v_needed integer;
  v_take integer;
  v_batch record;
  v_status text;
  v_used_at timestamptz;
  v_unexpired_total integer;
begin
  if v_uid is null then
    raise exception 'Authentication required.';
  end if;

  perform public.elixer_lock_user(v_uid);
  perform public.elixer_expire_coins(v_uid);
  perform public.elixer_apply_due_protected_breaks(v_uid);
  perform public.elixer_ensure_wallet(v_uid);
  perform public.elixer_ensure_streak_record(v_uid);

  -- Serialize all coin spending and weekly allowance checks per user.
  select available_balance into v_balance
  from public.coin_wallets
  where user_id = v_uid
  for update;

  v_today := public.elixer_local_date(v_uid, now());
  v_date := coalesce(p_break_date, v_today);

  if v_date < v_today then
    raise exception 'Cannot purchase a protected break for a past date.';
  end if;

  v_week_start := date_trunc('week', v_date::timestamp)::date;

  if exists (
    select 1
    from public.protected_breaks
    where user_id = v_uid
      and break_date = v_date
      and status in ('scheduled', 'used')
  ) then
    raise exception 'A protected break already exists for that date.';
  end if;

  v_limit := public.elixer_config_int('weekly_protected_break_limit');

  select count(*)
  into v_count
  from public.protected_breaks
  where user_id = v_uid
    and week_start_date = v_week_start
    and status in ('scheduled', 'used');

  if v_count >= v_limit then
    raise exception
      'Weekly protected break limit reached. You can use at most % protected break days per week.',
      v_limit;
  end if;

  v_price := public.elixer_config_int('protected_break_price_coins');

  if v_balance < v_price then
    raise exception
      'Insufficient coins. You need % coins for a protected break day.',
      v_price;
  end if;

  select coalesce(sum(remaining_amount), 0)
  into v_unexpired_total
  from public.coin_batches
  where user_id = v_uid
    and status = 'active'
    and remaining_amount > 0
    and expires_at > now();

  if v_unexpired_total < v_price then
    raise exception
      'Insufficient unexpired coins. You need % valid coins for a protected break day.',
      v_price;
  end if;

  v_break_id := gen_random_uuid();

  if v_date = v_today then
    v_status := 'used';
    v_used_at := now();
  else
    v_status := 'scheduled';
    v_used_at := null;
  end if;

  update public.coin_wallets
  set
    available_balance = available_balance - v_price,
    total_spent = total_spent + v_price,
    updated_at = now()
  where user_id = v_uid
  returning available_balance into v_new_balance;

  insert into public.coin_transactions (
    user_id,
    transaction_type,
    amount,
    balance_after,
    source_type,
    source_id,
    description,
    metadata
  )
  values (
    v_uid,
    'protected_break_purchase',
    -v_price,
    v_new_balance,
    'protected_break',
    v_break_id,
    case
      when v_date = v_today then 'Protected break day purchased for today'
      else 'Protected break day reserved for ' || to_char(v_date, 'YYYY-MM-DD')
    end,
    jsonb_build_object(
      'break_date', v_date,
      'immediate', v_date = v_today
    )
  )
  returning id into v_txn_id;

  insert into public.protected_breaks (
    id,
    user_id,
    break_date,
    week_start_date,
    status,
    price_coins,
    purchase_transaction_id,
    purchased_at,
    used_at
  )
  values (
    v_break_id,
    v_uid,
    v_date,
    v_week_start,
    v_status,
    v_price,
    v_txn_id,
    now(),
    v_used_at
  );

  -- Consume earliest-expiring batches first, with deterministic tie-breaker.
  v_needed := v_price;

  for v_batch in
    select id, remaining_amount
    from public.coin_batches
    where user_id = v_uid
      and status = 'active'
      and remaining_amount > 0
      and expires_at > now()
    order by expires_at asc, id asc
    for update
  loop
    exit when v_needed <= 0;

    v_take := least(v_batch.remaining_amount, v_needed);

    update public.coin_batches
    set remaining_amount = remaining_amount - v_take
    where id = v_batch.id;

    insert into public.coin_transaction_allocations (
      transaction_id,
      batch_id,
      amount,
      allocation_type
    )
    values (v_txn_id, v_batch.id, v_take, 'spend');

    v_needed := v_needed - v_take;
  end loop;

  if v_needed <> 0 then
    raise exception 'Coin allocation failed due to inconsistent batches.';
  end if;

  perform public.elixer_recalculate_streak(v_uid);

  select count(*)
  into v_count
  from public.protected_breaks
  where user_id = v_uid
    and week_start_date = v_week_start
    and status in ('scheduled', 'used');

  return jsonb_build_object(
    'break_id', v_break_id,
    'break_date', v_date,
    'status', v_status,
    'immediate', v_date = v_today,
    'price_coins', v_price,
    'wallet_balance', v_new_balance,
    'week_start_date', v_week_start,
    'weekly_consumed', v_count,
    'weekly_limit', v_limit,
    'weekly_remaining', greatest(v_limit - v_count, 0)
  );
end;
$function$;

-- ---------------------------------------------------------------------------
-- 9. Client RPC: cancel a future scheduled break and refund original batches
-- ---------------------------------------------------------------------------
create or replace function public.elixer_cancel_protected_break(p_break_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_break public.protected_breaks%rowtype;
  v_today date;
  v_balance_before integer;
  v_balance_after_refund integer;
  v_final_balance integer;
  v_refund_txn_id uuid;
  v_forfeit_txn_id uuid;
  v_alloc record;
  v_batch public.coin_batches%rowtype;
  v_restored integer := 0;
  v_forfeited integer := 0;
  v_refund_amount integer;
  v_week_count integer;
  v_limit integer;
begin
  if v_uid is null then
    raise exception 'Authentication required.';
  end if;

  perform public.elixer_lock_user(v_uid);
  perform public.elixer_expire_coins(v_uid);
  perform public.elixer_apply_due_protected_breaks(v_uid);

  select *
  into v_break
  from public.protected_breaks
  where id = p_break_id
    and user_id = v_uid;

  if not found then
    raise exception 'Protected break not found.';
  end if;

  perform public.elixer_ensure_wallet(v_uid);

  -- Lock wallet before the break and coin batches to match purchase/expiry
  -- lock ordering and prevent duplicate or concurrent refunds.
  select available_balance into v_balance_before
  from public.coin_wallets
  where user_id = v_uid
  for update;

  select *
  into v_break
  from public.protected_breaks
  where id = p_break_id
    and user_id = v_uid
  for update;

  if v_break.status = 'cancelled' then
    select count(*)
    into v_week_count
    from public.protected_breaks
    where user_id = v_uid
      and week_start_date = v_break.week_start_date
      and status in ('scheduled', 'used');

    v_limit := public.elixer_config_int('weekly_protected_break_limit');

    return jsonb_build_object(
      'break_id', p_break_id,
      'cancelled', true,
      'already_cancelled', true,
      'refunded_coins', 0,
      'spendable_refund_coins', 0,
      'expired_refund_coins', 0,
      'wallet_balance', coalesce(v_balance_before, 0),
      'week_start_date', v_break.week_start_date,
      'weekly_consumed', v_week_count,
      'weekly_limit', v_limit,
      'weekly_remaining', greatest(v_limit - v_week_count, 0)
    );
  end if;

  v_today := public.elixer_local_date(v_uid, now());

  if v_break.status <> 'scheduled' or v_break.break_date <= v_today then
    raise exception 'This protected break can no longer be cancelled because its scheduled date has started.';
  end if;

  for v_alloc in
    select a.batch_id, a.amount
    from public.coin_transaction_allocations a
    where a.transaction_id = v_break.purchase_transaction_id
      and a.allocation_type = 'spend'
  loop
    select *
    into v_batch
    from public.coin_batches
    where id = v_alloc.batch_id
    for update;

    if not found then
      raise exception 'Original coin batch for this protected break was not found.';
    end if;

    if v_batch.status = 'active' and v_batch.expires_at > now() then
      update public.coin_batches
      set remaining_amount = remaining_amount + v_alloc.amount
      where id = v_batch.id
        and remaining_amount + v_alloc.amount <= earned_amount;

      if not found then
        raise exception 'Coin batch restore failed while cancelling the protected break.';
      end if;

      v_restored := v_restored + v_alloc.amount;
    else
      v_forfeited := v_forfeited + v_alloc.amount;
    end if;
  end loop;

  v_refund_amount := v_restored + v_forfeited;

  if v_refund_amount <> v_break.price_coins then
    raise exception 'Refund allocation does not match the original purchase price.';
  end if;

  v_refund_txn_id := gen_random_uuid();
  v_balance_after_refund := v_balance_before + v_refund_amount;

  insert into public.coin_transactions (
    id,
    user_id,
    transaction_type,
    amount,
    balance_after,
    source_type,
    source_id,
    description,
    metadata
  )
  values (
    v_refund_txn_id,
    v_uid,
    'protected_break_refund',
    v_refund_amount,
    v_balance_after_refund,
    'protected_break',
    v_break.id,
    'Refund for cancelled protected break on '
      || to_char(v_break.break_date, 'YYYY-MM-DD'),
    jsonb_build_object(
      'break_id', v_break.id,
      'break_date', v_break.break_date,
      'restored_coins', v_restored,
      'expired_coins', v_forfeited
    )
  );

  v_final_balance := v_balance_after_refund;

  if v_forfeited > 0 then
    v_forfeit_txn_id := gen_random_uuid();
    v_final_balance := v_balance_after_refund - v_forfeited;

    insert into public.coin_transactions (
      id,
      user_id,
      transaction_type,
      amount,
      balance_after,
      source_type,
      source_id,
      description,
      metadata
    )
    values (
      v_forfeit_txn_id,
      v_uid,
      'refund_expired_coins',
      -v_forfeited,
      v_final_balance,
      'protected_break',
      v_break.id,
      'Expired coins from refunded protected break remain non-spendable',
      jsonb_build_object(
        'break_id', v_break.id,
        'break_date', v_break.break_date,
        'expired_coins', v_forfeited
      )
    );
  end if;

  update public.coin_wallets
  set
    available_balance = v_final_balance,
    total_refunded = total_refunded + v_refund_amount,
    total_expired = total_expired + v_forfeited,
    updated_at = now()
  where user_id = v_uid;

  insert into public.coin_transaction_allocations (
    transaction_id,
    batch_id,
    amount,
    allocation_type
  )
  select
    case
      when b.status = 'active' and b.expires_at > now() then v_refund_txn_id
      else coalesce(v_forfeit_txn_id, v_refund_txn_id)
    end,
    a.batch_id,
    a.amount,
    case
      when b.status = 'active' and b.expires_at > now() then 'refund_restore'
      else 'refund_expired'
    end
  from public.coin_transaction_allocations a
  join public.coin_batches b on b.id = a.batch_id
  where a.transaction_id = v_break.purchase_transaction_id
    and a.allocation_type = 'spend'
  on conflict do nothing;

  update public.protected_breaks
  set
    status = 'cancelled',
    cancelled_at = now(),
    refunded_at = now(),
    refund_transaction_id = v_refund_txn_id
  where id = v_break.id;

  select count(*)
  into v_week_count
  from public.protected_breaks
  where user_id = v_uid
    and week_start_date = v_break.week_start_date
    and status in ('scheduled', 'used');

  v_limit := public.elixer_config_int('weekly_protected_break_limit');

  return jsonb_build_object(
    'break_id', v_break.id,
    'cancelled', true,
    'already_cancelled', false,
    'refunded_coins', v_refund_amount,
    'spendable_refund_coins', v_restored,
    'expired_refund_coins', v_forfeited,
    'wallet_balance', v_final_balance,
    'week_start_date', v_break.week_start_date,
    'weekly_consumed', v_week_count,
    'weekly_limit', v_limit,
    'weekly_remaining', greatest(v_limit - v_week_count, 0)
  );
end;
$function$;

-- ---------------------------------------------------------------------------
-- 10. Client RPC: full overview for Tasks and Coins & Breaks screens
-- ---------------------------------------------------------------------------
create or replace function public.elixer_get_overview(p_timezone text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_sync jsonb;
  v_today date;
  v_week_start date;
  v_limit integer;
  v_price integer;
  v_consumed integer;
  v_status text;
  v_yesterday_status text;
  v_mand_total integer := 0;
  v_mand_done integer := 0;
  v_opt_total integer := 0;
  v_opt_done integer := 0;
  v_wallet record;
  v_streak record;
  v_batches jsonb;
  v_transactions jsonb;
  v_breaks jsonb;
  v_notifications jsonb;
  v_tasks jsonb;
begin
  if v_uid is null then
    raise exception 'Authentication required.';
  end if;

  v_sync := public.elixer_sync_state(p_timezone);
  v_today := (v_sync ->> 'local_date')::date;

  select * into v_wallet from public.coin_wallets where user_id = v_uid;
  select * into v_streak from public.streak_records where user_id = v_uid;

  select
    status,
    mandatory_total,
    mandatory_completed,
    optional_total,
    optional_completed
  into
    v_status,
    v_mand_total,
    v_mand_done,
    v_opt_total,
    v_opt_done
  from public.daily_progress
  where user_id = v_uid
    and progress_date = v_today;

  if v_status is null then
    v_status := 'pending';
    v_mand_total := 0;
    v_mand_done := 0;
    v_opt_total := 0;
    v_opt_done := 0;
  end if;

  -- A pending today after a broken yesterday is presented as broken.
  if v_status = 'pending' and coalesce(v_streak.current_streak, 0) = 0 then
    select status
    into v_yesterday_status
    from public.daily_progress
    where user_id = v_uid
      and progress_date = v_today - 1;

    if v_yesterday_status = 'broken' then
      v_status := 'broken';
    end if;
  end if;

  v_week_start := date_trunc('week', v_today::timestamp)::date;
  v_limit := public.elixer_config_int('weekly_protected_break_limit');
  v_price := public.elixer_config_int('protected_break_price_coins');

  select count(*)
  into v_consumed
  from public.protected_breaks
  where user_id = v_uid
    and week_start_date = v_week_start
    and status in ('scheduled', 'used');

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', b.id,
        'earned_amount', b.earned_amount,
        'remaining_amount', b.remaining_amount,
        'earned_at', b.earned_at,
        'expires_at', b.expires_at,
        'status', b.status
      )
      order by b.expires_at asc, b.id asc
    ),
    '[]'::jsonb
  )
  into v_batches
  from public.coin_batches b
  where b.user_id = v_uid
    and b.status = 'active'
    and b.remaining_amount > 0;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', t.id,
        'transaction_type', t.transaction_type,
        'amount', t.amount,
        'balance_after', t.balance_after,
        'source_type', t.source_type,
        'source_id', t.source_id,
        'description', t.description,
        'metadata', t.metadata,
        'created_at', t.created_at
      )
      order by t.created_at desc, t.id desc
    ),
    '[]'::jsonb
  )
  into v_transactions
  from (
    select *
    from public.coin_transactions
    where user_id = v_uid
    order by created_at desc, id desc
    limit 100
  ) t;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', pb.id,
        'break_date', pb.break_date,
        'week_start_date', pb.week_start_date,
        'status', pb.status,
        'price_coins', pb.price_coins,
        'purchased_at', pb.purchased_at,
        'used_at', pb.used_at,
        'cancelled_at', pb.cancelled_at,
        'refunded_at', pb.refunded_at,
        'cancellable', (pb.status = 'scheduled' and pb.break_date > v_today)
      )
      order by pb.break_date desc, pb.id
    ),
    '[]'::jsonb
  )
  into v_breaks
  from public.protected_breaks pb
  where pb.user_id = v_uid;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', n.id,
        'title', n.title,
        'body', n.body,
        'data', n.data,
        'scheduled_for', n.scheduled_for,
        'delivered_at', n.delivered_at,
        'read_at', n.read_at,
        'created_at', n.created_at
      )
      order by n.created_at desc, n.id desc
    ),
    '[]'::jsonb
  )
  into v_notifications
  from (
    select *
    from public.notifications
    where user_id = v_uid
    order by created_at desc, id desc
    limit 50
  ) n;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', ut.id,
        'task_definition_id', ut.task_definition_id,
        'task_date', ut.task_date,
        'title', ut.title,
        'is_mandatory', ut.is_mandatory,
        'reward_coins', ut.reward_coins,
        'completed_at', ut.completed_at,
        'created_at', ut.created_at
      )
      order by ut.is_mandatory desc, ut.created_at asc, ut.id asc
    ),
    '[]'::jsonb
  )
  into v_tasks
  from public.user_daily_tasks ut
  where ut.user_id = v_uid
    and ut.task_date = v_today;

  return jsonb_build_object(
    'local_date', v_today,
    'timezone', v_sync ->> 'timezone',
    'price_coins', v_price,
    'coin_expiry_days', public.elixer_config_int('coin_expiry_days'),
    'wallet', jsonb_build_object(
      'available_balance', coalesce(v_wallet.available_balance, 0),
      'total_earned', coalesce(v_wallet.total_earned, 0),
      'total_spent', coalesce(v_wallet.total_spent, 0),
      'total_expired', coalesce(v_wallet.total_expired, 0),
      'total_refunded', coalesce(v_wallet.total_refunded, 0)
    ),
    'batches', v_batches,
    'transactions', v_transactions,
    'breaks', v_breaks,
    'notifications', v_notifications,
    'tasks', v_tasks,
    'streak', jsonb_build_object(
      'current_streak', coalesce(v_streak.current_streak, 0),
      'best_streak', coalesce(v_streak.best_streak, 0),
      'today_status', case v_status
        when 'completed' then 'maintained'
        when 'protected' then 'protected'
        when 'broken' then 'broken'
        else 'pending'
      end,
      'today_date', v_today,
      'last_qualifying_date', v_streak.last_qualifying_date,
      'mandatory_total', v_mand_total,
      'mandatory_completed', v_mand_done,
      'optional_total', v_opt_total,
      'optional_completed', v_opt_done
    ),
    'weekly', jsonb_build_object(
      'week_start_date', v_week_start,
      'limit', v_limit,
      'consumed', v_consumed,
      'remaining', greatest(v_limit - v_consumed, 0)
    )
  );
end;
$function$;

-- ---------------------------------------------------------------------------
-- 11. Client RPC: mark notification read
-- ---------------------------------------------------------------------------
create or replace function public.elixer_mark_notification_read(
  p_notification_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'Authentication required.';
  end if;

  update public.notifications
  set read_at = coalesce(read_at, now())
  where id = p_notification_id
    and user_id = v_uid
  returning id into v_id;

  if v_id is null then
    raise exception 'Notification not found.';
  end if;

  return jsonb_build_object('notification_id', v_id, 'read', true);
end;
$function$;

-- ---------------------------------------------------------------------------
-- 12. Scheduled maintenance entrypoint and transactional worker
-- ---------------------------------------------------------------------------
create or replace function public.elixer_run_maintenance_work()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_expired integer := 0;
  v_reminders integer := 0;
  v_breaks integer := 0;
  v_users integer := 0;
  v_user record;
begin
  v_expired := public.elixer_expire_coins(null);
  v_reminders := public.elixer_send_coin_expiry_notifications(null);
  v_breaks := public.elixer_apply_due_protected_breaks(null);

  for v_user in
    select up.user_id
    from public.user_profiles up
    where not exists (
      select 1
      from public.streak_records sr
      where sr.user_id = up.user_id
        and sr.last_task_generation_date >=
          public.elixer_local_date(up.user_id, now())
    )
    order by up.user_id
  loop
    perform public.elixer_ensure_wallet(v_user.user_id);
    perform public.elixer_ensure_streak_record(v_user.user_id);
    perform public.elixer_ensure_tasks_up_to_today(v_user.user_id);
    perform public.elixer_recalculate_streak(v_user.user_id);
    v_users := v_users + 1;
  end loop;

  return jsonb_build_object(
    'expired_batches', v_expired,
    'reminders_created', v_reminders,
    'breaks_activated', v_breaks,
    'users_processed', v_users
  );
end;
$function$;

-- In-transaction maintenance entrypoint retained for migration verification
-- and operational callers running in autocommit mode. On failure it records a
-- failed run with zero committed counters and returns normally to the caller
-- so the caller's transaction can commit the failure audit row. The scheduler
-- uses public.elixer_run_scheduled_maintenance() instead, which commits work
-- and the failure audit independently and re-raises for pg_cron to observe.
create or replace function public.elixer_run_maintenance()
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_run_id uuid;
  v_result jsonb;
begin
  -- Serialize maintenance runs so overlapping scheduler ticks cannot race.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('elixer_run_maintenance', 0)
  );

  insert into public.elixer_maintenance_runs (started_at, status)
  values (now(), 'running')
  returning id into v_run_id;

  begin
    v_result := public.elixer_run_maintenance_work();

    update public.elixer_maintenance_runs
    set
      finished_at = now(),
      status = 'succeeded',
      expired_batches = (v_result ->> 'expired_batches')::integer,
      reminders_created = (v_result ->> 'reminders_created')::integer,
      breaks_activated = (v_result ->> 'breaks_activated')::integer,
      users_processed = (v_result ->> 'users_processed')::integer
    where id = v_run_id;
  exception when others then
    update public.elixer_maintenance_runs
    set
      finished_at = now(),
      status = 'failed',
      expired_batches = 0,
      reminders_created = 0,
      breaks_activated = 0,
      users_processed = 0,
      error_message = sqlerrm,
      details = jsonb_build_object('sqlstate', sqlstate)
    where id = v_run_id;

    raise warning 'Elixer maintenance run % failed: %', v_run_id, sqlerrm;
  end;
end;
$function$;

-- Scheduler entrypoint. This is a procedure (invoked with CALL) so it can use
-- independent transactions: a committed running row, then either a committed
-- success record or an implicit rollback of failed worker work followed by a
-- committed failed audit row and a re-raised exception that pg_cron records as
-- failure. It is deliberately SECURITY INVOKER without a procedure-level SET
-- clause because PostgreSQL prohibits transaction control in SECURITY DEFINER
-- and SET-configured procedures. The privileged worker remains SECURITY DEFINER.
create or replace procedure public.elixer_run_scheduled_maintenance()
language plpgsql
as $procedure$
declare
  v_run_id uuid;
  v_result jsonb;
  v_sqlstate text;
  v_error text;
  v_context text;
begin
  perform pg_catalog.pg_advisory_lock(
    pg_catalog.hashtextextended('elixer_run_maintenance', 0)
  );

  insert into public.elixer_maintenance_runs (started_at, status)
  values (pg_catalog.now(), 'running')
  returning id into v_run_id;

  commit;

  -- Catch only to roll the worker's implicit subtransaction back while
  -- retaining this outer transaction for the committed failure audit row.
  -- Transaction control is not permitted inside an exception-handling block,
  -- so the final failure re-raise happens after the audit row is committed.
  begin
    v_result := public.elixer_run_maintenance_work();
  exception when others then
    get stacked diagnostics
      v_sqlstate = returned_sqlstate,
      v_error = message_text,
      v_context = pg_exception_context;
  end;

  if v_sqlstate is not null then
    update public.elixer_maintenance_runs
    set
      finished_at = pg_catalog.now(),
      status = 'failed',
      expired_batches = 0,
      reminders_created = 0,
      breaks_activated = 0,
      users_processed = 0,
      error_message = v_error,
      details = jsonb_build_object(
        'sqlstate', v_sqlstate,
        'context', v_context
      )
    where id = v_run_id;

    commit;

    perform pg_catalog.pg_advisory_unlock(
      pg_catalog.hashtextextended('elixer_run_maintenance', 0)
    );

    raise exception 'Elixer maintenance run % failed: %', v_run_id, v_error
      using
        errcode = v_sqlstate,
        detail = v_context;
  end if;

  update public.elixer_maintenance_runs
  set
    finished_at = pg_catalog.now(),
    status = 'succeeded',
    expired_batches = (v_result ->> 'expired_batches')::integer,
    reminders_created = (v_result ->> 'reminders_created')::integer,
    breaks_activated = (v_result ->> 'breaks_activated')::integer,
    users_processed = (v_result ->> 'users_processed')::integer
  where id = v_run_id;

  commit;

  perform pg_catalog.pg_advisory_unlock(
    pg_catalog.hashtextextended('elixer_run_maintenance', 0)
  );
end;
$procedure$;

-- ---------------------------------------------------------------------------
-- 13. Row Level Security policies (read-only ownership for client tables)
-- ---------------------------------------------------------------------------
drop policy if exists "Authenticated users can read active task definitions"
  on public.task_definitions;
create policy "Authenticated users can read active task definitions"
  on public.task_definitions
  for select
  to authenticated
  using (is_active = true);

drop policy if exists "Users can read their own daily tasks"
  on public.user_daily_tasks;
create policy "Users can read their own daily tasks"
  on public.user_daily_tasks
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can read their own task completions"
  on public.task_completions;
create policy "Users can read their own task completions"
  on public.task_completions
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can read their own coin wallet"
  on public.coin_wallets;
create policy "Users can read their own coin wallet"
  on public.coin_wallets
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can read their own coin batches"
  on public.coin_batches;
create policy "Users can read their own coin batches"
  on public.coin_batches
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can read their own coin transactions"
  on public.coin_transactions;
create policy "Users can read their own coin transactions"
  on public.coin_transactions
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can read their own protected breaks"
  on public.protected_breaks;
create policy "Users can read their own protected breaks"
  on public.protected_breaks
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can read their own streak record"
  on public.streak_records;
create policy "Users can read their own streak record"
  on public.streak_records
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can read their own daily progress"
  on public.daily_progress;
create policy "Users can read their own daily progress"
  on public.daily_progress
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can read their own notifications"
  on public.notifications;
create policy "Users can read their own notifications"
  on public.notifications
  for select
  to authenticated
  using (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- 14. Least-privilege table grants
-- ---------------------------------------------------------------------------
revoke all on table public.app_settings from public, anon, authenticated;
revoke all on table public.task_definitions from public, anon, authenticated;
revoke all on table public.user_poi_status_history from public, anon, authenticated;
revoke all on table public.user_daily_tasks from public, anon, authenticated;
revoke all on table public.task_completions from public, anon, authenticated;
revoke all on table public.coin_wallets from public, anon, authenticated;
revoke all on table public.coin_batches from public, anon, authenticated;
revoke all on table public.coin_transactions from public, anon, authenticated;
revoke all on table public.coin_transaction_allocations from public, anon, authenticated;
revoke all on table public.protected_breaks from public, anon, authenticated;
revoke all on table public.streak_records from public, anon, authenticated;
revoke all on table public.daily_progress from public, anon, authenticated;
revoke all on table public.notifications from public, anon, authenticated;
revoke all on table public.elixer_maintenance_runs from public, anon, authenticated;

grant select on table public.task_definitions to authenticated;
grant select on table public.user_daily_tasks to authenticated;
grant select on table public.task_completions to authenticated;
grant select on table public.coin_wallets to authenticated;
grant select on table public.coin_batches to authenticated;
grant select on table public.coin_transactions to authenticated;
grant select on table public.protected_breaks to authenticated;
grant select on table public.streak_records to authenticated;
grant select on table public.daily_progress to authenticated;
grant select on table public.notifications to authenticated;

-- ---------------------------------------------------------------------------
-- 15. Function execute privileges
-- ---------------------------------------------------------------------------
revoke all on function public.elixer_config_int(text) from public, anon, authenticated;
revoke all on function public.elixer_config_jsonb(text) from public, anon, authenticated;
revoke all on function public.elixer_user_timezone(uuid) from public, anon, authenticated;
revoke all on function public.elixer_local_date(uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.elixer_lock_user(uuid) from public, anon, authenticated;
revoke all on function public.elixer_initialize_streak_history_baseline(uuid, date) from public, anon, authenticated;
revoke all on function public.elixer_record_user_poi_history() from public, anon, authenticated;
revoke all on function public.elixer_backfill_poi_history() from public, anon, authenticated;
revoke all on function public.elixer_assert_poi_history_complete(uuid) from public, anon, authenticated;
revoke all on function public.elixer_ensure_wallet(uuid) from public, anon, authenticated;
revoke all on function public.elixer_ensure_streak_record(uuid) from public, anon, authenticated;
revoke all on function public.elixer_expire_coins(uuid) from public, anon, authenticated;
revoke all on function public.elixer_apply_due_protected_breaks(uuid) from public, anon, authenticated;
revoke all on function public.elixer_send_coin_expiry_notifications(uuid) from public, anon, authenticated;
revoke all on function public.elixer_ensure_tasks_for_date(uuid, date) from public, anon, authenticated;
revoke all on function public.elixer_ensure_tasks_up_to_today(uuid) from public, anon, authenticated;
revoke all on function public.elixer_recalculate_streak(uuid) from public, anon, authenticated;
revoke all on function public.elixer_run_maintenance() from public, anon, authenticated;
revoke all on function public.elixer_run_maintenance_work() from public, anon, authenticated;
revoke all on procedure public.elixer_run_scheduled_maintenance() from public, anon, authenticated;
revoke all on function public.elixer_validate_profile_timezone() from public, anon, authenticated;
revoke all on function public.elixer_validate_task_reward_tier() from public, anon, authenticated;
revoke all on function public.elixer_sync_state(text) from public, anon, authenticated;
revoke all on function public.elixer_complete_task(uuid) from public, anon, authenticated;
revoke all on function public.elixer_purchase_protected_break(date) from public, anon, authenticated;
revoke all on function public.elixer_cancel_protected_break(uuid) from public, anon, authenticated;
revoke all on function public.elixer_get_overview(text) from public, anon, authenticated;
revoke all on function public.elixer_mark_notification_read(uuid) from public, anon, authenticated;

grant execute on function public.elixer_sync_state(text) to authenticated;
grant execute on function public.elixer_complete_task(uuid) to authenticated;
grant execute on function public.elixer_purchase_protected_break(date) to authenticated;
grant execute on function public.elixer_cancel_protected_break(uuid) to authenticated;
grant execute on function public.elixer_get_overview(text) to authenticated;
grant execute on function public.elixer_mark_notification_read(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 16. Server-side scheduling
-- ---------------------------------------------------------------------------
-- Scheduling is configured in migration 020. That migration requires a
-- privileged operator to enable pg_cron first and fails loudly instead of
-- silently continuing without a maintenance job.
