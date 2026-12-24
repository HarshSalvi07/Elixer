-- coins_streaks.test.sql
-- Runnable verification for migrations 013-017 (Elixer POI alignment, Coins,
-- Rewards, Protected Breaks, Expiry, Streaks, Historical Obligations and
-- Maintenance Scheduling).
--
-- Intended for an approved local or disposable database after migrations 013,
-- 014, 015, 016 and 017 have been applied (017 requires pg_cron enabled). Do not run against Elixer-Dev or any
-- database without explicit approval. It creates isolated test users/data and
-- ends with ROLLBACK, so it leaves no persistent rows if the full script
-- completes.
--
-- Run with psql in an approved environment (recommended):
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/coins_streaks.test.sql
-- Or paste the whole file into an approved SQL editor.
--
-- If any assertion fails, PostgreSQL raises an exception and the transaction must
-- be rolled back manually (psql with ON_ERROR_STOP exits without committing).

begin;

create or replace function pg_temp.assert_true(
  p_condition boolean,
  p_label text
)
returns void
language plpgsql
as $function$
begin
  if p_condition is distinct from true then
    raise exception 'FAIL: %', p_label;
  end if;

  raise notice 'PASS: %', p_label;
end;
$function$;

create or replace function pg_temp.assert_eq_text(
  p_actual text,
  p_expected text,
  p_label text
)
returns void
language plpgsql
as $function$
begin
  if p_actual is distinct from p_expected then
    raise exception 'FAIL: % — expected %, got %', p_label, p_expected, p_actual;
  end if;

  raise notice 'PASS: %', p_label;
end;
$function$;

create or replace function pg_temp.assert_raises(
  p_sql text,
  p_pattern text,
  p_label text
)
returns void
language plpgsql
as $function$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlerrm ilike '%' || p_pattern || '%' then
      raise notice 'PASS: %', p_label;
      return;
    end if;

    raise exception 'FAIL: % — expected error matching %, got %',
      p_label, p_pattern, sqlerrm;
  end;

  raise exception 'FAIL: % — expected error matching %, but statement succeeded',
    p_label, p_pattern;
end;
$function$;

create or replace function pg_temp.create_test_user(
  p_user uuid,
  p_email text,
  p_timezone text default 'UTC'
)
returns void
language plpgsql
as $function$
begin
  insert into auth.users (
    id,
    instance_id,
    aud,
    role,
    email,
    created_at,
    updated_at
  )
  values (
    p_user,
    '00000000-0000-0000-0000-000000000000',
    'authenticated',
    'authenticated',
    p_email,
    now(),
    now()
  );

  insert into public.user_profiles (
    user_id,
    preferred_name,
    age,
    weight_kg,
    timezone
  )
  values (
    p_user,
    'Coins Test',
    30,
    70,
    p_timezone
  );
end;
$function$;

create or replace function pg_temp.use_user(p_user uuid)
returns void
language plpgsql
as $function$
begin
  perform set_config('request.jwt.claim.sub', p_user::text, true);
  perform set_config(
    'request.jwt.claims',
    jsonb_build_object('sub', p_user, 'role', 'authenticated')::text,
    true
  );
end;
$function$;

do $coins_tests$
declare
  v_task_user uuid := '11111111-1111-4111-8111-111111111111';
  v_purchase_user uuid := '22222222-2222-4222-8222-222222222222';
  v_limit_user uuid := '33333333-3333-4333-8333-333333333333';
  v_expiry_user uuid := '44444444-4444-4444-8444-444444444444';
  v_streak_user uuid := '55555555-5555-4555-8555-555555555555';
  v_reward_user uuid := '66666666-6666-4666-8666-666666666666';
  v_history_remove_user uuid := '77777777-7777-4777-8777-777777777777';
  v_history_archive_user uuid := '88888888-8888-4888-8888-888888888888';
  v_history_protected_user uuid := '99999999-9999-4999-8999-999999999999';
  v_history_optional_user uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  v_history_change_user uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  v_history_repeat_user uuid := 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  v_same_day_user uuid := '14141414-1414-4414-8414-141414141414';
  v_same_day_archive_user uuid := '16161616-1616-4616-8616-161616161616';
  v_same_day_pause_user uuid := '17171717-1717-4717-8717-171717171717';
  v_optional_remove_user uuid := '18181818-1818-4818-8818-181818181818';
  v_late_add_user uuid := '19191919-1919-4919-8919-191919191919';
  v_legacy_user uuid := '20202020-2020-4020-8020-202020202020';
  v_genuine_empty_user uuid := '21212121-2121-4121-8121-212121212121';
  v_maintenance_fail_user uuid := '22222222-2222-4222-8222-222222222223';
  v_guard_user uuid := 'ffffffff-ffff-4fff-8fff-ffffffffffff';
  v_optional_poi uuid := 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  v_inactive_poi uuid := 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

  v_diet_poi uuid := '860c0f14-7e47-5f11-83ef-b15064e7fdae';
  v_sports_poi uuid := '1abdbde8-fb6d-5815-bce5-c47c39b73a13';
  v_self_learning_poi uuid := '759abce1-bb8a-5c75-8131-ab997466728b';
  v_today date;
  v_week_start date;
  v_res jsonb;
  v_state jsonb;
  v_mand_task uuid;
  v_optional_task uuid;
  v_break uuid;
  v_break2 uuid;
  v_b1 uuid;
  v_b2 uuid;
  v_b3 uuid;
  v_batch uuid;
  v_txn uuid;
  v_d date;
  v_expires timestamptz;
  v_count integer;
  v_selected date[] := array[]::date[];
  v_i integer;

  v_mand_def uuid;
  v_optional_def uuid;
  v_reward_mand_task uuid;
  v_reward_optional_task uuid;
  v_day2_task uuid;
  v_yesterday_task uuid;
  v_today_task uuid;
  v_history_task uuid;
  v_history_task_count integer;
  v_history_progress_count integer;
  v_history_event_count integer;
  v_failed_before integer;
  v_succeeded_before integer;
  v_succeeded_after_failure integer;
  v_tx_before integer;
  v_notif_before integer;
  v_break_before integer;
  v_failed_run_id uuid;
