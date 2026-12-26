-- 017_coins_streaks_schema.sql
-- Elixer Coins, Task Rewards, Protected Break Days, Expiry Ledger and Streaks.
--
-- This migration is forward-only and additive. It does not modify or delete
-- existing POI or profile data. It adds the canonical persistence layer for:
--   * user local timezone (needed for local calendar days and weeks)
--   * centralized feature configuration (price, limits, expiry, reminders)
--   * task definitions and per-user daily task assignments
--   * idempotent task completion records
--   * coin wallet, coin batches, coin transaction ledger and spend allocations
--   * protected break reservations, usage and cancellation
--   * daily progress and streak records
--   * append-only user POI status history for historical obligations
--   * maintenance run audit logging
--   * in-app notifications
--
-- Supabase CLI runs each migration in its own transaction. This file has no
-- explicit BEGIN/COMMIT.

-- ---------------------------------------------------------------------------
-- 1. User timezone
-- ---------------------------------------------------------------------------
alter table public.user_profiles
  add column if not exists timezone text not null default 'UTC';

create or replace function public.elixer_validate_profile_timezone()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  if new.timezone is null or btrim(new.timezone) = '' then
    new.timezone := 'UTC';
    return new;
  end if;

  if not exists (
    select 1 from pg_timezone_names where name = new.timezone
  ) then
    raise exception 'Invalid timezone: %', new.timezone;
  end if;

  return new;
end;
$function$;

drop trigger if exists elixer_validate_profile_timezone on public.user_profiles;

create trigger elixer_validate_profile_timezone
before insert or update of timezone on public.user_profiles
for each row execute function public.elixer_validate_profile_timezone();

-- ---------------------------------------------------------------------------
-- 2. Centralized feature configuration
-- ---------------------------------------------------------------------------
create table if not exists public.app_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

insert into public.app_settings (key, value)
values
  ('protected_break_price_coins', '300'::jsonb),
  ('weekly_protected_break_limit', '2'::jsonb),
  ('coin_expiry_days', '14'::jsonb),
  ('coin_expiry_notification_days', '[3, 2, 1, 0]'::jsonb)
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- 3. Task definitions (authoritative task configuration and reward values)
-- ---------------------------------------------------------------------------
create table if not exists public.task_definitions (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  poi_id uuid not null references public.poi_catalogue(id) on delete cascade,
  title text not null,
  description text not null,
  is_mandatory boolean not null,
  reward_coins integer check (reward_coins is null or reward_coins > 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint task_definitions_title_not_empty check (length(btrim(title)) > 0),
  constraint task_definitions_description_not_empty check (length(btrim(description)) > 0)
);

create index if not exists idx_task_definitions_poi_active
  on public.task_definitions (poi_id)
  where is_active = true;

-- Rewards are optional configuration: null means no reward has been approved
-- for that task. When both tiers are configured for the same POI, mandatory
-- rewards must be strictly higher than optional rewards.
create or replace function public.elixer_validate_task_reward_tier()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_conflict text;
begin
  -- Serialize reward tier changes per POI so concurrent updates cannot both
  -- validate against stale values and leave optional >= mandatory.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(new.poi_id::text, 0)
  );

  if new.reward_coins is null then
    return new;
  end if;

  if new.is_mandatory then
    select t.code
    into v_conflict
    from public.task_definitions t
    where t.poi_id = new.poi_id
      and t.id is distinct from new.id
      and t.is_mandatory = false
      and t.reward_coins is not null
      and t.reward_coins >= new.reward_coins
    limit 1;
  else
    select t.code
    into v_conflict
    from public.task_definitions t
    where t.poi_id = new.poi_id
      and t.id is distinct from new.id
      and t.is_mandatory = true
      and t.reward_coins is not null
      and t.reward_coins <= new.reward_coins
    limit 1;
  end if;

  if v_conflict is not null then
    raise exception
      'Mandatory task rewards must be higher than optional task rewards for the same POI (conflicting task: %).',
      v_conflict;
  end if;

  return new;
end;
$function$;

drop trigger if exists elixer_validate_task_reward_tier on public.task_definitions;

create trigger elixer_validate_task_reward_tier
before insert or update of poi_id, is_mandatory, reward_coins on public.task_definitions
for each row execute function public.elixer_validate_task_reward_tier();

