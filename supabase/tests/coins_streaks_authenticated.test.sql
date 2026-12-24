-- Authenticated-role runtime checks for the local disposable Postgres container.
-- This exercises the database RPC/RLS boundary as role `authenticated` with
-- request.jwt.claim.sub/request.jwt.claims set. It does not replace a full
-- Expo -> Supabase Auth/PostgREST runtime smoke test.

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
    raise exception 'FAIL: % - expected %, got %', p_label, p_expected, p_actual;
  end if;

  raise notice 'PASS: %', p_label;
end;
$function$;

create or replace function pg_temp.create_test_user(
  p_user uuid,
  p_email text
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
    'Auth Runtime Test',
    30,
    70,
    'UTC'
  );
end;
$function$;

create or replace function pg_temp.act_as(p_user uuid)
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

do $auth_runtime_tests$
declare
  v_user_a uuid := '31313131-3131-4131-8131-313131313131';
  v_user_b uuid := '32323232-3232-4232-8232-323232323232';
  v_diet_poi uuid := '860c0f14-7e47-5f11-83ef-b15064e7fdae';
  v_today date;
  v_sync jsonb;
  v_overview jsonb;
  v_complete jsonb;
  v_purchase jsonb;
  v_cancel jsonb;
  v_a_task_count integer;
  v_b_task_visible integer;
  v_a_wallet_balance integer;
  v_b_wallet_visible integer;
  v_a_task_id uuid;
  v_b_task_id uuid;
  v_unauthorized_blocked boolean := false;
  v_unauthenticated_blocked boolean := false;
begin
  perform pg_temp.create_test_user(v_user_a, 'auth-runtime-a@example.com');
  perform pg_temp.create_test_user(v_user_b, 'auth-runtime-b@example.com');
  perform pg_temp.act_as(v_user_a);

  insert into public.user_pois (
    user_id, poi_id, baseline, target, priority, status
  )
  values
    (v_user_a, v_diet_poi, 'Beginner', 'Consistent', 'medium', 'active'),
    (v_user_b, v_diet_poi, 'Beginner', 'Consistent', 'medium', 'active');

  insert into public.coin_wallets (
    user_id, available_balance, total_earned
  )
  values (v_user_a, 300, 300);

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
    v_user_a,
    'runtime_test_grant',
    gen_random_uuid(),
    300,
    300,
    now(),
    now() + interval '14 days'
  );

  execute 'set local role authenticated';

  perform pg_temp.act_as(v_user_b);
  v_sync := public.elixer_sync_state('UTC');
  v_today := (v_sync ->> 'local_date')::date;

  select id into v_b_task_id
  from public.user_daily_tasks
  where user_id = v_user_b
    and task_date = v_today
    and is_mandatory;

  perform pg_temp.act_as(v_user_a);
  v_sync := public.elixer_sync_state('UTC');
  v_today := (v_sync ->> 'local_date')::date;

  select count(*) into v_a_task_count
  from public.user_daily_tasks
  where user_id = v_user_a and task_date = v_today;

  select count(*) into v_b_task_visible
  from public.user_daily_tasks
  where user_id = v_user_b;

  select available_balance into v_a_wallet_balance
  from public.coin_wallets
  where user_id = v_user_a;

  select count(*) into v_b_wallet_visible
  from public.coin_wallets
  where user_id = v_user_b;

  v_overview := public.elixer_get_overview('UTC');

  select id into v_a_task_id
  from public.user_daily_tasks
  where user_id = v_user_a
    and task_date = v_today
    and is_mandatory;

  v_complete := public.elixer_complete_task(v_a_task_id);

  v_purchase := public.elixer_purchase_protected_break(v_today + 1);
  v_cancel := public.elixer_cancel_protected_break(
    (v_purchase ->> 'break_id')::uuid
  );

  begin
    perform public.elixer_complete_task(v_b_task_id);
  exception when others then
    if sqlerrm ilike '%Task not found%' then
      v_unauthorized_blocked := true;
    end if;
  end;

  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);

  begin
    perform public.elixer_sync_state('UTC');
  exception when others then
    if sqlerrm ilike '%Authentication required%' then
      v_unauthenticated_blocked := true;
    end if;
  end;

  execute 'reset role';

  perform pg_temp.assert_eq_text(
    v_a_task_count::text,
    '2',
    'authenticated user retrieves own today tasks'
  );
  perform pg_temp.assert_eq_text(
    v_b_task_visible::text,
    '0',
    'RLS hides another user''s tasks'
  );
  perform pg_temp.assert_eq_text(
    v_a_wallet_balance::text,
    '300',
    'authenticated user retrieves own coin balance'
  );
  perform pg_temp.assert_eq_text(
    v_b_wallet_visible::text,
    '0',
    'RLS hides another user''s wallet'
  );
  perform pg_temp.assert_eq_text(
    (v_overview -> 'wallet' ->> 'available_balance'),
    '300',
    'overview returns authenticated user''s coin balance'
  );
  perform pg_temp.assert_eq_text(
    jsonb_array_length(v_overview -> 'tasks')::text,
    '2',
    'overview returns authenticated user''s tasks'
  );
  perform pg_temp.assert_true(
    coalesce((v_complete ->> 'completed')::boolean, false),
    'authenticated user completes own task'
  );
  perform pg_temp.assert_eq_text(
    v_purchase ->> 'status',
    'scheduled',
    'authenticated user purchases a protected break'
  );
  perform pg_temp.assert_true(
    coalesce((v_cancel ->> 'cancelled')::boolean, false),
    'authenticated user cancels own protected break'
  );
  perform pg_temp.assert_eq_text(
    v_cancel ->> 'wallet_balance',
    '300',
    'protected break cancellation refunds authenticated user'
  );
  perform pg_temp.assert_true(
    v_unauthorized_blocked,
    'authenticated user cannot complete another user''s task'
  );
  perform pg_temp.assert_true(
    v_unauthenticated_blocked,
    'unauthenticated RPC call is rejected'
  );

  raise notice 'All authenticated-role runtime checks passed.';
end;
$auth_runtime_tests$;

rollback;