begin
  -- =======================================================================
  -- 1. Task reward, idempotency, expiry window, timezone and isolation
  -- =======================================================================
  perform pg_temp.create_test_user(v_task_user, 'coins-task@example.com');
  perform pg_temp.use_user(v_task_user);

  insert into public.user_pois (
    user_id,
    poi_id,
    baseline,
    target,
    priority,
    status
  )
  values (
    v_task_user,
    v_diet_poi,
    'Beginner',
    'Consistent',
    'medium',
    'selected'
  );

  v_state := public.elixer_sync_state('UTC');
  v_today := (v_state ->> 'local_date')::date;

  perform pg_temp.assert_eq_text(v_state ->> 'timezone', 'UTC', 'sync stores UTC timezone');
  perform pg_temp.assert_eq_text(v_state ->> 'price_coins', '300', 'sync returns configured price');
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.user_daily_tasks
     where user_id = v_task_user and task_date = v_today),
    '2',
    'diet POI generates one mandatory and one optional task for today'
  );
  perform pg_temp.assert_true(
    (select count(*) = 2 and bool_and(reward_coins is null)
     from public.user_daily_tasks
     where user_id = v_task_user and task_date = v_today),
    'seeded tasks have no unapproved coin reward configured'
  );

  select id into v_mand_task
  from public.user_daily_tasks
  where user_id = v_task_user
    and task_date = v_today
    and is_mandatory;

  select id into v_optional_task
  from public.user_daily_tasks
  where user_id = v_task_user
    and task_date = v_today
    and not is_mandatory;

  v_res := public.elixer_complete_task(v_mand_task);

  perform pg_temp.assert_eq_text(v_res ->> 'completed', 'true', 'unconfigured mandatory task completes');
  perform pg_temp.assert_eq_text(v_res ->> 'already_completed', 'false', 'first completion is not duplicate');
  perform pg_temp.assert_eq_text(v_res ->> 'reward_coins', null, 'unconfigured mandatory task awards no coins');
  perform pg_temp.assert_eq_text(v_res ->> 'wallet_balance', '0', 'unconfigured task leaves wallet at zero');
  perform pg_temp.assert_eq_text(v_res ->> 'batch_id', null, 'unconfigured task creates no batch id');
  perform pg_temp.assert_true(
    (select completed_at is not null from public.user_daily_tasks where id = v_mand_task),
    'unconfigured daily task is still marked completed'
  );

  v_res := public.elixer_complete_task(v_mand_task);

  perform pg_temp.assert_eq_text(v_res ->> 'already_completed', 'true', 'duplicate completion is idempotent');
  perform pg_temp.assert_eq_text(v_res ->> 'wallet_balance', '0', 'duplicate unconfigured completion does not credit coins');
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.coin_batches where user_id = v_task_user),
    '0',
    'unconfigured completions create no coin batches'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.coin_transactions where user_id = v_task_user),
    '0',
    'unconfigured completions create no coin transactions'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.task_completions where user_id = v_task_user),
    '1',
    'duplicate completion creates no second completion record'
  );

  v_res := public.elixer_complete_task(v_optional_task);

  perform pg_temp.assert_eq_text(v_res ->> 'reward_coins', null, 'unconfigured optional task awards no coins');
  perform pg_temp.assert_eq_text(v_res ->> 'wallet_balance', '0', 'unconfigured optional task leaves wallet at zero');
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.task_completions where user_id = v_task_user),
    '2',
    'both unconfigured tasks complete'
  );
  perform pg_temp.assert_eq_text(
    (select total_earned::text from public.coin_wallets where user_id = v_task_user),
    '0',
    'wallet total_earned stays zero without configured rewards'
  );

  -- Test-only reward configuration, verified against centralized definitions.
  select id into v_mand_def
  from public.task_definitions
  where poi_id = v_diet_poi and is_mandatory = true
  limit 1;
  select id into v_optional_def
  from public.task_definitions
  where poi_id = v_diet_poi and is_mandatory = false
  limit 1;

  update public.task_definitions set reward_coins = 7 where id = v_mand_def;
  update public.task_definitions set reward_coins = 3 where id = v_optional_def;

  perform pg_temp.assert_raises(
    format('update public.task_definitions set reward_coins = 7 where id = %L', v_optional_def),
    'Mandatory task rewards must be higher',
    'equal optional reward is rejected'
  );
  perform pg_temp.assert_raises(
    format('update public.task_definitions set reward_coins = 3 where id = %L', v_mand_def),
    'Mandatory task rewards must be higher',
    'non-higher mandatory reward is rejected'
  );
  perform pg_temp.assert_raises(
    format('update public.task_definitions set reward_coins = 8 where id = %L', v_optional_def),
    'Mandatory task rewards must be higher',
    'optional reward above mandatory is rejected'
  );
  perform pg_temp.assert_raises(
    format('update public.task_definitions set reward_coins = 2 where id = %L', v_mand_def),
    'Mandatory task rewards must be higher',
    'mandatory reward below optional is rejected'
  );

  perform pg_temp.create_test_user(v_reward_user, 'coins-reward@example.com');
  perform pg_temp.use_user(v_reward_user);

  insert into public.user_pois (
    user_id, poi_id, baseline, target, priority, status
  )
  values (
    v_reward_user, v_diet_poi, 'Beginner', 'Consistent', 'medium', 'selected'
  );

  v_state := public.elixer_sync_state('UTC');
  v_today := (v_state ->> 'local_date')::date;

  select id into v_reward_mand_task
  from public.user_daily_tasks
  where user_id = v_reward_user and task_date = v_today and is_mandatory;

  select id into v_reward_optional_task
  from public.user_daily_tasks
  where user_id = v_reward_user and task_date = v_today and not is_mandatory;

  perform pg_temp.assert_eq_text(
    (select reward_coins::text from public.user_daily_tasks where id = v_reward_mand_task),
    '7',
    'configured mandatory task snapshots its configured reward'
  );
  perform pg_temp.assert_eq_text(
    (select reward_coins::text from public.user_daily_tasks where id = v_reward_optional_task),
    '3',
    'configured optional task snapshots its configured reward'
  );

  v_res := public.elixer_complete_task(v_reward_mand_task);

  perform pg_temp.assert_eq_text(v_res ->> 'reward_coins', '7', 'configured mandatory completion awards configured coins');
  perform pg_temp.assert_eq_text(v_res ->> 'wallet_balance', '7', 'configured mandatory reward credits wallet');
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.coin_batches where user_id = v_reward_user),
    '1',
    'configured mandatory completion creates one batch'
  );

  v_res := public.elixer_complete_task(v_reward_mand_task);

  perform pg_temp.assert_eq_text(v_res ->> 'already_completed', 'true', 'duplicate configured completion is idempotent');
  perform pg_temp.assert_eq_text(v_res ->> 'wallet_balance', '7', 'duplicate configured completion does not double-credit');
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.coin_batches where user_id = v_reward_user),
    '1',
    'duplicate configured completion creates no second batch'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.coin_transactions where user_id = v_reward_user),
    '1',
    'duplicate configured completion creates no second transaction'
  );

  v_res := public.elixer_complete_task(v_reward_optional_task);

  perform pg_temp.assert_eq_text(v_res ->> 'reward_coins', '3', 'configured optional completion awards configured coins');
  perform pg_temp.assert_eq_text(v_res ->> 'wallet_balance', '10', 'configured rewards update balance to 10');
  perform pg_temp.assert_true(
    (select count(*) = 2
       and bool_and(expires_at = earned_at + interval '14 days')
     from public.coin_batches
     where user_id = v_reward_user),
    'coin batches expire exactly 14 days after earning'
  );
  perform pg_temp.assert_eq_text(
    (select total_earned::text from public.coin_wallets where user_id = v_reward_user),
    '10',
    'wallet total_earned tracks both configured rewards'
  );

  perform pg_temp.assert_raises(
    format(
      'update public.user_profiles set timezone = %L where user_id = %L',
      'Not/AZone',
      v_task_user
    ),
    'Invalid timezone',
    'profile timezone trigger rejects unknown IANA zones'
  );
  perform pg_temp.assert_raises(
    format('select public.elixer_sync_state(%L)', 'Not/AZone'),
    'Invalid timezone',
    'sync RPC rejects unknown IANA zones'
  );

  perform pg_temp.create_test_user(v_purchase_user, 'coins-purchase@example.com');

  perform pg_temp.use_user(v_purchase_user);
  perform pg_temp.assert_raises(
    format('select public.elixer_complete_task(%L)', v_mand_task),
    'Task not found',
    'a different user cannot complete another user''s task'
  );

  -- =======================================================================
  -- 2. FIFO spending, weekly counts, cancellation and partial expiry refunds
  -- =======================================================================
  v_res := public.elixer_sync_state('UTC');
  v_today := (v_res ->> 'local_date')::date;

  insert into public.coin_batches (
    user_id, source_type, source_id, earned_amount, remaining_amount, earned_at, expires_at
  )
  values (
    v_purchase_user, 'test_seed', gen_random_uuid(), 200, 200,
    now() - interval '9 days', now() + interval '5 days'
  )
  returning id into v_b1;

  insert into public.coin_batches (
    user_id, source_type, source_id, earned_amount, remaining_amount, earned_at, expires_at
  )
  values (
    v_purchase_user, 'test_seed', gen_random_uuid(), 200, 200,
    now() - interval '4 days', now() + interval '10 days'
  )
  returning id into v_b2;

  insert into public.coin_batches (
    user_id, source_type, source_id, earned_amount, remaining_amount, earned_at, expires_at
  )
  values (
    v_purchase_user, 'test_seed', gen_random_uuid(), 300, 300,
    now() - interval '1 day', now() + interval '13 days'
  )
  returning id into v_b3;

  update public.coin_wallets
  set available_balance = 700, total_earned = 700, updated_at = now()
  where user_id = v_purchase_user;

  perform pg_temp.assert_raises(
    format('select public.elixer_purchase_protected_break(%L)', v_today - 1),
    'past date',
    'purchasing a past protected break date is rejected'
  );

  v_res := public.elixer_purchase_protected_break(v_today + 3);
  v_break := (v_res ->> 'break_id')::uuid;

  perform pg_temp.assert_eq_text(v_res ->> 'status', 'scheduled', 'future break is scheduled');
  perform pg_temp.assert_eq_text(v_res ->> 'immediate', 'false', 'future break is not immediate');
  perform pg_temp.assert_eq_text(v_res ->> 'price_coins', '300', 'purchase uses configured price');
  perform pg_temp.assert_eq_text(v_res ->> 'wallet_balance', '400', 'purchase debits configured price');
  perform pg_temp.assert_eq_text(v_res ->> 'weekly_consumed', '1', 'purchase consumes one weekly allowance');
  perform pg_temp.assert_eq_text(v_res ->> 'weekly_remaining', '1', 'weekly remaining decrements');
  perform pg_temp.assert_eq_text(
    (select remaining_amount::text from public.coin_batches where id = v_b1),
    '0',
    'FIFO empties earliest-expiring batch first'
  );
  perform pg_temp.assert_eq_text(
    (select remaining_amount::text from public.coin_batches where id = v_b2),
    '100',
    'FIFO partially consumes second batch'
  );
  perform pg_temp.assert_eq_text(
    (select remaining_amount::text from public.coin_batches where id = v_b3),
    '300',
    'FIFO leaves later-expiring batch untouched'
  );
  perform pg_temp.assert_eq_text(
    (select coalesce(sum(a.amount), 0)::text
     from public.coin_transaction_allocations a
     join public.coin_transactions t on t.id = a.transaction_id
     where t.user_id = v_purchase_user
       and t.transaction_type = 'protected_break_purchase'),
    '300',
    'purchase transaction allocations sum to the price'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text
     from public.protected_breaks
     where user_id = v_purchase_user and break_date = v_today + 3
       and status in ('scheduled', 'used')),
    '1',
    'one active protected break row exists for the purchased date'
  );
  perform pg_temp.assert_raises(
    format('select public.elixer_purchase_protected_break(%L)', v_today + 3),
    'already exists for that date',
    'duplicate protected break for the same date is rejected'
  );

  v_res := public.elixer_cancel_protected_break(v_break);

  perform pg_temp.assert_eq_text(v_res ->> 'cancelled', 'true', 'scheduled break can be cancelled');
  perform pg_temp.assert_eq_text(v_res ->> 'refunded_coins', '300', 'cancellation refunds full price');
  perform pg_temp.assert_eq_text(v_res ->> 'spendable_refund_coins', '300', 'valid original batches are restored');
  perform pg_temp.assert_eq_text(v_res ->> 'expired_refund_coins', '0', 'no coins forfeited while batches are valid');
  perform pg_temp.assert_eq_text(v_res ->> 'wallet_balance', '700', 'wallet balance returns to 700');
  perform pg_temp.assert_eq_text(
    (select remaining_amount::text from public.coin_batches where id = v_b1),
    '200',
    'cancellation restores original first batch'
  );
  perform pg_temp.assert_eq_text(
    (select remaining_amount::text from public.coin_batches where id = v_b2),
    '200',
    'cancellation restores original second batch'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text
     from public.coin_transaction_allocations a
     join public.coin_transactions t on t.id = a.transaction_id
     where t.user_id = v_purchase_user
       and t.transaction_type = 'protected_break_refund'
       and a.allocation_type = 'refund_restore'),
    '2',
    'cancellation writes restore allocations for both original batches'
  );

  v_res := public.elixer_cancel_protected_break(v_break);
  perform pg_temp.assert_eq_text(v_res ->> 'already_cancelled', 'true', 'repeat cancellation is idempotent');
  perform pg_temp.assert_eq_text(v_res ->> 'refunded_coins', '0', 'repeat cancellation does not refund again');
  perform pg_temp.assert_eq_text(v_res ->> 'wallet_balance', '700', 'repeat cancellation leaves wallet unchanged');
  perform pg_temp.assert_eq_text(
    v_res ->> 'week_start_date',
    date_trunc('week', (v_today + 3)::timestamp)::date::text,
    'repeat cancellation returns the original break week_start_date'
  );
  perform pg_temp.assert_eq_text(v_res ->> 'weekly_remaining', '2', 'repeat cancellation returns weekly_remaining');

  -- Purchase again, then expire the first source batch before cancelling.
  v_res := public.elixer_purchase_protected_break(v_today + 4);
  v_break2 := (v_res ->> 'break_id')::uuid;
  perform pg_temp.assert_eq_text(v_res ->> 'wallet_balance', '400', 'second purchase debits 300');
  perform pg_temp.assert_eq_text(
    (select status::text from public.protected_breaks where id = v_break),
    'cancelled',
    'first break remains cancelled'
  );

  update public.coin_batches
  set expires_at = now() - interval '1 hour'
  where id = v_b1;

  v_res := public.elixer_cancel_protected_break(v_break2);

  perform pg_temp.assert_eq_text(v_res ->> 'refunded_coins', '300', 'partial expiry refund reports full purchase price');
  perform pg_temp.assert_eq_text(v_res ->> 'spendable_refund_coins', '100', 'only unexpired batch portion is restored');
  perform pg_temp.assert_eq_text(v_res ->> 'expired_refund_coins', '200', 'expired original batch portion is forfeited');
  perform pg_temp.assert_eq_text(v_res ->> 'wallet_balance', '500', 'forfeited portion is not added to wallet balance');
  perform pg_temp.assert_eq_text(
    (select status::text from public.coin_batches where id = v_b1),
    'expired',
    'expired source batch stays expired'
  );
  perform pg_temp.assert_eq_text(
    (select remaining_amount::text from public.coin_batches where id = v_b2),
    '200',
    'unexpired source batch receives restored coins'
  );
  perform pg_temp.assert_eq_text(
    (select coalesce(sum(amount), 0)::text from public.coin_transactions
     where user_id = v_purchase_user and transaction_type = 'refund_expired_coins'),
    '-200',
    'expired refund portion is recorded as a non-spendable ledger adjustment'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.coin_transaction_allocations a
     join public.coin_transactions t on t.id = a.transaction_id
     where t.user_id = v_purchase_user
       and t.transaction_type = 'refund_expired_coins'
       and a.allocation_type = 'refund_expired'),
    '1',
    'expired allocation is recorded once on the refund_expired_coins forfeit transaction'
  );

  v_res := public.elixer_purchase_protected_break(null);

  perform pg_temp.assert_eq_text(v_res ->> 'status', 'used', 'immediate purchase activates today as used');
  perform pg_temp.assert_eq_text(v_res ->> 'immediate', 'true', 'null date purchases immediate break');
  perform pg_temp.assert_eq_text(v_res ->> 'break_date', v_today::text, 'immediate purchase uses local today');
  perform pg_temp.assert_eq_text(v_res ->> 'wallet_balance', '200', 'immediate purchase updates balance');
  perform pg_temp.assert_eq_text(
    (select remaining_amount::text from public.coin_batches where id = v_b2),
    '0',
    'immediate purchase consumes remaining second batch'
  );
  perform pg_temp.assert_eq_text(
    (select remaining_amount::text from public.coin_batches where id = v_b3),
    '200',
    'immediate purchase consumes earliest part of third batch'
  );

  -- =======================================================================
  -- 3. Weekly protected break limit
  -- =======================================================================
  perform pg_temp.create_test_user(v_limit_user, 'coins-limit@example.com');
  perform pg_temp.use_user(v_limit_user);
  v_res := public.elixer_sync_state('UTC');
  v_today := (v_res ->> 'local_date')::date;
  v_week_start := date_trunc('week', v_today::timestamp)::date;

  insert into public.coin_batches (
    user_id, source_type, source_id, earned_amount, remaining_amount, earned_at, expires_at
  )
  values (
    v_limit_user, 'test_seed', gen_random_uuid(), 700, 700,
    now() - interval '1 day', now() + interval '13 days'
  );

  update public.coin_wallets
  set available_balance = 700, total_earned = 700, updated_at = now()
  where user_id = v_limit_user;

  for v_i in 0..6 loop
    v_d := v_week_start + v_i;

    if v_d <> v_today and coalesce(array_length(v_selected, 1), 0) < 2 then
      v_selected := array_append(v_selected, v_d);
    end if;
  end loop;

  perform pg_temp.assert_true(
    array_length(v_selected, 1) = 2,
    'found two current-week dates other than today for limit setup'
  );

  for v_i in 1..2 loop
    v_d := v_selected[v_i];

    insert into public.coin_transactions (
      user_id, transaction_type, amount, balance_after,
      source_type, source_id, description
    )
    values (
      v_limit_user, 'protected_break_purchase', -300, 700,
      'test_seed', gen_random_uuid(), 'Seed limit test break'
    )
    returning id into v_txn;

    insert into public.protected_breaks (
      user_id, break_date, week_start_date, status, price_coins,
      purchase_transaction_id, purchased_at
    )
    values (
      v_limit_user, v_d, v_week_start, 'scheduled', 300,
      v_txn, now()
    );
  end loop;

  perform pg_temp.assert_raises(
    format('select public.elixer_purchase_protected_break(%L)', v_today),
    'Weekly protected break limit reached',
    'third active protected break in the same Monday-Sunday week is rejected'
  );

  v_res := public.elixer_purchase_protected_break(v_week_start + 7);
  perform pg_temp.assert_eq_text(
    v_res ->> 'week_start_date',
    (v_week_start + 7)::text,
    'scheduling a future break uses the target week'
  );
  perform pg_temp.assert_eq_text(
    v_res ->> 'weekly_consumed',
    '1',
    'target-week allowance starts fresh even when the current week is full'
  );
  perform pg_temp.assert_eq_text(
    v_res ->> 'weekly_remaining',
    '1',
    'target-week remaining allowance is independent of the current week'
  );

  v_res := public.elixer_purchase_protected_break(v_week_start + 8);
  perform pg_temp.assert_eq_text(
    v_res ->> 'weekly_consumed',
    '2',
    'second break in the target week consumes its allowance'
  );

  perform pg_temp.assert_raises(
    format('select public.elixer_purchase_protected_break(%L)', v_week_start + 9),
    'Weekly protected break limit reached',
    'third break in the target week is rejected independently of the current week'
  );

  -- =======================================================================
  -- 4. Coin expiry and de-duplicated 3/2/1/0-day reminders
  -- =======================================================================
  perform pg_temp.create_test_user(v_expiry_user, 'coins-expiry@example.com');
  perform pg_temp.use_user(v_expiry_user);
  v_res := public.elixer_sync_state('UTC');
  v_today := (v_res ->> 'local_date')::date;
  v_expires := ((v_today + 3) + time '12:00:00') at time zone 'UTC';

  insert into public.coin_batches (
    user_id, source_type, source_id, earned_amount, remaining_amount, earned_at, expires_at
  )
  values (
    v_expiry_user, 'test_seed', gen_random_uuid(), 250, 250,
    v_expires - interval '14 days', v_expires
  )
  returning id into v_batch;

  update public.coin_wallets
  set available_balance = 250, total_earned = 250, updated_at = now()
  where user_id = v_expiry_user;

  v_count := public.elixer_send_coin_expiry_notifications(v_expiry_user);

  perform pg_temp.assert_eq_text(v_count::text, '1', 'three-day reminder is created once');
  perform pg_temp.assert_true(
    (
      select count(*) = 1
        and bool_and(
          title = 'Coins expiring soon'
          and body ilike '%usable until%'
          and body ilike '%expire automatically afterward%'
          and data ->> 'remaining_coins' = '250'
          and data ->> 'days_before_expiry' = '3'
          and data ->> 'expiry_date' = to_char(v_today + 3, 'YYYY-MM-DD')
          and data ->> 'expires_at' is not null
          and data ->> 'break_price_coins' = '300'
        )
      from public.notifications
      where user_id = v_expiry_user
    ),
    'reminder payload includes remaining amount, expiry date, automatic expiry wording, offset, and configured price'
  );

  v_count := public.elixer_send_coin_expiry_notifications(v_expiry_user);

  perform pg_temp.assert_eq_text(v_count::text, '0', 'repeat reminder scan is deduplicated');
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.notifications where user_id = v_expiry_user),
    '1',
    'only one notification exists after a duplicate scan'
  );

  update public.coin_batches
  set expires_at = now() - interval '1 hour'
  where id = v_batch;

  v_count := public.elixer_expire_coins(v_expiry_user);

  perform pg_temp.assert_eq_text(v_count::text, '1', 'expiry sweep processes due batch');
  perform pg_temp.assert_eq_text(
    (select available_balance::text from public.coin_wallets where user_id = v_expiry_user),
    '0',
    'expired coins are removed from available balance'
  );
  perform pg_temp.assert_eq_text(
    (select total_expired::text from public.coin_wallets where user_id = v_expiry_user),
    '250',
    'wallet records total expired coins'
  );
  perform pg_temp.assert_true(
    (select status = 'expired' and remaining_amount = 0 from public.coin_batches where id = v_batch),
    'expired batch is marked expired with zero remaining'
  );
  perform pg_temp.assert_eq_text(
    (select coalesce(sum(amount), 0)::text from public.coin_transactions
     where user_id = v_expiry_user and transaction_type = 'coin_expiry'),
    '-250',
    'coin expiry writes negative ledger transaction'
  );

  v_count := public.elixer_send_coin_expiry_notifications(v_expiry_user);

  perform pg_temp.assert_eq_text(v_count::text, '0', 'no reminders are created for expired or zero batches');
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.notifications where user_id = v_expiry_user),
    '1',
    'expired batch does not add notifications'
  );

  insert into public.coin_batches (
    user_id, source_type, source_id, earned_amount, remaining_amount, earned_at, expires_at
  )
  values (
    v_expiry_user, 'test_seed', gen_random_uuid(), 40, 40,
    now() - interval '12 days', now() + interval '2 days'
  );

  update public.coin_wallets
  set available_balance = 40, total_earned = 290, updated_at = now()
  where user_id = v_expiry_user;

  v_state := public.elixer_sync_state('UTC');
  perform pg_temp.assert_eq_text(
    (
      select count(*)::text
      from public.notifications
      where user_id = v_expiry_user
        and data ->> 'days_before_expiry' = '2'
        and data ->> 'remaining_coins' = '40'
    ),
    '1',
    'state sync generates any due expiry reminder even before the scheduled job runs'
  );

  -- =======================================================================
  -- 5. Streak qualification, protected day preservation, and breakage
  -- =======================================================================
  perform pg_temp.create_test_user(v_streak_user, 'coins-streak@example.com');
  perform pg_temp.use_user(v_streak_user);
  v_res := public.elixer_sync_state('UTC');
  v_today := (v_res ->> 'local_date')::date;

  select id into v_mand_def
  from public.task_definitions
  where poi_id = v_diet_poi
    and is_mandatory = true
  limit 1;

  insert into public.user_daily_tasks (
    user_id, task_definition_id, task_date, title, is_mandatory, reward_coins
  )
  values
    (
      v_streak_user, v_mand_def, v_today - 2,
      'Streak seed mandatory task', true, null
    ),
    (
      v_streak_user, v_mand_def, v_today - 1,
      'Streak seed mandatory task', true, null
    ),
    (
      v_streak_user, v_mand_def, v_today,
      'Streak seed mandatory task', true, null
    );

  select id into v_day2_task
  from public.user_daily_tasks
  where user_id = v_streak_user and task_date = v_today - 2;

  select id into v_yesterday_task
  from public.user_daily_tasks
  where user_id = v_streak_user and task_date = v_today - 1;

  select id into v_today_task
  from public.user_daily_tasks
  where user_id = v_streak_user and task_date = v_today;

  insert into public.task_completions (
    user_id, user_daily_task_id, task_date, is_mandatory, reward_coins
  )
  values
    (v_streak_user, v_day2_task, v_today - 2, true, null),
    (v_streak_user, v_yesterday_task, v_today - 1, true, null);

  update public.streak_records
  set
    tracking_started_on = v_today - 2,
    last_task_generation_date = v_today,
    current_streak = 0,
    best_streak = 0,
    last_qualifying_date = null,
    updated_at = now()
  where user_id = v_streak_user;

  perform public.elixer_recalculate_streak(v_streak_user);

  perform pg_temp.assert_eq_text(
    (select current_streak::text from public.streak_records where user_id = v_streak_user),
    '2',
    'two completed mandatory days produce a two-day current streak'
  );
  perform pg_temp.assert_eq_text(
    (select best_streak::text from public.streak_records where user_id = v_streak_user),
    '2',
    'best streak tracks the longest qualifying run'
  );
  perform pg_temp.assert_eq_text(
    (select last_qualifying_date::text from public.streak_records where user_id = v_streak_user),
    (v_today - 1)::text,
    'last qualifying date is yesterday while today is pending'
  );
  perform pg_temp.assert_true(
    (
      select count(*) = 3
        and bool_and(
          (
            progress_date = v_today - 2
            and status = 'completed'
            and streak_after = 1
          )
          or (
            progress_date = v_today - 1
            and status = 'completed'
            and streak_after = 2
          )
          or (
            progress_date = v_today
            and status = 'pending'
            and streak_after = 2
          )
        )
      from public.daily_progress
      where user_id = v_streak_user
        and progress_date between v_today - 2 and v_today
    ),
    'daily progress stores completed, completed, pending with streak values 1, 2, 2'
  );

  insert into public.coin_transactions (
    user_id, transaction_type, amount, balance_after,
    source_type, source_id, description
  )
  values (
    v_streak_user, 'protected_break_purchase', -300, 300,
    'test_seed', gen_random_uuid(), 'Seed protected streak day'
  )
  returning id into v_txn;

  insert into public.protected_breaks (
    user_id, break_date, week_start_date, status, price_coins,
    purchase_transaction_id, purchased_at, used_at
  )
  values (
    v_streak_user,
    v_today,
    date_trunc('week', v_today::timestamp)::date,
    'used',
    300,
    v_txn,
    now(),
    now()
  );

  perform public.elixer_recalculate_streak(v_streak_user);

  perform pg_temp.assert_eq_text(
    (select current_streak::text from public.streak_records where user_id = v_streak_user),
    '3',
    'protected break day extends the streak'
  );
  perform pg_temp.assert_eq_text(
    (select status::text from public.daily_progress
     where user_id = v_streak_user and progress_date = v_today),
    'protected',
    'today progress is marked protected'
  );

  perform pg_temp.assert_raises(
    format('select public.elixer_complete_task(%L)', v_today_task),
    'do not award coins on a protected break day',
    'task completion is rejected on a protected break day'
  );
  perform pg_temp.assert_eq_text(
    (
      select count(*)::text
      from public.task_completions
      where user_id = v_streak_user and task_date = v_today
    ),
    '0',
    'rejected protected-day completion creates no task completion record'
  );

  update public.protected_breaks
  set status = 'cancelled', cancelled_at = now()
  where user_id = v_streak_user
    and break_date = v_today;

  delete from public.task_completions
  where user_id = v_streak_user
    and task_date = v_today - 1;

  perform public.elixer_recalculate_streak(v_streak_user);

  perform pg_temp.assert_eq_text(
    (select current_streak::text from public.streak_records where user_id = v_streak_user),
    '0',
    'missed mandatory task yesterday resets current streak to zero'
  );
  perform pg_temp.assert_eq_text(
    (select best_streak::text from public.streak_records where user_id = v_streak_user),
    '3',
    'best streak preserves the earlier three-day run'
  );
  perform pg_temp.assert_eq_text(
    (select status::text from public.daily_progress
     where user_id = v_streak_user and progress_date = v_today - 1),
    'broken',
    'missed mandatory day is recorded as broken'
  );
  perform pg_temp.assert_eq_text(
    (select status::text from public.daily_progress
     where user_id = v_streak_user and progress_date = v_today),
    'pending',
    'today returns to pending after protected break is cancelled'
  );

  insert into public.coin_batches (
    user_id, source_type, source_id, earned_amount, remaining_amount, earned_at, expires_at
  )
  values (
    v_streak_user, 'test_seed', gen_random_uuid(), 300, 300,
    now(), now() + interval '14 days'
  );

  update public.coin_wallets
  set available_balance = 300, total_earned = 300, updated_at = now()
  where user_id = v_streak_user;

  v_res := public.elixer_purchase_protected_break(null);
  perform pg_temp.assert_eq_text(
    v_res ->> 'status',
    'used',
    'immediate purchase protects the current day after a broken streak'
  );
  perform pg_temp.assert_eq_text(
    (select current_streak::text from public.streak_records where user_id = v_streak_user),
    '1',
    'immediate purchase starts a new one-day streak and does not repair the finalized broken streak'
  );
  perform pg_temp.assert_eq_text(
    (select status::text from public.daily_progress
     where user_id = v_streak_user and progress_date = v_today - 1),
    'broken',
    'finalized broken yesterday remains broken after an immediate purchase today'
  );

  perform public.elixer_recalculate_streak(v_streak_user);
  perform pg_temp.assert_eq_text(
    (select best_streak::text from public.streak_records where user_id = v_streak_user),
    '3',
    'repeated recalculation cannot reduce the historical best streak'
  );

  -- =======================================================================
  -- 6. Historical obligations must survive POI removal/archival
  -- =======================================================================
  -- 6a. POI removal after multiple missed days
  perform pg_temp.create_test_user(v_history_remove_user, 'coins-history-remove@example.com');
  perform pg_temp.use_user(v_history_remove_user);
  perform public.elixer_sync_state('UTC');
  v_today := public.elixer_local_date(v_history_remove_user, now());

  insert into public.user_pois (
    user_id, poi_id, baseline, target, priority, status
  )
  values (
    v_history_remove_user, v_diet_poi, 'Beginner', 'Consistent', 'medium', 'active'
  );

  update public.user_poi_status_history
  set effective_date = v_today - 4
  where user_id = v_history_remove_user
    and poi_id = v_diet_poi;

  delete from public.user_pois
  where user_id = v_history_remove_user
    and poi_id = v_diet_poi;

  insert into public.user_daily_tasks (
    user_id, task_definition_id, task_date, title, is_mandatory, reward_coins
  )
  values (
    v_history_remove_user, v_mand_def, v_today - 4,
    'Seed completed mandatory task', true, null
  )
  returning id into v_history_task;

  insert into public.task_completions (
    user_id, user_daily_task_id, task_date, is_mandatory, reward_coins
  )
  values (
    v_history_remove_user, v_history_task, v_today - 4, true, null
  );

  update public.streak_records
  set
    tracking_started_on = v_today - 4,
    last_task_generation_date = v_today - 4,
    current_streak = 1,
    best_streak = 1,
    last_qualifying_date = v_today - 4,
    updated_at = now()
  where user_id = v_history_remove_user;

  perform public.elixer_ensure_tasks_up_to_today(v_history_remove_user);

  select id into v_history_task
  from public.user_daily_tasks
  where user_id = v_history_remove_user
    and task_date = v_today - 3
    and not is_mandatory;

  insert into public.task_completions (
    user_id, user_daily_task_id, task_date, is_mandatory, reward_coins
  )
  values (
    v_history_remove_user, v_history_task, v_today - 3, false, null
  );

  perform public.elixer_recalculate_streak(v_history_remove_user);

  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.user_daily_tasks
     where user_id = v_history_remove_user
       and task_date between v_today - 3 and v_today - 1
       and is_mandatory),
    '3',
    'historical mandatory tasks are generated for every missed day after POI removal'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.user_daily_tasks
     where user_id = v_history_remove_user
       and task_date = v_today),
    '0',
    'POI removal stops new obligations on the removal day'
  );
  perform pg_temp.assert_eq_text(
    (select status::text from public.daily_progress
     where user_id = v_history_remove_user and progress_date = v_today - 1),
    'broken',
    'missed historical mandatory task after POI removal breaks the streak'
  );
  perform pg_temp.assert_eq_text(
    (select mandatory_completed::text from public.daily_progress
     where user_id = v_history_remove_user and progress_date = v_today - 3),
    '0',
    'optional completion does not count as mandatory completion'
  );
  perform pg_temp.assert_eq_text(
    (select optional_completed::text from public.daily_progress
     where user_id = v_history_remove_user and progress_date = v_today - 3),
    '1',
    'optional completion is recorded separately from mandatory progress'
  );
  perform pg_temp.assert_eq_text(
    (select current_streak::text from public.streak_records where user_id = v_history_remove_user),
    '0',
    'multiple missed days after POI removal reset current streak to zero'
  );
  perform pg_temp.assert_eq_text(
    (select best_streak::text from public.streak_records where user_id = v_history_remove_user),
    '1',
    'POI removal does not reduce the historical best streak'
  );

  -- 6b. POI archival after missed days
  perform pg_temp.create_test_user(v_history_archive_user, 'coins-history-archive@example.com');
  perform pg_temp.use_user(v_history_archive_user);
  perform public.elixer_sync_state('UTC');
  v_today := public.elixer_local_date(v_history_archive_user, now());

  insert into public.user_pois (
    user_id, poi_id, baseline, target, priority, status
  )
  values (
    v_history_archive_user, v_diet_poi, 'Beginner', 'Consistent', 'medium', 'active'
  );

  update public.user_poi_status_history
  set effective_date = v_today - 3
  where user_id = v_history_archive_user
    and poi_id = v_diet_poi;

  update public.user_pois
  set status = 'archived'
  where user_id = v_history_archive_user
    and poi_id = v_diet_poi;

  insert into public.user_daily_tasks (
    user_id, task_definition_id, task_date, title, is_mandatory, reward_coins
  )
  values (
    v_history_archive_user, v_mand_def, v_today - 3,
    'Seed completed mandatory task', true, null
  )
  returning id into v_history_task;

  insert into public.task_completions (
    user_id, user_daily_task_id, task_date, is_mandatory, reward_coins
  )
  values (
    v_history_archive_user, v_history_task, v_today - 3, true, null
  );

  update public.streak_records
  set
    tracking_started_on = v_today - 3,
    last_task_generation_date = v_today - 3,
    current_streak = 1,
    best_streak = 1,
    last_qualifying_date = v_today - 3,
    updated_at = now()
  where user_id = v_history_archive_user;

  perform public.elixer_ensure_tasks_up_to_today(v_history_archive_user);
  perform public.elixer_recalculate_streak(v_history_archive_user);

  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.user_daily_tasks
     where user_id = v_history_archive_user
       and task_date between v_today - 2 and v_today - 1
       and is_mandatory),
    '2',
    'historical mandatory tasks are generated for missed days before POI archival'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.user_daily_tasks
     where user_id = v_history_archive_user
       and task_date = v_today),
    '0',
    'archived POI stops new obligations on the archival day'
  );
  perform pg_temp.assert_eq_text(
    (select status::text from public.daily_progress
     where user_id = v_history_archive_user and progress_date = v_today - 1),
    'broken',
    'missed historical mandatory task after POI archival breaks the streak'
  );
  perform pg_temp.assert_eq_text(
    (select current_streak::text from public.streak_records where user_id = v_history_archive_user),
    '0',
    'POI archival does not let the missed-day streak survive'
  );
  perform pg_temp.assert_eq_text(
    (select best_streak::text from public.streak_records where user_id = v_history_archive_user),
    '1',
    'POI archival preserves the historical best streak'
  );

  -- 6c. Protected break within missed days
  perform pg_temp.create_test_user(v_history_protected_user, 'coins-history-protected@example.com');
  perform pg_temp.use_user(v_history_protected_user);
  perform public.elixer_sync_state('UTC');
  v_today := public.elixer_local_date(v_history_protected_user, now());

  insert into public.user_pois (
    user_id, poi_id, baseline, target, priority, status
  )
  values (
    v_history_protected_user, v_diet_poi, 'Beginner', 'Consistent', 'medium', 'active'
  );

  update public.user_poi_status_history
  set effective_date = v_today - 3
  where user_id = v_history_protected_user
    and poi_id = v_diet_poi;

  insert into public.user_daily_tasks (
    user_id, task_definition_id, task_date, title, is_mandatory, reward_coins
  )
  values (
    v_history_protected_user, v_mand_def, v_today - 3,
    'Seed completed mandatory task', true, null
  )
  returning id into v_history_task;

  insert into public.task_completions (
    user_id, user_daily_task_id, task_date, is_mandatory, reward_coins
  )
  values (
    v_history_protected_user, v_history_task, v_today - 3, true, null
  );

  insert into public.coin_transactions (
    user_id, transaction_type, amount, balance_after,
    source_type, source_id, description
  )
  values (
    v_history_protected_user, 'protected_break_purchase', -300, 300,
    'test_seed', gen_random_uuid(), 'Seed historical protected break'
  )
  returning id into v_txn;

  insert into public.protected_breaks (
    user_id, break_date, week_start_date, status, price_coins,
    purchase_transaction_id, purchased_at
  )
  values (
    v_history_protected_user,
    v_today - 2,
    date_trunc('week', (v_today - 2)::timestamp)::date,
    'scheduled',
    300,
    v_txn,
    now()
  )
  returning id into v_break;

  update public.streak_records
  set
    tracking_started_on = v_today - 3,
    last_task_generation_date = v_today - 3,
    current_streak = 1,
    best_streak = 1,
    last_qualifying_date = v_today - 3,
    updated_at = now()
  where user_id = v_history_protected_user;

  perform public.elixer_ensure_tasks_up_to_today(v_history_protected_user);
  perform public.elixer_recalculate_streak(v_history_protected_user);

  perform pg_temp.assert_eq_text(
    (select status::text from public.daily_progress
     where user_id = v_history_protected_user and progress_date = v_today - 2),
    'protected',
    'protected break within missed historical days retains its protection'
  );
  perform pg_temp.assert_eq_text(
    (select protected_break_id::text from public.daily_progress
     where user_id = v_history_protected_user and progress_date = v_today - 2),
    v_break::text,
    'protected historical progress links to the valid protected break'
  );
  perform pg_temp.assert_eq_text(
    (select status::text from public.daily_progress
     where user_id = v_history_protected_user and progress_date = v_today - 1),
    'broken',
    'unprotected missed day still breaks the streak around a protected day'
  );
  perform pg_temp.assert_eq_text(
    (select current_streak::text from public.streak_records where user_id = v_history_protected_user),
    '0',
    'missed unprotected day breaks the streak even with a protected day in the gap'
  );
  perform pg_temp.assert_eq_text(
    (select best_streak::text from public.streak_records where user_id = v_history_protected_user),
    '2',
    'best streak captures the protected-day run before the missed day'
  );

  -- 6d. Optional-only historical days
  insert into public.poi_catalogue (
    id, name, description, category, is_active
  )
  values (
    v_optional_poi,
    'History Optional Test POI',
    'Optional-only task history test POI',
    'Test',
    true
  );

  insert into public.task_definitions (
    code, poi_id, title, description, is_mandatory, reward_coins, is_active
  )
  values (
    'test.optional.history_only',
    v_optional_poi,
    'Optional history task',
    'Optional-only task for history regression tests',
    false,
    null,
    true
  )
  returning id into v_optional_def;

  perform pg_temp.create_test_user(v_history_optional_user, 'coins-history-optional@example.com');
  perform pg_temp.use_user(v_history_optional_user);
  perform public.elixer_sync_state('UTC');
  v_today := public.elixer_local_date(v_history_optional_user, now());

  insert into public.user_pois (
    user_id, poi_id, baseline, target, priority, status
  )
  values (
    v_history_optional_user, v_optional_poi, 'Beginner', 'Consistent', 'medium', 'active'
  );

  update public.user_poi_status_history
  set effective_date = v_today - 2
  where user_id = v_history_optional_user
    and poi_id = v_optional_poi;

  update public.streak_records
  set
    tracking_started_on = v_today - 2,
    last_task_generation_date = v_today - 2,
    current_streak = 0,
    best_streak = 0,
    last_qualifying_date = null,
    updated_at = now()
  where user_id = v_history_optional_user;

  perform public.elixer_ensure_tasks_up_to_today(v_history_optional_user);
  perform public.elixer_recalculate_streak(v_history_optional_user);

  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.user_daily_tasks
     where user_id = v_history_optional_user
       and task_date = v_today - 1
       and is_mandatory),
    '0',
    'optional-only historical day generates no mandatory tasks'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.user_daily_tasks
     where user_id = v_history_optional_user
       and task_date = v_today - 1
       and not is_mandatory),
    '1',
    'optional-only historical day generates its optional task'
  );
  perform pg_temp.assert_eq_text(
    (select status::text from public.daily_progress
     where user_id = v_history_optional_user and progress_date = v_today - 1),
    'no_tasks',
    'optional-only historical day is recorded as no_tasks for streak purposes'
  );
  perform pg_temp.assert_eq_text(
    (select mandatory_total::text from public.daily_progress
     where user_id = v_history_optional_user and progress_date = v_today - 1),
    '0',
    'optional tasks do not increase mandatory_total'
  );
  perform pg_temp.assert_eq_text(
    (select optional_total::text from public.daily_progress
     where user_id = v_history_optional_user and progress_date = v_today - 1),
    '1',
    'optional tasks are tracked only in optional_total'
  );

  select id into v_history_task
  from public.user_daily_tasks
  where user_id = v_history_optional_user
    and task_date = v_today
    and not is_mandatory;

  v_res := public.elixer_complete_task(v_history_task);

  perform pg_temp.assert_eq_text(
    (select status::text from public.daily_progress
     where user_id = v_history_optional_user and progress_date = v_today),
    'no_tasks',
    'completed optional-only day still has no mandatory streak qualification'
  );
  perform pg_temp.assert_eq_text(
    (select current_streak::text from public.streak_records where user_id = v_history_optional_user),
    '0',
    'optional task completion never creates or extends a streak'
  );

  -- 6e. Changes to current POI selections after historical assignments
  perform pg_temp.create_test_user(v_history_change_user, 'coins-history-change@example.com');
  perform pg_temp.use_user(v_history_change_user);
  perform public.elixer_sync_state('UTC');
  v_today := public.elixer_local_date(v_history_change_user, now());

  insert into public.user_pois (
    user_id, poi_id, baseline, target, priority, status
  )
  values (
    v_history_change_user, v_diet_poi, 'Beginner', 'Consistent', 'medium', 'active'
  );

  update public.user_poi_status_history
  set effective_date = v_today - 2
  where user_id = v_history_change_user
    and poi_id = v_diet_poi;

  update public.streak_records
  set
    tracking_started_on = v_today - 2,
    last_task_generation_date = v_today - 2,
    current_streak = 0,
    best_streak = 0,
    last_qualifying_date = null,
    updated_at = now()
  where user_id = v_history_change_user;

  perform public.elixer_ensure_tasks_up_to_today(v_history_change_user);

  delete from public.user_pois
  where user_id = v_history_change_user
    and poi_id = v_diet_poi;

  insert into public.user_pois (
    user_id, poi_id, baseline, target, priority, status
  )
  values (
    v_history_change_user, v_sports_poi, 'Beginner', 'Consistent', 'medium', 'active'
  );

  perform public.elixer_ensure_tasks_up_to_today(v_history_change_user);
  perform public.elixer_recalculate_streak(v_history_change_user);

  perform pg_temp.assert_eq_text(
    (select count(*)::text
     from public.user_daily_tasks ut
     join public.task_definitions td on td.id = ut.task_definition_id
     where ut.user_id = v_history_change_user
       and ut.task_date = v_today - 1
       and td.poi_id = v_diet_poi),
    '2',
    'historical assignments retain the POI that was active on that date'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text
     from public.user_daily_tasks ut
     join public.task_definitions td on td.id = ut.task_definition_id
     where ut.user_id = v_history_change_user
       and ut.task_date = v_today - 1
       and td.poi_id = v_sports_poi),
    '0',
    'new current POI selection does not retroactively change historical tasks'
  );
  perform pg_temp.assert_eq_text(
    (select status::text from public.daily_progress
     where user_id = v_history_change_user and progress_date = v_today - 1),
    'broken',
    'historical missed mandatory task remains broken after current POI changes'
  );

  -- 6f. Repeated synchronization and idempotency
  perform pg_temp.create_test_user(v_history_repeat_user, 'coins-history-repeat@example.com');
  perform pg_temp.use_user(v_history_repeat_user);
  perform public.elixer_sync_state('UTC');
  v_today := public.elixer_local_date(v_history_repeat_user, now());

  insert into public.user_pois (
    user_id, poi_id, baseline, target, priority, status
  )
  values (
    v_history_repeat_user, v_diet_poi, 'Beginner', 'Consistent', 'medium', 'active'
  );

  update public.user_poi_status_history
  set effective_date = v_today - 2
  where user_id = v_history_repeat_user
    and poi_id = v_diet_poi;

  update public.streak_records
  set
    tracking_started_on = v_today - 2,
    last_task_generation_date = v_today - 2,
    current_streak = 0,
    best_streak = 0,
    last_qualifying_date = null,
    updated_at = now()
  where user_id = v_history_repeat_user;

  perform public.elixer_ensure_tasks_up_to_today(v_history_repeat_user);
  perform public.elixer_recalculate_streak(v_history_repeat_user);

  select count(*) into v_history_task_count
  from public.user_daily_tasks
  where user_id = v_history_repeat_user;

  select count(*) into v_history_progress_count
  from public.daily_progress
  where user_id = v_history_repeat_user;

  select count(*) into v_history_event_count
  from public.user_poi_status_history
  where user_id = v_history_repeat_user;

  perform public.elixer_ensure_tasks_up_to_today(v_history_repeat_user);
  perform public.elixer_recalculate_streak(v_history_repeat_user);
  perform public.elixer_sync_state('UTC');

  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.user_daily_tasks
     where user_id = v_history_repeat_user),
    v_history_task_count::text,
    'repeated synchronization does not duplicate daily task assignments'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.daily_progress
     where user_id = v_history_repeat_user),
    v_history_progress_count::text,
    'repeated synchronization does not duplicate daily progress rows'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.user_poi_status_history
     where user_id = v_history_repeat_user),
    v_history_event_count::text,
    'repeated synchronization does not duplicate POI history events'
  );

  -- 6g. Same-day POI removal preserves assigned mandatory obligations
  perform pg_temp.create_test_user(
    v_same_day_user,
    'coins-same-day@example.com'
  );
  perform pg_temp.use_user(v_same_day_user);

  insert into public.user_pois (
    user_id, poi_id, baseline, target, priority, status
  )
  values (
    v_same_day_user, v_diet_poi, 'Beginner', 'Consistent', 'medium', 'active'
  );

  perform public.elixer_sync_state('UTC');
  v_today := public.elixer_local_date(v_same_day_user, now());

  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.user_daily_tasks
     where user_id = v_same_day_user and task_date = v_today),
    '2',
    'same-day active POI creates today tasks'
  );

  delete from public.user_pois
  where user_id = v_same_day_user
    and poi_id = v_diet_poi;

  perform public.elixer_sync_state('UTC');
  perform public.elixer_sync_state('UTC');

  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.user_daily_tasks
     where user_id = v_same_day_user
       and task_date = v_today
       and is_mandatory),
    '1',
    'same-day POI removal preserves already-assigned mandatory task'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.user_daily_tasks
     where user_id = v_same_day_user
       and task_date = v_today
       and not is_mandatory),
    '0',
    'same-day POI removal removes uncompleted optional task'
  );
  perform pg_temp.assert_eq_text(
    (select status::text || ':' || mandatory_total::text || ':' ||
            mandatory_completed::text || ':' || optional_total::text
     from public.daily_progress
     where user_id = v_same_day_user and progress_date = v_today),
    'pending:1:0:0',
    'same-day POI removal leaves today pending with mandatory obligation intact'
  );

  -- 6h. Same-day POI archival preserves assigned mandatory obligations
  perform pg_temp.create_test_user(
    v_same_day_archive_user,
    'coins-same-day-archive@example.com'
  );
  perform pg_temp.use_user(v_same_day_archive_user);

  insert into public.user_pois (
    user_id, poi_id, baseline, target, priority, status
  )
  values (
    v_same_day_archive_user, v_sports_poi, 'Beginner', 'Consistent', 'medium', 'active'
  );

  perform public.elixer_sync_state('UTC');
  v_today := public.elixer_local_date(v_same_day_archive_user, now());

  update public.user_pois
  set status = 'archived'
  where user_id = v_same_day_archive_user
    and poi_id = v_sports_poi;

  perform public.elixer_sync_state('UTC');
  perform public.elixer_sync_state('UTC');

  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.user_daily_tasks
     where user_id = v_same_day_archive_user
       and task_date = v_today
       and is_mandatory),
    '1',
    'same-day POI archival preserves already-assigned mandatory task'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.user_daily_tasks
     where user_id = v_same_day_archive_user
       and task_date = v_today
       and not is_mandatory),
    '0',
    'same-day POI archival removes uncompleted optional task'
  );
  perform pg_temp.assert_eq_text(
    (select status::text || ':' || mandatory_total::text || ':' ||
            mandatory_completed::text
     from public.daily_progress
     where user_id = v_same_day_archive_user and progress_date = v_today),
    'pending:1:0',
    'same-day POI archival leaves today pending with mandatory obligation intact'
  );

  -- 6i. Same-day POI pause preserves assigned mandatory obligations
  perform pg_temp.create_test_user(
    v_same_day_pause_user,
    'coins-same-day-pause@example.com'
  );
  perform pg_temp.use_user(v_same_day_pause_user);

  insert into public.user_pois (
    user_id, poi_id, baseline, target, priority, status
  )
  values (
    v_same_day_pause_user, v_self_learning_poi, 'Beginner', 'Consistent', 'medium', 'active'
  );

  perform public.elixer_sync_state('UTC');
  v_today := public.elixer_local_date(v_same_day_pause_user, now());

  update public.user_pois
  set status = 'paused'
  where user_id = v_same_day_pause_user
    and poi_id = v_self_learning_poi;

  perform public.elixer_sync_state('UTC');
  perform public.elixer_sync_state('UTC');

  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.user_daily_tasks
     where user_id = v_same_day_pause_user
       and task_date = v_today
       and is_mandatory),
    '1',
    'same-day POI pause preserves already-assigned mandatory task'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.user_daily_tasks
     where user_id = v_same_day_pause_user
       and task_date = v_today
       and not is_mandatory),
    '0',
    'same-day POI pause removes uncompleted optional task'
  );
  perform pg_temp.assert_eq_text(
    (select status::text || ':' || mandatory_total::text || ':' ||
            mandatory_completed::text
     from public.daily_progress
     where user_id = v_same_day_pause_user and progress_date = v_today),
    'pending:1:0',
    'same-day POI pause leaves today pending with mandatory obligation intact'
  );

  -- 6j. Completed mandatory task survives optional task removal
  perform pg_temp.create_test_user(
    v_optional_remove_user,
    'coins-optional-remove@example.com'
  );
  perform pg_temp.use_user(v_optional_remove_user);

  insert into public.user_pois (
    user_id, poi_id, baseline, target, priority, status
  )
  values (
    v_optional_remove_user, v_diet_poi, 'Beginner', 'Consistent', 'medium', 'active'
  );

  perform public.elixer_sync_state('UTC');
  v_today := public.elixer_local_date(v_optional_remove_user, now());

  select id into v_today_task
  from public.user_daily_tasks
  where user_id = v_optional_remove_user
    and task_date = v_today
    and is_mandatory;

  perform public.elixer_complete_task(v_today_task);

  delete from public.user_pois
  where user_id = v_optional_remove_user
    and poi_id = v_diet_poi;

  perform public.elixer_sync_state('UTC');
  perform public.elixer_sync_state('UTC');

  perform pg_temp.assert_eq_text(
    (select count(*)::text
     from public.user_daily_tasks ut
     join public.task_completions tc on tc.user_daily_task_id = ut.id
     where ut.user_id = v_optional_remove_user
       and ut.task_date = v_today
       and ut.is_mandatory),
    '1',
    'completed mandatory task record survives same-day POI removal'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.user_daily_tasks
     where user_id = v_optional_remove_user
       and task_date = v_today
       and not is_mandatory),
    '0',
    'optional task is removed after same-day POI removal'
  );
  perform pg_temp.assert_eq_text(
    (select status::text || ':' || mandatory_total::text || ':' ||
            mandatory_completed::text
     from public.daily_progress
     where user_id = v_optional_remove_user and progress_date = v_today),
    'completed:1:1',
    'completed mandatory obligation keeps today successful after POI removal'
  );
  perform pg_temp.assert_eq_text(
    (select current_streak::text from public.streak_records
     where user_id = v_optional_remove_user),
    '1',
    'completed mandatory obligation still qualifies for today streak'
  );

  -- 6k. POI added after today's task generation creates tasks without duplicates
  perform pg_temp.create_test_user(
    v_late_add_user,
    'coins-late-add@example.com'
  );
  perform pg_temp.use_user(v_late_add_user);
  perform public.elixer_sync_state('UTC');
  v_today := public.elixer_local_date(v_late_add_user, now());

  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.user_daily_tasks
     where user_id = v_late_add_user and task_date = v_today),
    '0',
    'no POI means no tasks before late addition'
  );

  insert into public.user_pois (
    user_id, poi_id, baseline, target, priority, status
  )
  values (
    v_late_add_user, v_sports_poi, 'Beginner', 'Consistent', 'medium', 'active'
  );

  perform public.elixer_sync_state('UTC');
  perform public.elixer_sync_state('UTC');

  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.user_daily_tasks
     where user_id = v_late_add_user and task_date = v_today),
    '2',
    'POI added after task generation creates today mandatory and optional tasks'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.user_daily_tasks
     where user_id = v_late_add_user and task_date = v_today and is_mandatory),
    '1',
    'late-added POI creates one mandatory task'
  );
  perform pg_temp.assert_eq_text(
    (select status::text || ':' || mandatory_total::text || ':' ||
            mandatory_completed::text || ':' || optional_total::text
     from public.daily_progress
     where user_id = v_late_add_user and progress_date = v_today),
    'pending:1:0:1',
    'late-added POI makes today pending with mandatory obligation'
  );

  -- 6l. Legacy selections, backfill policy, and incomplete-history distinction
  perform pg_temp.create_test_user(
    v_legacy_user,
    'coins-legacy@example.com'
  );
  perform pg_temp.use_user(v_legacy_user);

  alter table public.user_pois disable trigger elixer_record_user_poi_history;

  insert into public.user_pois (
    user_id, poi_id, baseline, target, priority, status, created_at, updated_at
  )
  values (
    v_legacy_user,
    v_diet_poi,
    'Beginner',
    'Consistent',
    'medium',
    'active',
    now() - interval '30 days',
    now() - interval '30 days'
  );

  alter table public.user_pois enable trigger elixer_record_user_poi_history;

  perform pg_temp.assert_raises(
    'select public.elixer_sync_state(''UTC'')',
    'POI status history is missing',
    'legacy selection without history fails loudly before backfill'
  );

  perform public.elixer_backfill_poi_history();
  perform public.elixer_backfill_poi_history();

  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.user_poi_status_history
     where user_id = v_legacy_user),
    '1',
    'backfill creates one history row for a legacy selection without duplicates'
  );
  perform pg_temp.assert_eq_text(
    (select source::text || ':' || effective_date::text
     from public.user_poi_status_history
     where user_id = v_legacy_user),
    'backfill:' || public.elixer_local_date(v_legacy_user, now())::text,
    'backfill is marked and effective on migration local date, not old timestamps'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.user_poi_status_history
     where user_id = v_legacy_user
       and effective_date < public.elixer_local_date(v_legacy_user, now())),
    '0',
    'backfill does not fabricate historical status transitions'
  );

  perform public.elixer_sync_state('UTC');
  perform public.elixer_sync_state('UTC');
  v_today := public.elixer_local_date(v_legacy_user, now());

  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.user_daily_tasks
     where user_id = v_legacy_user and task_date = v_today),
    '2',
    'legacy backfilled POI generates today obligations without duplicates'
  );
  perform pg_temp.assert_eq_text(
    (select tracking_started_on::text from public.streak_records
     where user_id = v_legacy_user),
    v_today::text,
    'legacy tracking starts at the backfill effective date'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.daily_progress
     where user_id = v_legacy_user and progress_date < v_today),
    '0',
    'historical recalculation does not treat pre-history dates as no-POI days'
  );

  perform pg_temp.create_test_user(
    v_genuine_empty_user,
    'coins-genuine-empty@example.com'
  );
  perform pg_temp.use_user(v_genuine_empty_user);
  perform public.elixer_sync_state('UTC');
  v_today := public.elixer_local_date(v_genuine_empty_user, now());

  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.user_poi_status_history
     where user_id = v_genuine_empty_user),
    '0',
    'genuine no-POI user has no history rows'
  );
  perform pg_temp.assert_eq_text(
    (select status::text from public.daily_progress
     where user_id = v_genuine_empty_user and progress_date = v_today),
    'no_tasks',
    'genuine no-POI day is no_tasks without failing history validation'
  );

  -- =======================================================================
  -- 7. POI active-catalogue guard and maintenance entrypoint
  -- =======================================================================
  insert into public.poi_catalogue (
    id, name, description, category, is_active
  )
  values (
    v_inactive_poi,
    'Inactive Guard Test POI',
    'Inactive catalogue test POI',
    'Test',
    false
  );

  perform pg_temp.create_test_user(v_guard_user, 'coins-poi-guard@example.com');
  perform pg_temp.use_user(v_guard_user);

  insert into public.user_pois (
    user_id, poi_id, baseline, target, priority, status
  )
  values (
    v_guard_user, v_diet_poi, 'Beginner', 'Consistent', 'medium', 'active'
  );

  perform pg_temp.assert_raises(
    format(
      'update public.user_pois set poi_id = %L where user_id = %L and poi_id = %L',
      v_inactive_poi,
      v_guard_user,
      v_diet_poi
    ),
    'inactive POI catalogue entry',
    'updating a selection to an inactive catalogue POI is rejected'
  );
  perform pg_temp.assert_raises(
    format(
      'insert into public.user_pois (user_id, poi_id) values (%L, %L)',
      v_guard_user,
      v_inactive_poi
    ),
    'inactive POI catalogue entry',
    'inserting an inactive catalogue POI is rejected'
  );

  insert into public.user_pois (
    user_id, poi_id, baseline, target, priority, status
  )
  values (
    v_guard_user, v_optional_poi, 'Beginner', 'Consistent', 'medium', 'active'
  );

  update public.poi_catalogue
  set is_active = false
  where id = v_optional_poi;

  update public.user_pois
  set status = 'paused'
  where user_id = v_guard_user
    and poi_id = v_optional_poi;

  perform pg_temp.assert_eq_text(
    (select status::text from public.user_pois
     where user_id = v_guard_user and poi_id = v_optional_poi),
    'paused',
    'existing selection whose catalogue entry became inactive can still be updated'
  );

  perform public.elixer_run_maintenance();

  perform pg_temp.assert_eq_text(
    (select status::text
     from public.elixer_maintenance_runs
     order by started_at desc, created_at desc
     limit 1),
    'succeeded',
    'maintenance entrypoint records a successful run'
  );

  -- 7b. Maintenance failure is recorded, retry is safe, and records do not duplicate
  select
    count(*) filter (where status = 'failed'),
    count(*) filter (where status = 'succeeded')
  into v_failed_before, v_succeeded_before
  from public.elixer_maintenance_runs;

  perform pg_temp.create_test_user(
    v_maintenance_fail_user,
    'coins-maintenance-fail@example.com'
  );
  perform pg_temp.use_user(v_maintenance_fail_user);

  alter table public.user_pois disable trigger elixer_record_user_poi_history;

  insert into public.user_pois (
    user_id, poi_id, baseline, target, priority, status
  )
  values (
    v_maintenance_fail_user, v_diet_poi, 'Beginner', 'Consistent', 'medium', 'active'
  );

  alter table public.user_pois enable trigger elixer_record_user_poi_history;

  perform public.elixer_run_maintenance();

  select
    count(*) filter (where status = 'failed'),
    count(*) filter (where status = 'succeeded')
  into v_count, v_succeeded_after_failure
  from public.elixer_maintenance_runs;

  perform pg_temp.assert_eq_text(
    (v_count - v_failed_before)::text,
    '1',
    'maintenance failure records exactly one failed run'
  );
  perform pg_temp.assert_eq_text(
    v_succeeded_after_failure::text,
    v_succeeded_before::text,
    'maintenance failure does not add a misleading successful run'
  );

  select id into v_failed_run_id
  from public.elixer_maintenance_runs
  where status = 'failed'
  order by started_at desc, created_at desc
  limit 1;

  perform pg_temp.assert_true(
    (select finished_at is not null
            and error_message ilike '%POI status history is missing%'
     from public.elixer_maintenance_runs
     where id = v_failed_run_id),
    'maintenance failure run records finished_at and error message'
  );

  select count(*) into v_tx_before from public.coin_transactions;
  select count(*) into v_notif_before from public.notifications;
  select count(*) into v_break_before
  from public.protected_breaks
  where status in ('scheduled', 'used');

  perform public.elixer_backfill_poi_history();
  perform public.elixer_run_maintenance();
  perform public.elixer_run_maintenance();

  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.elixer_maintenance_runs
     where status = 'failed'),
    (v_failed_before + 1)::text,
    'retry preserves the original failed maintenance record'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.elixer_maintenance_runs
     where status = 'succeeded'),
    (v_succeeded_before + 2)::text,
    'retry and repeated maintenance record successful runs'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.coin_transactions),
    v_tx_before::text,
    'repeated maintenance does not duplicate coin reward or expiry transactions'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.notifications),
    v_notif_before::text,
    'repeated maintenance does not duplicate expiry notifications'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.protected_breaks
     where status in ('scheduled', 'used')),
    v_break_before::text,
    'repeated maintenance does not duplicate protected-break activation'
  );

  raise notice 'All Elixer coins/streaks SQL verification checks passed.';
