-- coins_streaks_concurrency.test.sql
--
-- Real multi-session concurrency verification for migrations 016-020.
-- Two dblink backends are held open independently; one session keeps its
-- transaction uncommitted while the second must wait on the per-user advisory
-- serialization lock rather than completing early or duplicating state.
--
-- Requires the dblink extension and a disposable database with migrations
-- 016-020 applied. Pass a libpq connection string for a dedicated low-privilege
-- local login role that is a member of authenticated (NOSUPERUSER, NOCREATEDB,
-- NOCREATEROLE, NOINHERIT, no direct table grants) with the psql variable
-- dblink_connstr. Do not embed passwords in logs; local peer/trust auth can be
-- used without one:
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 \
--     -v dblink_connstr="host=... dbname=... user=..." \
--     -f supabase/tests/coins_streaks_concurrency.test.sql
--
-- Each dblink session begins a transaction, executes SET LOCAL ROLE
-- authenticated, and sets request.jwt.claim.sub/request.jwt.claims before
-- invoking an RPC. The script verifies the active role and JWT subject inside
-- every session. It creates committed fixtures and removes them before exiting.
-- Do not run it against Elixer-Dev or production.

\set ON_ERROR_STOP on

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
    raise exception 'FAIL: % - expected %, got %',
      p_label, p_expected, p_actual;
  end if;

  raise notice 'PASS: %', p_label;
end;
$function$;

create or replace function pg_temp.assert_still_busy(
  p_connection text,
  p_label text
)
returns void
language plpgsql
as $function$
begin
  for v_attempt in 1..5 loop
    perform pg_catalog.pg_sleep(0.1);

    if dblink_is_busy(p_connection) = 0 then
      raise exception
        'FAIL: % - second session completed before the first transaction committed',
        p_label;
    end if;
  end loop;

  raise notice 'PASS: %', p_label;
end;
$function$;

create or replace function pg_temp.start_as_user(
  p_connection text,
  p_user uuid
)
returns void
language plpgsql
as $function$
declare
  v_claims text;
  v_role text;
  v_uid text;
  v_claim_role text;
begin
  v_claims := jsonb_build_object(
    'sub', p_user,
    'role', 'authenticated'
  )::text;

  perform dblink_exec(p_connection, 'begin');
  perform dblink_exec(
    p_connection,
    'set local role authenticated'
  );

  perform *
  from dblink(
    p_connection,
    format(
      'select set_config(''request.jwt.claim.sub'', %L, true), '
      || 'set_config(''request.jwt.claims'', %L, true)',
      p_user::text,
      v_claims
    )
  ) as configured(claim_sub text, claim_claims text);

  select role_name, uid, claim_role
  into v_role, v_uid, v_claim_role
  from dblink(
    p_connection,
    'select current_user::text, auth.uid()::text, '
      || '(current_setting(''request.jwt.claims'', true)::jsonb ->> ''role'')'
  ) as session(role_name text, uid text, claim_role text);

  if v_role is distinct from 'authenticated' then
    raise exception
      'FAIL: dblink session role is %, expected authenticated',
      coalesce(v_role, '<null>');
  end if;

  if v_uid is distinct from p_user::text then
    raise exception
      'FAIL: dblink session auth.uid() is %, expected %',
      coalesce(v_uid, '<null>'),
      p_user::text;
  end if;

  if v_claim_role is distinct from 'authenticated' then
    raise exception
      'FAIL: dblink session JWT role claim is %, expected authenticated',
      coalesce(v_claim_role, '<null>');
  end if;
end;
$function$;

create or replace function pg_temp.commit_session(p_connection text)
returns void
language plpgsql
as $function$
begin
  perform dblink_exec(p_connection, 'commit');
end;
$function$;

create or replace function pg_temp.rollback_session(p_connection text)
returns void
language plpgsql
as $function$
begin
  perform dblink_exec(p_connection, 'rollback');
end;
$function$;

create or replace function pg_temp.fetch_jsonb_result(
  p_connection text,
  p_label text
)
returns jsonb
language plpgsql
as $function$
declare
  v_result jsonb;
