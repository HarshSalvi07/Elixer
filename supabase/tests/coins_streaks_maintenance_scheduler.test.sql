-- coins_streaks_maintenance_scheduler.test.sql
--
-- Verification for the scheduler-safe maintenance procedure introduced in
-- migration 018 and scheduled by migration 020.
--
-- Unlike coins_streaks.test.sql, this file intentionally invokes CALL outside
-- an explicit transaction because public.elixer_run_scheduled_maintenance()
-- owns transaction control. It expects a disposable database with migrations
-- 016-020 applied. The test creates committed fixtures and removes them before
-- exiting. Do not run it against Elixer-Dev or production.
--
-- Intended invocation:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 \
--     -f supabase/tests/coins_streaks_maintenance_scheduler.test.sql

\set ON_ERROR_STOP on

create temp table elixer_maintenance_test_context (
  started_at timestamptz not null,
  failed_before integer not null default 0,
  succeeded_before integer not null default 0
) on commit preserve rows;

insert into elixer_maintenance_test_context (started_at)
values (clock_timestamp());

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

-- Make the script idempotent after an interrupted run.
delete from public.elixer_maintenance_runs
where started_at >= (
  select started_at from elixer_maintenance_test_context
);
select set_config(
  'request.jwt.claim.sub',
  'f1111111-1111-4111-8111-111111111111',
  false
);
select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', 'f1111111-1111-4111-8111-111111111111',
    'role', 'authenticated'
  )::text,
  false
);
delete from auth.users
where id in (
  'f1111111-1111-4111-8111-111111111111',
  'f2222222-2222-4222-8222-222222222222'
);

do $setup$
declare
  v_bad_user uuid := 'f1111111-1111-4111-8111-111111111111';
  v_expiry_user uuid := 'f2222222-2222-4222-8222-222222222222';
begin
  if to_regprocedure(
    'public.elixer_run_scheduled_maintenance()'
  ) is null then
    raise exception
      'public.elixer_run_scheduled_maintenance() is missing. Apply migration 018 first.';
  end if;

  insert into auth.users (
    id, instance_id, aud, role, email, created_at, updated_at
  )
  values
    (
      v_bad_user,
      '00000000-0000-0000-0000-000000000000',
      'authenticated',
      'authenticated',
      'coins-maintenance-scheduler-bad@example.com',
      now(),
      now()
    ),
    (
      v_expiry_user,
      '00000000-0000-0000-0000-000000000000',
      'authenticated',
      'authenticated',
      'coins-maintenance-scheduler-expiry@example.com',
      now(),
      now()
    );

  insert into public.user_profiles (
    user_id, preferred_name, age, weight_kg, timezone
  )
  values
    (v_bad_user, 'Scheduler Failure', 30, 70, 'UTC'),
    (v_expiry_user, 'Scheduler Expiry', 30, 70, 'UTC');

  -- Deliberately create a selected POI without its status-history row so the
  -- maintenance worker fails after it has performed expiry work.
  alter table public.user_pois
    disable trigger elixer_record_user_poi_history;

  perform set_config('request.jwt.claim.sub', v_bad_user::text, true);
  perform set_config(
    'request.jwt.claims',
    jsonb_build_object('sub', v_bad_user, 'role', 'authenticated')::text,
    true
  );

  insert into public.user_pois (
    user_id, poi_id, baseline, target, priority, status
  )
  values (
    v_bad_user,
    '860c0f14-7e47-5f11-83ef-b15064e7fdae',
    'Beginner',
    'Consistent',
    'medium',
    'active'
  );

  alter table public.user_pois
    enable trigger elixer_record_user_poi_history;

  insert into public.coin_wallets (
    user_id, available_balance, total_earned
  )
  values (v_expiry_user, 100, 100);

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
    v_expiry_user,
    'maintenance_scheduler_seed',
    gen_random_uuid(),
    100,
    100,
    now() - interval '15 days',
    now() - interval '1 hour'
  );
end;
$setup$;