end;
$coins_tests$;

-- ===========================================================================
-- 8. Historical cutover: existing streak preservation and timezone boundary
-- ===========================================================================
do $historical_cutover_tests$
declare
  v_current_user uuid := 'a1010101-0101-4101-8101-010101010101';
  v_none_user uuid := 'a2020202-0202-4202-8202-020202020202';
  v_stale_user uuid := 'a3030303-0303-4303-8303-030303030303';
  v_broken_user uuid := 'a4040404-0404-4404-8404-040404040404';
  v_best_user uuid := 'a5050505-0505-4505-8505-050505050505';
  v_tz_utc_user uuid := 'b1010101-0101-4101-8101-010101010101';
  v_tz_ahead_user uuid := 'b2020202-0202-4202-8202-020202020202';
  v_tz_behind_user uuid := 'b3030303-0303-4303-8303-030303030303';
  v_tz_dst_user uuid := 'b4040404-0404-4404-8404-040404040404';
  v_no_profile_user uuid := 'b5050505-0505-4505-8505-050505050505';
  v_invalid_tz_user uuid := 'b6060606-0606-4606-8606-060606060606';
  v_dst_recalc_user uuid := 'b7070707-0707-4707-8707-070707070707';
  v_sports_poi uuid := '1abdbde8-fb6d-5815-bce5-c47c39b73a13';
  v_today_utc date;
  v_today_ahead date;
  v_today_behind date;
  v_today_dst date;
  v_inserted integer;
  v_inserted_retry integer;
  v_expected_count integer;
  v_count integer;
