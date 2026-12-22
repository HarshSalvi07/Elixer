-- 017_configure_coins_streaks_scheduler.sql
-- Configures the server-side maintenance schedule required for app-independent
-- coin expiry, expiry reminders, scheduled protected-break activation and daily
-- task generation.
--
-- pg_cron requires a privileged operator to enable the extension. This
-- migration deliberately does NOT attempt to install pg_cron and does NOT
-- silently continue when it is unavailable: it aborts with operator
-- instructions so a deployment cannot appear successful without a live job.
--
-- Operator steps before applying this migration to Elixer-Dev:
--   1. In the Supabase Dashboard for Elixer-Dev, open Integrations -> Cron (or
--      Database -> Extensions) and enable pg_cron. Alternatively, as a
--      privileged administrator in the postgres database:
--        create extension if not exists pg_cron with schema pg_catalog;
--        grant usage on schema cron to postgres;
--        grant all privileges on all tables in schema cron to postgres;
--   2. Resolve the local 013-015 version collision with existing remote
--      capacity migrations, then apply the renumbered POI/coins migrations and
--      this scheduler migration.
--   3. Verify with the queries documented in docs/poi-reconciliation-next-steps.md.
--
-- Supabase CLI runs each migration in its own transaction. This file has no
-- explicit BEGIN/COMMIT.

do $scheduler_precheck$
begin
  if not exists (
    select 1 from pg_extension where extname = 'pg_cron'
  ) then
    raise exception
      'pg_cron is not installed. Enable pg_cron in the Supabase Dashboard (Integrations -> Cron or Database -> Extensions) or as a privileged administrator (create extension if not exists pg_cron with schema pg_catalog; grant usage on schema cron to postgres; grant all privileges on all tables in schema cron to postgres;), then rerun migration 017.';
  end if;

  if to_regprocedure('cron.schedule(text,text,text)') is null then
    raise exception
      'pg_cron is installed but cron.schedule(text,text,text) is not accessible to the migration role. Ask a privileged administrator to grant usage on schema cron to postgres and grant all privileges on all tables in schema cron to postgres, then rerun migration 017.';
  end if;

  if to_regprocedure('cron.unschedule(bigint)') is null then
    raise exception
      'pg_cron is installed but cron.unschedule(bigint) is not accessible to the migration role. Ask a privileged administrator to grant access to the cron schema, then rerun migration 017.';
  end if;

  if to_regprocedure('public.elixer_run_scheduled_maintenance()') is null then
    raise exception
      'public.elixer_run_scheduled_maintenance() is missing. Apply migration 015 before migration 017.';
  end if;
end
$scheduler_precheck$;

create or replace function public.elixer_configure_maintenance_schedule()
returns bigint
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_job_id bigint;
  v_existing_job_id bigint;
  v_schedule text := '0 * * * *';
  v_command text := 'CALL public.elixer_run_scheduled_maintenance();';
begin
  if not exists (
    select 1 from pg_extension where extname = 'pg_cron'
  ) then
    raise exception
      'pg_cron is not installed. Enable pg_cron before configuring the Elixer maintenance schedule.';
  end if;

  if to_regprocedure('cron.schedule(text,text,text)') is null
    or to_regprocedure('cron.unschedule(bigint)') is null
  then
    raise exception
      'pg_cron cron schema functions are not accessible to this role.';
  end if;

  if to_regprocedure('public.elixer_run_scheduled_maintenance()') is null then
    raise exception
      'public.elixer_run_scheduled_maintenance() is missing. Apply migration 015 first.';
  end if;

  for v_existing_job_id in
    select jobid
    from cron.job
    where jobname = 'elixer-hourly-maintenance'
  loop
    perform cron.unschedule(v_existing_job_id);
  end loop;

  v_job_id := cron.schedule(
    'elixer-hourly-maintenance',
    v_schedule,
    v_command
  );

  if not exists (
    select 1
    from cron.job
    where jobid = v_job_id
      and jobname = 'elixer-hourly-maintenance'
      and schedule = v_schedule
      and command = v_command
      and active = true
  ) then
    raise exception
      'Failed to verify the elixer-hourly-maintenance cron job after scheduling.';
  end if;

  return v_job_id;
end;
$function$;

revoke all on function public.elixer_configure_maintenance_schedule()
  from public, anon, authenticated;

do $scheduler_configure$
begin
  perform public.elixer_configure_maintenance_schedule();
end
$scheduler_configure$;