update elixer_maintenance_test_context
set
  failed_before = (
    select count(*) from public.elixer_maintenance_runs
    where status = 'failed'
  ),
  succeeded_before = (
    select count(*) from public.elixer_maintenance_runs
    where status = 'succeeded'
  );

-- The worker must fail. The expected failure is intentionally allowed to
-- propagate so psql reports it, then assertions verify the committed audit.
\set ON_ERROR_STOP off
CALL public.elixer_run_scheduled_maintenance();
\set ON_ERROR_STOP on

do $failure_assertions$
declare
  v_bad_user uuid := 'f1111111-1111-4111-8111-111111111111';
  v_expiry_user uuid := 'f2222222-2222-4222-8222-222222222222';
  v_started timestamptz;
  v_failed_before integer;
  v_succeeded_before integer;
  v_failed integer;
  v_succeeded integer;
  v_run public.elixer_maintenance_runs%rowtype;
begin
  select started_at, failed_before, succeeded_before
  into v_started, v_failed_before, v_succeeded_before
  from elixer_maintenance_test_context;

  select
    count(*) filter (where status = 'failed'),
    count(*) filter (where status = 'succeeded')
  into v_failed, v_succeeded
  from public.elixer_maintenance_runs;

  perform pg_temp.assert_eq_text(
    (v_failed - v_failed_before)::text,
    '1',
    'failed scheduled maintenance commits exactly one failed audit row'
  );
  perform pg_temp.assert_eq_text(
    v_succeeded::text,
    v_succeeded_before::text,
    'failed scheduled maintenance does not record a successful run'
  );

  select *
  into v_run
  from public.elixer_maintenance_runs
  where started_at >= v_started
    and status = 'failed'
  order by started_at desc, created_at desc
  limit 1;

  perform pg_temp.assert_true(
    v_run.id is not null
      and v_run.finished_at is not null
      and v_run.error_message ilike '%POI status history is missing%'
      and v_run.details ->> 'sqlstate' = 'P0001'
      and v_run.details ? 'context',
    'failed scheduled maintenance commits finished time, error and SQLSTATE details'
  );
  perform pg_temp.assert_eq_text(
    v_run.expired_batches::text
      || ':' || v_run.reminders_created::text
      || ':' || v_run.breaks_activated::text
      || ':' || v_run.users_processed::text,
    '0:0:0:0',
    'failed scheduled maintenance commits zero counters for rolled-back work'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text
     from public.elixer_maintenance_runs
     where started_at >= v_started
       and status = 'running'),
    '0',
    'failed scheduled maintenance does not leave a running audit row'
  );

  -- The worker expired this batch before failing on the malformed selection;
  -- durable failure evidence must not come at the cost of partial coin state.
  perform pg_temp.assert_eq_text(
    (select status::text || ':' || remaining_amount::text
     from public.coin_batches
     where user_id = v_expiry_user),
    'active:100',
    'failed scheduled maintenance rolls back expiry work'
  );
  perform pg_temp.assert_eq_text(
    (select available_balance::text || ':' || total_expired::text
     from public.coin_wallets
     where user_id = v_expiry_user),
    '100:0',
    'failed scheduled maintenance rolls back wallet expiry changes'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text
     from public.coin_transactions
     where user_id = v_expiry_user
       and transaction_type = 'coin_expiry'),
    '0',
    'failed scheduled maintenance rolls back expiry ledger transactions'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text
     from public.streak_records
     where user_id in (v_bad_user, v_expiry_user)),
    '0',
    'failed scheduled maintenance rolls back task-generation side effects'
  );
end;
$failure_assertions$;

do $repair$
begin
  if public.elixer_backfill_poi_history() < 1 then
    raise exception 'FAIL: repair did not backfill the missing POI history';
  end if;

  raise notice 'PASS: missing POI history can be repaired';
end;
$repair$;

CALL public.elixer_run_scheduled_maintenance();