begin
  perform pg_temp.create_test_user(
    v_current_user, 'cutover-current@example.com', 'UTC'
  );
  perform pg_temp.create_test_user(
    v_none_user, 'cutover-none@example.com', 'UTC'
  );
  perform pg_temp.create_test_user(
    v_stale_user, 'cutover-stale@example.com', 'UTC'
  );
  perform pg_temp.create_test_user(
    v_broken_user, 'cutover-broken@example.com', 'UTC'
  );
  perform pg_temp.create_test_user(
    v_best_user, 'cutover-best@example.com', 'UTC'
  );
  perform pg_temp.create_test_user(
    v_tz_utc_user, 'cutover-tz-utc@example.com', 'UTC'
  );
  perform pg_temp.create_test_user(
    v_tz_ahead_user,
    'cutover-tz-ahead@example.com',
    'Pacific/Kiritimati'
  );
  perform pg_temp.create_test_user(
    v_tz_behind_user,
    'cutover-tz-behind@example.com',
    'Pacific/Pago_Pago'
  );
  perform pg_temp.create_test_user(
    v_tz_dst_user,
    'cutover-tz-dst@example.com',
    'America/New_York'
  );
  perform pg_temp.create_test_user(
    v_invalid_tz_user, 'cutover-tz-invalid@example.com', 'UTC'
  );
  perform pg_temp.create_test_user(
    v_dst_recalc_user, 'cutover-dst-recalc@example.com', 'America/New_York'
  );

  v_today_utc := public.elixer_local_date(v_current_user, now());
  v_today_ahead := public.elixer_local_date(v_tz_ahead_user, now());
  v_today_behind := public.elixer_local_date(v_tz_behind_user, now());
  v_today_dst := public.elixer_local_date(v_dst_recalc_user, now());

  -- Pre-cutover streak records and progress for the preservation cases.
  insert into public.streak_records (
    user_id, current_streak, best_streak, last_qualifying_date,
    tracking_started_on, last_task_generation_date
  )
  values
    (
      v_current_user, 4, 6, v_today_utc - 1,
      v_today_utc - 6, v_today_utc - 1
    ),
    (
      v_none_user, 0, 0, null,
      v_today_utc - 2, v_today_utc - 2
    ),
    (
      v_stale_user, 3, 5, v_today_utc - 6,
      v_today_utc - 10, v_today_utc - 1
    ),
    (
      v_broken_user, 4, 7, v_today_utc - 2,
      v_today_utc - 8, v_today_utc - 1
    ),
    (
      v_best_user, 2, 9, v_today_utc - 1,
      v_today_utc - 5, v_today_utc - 1
    );

  insert into public.daily_progress (
    user_id, progress_date, status, mandatory_total, mandatory_completed,
    optional_total, optional_completed, streak_after
  )
  values
    (v_current_user, v_today_utc - 6, 'broken', 1, 0, 0, 0, 0),
    (v_current_user, v_today_utc - 4, 'completed', 1, 1, 0, 0, 1),
    (v_current_user, v_today_utc - 3, 'completed', 1, 1, 0, 0, 2),
    (v_current_user, v_today_utc - 2, 'completed', 1, 1, 0, 0, 3),
    (v_current_user, v_today_utc - 1, 'completed', 1, 1, 0, 0, 4),
    (v_stale_user, v_today_utc - 8, 'completed', 1, 1, 0, 0, 1),
    (v_stale_user, v_today_utc - 7, 'completed', 1, 1, 0, 0, 2),
    (v_stale_user, v_today_utc - 6, 'completed', 1, 1, 0, 0, 3),
    (v_stale_user, v_today_utc - 5, 'no_tasks', 0, 0, 0, 0, 3),
    (v_stale_user, v_today_utc - 4, 'no_tasks', 0, 0, 0, 0, 3),
    (v_stale_user, v_today_utc - 3, 'no_tasks', 0, 0, 0, 0, 3),
    (v_stale_user, v_today_utc - 2, 'no_tasks', 0, 0, 0, 0, 3),
    (v_stale_user, v_today_utc - 1, 'no_tasks', 0, 0, 0, 0, 3),
    (v_broken_user, v_today_utc - 4, 'completed', 1, 1, 0, 0, 3),
    (v_broken_user, v_today_utc - 3, 'completed', 1, 1, 0, 0, 4),
    (v_broken_user, v_today_utc - 1, 'broken', 1, 0, 0, 0, 0),
    (v_best_user, v_today_utc - 2, 'completed', 1, 1, 0, 0, 1),
    (v_best_user, v_today_utc - 1, 'completed', 1, 1, 0, 0, 2);

  -- Legacy POI selections inserted with the history trigger disabled.
  alter table public.user_pois disable trigger elixer_record_user_poi_history;

  insert into public.user_pois (
    user_id, poi_id, baseline, target, priority, status, created_at, updated_at
  )
  values
    (
      v_current_user, v_sports_poi, 'Beginner', 'Consistent', 'medium',
      'active', now() - interval '40 days', now() - interval '40 days'
    ),
    (
      v_none_user, v_sports_poi, 'Beginner', 'Consistent', 'medium',
      'active', now() - interval '40 days', now() - interval '40 days'
    ),
    (
      v_stale_user, v_sports_poi, 'Beginner', 'Consistent', 'medium',
      'active', now() - interval '40 days', now() - interval '40 days'
    ),
    (
      v_broken_user, v_sports_poi, 'Beginner', 'Consistent', 'medium',
      'active', now() - interval '40 days', now() - interval '40 days'
    ),
    (
      v_best_user, v_sports_poi, 'Beginner', 'Consistent', 'medium',
      'active', now() - interval '40 days', now() - interval '40 days'
    ),
    (
      v_tz_utc_user, v_sports_poi, 'Beginner', 'Consistent', 'medium',
      'active', now() - interval '40 days', now() - interval '40 days'
    ),
    (
      v_tz_ahead_user, v_sports_poi, 'Beginner', 'Consistent', 'medium',
      'active', now() - interval '40 days', now() - interval '40 days'
    ),
    (
      v_tz_behind_user, v_sports_poi, 'Beginner', 'Consistent', 'medium',
      'active', now() - interval '40 days', now() - interval '40 days'
    ),
    (
      v_tz_dst_user, v_sports_poi, 'Beginner', 'Consistent', 'medium',
      'active', now() - interval '40 days', now() - interval '40 days'
    );

  alter table public.user_pois enable trigger elixer_record_user_poi_history;

  v_inserted := public.elixer_backfill_poi_history();

  perform pg_temp.assert_eq_text(
    v_inserted::text,
    '9',
    'backfill inserts one history row for every legacy selection in these cases'
  );

  perform pg_temp.assert_eq_text(
    (select source::text || ':' || effective_date::text
     from public.user_poi_status_history
     where user_id = v_current_user and poi_id = v_sports_poi),
    'backfill:' || v_today_utc::text,
    'current-streak legacy selection gets a backfill boundary on its local date'
  );
  perform pg_temp.assert_eq_text(
    (select trusted_history_started_on::text
     from public.streak_records where user_id = v_current_user),
    v_today_utc::text,
    'existing streak record freezes trusted history at the cutover date'
  );
  perform pg_temp.assert_eq_text(
    (select carried_current_streak::text
     from public.streak_records where user_id = v_current_user),
    '4',
    'existing current streak is carried across the cutover boundary'
  );
  perform pg_temp.assert_eq_text(
    (select carried_last_qualifying_date::text
     from public.streak_records where user_id = v_current_user),
    (v_today_utc - 1)::text,
    'last qualifying day immediately before cutover is carried with the streak'
  );
  perform pg_temp.assert_eq_text(
    (select carried_current_streak::text
     from public.streak_records where user_id = v_none_user),
    '0',
    'user with no existing streak keeps a zero carried baseline'
  );
  perform pg_temp.assert_eq_text(
    (select carried_current_streak::text
     from public.streak_records where user_id = v_stale_user),
    '3',
    'streak whose last completed day is several days before cutover is preserved when no broken data exists'
  );
  perform pg_temp.assert_eq_text(
    (select carried_last_qualifying_date::text
     from public.streak_records where user_id = v_stale_user),
    (v_today_utc - 6)::text,
    'stale carried streak keeps its last completed date'
  );
  perform pg_temp.assert_eq_text(
    (select carried_current_streak::text
     from public.streak_records where user_id = v_broken_user),
    '0',
    'existing broken progress disproves and does not preserve an inconsistent stored streak'
  );
  perform pg_temp.assert_eq_text(
    (select carried_last_qualifying_date::text
     from public.streak_records where user_id = v_broken_user),
    null,
    'disproved carried streak clears its last qualifying date'
  );
  perform pg_temp.assert_eq_text(
    (select carried_current_streak::text
     from public.streak_records where user_id = v_best_user),
    '2',
    'existing best streak greater than current preserves both values before sync'
  );

  v_inserted_retry := public.elixer_backfill_poi_history();

  perform pg_temp.assert_eq_text(
    v_inserted_retry::text,
    '0',
    'repeated backfill inserts no duplicate history rows'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.user_poi_status_history
     where user_id = v_current_user),
    '1',
    'repeated backfill keeps exactly one history row per legacy selection'
  );
  perform pg_temp.assert_eq_text(
    (select source::text || ':' || effective_date::text
     from public.user_poi_status_history
     where user_id = v_current_user and poi_id = v_sports_poi),
    'backfill:' || v_today_utc::text,
    'repeated backfill keeps the original effective date unchanged'
  );

  -- Sync/recalculate each legacy streak case and verify preservation.
  perform pg_temp.use_user(v_current_user);
  perform public.elixer_sync_state('UTC');
  perform public.elixer_sync_state('UTC');

  perform pg_temp.assert_eq_text(
    (select current_streak::text from public.streak_records
     where user_id = v_current_user),
    '4',
    'existing current streak survives backfill and repeated synchronization'
  );
  perform pg_temp.assert_eq_text(
    (select best_streak::text from public.streak_records
     where user_id = v_current_user),
    '6',
    'existing best streak survives backfill and repeated synchronization'
  );
  perform pg_temp.assert_eq_text(
    (select last_qualifying_date::text from public.streak_records
     where user_id = v_current_user),
    (v_today_utc - 1)::text,
    'pending cutover day leaves last qualifying date immediately before cutover'
  );
  perform pg_temp.assert_eq_text(
    (select status::text || ':' || mandatory_total::text || ':' ||
            mandatory_completed::text
     from public.daily_progress
     where user_id = v_current_user and progress_date = v_today_utc),
    'pending:1:0',
    'new obligations begin at the trustworthy history boundary'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.daily_progress
     where user_id = v_current_user and progress_date < v_today_utc),
    '5',
    'pre-history progress rows are preserved unchanged'
  );
  perform pg_temp.assert_eq_text(
    (select streak_after::text from public.daily_progress
     where user_id = v_current_user and progress_date = v_today_utc - 1),
    '4',
    'pre-history progress value is not rewritten by recalculation'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.user_daily_tasks
     where user_id = v_current_user and task_date = v_today_utc),
    '2',
    'repeated sync creates today tasks once without duplicates'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.user_poi_status_history
     where user_id = v_current_user),
    '1',
    'repeated sync creates no duplicate POI history events'
  );

  perform pg_temp.use_user(v_none_user);
  perform public.elixer_sync_state('UTC');
  perform pg_temp.assert_eq_text(
    (select current_streak::text from public.streak_records
     where user_id = v_none_user),
    '0',
    'user with no existing streak remains at zero after cutover sync'
  );
  perform pg_temp.assert_eq_text(
    (select best_streak::text from public.streak_records
     where user_id = v_none_user),
    '0',
    'user with no existing streak keeps zero best streak'
  );
  perform pg_temp.assert_eq_text(
    (select status::text from public.daily_progress
     where user_id = v_none_user and progress_date = v_today_utc),
    'pending',
    'user with no existing streak gets only trustworthy obligations from cutover'
  );

  perform pg_temp.use_user(v_stale_user);
  perform public.elixer_sync_state('UTC');
  perform pg_temp.assert_eq_text(
    (select current_streak::text from public.streak_records
     where user_id = v_stale_user),
    '3',
    'streak with last completed day several days before cutover is preserved'
  );
  perform pg_temp.assert_eq_text(
    (select best_streak::text from public.streak_records
     where user_id = v_stale_user),
    '5',
    'best streak is preserved for a stale last-completed cutover case'
  );
  perform pg_temp.assert_eq_text(
    (select last_qualifying_date::text from public.streak_records
     where user_id = v_stale_user),
    (v_today_utc - 6)::text,
    'stale case does not fabricate a more recent qualifying date'
  );
  perform pg_temp.assert_eq_text(
    (select status::text from public.daily_progress
     where user_id = v_stale_user and progress_date = v_today_utc),
    'pending',
    'stale case evaluates only the new cutover-day obligations'
  );

  perform pg_temp.use_user(v_broken_user);
  perform public.elixer_sync_state('UTC');
  perform pg_temp.assert_eq_text(
    (select current_streak::text from public.streak_records
     where user_id = v_broken_user),
    '0',
    'previously broken streak remains zero and is not artificially revived'
  );
  perform pg_temp.assert_eq_text(
    (select best_streak::text from public.streak_records
     where user_id = v_broken_user),
    '7',
    'previously broken streak preserves its historical best streak'
  );
  perform pg_temp.assert_eq_text(
    (select last_qualifying_date::text from public.streak_records
     where user_id = v_broken_user),
    null,
    'previously broken streak has no carried qualifying date'
  );
  perform pg_temp.assert_eq_text(
    (select status::text from public.daily_progress
     where user_id = v_broken_user and progress_date = v_today_utc - 1),
    'broken',
    'pre-cutover broken progress remains recorded as broken'
  );

  perform pg_temp.use_user(v_best_user);
  perform public.elixer_sync_state('UTC');
  perform pg_temp.assert_eq_text(
    (select current_streak::text from public.streak_records
     where user_id = v_best_user),
    '2',
    'current streak is preserved when an existing best streak is greater'
  );
  perform pg_temp.assert_eq_text(
    (select best_streak::text from public.streak_records
     where user_id = v_best_user),
    '9',
    'best streak greater than current is preserved without inflation'
  );
  perform pg_temp.assert_eq_text(
    (select best_streak::text from public.streak_records
     where user_id = v_current_user),
    '6',
    'recalculation does not inflate best streak above stored value'
  );

  -- Timezone-specific backfill boundaries (UTC, ahead, behind, DST zone).
  perform pg_temp.assert_eq_text(
    (select effective_date::text from public.user_poi_status_history
     where user_id = v_tz_utc_user and source = 'backfill'),
    v_today_utc::text,
    'UTC user backfill boundary matches UTC local date'
  );
  perform pg_temp.assert_eq_text(
    (select effective_date::text from public.user_poi_status_history
     where user_id = v_tz_ahead_user and source = 'backfill'),
    v_today_ahead::text,
    'timezone ahead of UTC uses its own local date for backfill'
  );
  perform pg_temp.assert_eq_text(
    (select effective_date::text from public.user_poi_status_history
     where user_id = v_tz_behind_user and source = 'backfill'),
    v_today_behind::text,
    'timezone behind UTC uses its own local date for backfill'
  );
  perform pg_temp.assert_eq_text(
    (select effective_date::text from public.user_poi_status_history
     where user_id = v_tz_dst_user and source = 'backfill'),
    v_today_dst::text,
    'DST-observing timezone uses its own local date for backfill'
  );
  perform pg_temp.assert_true(
    v_today_ahead <> v_today_behind,
    'ahead-of-UTC and behind-UTC local dates differ by design'
  );

  perform pg_temp.assert_eq_text(
    public.elixer_local_date(
      v_tz_utc_user,
      timestamptz '2026-03-08 23:30:00+00'
    )::text,
    '2026-03-08',
    'UTC local date stays on UTC calendar date near midnight'
  );
  perform pg_temp.assert_eq_text(
    public.elixer_local_date(
      v_tz_ahead_user,
      timestamptz '2026-03-08 23:30:00+00'
    )::text,
    '2026-03-09',
    'UTC+14 local date rolls over before UTC does'
  );
  perform pg_temp.assert_eq_text(
    public.elixer_local_date(
      v_tz_behind_user,
      timestamptz '2026-03-09 02:30:00+00'
    )::text,
    '2026-03-08',
    'UTC-11 local date remains on the previous calendar date after UTC midnight'
  );
  perform pg_temp.assert_eq_text(
    public.elixer_local_date(
      v_tz_dst_user,
      timestamptz '2026-03-09 02:30:00+00'
    )::text,
    '2026-03-08',
    'DST zone applies its local offset after UTC midnight'
  );
  perform pg_temp.assert_eq_text(
    public.elixer_local_date(
      v_tz_dst_user,
      timestamptz '2026-03-08 04:30:00+00'
    )::text,
    '2026-03-07',
    'spring-forward sequence starts on local March 7'
  );
  perform pg_temp.assert_eq_text(
    public.elixer_local_date(
      v_tz_dst_user,
      timestamptz '2026-03-08 07:30:00+00'
    )::text,
    '2026-03-08',
    'spring-forward transition day remains local March 8 without skipping a date'
  );
  perform pg_temp.assert_eq_text(
    public.elixer_local_date(
      v_tz_dst_user,
      timestamptz '2026-03-09 05:00:00+00'
    )::text,
    '2026-03-09',
    'spring-forward sequence advances to local March 9'
  );
  perform pg_temp.assert_eq_text(
    public.elixer_local_date(
      v_tz_dst_user,
      timestamptz '2026-11-01 04:30:00+00'
    )::text,
    '2026-11-01',
    'fall-back first local hour remains November 1'
  );
  perform pg_temp.assert_eq_text(
    public.elixer_local_date(
      v_tz_dst_user,
      timestamptz '2026-11-01 06:30:00+00'
    )::text,
    '2026-11-01',
    'fall-back repeated local hour does not duplicate a calendar date'
  );
  perform pg_temp.assert_eq_text(
    public.elixer_local_date(
      v_tz_dst_user,
      timestamptz '2026-11-01 08:00:00+00'
    )::text,
    '2026-11-01',
    'fall-back later local hour remains November 1'
  );

  -- Missing and invalid stored timezones fall back to UTC deterministically.
  insert into auth.users (
    id, instance_id, aud, role, email, created_at, updated_at
  )
  values (
    v_no_profile_user,
    '00000000-0000-0000-0000-000000000000',
    'authenticated',
    'authenticated',
    'cutover-no-profile@example.com',
    now(),
    now()
  );

  perform pg_temp.assert_eq_text(
    public.elixer_user_timezone(v_no_profile_user),
    'UTC',
    'missing user profile timezone falls back to UTC'
  );
  perform pg_temp.assert_eq_text(
    public.elixer_local_date(
      v_no_profile_user,
      timestamptz '2026-03-09 02:30:00+00'
    )::text,
    '2026-03-09',
    'missing profile local date uses the UTC fallback'
  );

  alter table public.user_profiles
    disable trigger elixer_validate_profile_timezone;
  update public.user_profiles
  set timezone = 'Not/AZone'
  where user_id = v_invalid_tz_user;
  alter table public.user_profiles
    enable trigger elixer_validate_profile_timezone;

  perform pg_temp.assert_eq_text(
    public.elixer_user_timezone(v_invalid_tz_user),
    'UTC',
    'invalid stored timezone falls back to UTC determinedly'
  );
  perform pg_temp.assert_eq_text(
    public.elixer_local_date(
      v_invalid_tz_user,
      timestamptz '2026-03-09 02:30:00+00'
    )::text,
    '2026-03-09',
    'invalid stored timezone local date uses the UTC fallback'
  );

  -- Recalculation over both DST transitions produces each local date once.
  insert into public.streak_records (
    user_id, current_streak, best_streak, last_qualifying_date,
    tracking_started_on, last_task_generation_date
  )
  values (
    v_dst_recalc_user, 0, 0, null, date '2026-03-06', v_today_dst
  );

  perform public.elixer_recalculate_streak(v_dst_recalc_user);

  v_expected_count := (v_today_dst - date '2026-03-06') + 1;
  select count(*)
  into v_count
  from public.daily_progress
  where user_id = v_dst_recalc_user;

  perform pg_temp.assert_eq_text(
    v_count::text,
    v_expected_count::text,
    'DST-spanning recalculation creates exactly one progress row per local date'
  );
  perform pg_temp.assert_eq_text(
    (select count(distinct progress_date)::text
     from public.daily_progress
     where user_id = v_dst_recalc_user),
    v_expected_count::text,
    'DST-spanning recalculation has no missing or duplicate local dates'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.daily_progress
     where user_id = v_dst_recalc_user
       and progress_date = date '2026-03-08'),
    '1',
    'spring-forward local date appears exactly once'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.daily_progress
     where user_id = v_dst_recalc_user
       and progress_date = date '2026-11-01'),
    '1',
    'fall-back local date appears exactly once'
  );

  -- Out-of-order role context no longer matters for these direct checks.
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end;
$historical_cutover_tests$;