begin
  begin
    select result
    into v_result
    from dblink_get_result(p_connection) as remote(result jsonb);
  exception when others then
    raise exception 'FAIL: % - remote call failed: %', p_label, sqlerrm;
  end;

  begin
    perform *
    from dblink_get_result(p_connection) as remote(result jsonb);
  exception when others then
    null;
  end;

  return v_result;
end;
$function$;

create or replace function pg_temp.clear_failed_result(p_connection text)
returns void
language plpgsql
as $function$
begin
  begin
    perform *
    from dblink_get_result(p_connection) as remote(result jsonb);
  exception when others then
    null;
  end;
end;
$function$;

do $precheck$
begin
  if not exists (
    select 1 from pg_extension where extname = 'dblink'
  ) then
    raise exception
      'dblink extension is required for the concurrency tests. Run: create extension if not exists dblink;';
  end if;
end;
$precheck$;

-- Make the script idempotent after an interrupted run.
do $cleanup_connections$
begin
  begin
    perform dblink_disconnect('c1');
  exception when others then
    null;
  end;
  begin
    perform dblink_disconnect('c2');
  exception when others then
    null;
  end;
end;
$cleanup_connections$;

select set_config(
  'request.jwt.claim.sub',
  'e1111111-1111-4111-8111-111111111111',
  false
);
select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', 'e1111111-1111-4111-8111-111111111111',
    'role', 'authenticated'
  )::text,
  false
);
delete from auth.users
where id in (
  'e1111111-1111-4111-8111-111111111111',
  'e2222222-2222-4222-8222-222222222222',
  'e3333333-3333-4333-8333-333333333333',
  'e4444444-4444-4444-8444-444444444444',
  'e5555555-5555-4555-8555-555555555555',
  'e6666666-6666-4666-8666-666666666666'
);

delete from public.poi_catalogue
where id = 'c0c0c0c0-c0c0-4c0c-8c0c-c0c0c0c0c0c0';

create temp table elixer_concurrency_context (
  b_task1 uuid,
  b_task2 uuid,
  c_break uuid,
  f_week_start date,
  f_date_a date,
  f_date_b date
) on commit preserve rows;

insert into elixer_concurrency_context default values;

select dblink_connect('c1', :'dblink_connstr');
select dblink_connect('c2', :'dblink_connstr');

do $setup$
declare
  v_a uuid := 'e1111111-1111-4111-8111-111111111111';
  v_b uuid := 'e2222222-2222-4222-8222-222222222222';
  v_c uuid := 'e3333333-3333-4333-8333-333333333333';
  v_d uuid := 'e4444444-4444-4444-8444-444444444444';
  v_e uuid := 'e5555555-5555-4555-8555-555555555555';
  v_f uuid := 'e6666666-6666-4666-8666-666666666666';
  v_test_poi uuid := 'c0c0c0c0-c0c0-4c0c-8c0c-c0c0c0c0c0c0';
  v_today date;
  v_week_start date;
  v_break jsonb;
  v_pre_break jsonb;
  v_task1 uuid;
  v_task2 uuid;