do $retry_assertions$
declare
  v_bad_user uuid := 'f1111111-1111-4111-8111-111111111111';
  v_expiry_user uuid := 'f2222222-2222-4222-8222-222222222222';
  v_started timestamptz;
  v_failed_before integer;
  v_run public.elixer_maintenance_runs%rowtype;
  v_tx_count bigint;
begin
  select started_at, failed_before
  into v_started, v_failed_before
  from elixer_maintenance_test_context;

  select *
  into v_run
  from public.elixer_maintenance_runs
  where started_at >= v_started
    and status = 'succeeded'
  order by started_at desc, created_at desc
  limit 1;

  perform pg_temp.assert_true(
    v_run.id is not null and v_run.finished_at is not null,
    'repaired scheduled maintenance commits a successful audit row'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text
     from public.elixer_maintenance_runs
     where status = 'failed'),
    (v_failed_before + 1)::text,
    'retry preserves the committed failed maintenance audit row'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text
     from public.elixer_maintenance_runs
     where started_at >= v_started
       and status = 'succeeded'),
    '1',
    'retry records exactly one successful maintenance run'
  );
  perform pg_temp.assert_eq_text(
    v_run.expired_batches::text,
    '1',
    'successful scheduled maintenance reports durable expiry count'
  );
  perform pg_temp.assert_true(
    v_run.users_processed >= 2,
    'successful scheduled maintenance processes the test users'
  );
  perform pg_temp.assert_eq_text(
    (select status::text || ':' || remaining_amount::text
     from public.coin_batches
     where user_id = v_expiry_user),
    'expired:0',
    'successful scheduled maintenance commits batch expiry'
  );
  perform pg_temp.assert_eq_text(
    (select available_balance::text || ':' || total_expired::text
     from public.coin_wallets
     where user_id = v_expiry_user),
    '0:100',
    'successful scheduled maintenance commits wallet expiry totals'
  );

  select count(*)
  into v_tx_count
  from public.coin_transactions
  where user_id = v_expiry_user
    and transaction_type = 'coin_expiry';

  perform pg_temp.assert_eq_text(
    v_tx_count::text,
    '1',
    'successful scheduled maintenance commits one expiry ledger transaction'
  );

  perform pg_temp.assert_eq_text(
    (select count(*)::text
     from public.user_poi_status_history
     where user_id = v_bad_user),
    '1',
    'repaired user has authoritative POI history'
  );
end;
$retry_assertions$;

CALL public.elixer_run_scheduled_maintenance();

do $repeated_assertions$
declare
  v_expiry_user uuid := 'f2222222-2222-4222-8222-222222222222';
  v_started timestamptz;
  v_run public.elixer_maintenance_runs%rowtype;
begin
  select started_at into v_started
  from elixer_maintenance_test_context;

  select *
  into v_run
  from public.elixer_maintenance_runs
  where started_at >= v_started
  order by started_at desc, created_at desc
  limit 1;

  perform pg_temp.assert_eq_text(
    v_run.status || ':' || v_run.expired_batches::text,
    'succeeded:0',
    'repeated scheduled maintenance is idempotent and succeeds'
  );
  perform pg_temp.assert_eq_text(
    (select count(*)::text
     from public.coin_transactions
     where user_id = v_expiry_user
       and transaction_type = 'coin_expiry'),
    '1',
    'repeated scheduled maintenance does not duplicate expiry ledger entries'
  );
end;
$repeated_assertions$;

-- Clean up committed fixtures and the audit rows created by this test.
select set_config(
  'request.jwt.claim.sub',
  'f1111111-1111-4111-8111-111111111111',
  false
);
select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', 'f1111111-1111-4111-8111-111111111111',
    'role', 'authenticated'
  )::text,
  false
);
begin;
delete from public.elixer_maintenance_runs
where started_at >= (
  select started_at from elixer_maintenance_test_context
);
delete from auth.users
where id in (
  'f1111111-1111-4111-8111-111111111111',
  'f2222222-2222-4222-8222-222222222222'
);
commit;

\echo 'Scheduled maintenance durable failure and retry checks passed.'