-- ===========================================================================
-- 9. Late POI addition behavior
-- ===========================================================================
do $late_poi_addition_tests$
declare
  v_pre_user uuid := 'c1010101-0101-4101-8101-010101010101';
  v_all_user uuid := 'c2020202-0202-4202-8202-020202020202';
  v_some_user uuid := 'c3030303-0303-4303-8303-030303030303';
  v_protected_user uuid := 'c4040404-0404-4404-8404-040404040404';
  v_sports_poi uuid := '1abdbde8-fb6d-5815-bce5-c47c39b73a13';
  v_learning_poi uuid := '759abce1-bb8a-5c75-8131-ab997466728b';
  v_physique_poi uuid := 'fd9ff314-0bdc-5420-80b9-d880dfe0b10a';
  v_today date;
  v_res jsonb;
  v_task uuid;
  v_break uuid;
begin
  -- POI added before daily task generation.
  perform pg_temp.create_test_user(
    v_pre_user, 'late-poi-pre@example.com', 'UTC'
  );
  perform pg_temp.use_user(v_pre_user);
  insert into public.user_pois (
    user_id, poi_id, baseline, target, priority, status
  )
  values (
    v_pre_user, v_sports_poi, 'Beginner', 'Consistent', 'medium', 'active'
  );
  perform public.elixer_sync_state('UTC');
  v_today := public.elixer_local_date(v_pre_user, now());
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.user_daily_tasks
     where user_id = v_pre_user and task_date = v_today),
    '2',
    'POI added before task generation creates both tasks'
  );
  perform pg_temp.assert_eq_text(
    (select status::text || ':' || mandatory_total::text
     from public.daily_progress
     where user_id = v_pre_user and progress_date = v_today),
    'pending:1',
    'POI added before task generation creates one mandatory obligation'
  );

  -- POI added after the user completed all previously assigned mandatory tasks.
  perform pg_temp.create_test_user(
    v_all_user, 'late-poi-all@example.com', 'UTC'
  );
  perform pg_temp.use_user(v_all_user);
  insert into public.user_pois (
    user_id, poi_id, baseline, target, priority, status
  )
  values (
    v_all_user, v_sports_poi, 'Beginner', 'Consistent', 'medium', 'active'
  );
  perform public.elixer_sync_state('UTC');
  v_today := public.elixer_local_date(v_all_user, now());

  select id into v_task
  from public.user_daily_tasks
  where user_id = v_all_user
    and task_date = v_today
    and is_mandatory;
  v_res := public.elixer_complete_task(v_task);

  perform pg_temp.assert_eq_text(
    (select status::text || ':' || mandatory_total::text || ':' ||
            mandatory_completed::text
     from public.daily_progress
     where user_id = v_all_user and progress_date = v_today),
    'completed:1:1',
    'pre-late-addition mandatory completion completes the day'
  );

  insert into public.user_pois (
    user_id, poi_id, baseline, target, priority, status
  )
  values (
    v_all_user, v_learning_poi, 'Beginner', 'Consistent', 'medium', 'active'
  );
  perform public.elixer_sync_state('UTC');
  perform public.elixer_sync_state('UTC');

  perform pg_temp.assert_eq_text(
    (select count(*)::text || ':' ||
            count(*) filter (where is_mandatory)::text || ':' ||
            count(*) filter (where not is_mandatory)::text
     from public.user_daily_tasks
     where user_id = v_all_user and task_date = v_today),
    '4:2:2',
    'late addition after all mandatory tasks were completed adds its tasks once'
  );
  perform pg_temp.assert_eq_text(
    (select status::text || ':' || mandatory_total::text || ':' ||
            mandatory_completed::text || ':' || optional_total::text
     from public.daily_progress
     where user_id = v_all_user and progress_date = v_today),
    'pending:2:1:2',
    'late mandatory task reopens today as pending until the new obligation is met'
  );
  perform pg_temp.assert_eq_text(
    (select current_streak::text from public.streak_records
     where user_id = v_all_user),
    '0',
    'uncompleted late mandatory task does not award today streak qualification'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.task_completions
     where user_id = v_all_user),
    '1',
    'late addition preserves the earlier completion record'
  );

  select ut.id into v_task
  from public.user_daily_tasks ut
  join public.task_definitions td on td.id = ut.task_definition_id
  where ut.user_id = v_all_user
    and ut.task_date = v_today
    and td.poi_id = v_learning_poi
    and ut.is_mandatory;
  v_res := public.elixer_complete_task(v_task);

  perform pg_temp.assert_eq_text(
    (select status::text || ':' || mandatory_total::text || ':' ||
            mandatory_completed::text || ':' || optional_completed::text
     from public.daily_progress
     where user_id = v_all_user and progress_date = v_today),
    'completed:2:2:0',
    'completing the late mandatory task qualifies the day without optional completion'
  );
  perform pg_temp.assert_eq_text(
    (select current_streak::text from public.streak_records
     where user_id = v_all_user),
    '1',
    'newly assigned late mandatory task counts toward the all-mandatory rule and streak'
  );

  -- POI added after only some mandatory tasks were completed.
  perform pg_temp.create_test_user(
    v_some_user, 'late-poi-some@example.com', 'UTC'
  );
  perform pg_temp.use_user(v_some_user);
  insert into public.user_pois (
    user_id, poi_id, baseline, target, priority, status
  )
  values
    (
      v_some_user, v_sports_poi, 'Beginner', 'Consistent', 'medium', 'active'
    ),
    (
      v_some_user, v_physique_poi, 'Beginner', 'Consistent', 'medium', 'active'
    );
  perform public.elixer_sync_state('UTC');
  v_today := public.elixer_local_date(v_some_user, now());

  select ut.id into v_task
  from public.user_daily_tasks ut
  join public.task_definitions td on td.id = ut.task_definition_id
  where ut.user_id = v_some_user
    and ut.task_date = v_today
    and td.poi_id = v_sports_poi
    and ut.is_mandatory;
  perform public.elixer_complete_task(v_task);

  insert into public.user_pois (
    user_id, poi_id, baseline, target, priority, status
  )
  values (
    v_some_user, v_learning_poi, 'Beginner', 'Consistent', 'medium', 'active'
  );
  perform public.elixer_sync_state('UTC');
  perform public.elixer_sync_state('UTC');

  perform pg_temp.assert_eq_text(
    (select count(*)::text || ':' ||
            count(*) filter (where is_mandatory)::text || ':' ||
            count(*) filter (where not is_mandatory)::text
     from public.user_daily_tasks
     where user_id = v_some_user and task_date = v_today),
    '6:3:3',
    'late addition after partial mandatory completion adds exactly its two tasks'
  );
  perform pg_temp.assert_eq_text(
    (select status::text || ':' || mandatory_total::text || ':' ||
            mandatory_completed::text || ':' || optional_total::text
     from public.daily_progress
     where user_id = v_some_user and progress_date = v_today),
    'pending:3:1:3',
    'partially completed mandatory day remains pending with the new mandate counted'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.task_completions
     where user_id = v_some_user),
    '1',
    'partial mandatory completion remains recorded after late addition'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.user_poi_status_history
     where user_id = v_some_user),
    '3',
    'repeated sync after late addition does not duplicate history events'
  );

  -- POI added on a day with an active protected break.
  perform pg_temp.create_test_user(
    v_protected_user, 'late-poi-protected@example.com', 'UTC'
  );
  perform pg_temp.use_user(v_protected_user);
  insert into public.user_pois (
    user_id, poi_id, baseline, target, priority, status
  )
  values (
    v_protected_user, v_sports_poi, 'Beginner', 'Consistent', 'medium', 'active'
  );
  perform public.elixer_sync_state('UTC');
  v_today := public.elixer_local_date(v_protected_user, now());

  insert into public.coin_batches (
    user_id, source_type, source_id, earned_amount, remaining_amount,
    earned_at, expires_at
  )
  values (
    v_protected_user, 'late_add_break_seed', gen_random_uuid(),
    300, 300, now(), now() + interval '14 days'
  );
  update public.coin_wallets
  set available_balance = 300, total_earned = 300, updated_at = now()
  where user_id = v_protected_user;

  v_res := public.elixer_purchase_protected_break(null);
  v_break := (v_res ->> 'break_id')::uuid;

  insert into public.user_pois (
    user_id, poi_id, baseline, target, priority, status
  )
  values (
    v_protected_user, v_learning_poi, 'Beginner', 'Consistent', 'medium', 'active'
  );
  perform public.elixer_sync_state('UTC');
  perform public.elixer_sync_state('UTC');

  perform pg_temp.assert_eq_text(
    (select count(*)::text || ':' ||
            count(*) filter (where status = 'used')::text
     from public.protected_breaks
     where user_id = v_protected_user and break_date = v_today),
    '1:1',
    'late POI addition does not duplicate the active protected break'
  );
  perform pg_temp.assert_eq_text(
    (select status::text || ':' || protected_break_id::text
     from public.daily_progress
     where user_id = v_protected_user and progress_date = v_today),
    'protected:' || v_break::text,
    'active protected break keeps the day protected after late POI addition'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text || ':' ||
            count(*) filter (where is_mandatory)::text || ':' ||
            count(*) filter (where not is_mandatory)::text
     from public.user_daily_tasks
     where user_id = v_protected_user and task_date = v_today),
    '4:2:2',
    'late addition on a protected day generates tasks once under current behavior'
  );
  perform pg_temp.assert_eq_text(
    (select current_streak::text from public.streak_records
     where user_id = v_protected_user),
    '1',
    'late addition on a protected day preserves protected-day streak qualification'
  );

  select id into v_task
  from public.user_daily_tasks
  where user_id = v_protected_user
    and task_date = v_today
    and is_mandatory
  limit 1;

  perform pg_temp.assert_raises(
    format('select public.elixer_complete_task(%L)', v_task),
    'do not award coins on a protected break day',
    'late added task still cannot be completed on an active protected day'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.task_completions
     where user_id = v_protected_user),
    '0',
    'rejected protected-day completion creates no completion record'
  );

  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end;