begin
  insert into auth.users (
    id, instance_id, aud, role, email, created_at, updated_at
  )
  select
    u.id,
    '00000000-0000-0000-0000-000000000000',
    'authenticated',
    'authenticated',
    u.email,
    now(),
    now()
  from (
    values
      (v_a, 'coins-concurrency-purchase@example.com'),
      (v_b, 'coins-concurrency-complete@example.com'),
      (v_c, 'coins-concurrency-cancel@example.com'),
      (v_d, 'coins-concurrency-expiry@example.com'),
      (v_e, 'coins-concurrency-sync@example.com'),
      (v_f, 'coins-concurrency-weekly-limit@example.com')
  ) as u(id, email);

  insert into public.user_profiles (
    user_id, preferred_name, age, weight_kg, timezone
  )
  select
    u.id, 'Concurrency Test', 30, 70, 'UTC'
  from (
    values (v_a), (v_b), (v_c), (v_d), (v_e), (v_f)
  ) as u(id);

  -- Dedicated fixture POI/tasks with explicit test-only rewards so the
  -- seeded task_definitions rewards remain NULL.
  insert into public.poi_catalogue (
    id, name, description, category, is_active
  )
  values (
    v_test_poi,
    'Concurrency Test POI',
    'Isolated fixture for concurrency verification',
    'Test',
    true
  );

  insert into public.task_definitions (
    code,
    poi_id,
    title,
    description,
    is_mandatory,
    reward_coins,
    is_active
  )
  values
    (
      'concurrency_test.mandatory',
      v_test_poi,
      'Concurrency mandatory task',
      'Concurrency fixture mandatory task',
      true,
      20,
      true
    ),
    (
      'concurrency_test.optional',
      v_test_poi,
      'Concurrency optional task',
      'Concurrency fixture optional task',
      false,
      10,
      true
    );

  -- A: enough coins to attempt two same-day purchases.
  insert into public.coin_wallets (
    user_id, available_balance, total_earned
  )
  values (v_a, 600, 600);

  insert into public.coin_batches (
    user_id, source_type, source_id, earned_amount, remaining_amount,
    earned_at, expires_at
  )
  values (
    v_a, 'concurrency_seed', gen_random_uuid(), 600, 600,
    now() - interval '1 day', now() + interval '10 days'
  );

  -- B: tasks for competing completion and completion-vs-sync checks.
  perform set_config('request.jwt.claim.sub', v_b::text, true);
  perform set_config(
    'request.jwt.claims',
    jsonb_build_object('sub', v_b, 'role', 'authenticated')::text,
    true
  );
  insert into public.user_pois (
    user_id, poi_id, baseline, target, priority, status
  )
  values (v_b, v_test_poi, 'Beginner', 'Consistent', 'medium', 'active');

  -- C: purchase a future break in committed setup, then race cancellation.
  insert into public.coin_wallets (
    user_id, available_balance, total_earned
  )
  values (v_c, 300, 300);

  insert into public.coin_batches (
    user_id, source_type, source_id, earned_amount, remaining_amount,
    earned_at, expires_at
  )
  values (
    v_c, 'concurrency_seed', gen_random_uuid(), 300, 300,
    now() - interval '1 day', now() + interval '10 days'
  );

  -- D: one valid batch and one already-due batch; concurrent expiry reads
  -- must serialize and only write one expiry ledger transaction.
  insert into public.coin_wallets (
    user_id, available_balance, total_earned
  )
  values (v_d, 400, 400);

  insert into public.coin_batches (
    user_id, source_type, source_id, earned_amount, remaining_amount,
    earned_at, expires_at
  )
  values
    (
      v_d, 'concurrency_seed', gen_random_uuid(), 300, 300,
      now() - interval '5 days', now() + interval '10 days'
    ),
    (
      v_d, 'concurrency_seed', gen_random_uuid(), 100, 100,
      now() - interval '15 days', now() - interval '1 hour'
    );

  -- E: no wallet, tasks, or streak yet; concurrent syncs generate them once.
  insert into public.user_pois (
    user_id, poi_id, baseline, target, priority, status
  )
  values (v_e, v_test_poi, 'Beginner', 'Consistent', 'medium', 'active');

  -- F: enough coins for three breaks; one future-week break is pre-purchased
  -- so two concurrent purchases compete for the single remaining weekly slot.
  insert into public.coin_wallets (
    user_id, available_balance, total_earned
  )
  values (v_f, 1200, 1200);

  insert into public.coin_batches (
    user_id, source_type, source_id, earned_amount, remaining_amount,
    earned_at, expires_at
  )
  values (
    v_f, 'concurrency_seed', gen_random_uuid(), 1200, 1200,
    now() - interval '1 day', now() + interval '10 days'
  );

  perform set_config('request.jwt.claim.sub', v_b::text, true);
  perform set_config(
    'request.jwt.claims',
    jsonb_build_object('sub', v_b, 'role', 'authenticated')::text,
    true
  );
  perform public.elixer_sync_state();

  select id
  into v_task1
  from public.user_daily_tasks
  where user_id = v_b
  order by is_mandatory desc, id
  limit 1;

  select id
  into v_task2
  from public.user_daily_tasks
  where user_id = v_b
    and id <> v_task1
  order by is_mandatory desc, id
  limit 1;

  if v_task1 is null or v_task2 is null then
    raise exception 'FAIL: setup did not generate two tasks for the completion user';
  end if;

  perform set_config('request.jwt.claim.sub', v_c::text, true);
  perform set_config(
    'request.jwt.claims',
    jsonb_build_object('sub', v_c, 'role', 'authenticated')::text,
    true
  );

  v_today := (now() at time zone 'UTC')::date;
  v_break := public.elixer_purchase_protected_break(v_today + 2);

  v_week_start := date_trunc(
    'week',
    (v_today + 14)::timestamp
  )::date;

  perform set_config('request.jwt.claim.sub', v_f::text, true);
  perform set_config(
    'request.jwt.claims',
    jsonb_build_object('sub', v_f, 'role', 'authenticated')::text,
    true
  );

  v_pre_break := public.elixer_purchase_protected_break(v_week_start);

  if v_pre_break ->> 'break_id' is null then
    raise exception 'FAIL: setup did not pre-purchase the weekly-limit break';
  end if;

  update elixer_concurrency_context
  set
    b_task1 = v_task1,
    b_task2 = v_task2,
    c_break = (v_break ->> 'break_id')::uuid,
    f_week_start = v_week_start,
    f_date_a = v_week_start + 1,
    f_date_b = v_week_start + 2;
