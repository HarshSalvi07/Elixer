# POI and Coins Migration Reconciliation Next Steps

Last updated: 2026-12-22
Branch: `feat/poi-management`

## Current state

- Authorized target: Elixer-Dev (`rgsgcusekwrjzcdgyfze`). The Supabase CLI
  labels this linked project "production", but the name/ref match Elixer-Dev.
  Production `huejnujlxzvwslrrmrxs` is strictly prohibited.
- Remote migration versions `001`–`015` are applied (fresh read-only inspection
  on 2026-12-22). Versions `004`–`015` are capacity/workload migrations and must
  not be replaced or repaired. In particular, remote `013`–`015` are
  `dynamic_capacity_evaluation_approval`,
  `dynamic_capacity_constraints_and_snapshot_integrity`, and
  `capacity_approval_compatibility_and_snapshot_integrity`.
- Local baseline migrations `001`–`003` match the remote baseline.
- Local migrations `013`–`017` are prepared but not applied, staged, or
  committed. They were originally renumbered forward-only from `004`–`007` to
  avoid remote `004`–`012`, plus migration `017` for the maintenance scheduler.
  Local `013`–`015` now collide by version with remote capacity migrations and
  must be renumbered/reconciled before any remote application; local `016`–`017`
  are the only version numbers not present remotely.
- Historical daily obligations are reconstructed from the append-only
  `public.user_poi_status_history` table (populated by trigger on `user_pois`
  and backfilled for existing selections), so removing or archiving a POI no
  longer erases missed-day obligations. `elixer_backfill_poi_history()` marks
  backfilled rows `source = 'backfill'` and makes them effective on the
  migration's local date; they do not invent a transition date from
  `updated_at`/`created_at`. For legacy selections, trustworthy history begins
  on that backfill effective date; earlier dates are pre-history and are not
  evaluated as fabricated obligations or no-POI days. `streak_records` now
  records `trusted_history_started_on`, `carried_current_streak`, and
  `carried_last_qualifying_date`: legacy streaks/best streaks are preserved
  across the cutover, broken pre-history progress disproves an inconsistent
  carried streak, and recalculation replaces only trusted-window days from
  `max(tracking_started_on, trusted_history_started_on)` using DST-safe calendar
  date iteration.
- Missing, blank, or unrecognized stored timezones fall back deterministically
  to `UTC` in local-date calculations while profile writes remain validated.
- Late POI additions generate their tasks under current behavior: added
  mandatory tasks count toward the day's pending/completed obligations, while
  an already-active protected break keeps the day protected. Same-day late
  addition policy (including whether late mandatory tasks should reopen a
  completed day) still requires explicit product-owner confirmation.
- Task generation and streak recalculation fail loudly if a current `user_pois`
  row has no history row, rather than silently generating no obligations. A
  genuine user with no POIs has no history rows and remains a valid `no_tasks`
  day, so incomplete history is distinguishable from a genuine no-POI day.
  Same-day POI removal/archive/pause reconciles only uncompleted optional
  assignments; already-assigned mandatory obligations, completed tasks, and all
  historical tasks remain intact.
- `user_pois` has a BEFORE INSERT / UPDATE OF `poi_id` trigger rejecting new or
  repointed selections to inactive `poi_catalogue` entries while still allowing
  status/field updates on existing selections whose catalogue entry later became
  inactive.
- `elixer_run_maintenance()` is the in-transaction function entrypoint,
  serialized with an advisory transaction lock and audited in
  `public.elixer_maintenance_runs` (including failures). The pg_cron job calls
  the separate transaction-controlling procedure
  `CALL public.elixer_run_scheduled_maintenance()`, which records durable
  success/failure audit rows and re-raises failures for pg_cron visibility.
  Failed runs record `status = 'failed'`, `finished_at`, and `error_message`;
  retries preserve the failed record and do not duplicate rewards, expiry
  entries, notifications, or protected-break activation.
- `015` no longer attempts silent pg_cron setup. `017` requires pg_cron to be
  enabled first, configures the hourly `elixer-hourly-maintenance` job through
  `public.elixer_configure_maintenance_schedule()` to run
  `CALL public.elixer_run_scheduled_maintenance();`, verifies the `cron.job`
  row, and fails loudly if pg_cron is unavailable.