$late_poi_addition_tests$;

-- ===========================================================================
-- 10. Scheduler/maintenance operational behavior without mobile interaction
-- ===========================================================================
do $maintenance_operational_tests$
declare
  v_expiry_user uuid := 'd1010101-0101-4101-8101-010101010101';
  v_break_user uuid := 'd2020202-0202-4202-8202-020202020202';
  v_today date;
  v_break_today date;
  v_batch uuid;
  v_break uuid;
  v_txn uuid;
  v_used_at timestamptz;
  v_tx_count integer;
  v_notif_count integer;
begin
  perform pg_temp.create_test_user(
    v_expiry_user, 'maint-expiry@example.com', 'UTC'
  );
  perform pg_temp.create_test_user(
    v_break_user, 'maint-break@example.com', 'UTC'
  );

  v_today := public.elixer_local_date(v_expiry_user, now());
  v_break_today := public.elixer_local_date(v_break_user, now());

  insert into public.coin_wallets (
    user_id, available_balance, total_earned
  )
  values (v_expiry_user, 250, 250);

  insert into public.coin_batches (
    user_id, source_type, source_id, earned_amount, remaining_amount,
    earned_at, expires_at
  )
  values (
    v_expiry_user, 'maintenance_ops_seed', gen_random_uuid(),
    250, 250, now() - interval '15 days', now() - interval '1 hour'
  )
  returning id into v_batch;

  insert into public.coin_transactions (
    user_id, transaction_type, amount, balance_after,
    source_type, source_id, description
  )
  values (
    v_break_user, 'protected_break_purchase', -300, 0,
    'maintenance_ops_seed', gen_random_uuid(),
    'Scheduled break for maintenance activation test'
  )
  returning id into v_txn;

  insert into public.protected_breaks (
    user_id, break_date, week_start_date, status, price_coins,
    purchase_transaction_id, purchased_at
  )
  values (
    v_break_user,
    v_break_today,
    date_trunc('week', v_break_today::timestamp)::date,
    'scheduled',
    300,
    v_txn,
    now()
  )
  returning id into v_break;

  perform public.elixer_run_maintenance();

  perform pg_temp.assert_eq_text(
    (select status::text || ':' || remaining_amount::text
     from public.coin_batches where id = v_batch),
    'expired:0',
    'maintenance expires due coin batches without mobile interaction'
  );
  perform pg_temp.assert_eq_text(
    (select available_balance::text || ':' || total_expired::text
     from public.coin_wallets where user_id = v_expiry_user),
    '0:250',
    'maintenance expiry removes coins from the spendable wallet balance'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text || ':' || coalesce(sum(amount), 0)::text
     from public.coin_transactions
     where user_id = v_expiry_user and transaction_type = 'coin_expiry'),
    '1:-250',
    'maintenance writes one coin-expiry ledger transaction per expired batch'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.notifications
     where user_id = v_expiry_user),
    '0',
    'expired batch with no remaining balance generates no expiry reminder'
  );
  perform pg_temp.assert_eq_text(
    (select status::text || ':' || (used_at is not null)::text
     from public.protected_breaks where id = v_break),
    'used:true',
    'maintenance activates a due scheduled protected break without mobile interaction'
  );
  perform pg_temp.assert_eq_text(
    (select status::text || ':' || protected_break_id::text
     from public.daily_progress
     where user_id = v_break_user and progress_date = v_break_today),
    'protected:' || v_break::text,
    'maintenance-activated break qualifies the protected local day'
  );

  select used_at into v_used_at
  from public.protected_breaks
  where id = v_break;
  select count(*) into v_tx_count
  from public.coin_transactions
  where user_id = v_expiry_user;
  select count(*) into v_notif_count
  from public.notifications
  where user_id = v_expiry_user;

  perform public.elixer_run_maintenance();

  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.coin_transactions
     where user_id = v_expiry_user),
    v_tx_count::text,
    'repeated maintenance does not duplicate coin-expiry transactions'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.notifications
     where user_id = v_expiry_user),
    v_notif_count::text,
    'repeated maintenance does not duplicate expiry notifications'
  );
  perform pg_temp.assert_eq_text(
    (select status::text || ':' || used_at::text
     from public.protected_breaks where id = v_break),
    'used:' || v_used_at::text,
    'repeated maintenance does not re-activate or change the used break timestamp'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.daily_progress
     where user_id = v_break_user and progress_date = v_break_today),
    '1',
    'repeated maintenance does not duplicate the protected daily progress row'
  );
  perform pg_temp.assert_eq_text(
    (select status::text
     from public.elixer_maintenance_runs
     order by started_at desc, created_at desc
     limit 1),
    'succeeded',
    'latest maintenance invocation completes successfully'
  );
end;
$maintenance_operational_tests$;

rollback;