end;
$setup$;

-- ---------------------------------------------------------------------------
-- 1. Competing same-date purchases serialize; second sees the committed break
-- ---------------------------------------------------------------------------
do $purchase_race$
declare
  v_a uuid := 'e1111111-1111-4111-8111-111111111111';
  v_date date := (now() at time zone 'UTC')::date + 1;
  v_result jsonb;
  v_error text;
  v_succeeded boolean := false;
begin
  perform pg_temp.start_as_user('c1', v_a);

  select result
  into v_result
  from dblink(
    'c1',
    format(
      'select public.elixer_purchase_protected_break(%L::date)',
      v_date
    )
  ) as remote(result jsonb);

  perform pg_temp.assert_true(
    v_result ->> 'break_id' is not null,
    'first purchase succeeds before commit'
  );

  perform pg_temp.start_as_user('c2', v_a);
  perform dblink_send_query(
    'c2',
    format(
      'select public.elixer_purchase_protected_break(%L::date)',
      v_date
    )
  );

  perform pg_temp.assert_still_busy(
    'c2',
    'competing purchase waits for the first purchase transaction'
  );

  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.protected_breaks
     where user_id = v_a and break_date = v_date),
    '0',
    'first purchase is not visible to other sessions before commit'
  );

  perform pg_temp.commit_session('c1');

  begin
    select result
    into v_result
    from dblink_get_result('c2') as remote(result jsonb);
    v_succeeded := true;
  exception when others then
    v_error := sqlerrm;
  end;

  perform pg_temp.clear_failed_result('c2');

  if v_succeeded then
    raise exception 'FAIL: competing purchase unexpectedly succeeded';
  end if;

  perform pg_temp.assert_true(
    v_error ilike '%already exists for that date%',
    'second concurrent purchase fails once the first purchase commits'
  );

  perform pg_temp.rollback_session('c2');

  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.protected_breaks
     where user_id = v_a and break_date = v_date),
    '1',
    'only one protected break exists after concurrent purchase attempts'
  );
  perform pg_temp.assert_eq_text(
    (select available_balance::text from public.coin_wallets
     where user_id = v_a),
    '300',
    'only one purchase price is deducted under concurrency'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.coin_transactions
     where user_id = v_a and transaction_type = 'protected_break_purchase'),
    '1',
    'only one purchase ledger transaction is written under concurrency'
  );
  perform pg_temp.assert_eq_text(
    (select coalesce(sum(a.amount), 0)::text
     from public.coin_transaction_allocations a
     join public.coin_transactions t on t.id = a.transaction_id
     where t.user_id = v_a and a.allocation_type = 'spend'),
    '300',
    'purchase batch allocation matches the single deducted price'
  );