- Remote POI schema state was inspected read-only on 2026-12-22 and is
  compatible with migration `013`'s preflight:
  - `poi_catalogue` and `user_pois` columns, types, constraints, indexes, FKs,
    and ownership policies match the recognized canonical/historical forms.
  - Data counts are `poi_catalogue = 7`, `user_pois = 10`; no duplicate
    catalogue names, no duplicate `(user_id, poi_id)` rows, no unsupported
    status/priority values, and no inactive selected POIs were found.
  - The `user_pois_capacity_eval_lock` trigger and capacity/workload functions
    are present and preserved by `013`. Remote updated-at trigger functions for
    POI tables are absent and would be created by `013`.
  - Remote table grants include Supabase default non-data privileges
    (`MAINTAIN`, `REFERENCES`, `TRIGGER`, `TRUNCATE`) for `authenticated`;
    `013` now recognizes and revokes those while still aborting on unexpected
    DML, `anon`, `PUBLIC`, other-role, or column grants.
- Mandatory/optional reward validation was hardened: tier changes are serialized
  per POI with an advisory transaction lock so concurrent updates cannot leave
  optional >= mandatory, and the SQL verification suite covers equal, above, and
  below reward conflicts. The seed migration now preserves any configured
  `reward_coins` on conflict instead of resetting rewards to NULL.
- Local SQL verification was executed on 2026-12-22 in a disposable Docker
  container (`supabase/postgres:17.4.1.075`, `elixer-sql-test`) against a local
  database only. Exact local chain: reset `public`; apply `001`–`003`; apply
  `013`–`017` in the container's `postgres` database (the image's `pg_cron` is
  configured for that database); manually grant local schema usage on `public`
  to `authenticated`/`anon` for authenticated-role checks and install `dblink`
  in `public` for concurrency checks. This did not reproduce remote migrations
  `004`–`015`, remote capacity/workload objects, remote auth/PostgREST services,
  or production grants/extensions, so the local database is not identical to
  Elixer-Dev.
  `supabase/tests/coins_streaks.test.sql` passed **274 assertions**, including
  historical cutover preservation, timezone/DST boundaries, late POI additions,
  and app-independent maintenance. `supabase/tests/coins_streaks_authenticated.test.sql`
  passed **12** local authenticated-role checks covering task retrieval, task
  completion, coin balance retrieval, protected-break purchase/cancellation,
  RLS isolation, and unauthenticated rejection. This is a local database-role
  simulation, not a full Expo -> Supabase Auth/PostgREST runtime smoke test.
  `supabase/tests/coins_streaks_maintenance_scheduler.test.sql` passed **21
  assertions** covering durable failed/successful scheduled-maintenance audits
  and retry behavior. `supabase/tests/coins_streaks_concurrency.test.sql` passed
  **59 assertions** using independent dblink sessions, covering concurrent task
  completion, duplicate rewards, coin spending, protected-break
  activation/cancellation, the weekly protected-break limit, expiry, and task
  generation. A local pg_cron check scheduled temporary jobs that ran
  `CALL public.elixer_run_scheduled_maintenance()`: the success run produced a
  `succeeded` cron run and audit row, and a controlled missing-POI-history
  failure produced a `failed` cron run plus a durable `failed` audit row with
  error details. Temporary jobs and fixtures were removed. No remote writes have
  been performed.
- Mobile verification on 2026-12-22: TypeScript typecheck passed; Jest passed
  19 suites / 202 tests; Expo lint passed with 0 errors and 36 warnings. The
  warnings are pre-existing outside the migration changes, and the generated
  `apps/mobile/eslint.config.js` remains untracked.

## Prepared local migrations (version conflict to resolve)

