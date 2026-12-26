# POI and Coins Migration Reconciliation Next Steps

Last updated: 2026-12-24
Branch: `dev` (integrated from `feat/poi-management`)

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
- Local migrations `016`–`020` were applied to Elixer-Dev on 2026-12-24 after
  explicit approval, with remote `pg_cron` enabled first. Migration history rows
  `016`–`020` are recorded with their versions/names (`statements = NULL`).
  Remote capacity migrations `004`–`015` were preserved; production was not
  modified. The former local `013`–`017` chain was renumbered forward-only to
  `016`–`020` during `dev` integration so it no longer collides with applied
  remote capacity migrations `013`–`015`.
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
- `018` no longer attempts silent pg_cron setup. `020` requires pg_cron to be
  enabled first, configures the hourly `elixer-hourly-maintenance` job through
  `public.elixer_configure_maintenance_schedule()` to run
  `CALL public.elixer_run_scheduled_maintenance();`, verifies the `cron.job`
  row, and fails loudly if pg_cron is unavailable.
- Remote POI schema state was inspected read-only on 2026-12-22 and is
  compatible with migration `016`'s preflight:
  - `poi_catalogue` and `user_pois` columns, types, constraints, indexes, FKs,
    and ownership policies match the recognized canonical/historical forms.
  - Data counts are `poi_catalogue = 7`, `user_pois = 10`; no duplicate
    catalogue names, no duplicate `(user_id, poi_id)` rows, no unsupported
    status/priority values, and no inactive selected POIs were found.
  - The `user_pois_capacity_eval_lock` trigger and capacity/workload functions
    are present and preserved by `016`. Remote updated-at trigger functions for
    POI tables are absent and would be created by `016`.
  - Remote table grants include Supabase default non-data privileges
    (`MAINTAIN`, `REFERENCES`, `TRIGGER`, `TRUNCATE`) for `authenticated`;
    `016` now recognizes and revokes those while still aborting on unexpected
    DML, `anon`, `PUBLIC`, other-role, or column grants.
- Mandatory/optional reward validation was hardened: tier changes are serialized
  per POI with an advisory transaction lock so concurrent updates cannot leave
  optional >= mandatory, and the SQL verification suite covers equal, above, and
  below reward conflicts. The seed migration now preserves any configured
  `reward_coins` on conflict instead of resetting rewards to NULL.
- Local SQL verification was executed on 2026-12-22 in a disposable Docker
  container (`supabase/postgres:17.4.1.075`, `elixer-sql-test`) against a local
  database only. Exact local chain: reset `public`; apply `001`–`003`; apply
  `016`–`020` in the container's `postgres` database (the image's `pg_cron` is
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
  error details. Temporary jobs and fixtures were removed. No remote writes had
  been performed at that time; the authorized Elixer-Dev deployment followed on
  2026-12-24.
- Remote deployment and runtime verification on 2026-12-24 (Elixer-Dev only):
  operator enabled `pg_cron` 1.6.4; migrations `016`–`020` were applied and all
  five version/name rows were confirmed. Remote verification confirmed 14 active
  task definitions, 4 seed settings, 12 POI history rows, 12 preserved `user_pois`,
  RLS/grants, and the active `elixer-hourly-maintenance` job (`0 * * * *`, database
  `postgres`). A temporary pg_cron job executed the exact
  `CALL public.elixer_run_scheduled_maintenance()` command and recorded two
  `succeeded` cron runs plus durable successful maintenance audit rows; the probe
  job, run history, audit rows, and coin/break/notification test fixtures were
  removed. Expo web runtime tests on the dedicated Elixer-Dev test account
  exercised task completion, streak display, coin balance/batches/transactions,
  expiry notification mark-read, scheduled protected-break purchase, and
  cancellation/refund. The authenticated RPC/RLS boundary was also exercised:
  anonymous RPC/table access was rejected, the account saw only its own rows
  (despite 3 wallet rows existing), and direct reads of `app_settings` or
  `elixer_maintenance_runs` plus wallet PATCH writes were denied. The test
  account retains 4 generated tasks and 2 completed mandatory tasks (streak 1,
  best 1); its coin fixture was cleaned up back to 0 balance with 0 batches,
  breaks, notifications, and transactions.