end;
$purchase_race$;

-- ---------------------------------------------------------------------------
-- 2. Completion serializes against task sync and against another completion
-- ---------------------------------------------------------------------------
do $completion_sync_race$
declare
  v_b uuid := 'e2222222-2222-4222-8222-222222222222';
  v_task uuid;
  v_result jsonb;
  v_sync_result jsonb;
begin
  select b_task1 into v_task from elixer_concurrency_context;

  perform pg_temp.start_as_user('c1', v_b);

  select result
  into v_result
  from dblink(
    'c1',
    format('select public.elixer_complete_task(%L::uuid)', v_task)
  ) as remote(result jsonb);

  perform pg_temp.assert_eq_text(
    v_result ->> 'already_completed',
    'false',
    'first task completion succeeds before commit'
  );

  perform pg_temp.start_as_user('c2', v_b);
  perform dblink_send_query(
    'c2',
    'select public.elixer_sync_state()'
  );

  perform pg_temp.assert_still_busy(
    'c2',
    'concurrent sync waits while completion holds the user lock'
  );

  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.task_completions
     where user_id = v_b and user_daily_task_id = v_task),
    '0',
    'first completion is not visible before commit'
  );

  perform pg_temp.commit_session('c1');

  v_sync_result := pg_temp.fetch_jsonb_result(
    'c2',
    'sync after completion'
  );
  perform pg_temp.commit_session('c2');

  perform pg_temp.assert_true(
    v_sync_result ->> 'local_date' is not null,
    'concurrent sync succeeds after completion commits'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.user_daily_tasks
     where user_id = v_b),
    '2',
    'completion plus concurrent sync does not duplicate daily tasks'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.task_completions
     where user_id = v_b and user_daily_task_id = v_task),
    '1',
    'completion plus concurrent sync records one task completion'
  );
  perform pg_temp.assert_eq_text(
    (select available_balance::text || ':' || total_earned::text
     from public.coin_wallets where user_id = v_b),
    '20:20',
    'completion credits the configured mandatory reward once'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.coin_batches
     where user_id = v_b and source_type = 'task_completion'),
    '1',
    'completion creates one reward batch'
  );
  perform pg_temp.assert_eq_text(
    (select coalesce(sum(amount), 0)::text from public.coin_transactions
     where user_id = v_b and transaction_type = 'mandatory_task_reward'),
    '20',
    'completion writes one mandatory reward ledger row'
  );
end;
$completion_sync_race$;

do $completion_race$
declare
  v_b uuid := 'e2222222-2222-4222-8222-222222222222';
  v_task uuid;
  v_result jsonb;