-- ---------------------------------------------------------------------------
-- 3a. User POI selection history (historical daily obligation snapshots)
-- ---------------------------------------------------------------------------
-- Daily obligations must be reconstructed from the POI selection status that
-- applied on each local date, not from the user's current selections. This
-- append-only history is populated by a trigger on user_pois and backfilled
-- once for pre-existing selections.
create table if not exists public.user_poi_status_history (
  id bigint generated by default as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  poi_id uuid not null references public.poi_catalogue(id) on delete restrict,
  status text not null check (
    status in (
      'selected',
      'active',
      'paused',
      'completed',
      'archived',
      'removed'
    )
  ),
  effective_date date not null,
  source text not null default 'trigger'
    constraint user_poi_status_history_source_valid
    check (source in ('trigger', 'backfill')),
  recorded_at timestamptz not null default now()
);

create index if not exists idx_user_poi_status_history_lookup
  on public.user_poi_status_history (
    user_id,
    poi_id,
    effective_date desc,
    id desc
  );

create index if not exists idx_user_poi_status_history_user_date
  on public.user_poi_status_history (user_id, effective_date);

-- ---------------------------------------------------------------------------
-- 4. Daily task assignments (snapshotted configuration per user and local date)
-- ---------------------------------------------------------------------------
create table if not exists public.user_daily_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  task_definition_id uuid not null references public.task_definitions(id) on delete restrict,
  task_date date not null,
  title text not null,
  is_mandatory boolean not null,
  reward_coins integer check (reward_coins is null or reward_coins > 0),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint user_daily_tasks_unique_assignment
    unique (user_id, task_definition_id, task_date)
);

create index if not exists idx_user_daily_tasks_user_date
  on public.user_daily_tasks (user_id, task_date);

-- ---------------------------------------------------------------------------
-- 5. Task completions (one authoritative completion per assigned task)
-- ---------------------------------------------------------------------------
create table if not exists public.task_completions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  user_daily_task_id uuid not null unique
    references public.user_daily_tasks(id) on delete cascade,
  task_date date not null,
  is_mandatory boolean not null,
  reward_coins integer check (reward_coins is null or reward_coins > 0),
  completed_at timestamptz not null default now()
);

create index if not exists idx_task_completions_user_date
  on public.task_completions (user_id, task_date);