- Natural scheduler execution on Elixer-Dev (2026-12-24, permanent job only):
  the 16:00 UTC run of `elixer-hourly-maintenance` succeeded in
  `cron.job_run_details` (jobid 1, runid 3, started `16:00:00.150` UTC, ended
  `16:00:00.564` UTC, return `CALL`). The corresponding durable audit row
  `ab42e071-9651-44db-921c-62090f19fa18` is `succeeded` with
  `expired_batches=0`, `reminders_created=0`, `breaks_activated=0`,
  `users_processed=0`, and no error. The job remains active and is the only
  `cron.job` row; one run-detail row and one audit row exist with no errors or
  duplicate/unexpected job state.
- Final verification on 2026-12-24 (fresh disposable local container only, not
  Elixer-Dev/production): `supabase/postgres:17.4.1.075` applied local chain
  `001`–`003` + `016`–`020` (with local `pg_cron` 1.6 enabled, `dblink`, and a
  disposable low-privilege concurrency login), then all four SQL suites passed:
  `coins_streaks.test.sql` 274 assertions, authenticated 12, scheduler 21,
  concurrency 59; no FAIL/assertion errors. Post-test fixture counts were zero
  for `auth.users`, all coin/break/notification tables, and maintenance runs.
  TypeScript exited 0; Jest passed 9 suites / 66 tests; Expo web export succeeded
  with 24 bundles and 20 assets; Vitest passed 300 tests with the known Windows
  executable-mode failure in `localMigrationStrategy.test.ts`; Expo ESLint
  reported 10 pre-existing errors and 18 warnings in unrelated unchanged lines
  and its auto-generated `apps/mobile/eslint.config.js` was removed afterward.
  Native Android/iOS runtime testing could not run on this Windows host: no
  Android SDK/adb/emulator/AVD or connected device is installed, and no
  Xcode/iOS toolchain exists on Windows. Native Metro JS exports still succeeded
  for both `--platform android` and `--platform ios` (one bundle each).
- Historical mobile verification on 2026-12-22 (earlier workspace state):
  TypeScript typecheck passed; Jest passed 19 suites / 202 tests; Expo lint
  reported 0 errors and 36 warnings at that time. The final 2026-12-24 full lint
  result is recorded above (10 pre-existing errors, 18 warnings).

## Prepared local migrations (integrated into dev as 016–020)

| Local file | Source file | Purpose |
| --- | --- | --- |
| `016_align_poi_schema.sql` | `004_align_poi_schema.sql` | POI schema, RLS, trigger, unique, FK, and ACL reconciliation. |
| `017_coins_streaks_schema.sql` | `005_coins_streaks_schema.sql` | Timezone, settings, task, coin ledger, protected break, streak/baseline carry, daily progress, and notification tables plus reward-tier trigger. |
| `018_coins_streaks_functions.sql` | `006_coins_streaks_functions.sql` | RPCs, expiry, FIFO spending, refunds, POI history reconstruction, streak cutover/DST-safe recalculation, maintenance audit logging, RLS/grants. |
| `019_seed_coins_streaks_config.sql` | `007_seed_coins_streaks_config.sql` | App settings and initial task definitions (rewards remain NULL pending approval), preserving configured rewards on conflict. |
| `020_configure_coins_streaks_scheduler.sql` | new | Requires operator-enabled pg_cron, configures and verifies the hourly `elixer-hourly-maintenance` job, fails loudly when unavailable. |

Remote read-only inspection on 2026-12-22 found applied versions `013`–`015`
with different capacity migration names
(`dynamic_capacity_evaluation_approval`,
`dynamic_capacity_constraints_and_snapshot_integrity`,
`capacity_approval_compatibility_and_snapshot_integrity`). Remote `013`–`015`
must not be replaced or rewritten. The local chain was renumbered to `016`–`020`,
the first versions not present remotely, and was applied to Elixer-Dev on
2026-12-24 after explicit approval.

## Remaining follow-ups

1. Decide whether to backfill `statements` on migration-history rows `016`–`020`
   (currently `NULL`) if audit tooling requires full statement history. Versions
   and names are recorded and the schema is applied.
2. Native Android and iOS smoke tests remain unperformed because the required
   SDK, emulator/simulator, device, and macOS/Xcode tooling are unavailable on
   this host; browser runtime tests are recorded above.
3. Existing ESLint baseline errors/warnings in unrelated code remain (10 errors,
   18 warnings on the final run); address separately if lint becomes a required
   gate.