begin
  select b_task2 into v_task from elixer_concurrency_context;

  perform pg_temp.start_as_user('c1', v_b);

  select result
  into v_result
  from dblink(
    'c1',
    format('select public.elixer_complete_task(%L::uuid)', v_task)
  ) as remote(result jsonb);

  perform pg_temp.assert_eq_text(
    v_result ->> 'already_completed',
    'false',
    'first of two competing completions succeeds before commit'
  );

  perform pg_temp.start_as_user('c2', v_b);
  perform dblink_send_query(
    'c2',
    format('select public.elixer_complete_task(%L::uuid)', v_task)
  );

  perform pg_temp.assert_still_busy(
    'c2',
    'second completion waits for the first completion transaction'
  );

  perform pg_temp.commit_session('c1');

  v_result := pg_temp.fetch_jsonb_result('c2', 'competing completion');
  perform pg_temp.commit_session('c2');

  perform pg_temp.assert_eq_text(
    v_result ->> 'already_completed',
    'true',
    'second completion returns the existing completion after waiting'
  );
  perform pg_temp.assert_eq_text(
    v_result ->> 'reward_coins',
    '10',
    'second completion reports the existing optional reward without crediting again'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.task_completions
     where user_id = v_b),
    '2',
    'competing completions create exactly one completion per task'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.coin_batches
     where user_id = v_b and source_type = 'task_completion'),
    (select count(*)::text from public.task_completions
     where user_id = v_b),
    'competing completions create exactly one reward batch per completion'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.coin_transactions
     where user_id = v_b
       and transaction_type in (
         'mandatory_task_reward',
         'optional_task_reward'
       )),
    (select count(*)::text from public.task_completions
     where user_id = v_b),
    'competing completions create exactly one reward ledger row per completion'
  );
  perform pg_temp.assert_true(
    (select count(*) = count(distinct source_id)
     from public.coin_batches
     where user_id = v_b and source_type = 'task_completion'),
    'competing completions never duplicate a reward batch for one completion'
  );
  perform pg_temp.assert_eq_text(
    (select available_balance::text
       || ':' || total_earned::text
       || ':' || total_spent::text
     from public.coin_wallets where user_id = v_b),
    '30:30:0',
    'competing completions credit each configured reward exactly once'
  );
  perform pg_temp.assert_eq_text(
    (select coalesce(sum(remaining_amount), 0)::text
     from public.coin_batches
     where user_id = v_b and source_type = 'task_completion'),
    '30',
    'competing completions leave exactly the earned reward in batches'
  );
  perform pg_temp.assert_eq_text(
    (select coalesce(sum(amount), 0)::text
     from public.coin_transactions
     where user_id = v_b and transaction_type in (
       'mandatory_task_reward',
       'optional_task_reward'
     )),
    '30',
    'competing completions write exactly the earned reward to the ledger'
  );
end;
$completion_race$;

-- ---------------------------------------------------------------------------
-- 3. Concurrent cancellation refunds once and preserves idempotent response
-- ---------------------------------------------------------------------------
do $cancel_race$
declare
  v_c uuid := 'e3333333-3333-4333-8333-333333333333';
  v_break uuid;
  v_first jsonb;
  v_second jsonb;
begin
  select c_break into v_break from elixer_concurrency_context;

  perform pg_temp.start_as_user('c1', v_c);

  select result
  into v_first
  from dblink(
    'c1',
    format('select public.elixer_cancel_protected_break(%L::uuid)', v_break)
  ) as remote(result jsonb);

  perform pg_temp.assert_eq_text(
    v_first ->> 'already_cancelled',
    'false',
    'first cancellation succeeds before commit'
  );

  perform pg_temp.start_as_user('c2', v_c);
  perform dblink_send_query(
    'c2',
    format('select public.elixer_cancel_protected_break(%L::uuid)', v_break)
  );

  perform pg_temp.assert_still_busy(
    'c2',
    'second cancellation waits for the first cancellation transaction'
  );

  perform pg_temp.commit_session('c1');

  v_second := pg_temp.fetch_jsonb_result('c2', 'competing cancellation');
  perform pg_temp.commit_session('c2');

  perform pg_temp.assert_eq_text(
    v_second ->> 'already_cancelled',
    'true',
    'second cancellation is idempotent after waiting'
  );
  perform pg_temp.assert_eq_text(
    v_second ->> 'refunded_coins',
    '0',
    'idempotent cancellation refunds no additional coins'
  );
  perform pg_temp.assert_eq_text(
    (select available_balance::text || ':' || total_refunded::text
     from public.coin_wallets where user_id = v_c),
    '300:300',
    'concurrent cancellation refunds the wallet exactly once'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.coin_transactions
     where user_id = v_c and transaction_type = 'protected_break_refund'),
    '1',
    'concurrent cancellation writes exactly one refund ledger row'
  );
  perform pg_temp.assert_eq_text(
    (select coalesce(sum(a.amount), 0)::text
     from public.coin_transaction_allocations a
     join public.coin_transactions t on t.id = a.transaction_id
     where t.user_id = v_c and a.allocation_type = 'refund_restore'),
    '300',
    'concurrent cancellation restores the batch allocation exactly once'
  );
end;
$cancel_race$;