-- ---------------------------------------------------------------------------
-- 6. Coin wallet and audit ledger
-- ---------------------------------------------------------------------------
create table if not exists public.coin_wallets (
  user_id uuid primary key references auth.users(id) on delete cascade,
  available_balance integer not null default 0 check (available_balance >= 0),
  total_earned integer not null default 0 check (total_earned >= 0),
  total_spent integer not null default 0 check (total_spent >= 0),
  total_expired integer not null default 0 check (total_expired >= 0),
  total_refunded integer not null default 0 check (total_refunded >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.coin_batches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  source_type text not null,
  source_id uuid not null,
  earned_amount integer not null check (earned_amount > 0),
  remaining_amount integer not null
    check (remaining_amount >= 0 and remaining_amount <= earned_amount),
  earned_at timestamptz not null default now(),
  expires_at timestamptz not null,
  status text not null default 'active'
    check (status in ('active', 'expired')),
  expired_at timestamptz,
  created_at timestamptz not null default now(),
  constraint coin_batches_source_unique unique (source_type, source_id),
  constraint coin_batches_expiry_after_earned check (expires_at > earned_at)
);

create index if not exists idx_coin_batches_user_expiry
  on public.coin_batches (user_id, expires_at, id)
  where status = 'active';

create table if not exists public.coin_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  transaction_type text not null check (
    transaction_type in (
      'mandatory_task_reward',
      'optional_task_reward',
      'protected_break_purchase',
      'protected_break_refund',
      'refund_expired_coins',
      'coin_expiry'
    )
  ),
  amount integer not null check (amount <> 0),
  balance_after integer not null check (balance_after >= 0),
  source_type text,
  source_id uuid,
  description text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_coin_transactions_user_created
  on public.coin_transactions (user_id, created_at desc);

create unique index if not exists coin_transactions_idempotency_idx
  on public.coin_transactions (transaction_type, source_type, source_id)
  where source_type is not null and source_id is not null;

create table if not exists public.coin_transaction_allocations (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null references public.coin_transactions(id) on delete cascade,
  batch_id uuid not null references public.coin_batches(id) on delete cascade,
  amount integer not null check (amount > 0),
  allocation_type text not null check (
    allocation_type in ('spend', 'refund_restore', 'refund_expired')
  ),
  created_at timestamptz not null default now(),
  constraint coin_transaction_allocations_unique
    unique (transaction_id, batch_id, allocation_type)
);

create index if not exists idx_coin_transaction_allocations_transaction
  on public.coin_transaction_allocations (transaction_id);

-- ---------------------------------------------------------------------------
-- 7. Protected break days
-- ---------------------------------------------------------------------------
create table if not exists public.protected_breaks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  break_date date not null,
  week_start_date date not null,
  status text not null check (status in ('scheduled', 'used', 'cancelled')),
  price_coins integer not null check (price_coins > 0),
  purchase_transaction_id uuid not null
    references public.coin_transactions(id) on delete restrict,
  refund_transaction_id uuid
    references public.coin_transactions(id) on delete restrict,
  purchased_at timestamptz not null default now(),
  used_at timestamptz,
  cancelled_at timestamptz,
  refunded_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index if not exists protected_breaks_active_date_unique
  on public.protected_breaks (user_id, break_date)
  where status in ('scheduled', 'used');

create index if not exists idx_protected_breaks_user_week
  on public.protected_breaks (user_id, week_start_date, status);

-- ---------------------------------------------------------------------------
-- 8. Streak records, daily progress and notifications
-- ---------------------------------------------------------------------------
create table if not exists public.streak_records (
  user_id uuid primary key references auth.users(id) on delete cascade,
  current_streak integer not null default 0 check (current_streak >= 0),
  best_streak integer not null default 0 check (best_streak >= 0),
  last_qualifying_date date,
  tracking_started_on date,
  last_task_generation_date date,
  -- First local date whose daily obligations are backed by trustworthy POI
  -- status history. Dates before this boundary are pre-history and must never
  -- be interpreted as fabricated successes or failures.
  trusted_history_started_on date,
  -- Qualifying streak carried into trusted_history_started_on from legacy data
  -- that predates trustworthy POI history. Frozen baseline for recalculation.
  carried_current_streak integer not null default 0
    check (carried_current_streak >= 0),
  carried_last_qualifying_date date,
  updated_at timestamptz not null default now()
);

create table if not exists public.daily_progress (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  progress_date date not null,
  status text not null check (
    status in ('completed', 'protected', 'pending', 'broken', 'no_tasks')
  ),
  mandatory_total integer not null default 0 check (mandatory_total >= 0),
  mandatory_completed integer not null default 0 check (mandatory_completed >= 0),
  optional_total integer not null default 0 check (optional_total >= 0),
  optional_completed integer not null default 0 check (optional_completed >= 0),
  streak_after integer not null default 0 check (streak_after >= 0),
  protected_break_id uuid references public.protected_breaks(id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint daily_progress_unique_day unique (user_id, progress_date)
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  notification_type text not null check (
    notification_type in ('coin_expiry_reminder')
  ),
  title text not null,
  body text not null,
  data jsonb not null default '{}'::jsonb,
  dedupe_key text not null unique,
  scheduled_for timestamptz not null default now(),
  delivered_at timestamptz,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_notifications_user_created
  on public.notifications (user_id, created_at desc);

-- ---------------------------------------------------------------------------
-- 8a. Scheduled maintenance run audit log
-- ---------------------------------------------------------------------------
create table if not exists public.elixer_maintenance_runs (
  id uuid primary key default gen_random_uuid(),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null check (status in ('running', 'succeeded', 'failed')),
  expired_batches integer not null default 0 check (expired_batches >= 0),
  reminders_created integer not null default 0 check (reminders_created >= 0),
  breaks_activated integer not null default 0 check (breaks_activated >= 0),
  users_processed integer not null default 0 check (users_processed >= 0),
  error_message text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_elixer_maintenance_runs_started
  on public.elixer_maintenance_runs (started_at desc);

-- ---------------------------------------------------------------------------
-- 9. Row Level Security (enabled here; policies/grants live in migration 018)
-- ---------------------------------------------------------------------------
alter table public.app_settings enable row level security;
alter table public.task_definitions enable row level security;
alter table public.user_poi_status_history enable row level security;
alter table public.user_daily_tasks enable row level security;
alter table public.task_completions enable row level security;
alter table public.coin_wallets enable row level security;
alter table public.coin_batches enable row level security;
alter table public.coin_transactions enable row level security;
alter table public.coin_transaction_allocations enable row level security;
alter table public.protected_breaks enable row level security;
alter table public.streak_records enable row level security;
alter table public.daily_progress enable row level security;
alter table public.notifications enable row level security;
alter table public.elixer_maintenance_runs enable row level security;