| Local file | Source file | Purpose |
| --- | --- | --- |
| `013_align_poi_schema.sql` | `004_align_poi_schema.sql` | POI schema, RLS, trigger, unique, FK, and ACL reconciliation; local version `013` collides with remote capacity migration `013` and requires renumbering. |
| `014_coins_streaks_schema.sql` | `005_coins_streaks_schema.sql` | Timezone, settings, task, coin ledger, protected break, streak/baseline carry, daily progress, and notification tables plus reward-tier trigger. |
| `015_coins_streaks_functions.sql` | `006_coins_streaks_functions.sql` | RPCs, expiry, FIFO spending, refunds, POI history reconstruction, streak cutover/DST-safe recalculation, maintenance audit logging, RLS/grants. |
| `016_seed_coins_streaks_config.sql` | `007_seed_coins_streaks_config.sql` | App settings and initial task definitions (rewards remain NULL pending approval), preserving configured rewards on conflict. |
| `017_configure_coins_streaks_scheduler.sql` | new | Requires operator-enabled pg_cron, configures and verifies the hourly `elixer-hourly-maintenance` job, fails loudly when unavailable. |

Remote read-only inspection on 2026-12-22 found applied versions `013`–`015`
with different capacity migration names
(`dynamic_capacity_evaluation_approval`,
`dynamic_capacity_constraints_and_snapshot_integrity`,
`capacity_approval_compatibility_and_snapshot_integrity`). Local `013`–`015`
therefore collide by version and cannot be applied to Elixer-Dev as-is; do not
replace or rewrite remote `013`–`015`. Local `016`–`017` are the only version
numbers not present remotely.

## Remaining steps

1. Operator prerequisite for Elixer-Dev: remote `pg_cron` is not installed and
   schema `cron` is absent (checked read-only on 2026-12-22). Enable pg_cron in
   the Supabase Dashboard (Integrations -> Cron or Database -> Extensions), or
   as a privileged administrator run `create extension if not exists pg_cron
   with schema pg_catalog; grant usage on schema cron to postgres; grant all
   privileges on all tables in schema cron to postgres;`. Verify `cron.job` is
   accessible. Remote `postgres` is not a superuser; `supabase_admin` is.
2. Local disposable database verification (completed 2026-12-22): local chain
   `001`–`003` + `013`–`017` applied in the disposable `postgres` database, and
   all four SQL suites passed in the local Docker container:
   `coins_streaks.test.sql` (274 assertions),
   `coins_streaks_authenticated.test.sql` (12 assertions),
   `coins_streaks_maintenance_scheduler.test.sql` (21 assertions), and
   `coins_streaks_concurrency.test.sql` (59 assertions). Local pg_cron execution
   of `CALL public.elixer_run_scheduled_maintenance()` was also verified for
   both durable success and controlled-failure audit paths. Repeat in an approved
   environment before relying on the result for Elixer-Dev.
3. Obtain explicit product-owner approval before applying any local forward
   migrations to Elixer-Dev. First resolve the `013`–`015` version collision:
   remote already has capacity migrations at versions `013`–`015` with different
   names; do not repair or rewrite remote `004`–`015`. Renumber the local POI/coins
   chain after product-owner confirmation, then verify only the new version
   numbers are pending. No remote writes have been performed.
4. After approval, verify post-migration state: POI ACLs/triggers/policies,
   preserved capacity tables/functions/trigger, coins tables/RLS/grants,
   reward-tier trigger, `user_poi_status_history` trigger/backfill, and the
   hourly `elixer-hourly-maintenance` job:
   `select jobid, jobname, schedule, command, active from cron.job where jobname = 'elixer-hourly-maintenance';`
   Confirm recent runs in `public.elixer_maintenance_runs` and
   `cron.job_run_details`. If pg_cron cannot be enabled, deployment is blocked
   rather than silently unscheduled.
5. Run the SQL verification suite in an approved environment and record output.
6. Perform authenticated runtime smoke tests: sign in, `elixer_sync_state`,
   `elixer_get_overview`, task completion and reward crediting, protected break
   purchase/cancel/refund, expiry behavior, notification read, and cross-user/
   unauthenticated access denial. Local database-role checks completed on
   2026-12-22 (12 assertions), but full Expo -> Supabase Auth/PostgREST runtime
   smoke testing remains pending because no local Supabase API/Expo runtime is
   configured and Elixer-Dev/production are out of scope.
7. Mobile checks completed locally on 2026-12-22: TypeScript passed, Jest passed
   19 suites / 202 tests, and Expo lint passed with 0 errors and 36 pre-existing
   warnings outside this work.