-- ---------------------------------------------------------------------------
-- 4. Concurrent expiry runs expire each batch once and return fresh balances
-- ---------------------------------------------------------------------------
do $expiry_race$
declare
  v_d uuid := 'e4444444-4444-4444-8444-444444444444';
  v_first jsonb;
  v_second jsonb;
begin
  perform pg_temp.start_as_user('c1', v_d);

  select result
  into v_first
  from dblink(
    'c1',
    'select public.elixer_sync_state()'
  ) as remote(result jsonb);

  perform pg_temp.assert_eq_text(
    v_first ->> 'balance',
    '300',
    'first expiry sync calculates the post-expiry balance'
  );

  perform pg_temp.start_as_user('c2', v_d);
  perform dblink_send_query(
    'c2',
    'select public.elixer_sync_state()'
  );

  perform pg_temp.assert_still_busy(
    'c2',
    'concurrent expiry sync waits for the first transaction'
  );

  perform pg_temp.assert_eq_text(
    (select available_balance::text from public.coin_wallets
     where user_id = v_d),
    '400',
    'first expiry sync has not committed its wallet write yet'
  );

  perform pg_temp.commit_session('c1');

  v_second := pg_temp.fetch_jsonb_result('c2', 'concurrent expiry sync');
  perform pg_temp.commit_session('c2');

  perform pg_temp.assert_eq_text(
    v_second ->> 'balance',
    '300',
    'waiting session observes the committed expired balance'
  );
  perform pg_temp.assert_eq_text(
    (select available_balance::text || ':' || total_expired::text
     from public.coin_wallets where user_id = v_d),
    '300:100',
    'concurrent expiry updates wallet totals once'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.coin_transactions
     where user_id = v_d and transaction_type = 'coin_expiry'),
    '1',
    'concurrent expiry writes exactly one expiry ledger transaction'
  );
  perform pg_temp.assert_eq_text(
    (select coalesce(sum(amount), 0)::text from public.coin_transactions
     where user_id = v_d and transaction_type = 'coin_expiry'),
    '-100',
    'concurrent expiry records the expired batch value once'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.coin_batches
     where user_id = v_d and status = 'expired'),
    '1',
    'only the already-due batch is expired'
  );
end;
$expiry_race$;

-- ---------------------------------------------------------------------------
-- 5. Concurrent task generation creates one wallet, streak, and task set
-- ---------------------------------------------------------------------------
do $sync_race$
declare
  v_e uuid := 'e5555555-5555-4555-8555-555555555555';
  v_first jsonb;
  v_second jsonb;
begin
  perform pg_temp.start_as_user('c1', v_e);

  select result
  into v_first
  from dblink(
    'c1',
    'select public.elixer_sync_state()'
  ) as remote(result jsonb);

  perform pg_temp.assert_eq_text(
    v_first ->> 'balance',
    '0',
    'first sync initializes the empty wallet'
  );

  perform pg_temp.start_as_user('c2', v_e);
  perform dblink_send_query(
    'c2',
    'select public.elixer_sync_state()'
  );

  perform pg_temp.assert_still_busy(
    'c2',
    'second task generation waits for the first sync transaction'
  );

  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.user_daily_tasks
     where user_id = v_e),
    '0',
    'first sync has not committed generated tasks yet'
  );

  perform pg_temp.commit_session('c1');

  v_second := pg_temp.fetch_jsonb_result('c2', 'competing sync');
  perform pg_temp.commit_session('c2');

  perform pg_temp.assert_eq_text(
    v_second ->> 'balance',
    '0',
    'waiting sync succeeds after task generation commits'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.user_daily_tasks
     where user_id = v_e),
    '2',
    'concurrent task generation produces one task set without duplicates'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.streak_records
     where user_id = v_e),
    '1',
    'concurrent task generation produces one streak record'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.coin_wallets
     where user_id = v_e),
    '1',
    'concurrent task generation produces one wallet'
  );
end;
$sync_race$;

-- ---------------------------------------------------------------------------
-- 6. Concurrent different-date purchases enforce the weekly protected limit
-- ---------------------------------------------------------------------------
do $weekly_limit_race$
declare
  v_f uuid := 'e6666666-6666-4666-8666-666666666666';
  v_week_start date;
  v_date_a date;
  v_date_b date;
  v_result jsonb;
  v_error text;
  v_succeeded boolean := false;
begin
  select f_week_start, f_date_a, f_date_b
  into v_week_start, v_date_a, v_date_b
  from elixer_concurrency_context;

  perform pg_temp.start_as_user('c1', v_f);

  select result
  into v_result
  from dblink(
    'c1',
    format(
      'select public.elixer_purchase_protected_break(%L::date)',
      v_date_a
    )
  ) as remote(result jsonb);

  perform pg_temp.assert_true(
    v_result ->> 'break_id' is not null,
    'first remaining-slot purchase succeeds before commit'
  );

  perform pg_temp.start_as_user('c2', v_f);
  perform dblink_send_query(
    'c2',
    format(
      'select public.elixer_purchase_protected_break(%L::date)',
      v_date_b
    )
  );

  perform pg_temp.assert_still_busy(
    'c2',
    'competing weekly-limit purchase waits for the first purchase transaction'
  );

  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.protected_breaks
     where user_id = v_f
       and week_start_date = v_week_start
       and status in ('scheduled', 'used')),
    '1',
    'only the pre-purchased break is visible before commit'
  );

  perform pg_temp.commit_session('c1');

  begin
    select result
    into v_result
    from dblink_get_result('c2') as remote(result jsonb);
    v_succeeded := true;
  exception when others then
    v_error := sqlerrm;
  end;

  perform pg_temp.clear_failed_result('c2');

  if v_succeeded then
    raise exception
      'FAIL: competing purchase unexpectedly exceeded the weekly limit';
  end if;

  perform pg_temp.assert_true(
    v_error ilike '%Weekly protected break limit reached%',
    'second different-date purchase fails the weekly limit after waiting'
  );

  perform pg_temp.rollback_session('c2');

  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.protected_breaks
     where user_id = v_f
       and week_start_date = v_week_start
       and status in ('scheduled', 'used')),
    '2',
    'weekly protected-break count never exceeds the configured limit'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.protected_breaks
     where user_id = v_f and break_date = v_date_b),
    '0',
    'rejected weekly-limit purchase creates no protected break row'
  );
  perform pg_temp.assert_eq_text(
    (select available_balance::text || ':' || total_spent::text
     from public.coin_wallets where user_id = v_f),
    '600:600',
    'weekly-limit race deducts only the pre-purchase and one winning purchase'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text from public.coin_transactions
     where user_id = v_f and transaction_type = 'protected_break_purchase'),
    '2',
    'weekly-limit race writes one purchase ledger row per accepted purchase'
  );
  perform pg_temp.assert_eq_text(
    (select coalesce(sum(a.amount), 0)::text
     from public.coin_transaction_allocations a
     join public.coin_transactions t on t.id = a.transaction_id
     where t.user_id = v_f and a.allocation_type = 'spend'),
    '600',
    'weekly-limit race allocates exactly the accepted purchase amounts'
  );
end;
$weekly_limit_race$;

-- Cleanup connections and committed fixtures.
select dblink_disconnect('c1');
select dblink_disconnect('c2');

select set_config(
  'request.jwt.claim.sub',
  'e1111111-1111-4111-8111-111111111111',
  false
);
select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', 'e1111111-1111-4111-8111-111111111111',
    'role', 'authenticated'
  )::text,
  false
);
delete from auth.users
where id in (
  'e1111111-1111-4111-8111-111111111111',
  'e2222222-2222-4222-8222-222222222222',
  'e3333333-3333-4333-8333-333333333333',
  'e4444444-4444-4444-8444-444444444444',
  'e5555555-5555-4555-8555-555555555555',
  'e6666666-6666-4666-8666-666666666666'
);

delete from public.poi_catalogue
where id = 'c0c0c0c0-c0c0-4c0c-8c0c-c0c0c0c0c0c0';

\echo 'Multi-session coins/streaks concurrency checks passed.'
