# Elixer Project Context

Last updated: 2026-12-24
Branch: `dev` (integrated from `feat/poi-management`)

## Purpose

Elixer is a personal evolution platform. Its mobile application lets a user
choose growth domains ("POIs"), then track baseline, target, priority, and
status for each chosen domain.

## Current stack

- Expo / React Native mobile app in `apps/mobile`
- TypeScript, Expo Router, Supabase JS client
- Supabase Postgres migrations in `supabase/migrations`
- Jest + `jest-expo` + React Native Testing Library in the mobile workspace

## POI domain model

Canonical catalogue table: `public.poi_catalogue`

- `id`, `name`, `description`, `category`, `is_active`
- `created_at`, `updated_at`

Canonical user selection table: `public.user_pois`

- `id`, `user_id`, `poi_id`
- `baseline`, `target`
- `priority`: `low | medium | high`
- `status`: `selected | active | paused | completed | archived`
- `created_at`, `updated_at`
- Unique `(user_id, poi_id)`
- `user_id -> auth.users(id) ON DELETE CASCADE`
- `poi_id -> poi_catalogue(id) ON DELETE RESTRICT`

RLS is enabled on both tables. Authenticated users can read active catalogue
rows and can create/read/update/delete only their own selections. Catalogue
writes are intentionally not exposed to regular authenticated users.

## Migration history

Baseline migrations (applied remotely through version `003`):

- `001_create_user_profiles.sql`
- `002_create_poi_management.sql`
- `003_seed_poi_catalogue.sql`

Elixer-Dev already has remote capacity/workload migrations at versions
`004`–`015`. The former local `004`–`007` files were unapplied and were
renumbered forward-only during `dev` integration to avoid colliding with the
applied capacity migrations:

- `016_align_poi_schema.sql` (was `004_align_poi_schema.sql`, later `013_...`)
- `017_coins_streaks_schema.sql` (was `005_coins_streaks_schema.sql`, later `014_...`)
- `018_coins_streaks_functions.sql` (was `006_coins_streaks_functions.sql`, later `015_...`)
- `019_seed_coins_streaks_config.sql` (was `007_seed_coins_streaks_config.sql`, later `016_...`)
- `020_configure_coins_streaks_scheduler.sql` (new; pg_cron maintenance job; later `017_...`)

Fresh read-only inspection on 2026-12-22 found that remote versions `013`–`015`
are occupied by capacity migrations with different names
(`dynamic_capacity_evaluation_approval`,
`dynamic_capacity_constraints_and_snapshot_integrity`,
`capacity_approval_compatibility_and_snapshot_integrity`). Remote `013`–`015`
must not be repaired, replaced, or rewritten. The local `016`–`020` chain was
applied to Elixer-Dev on 2026-12-24 after explicit approval and operator
enablement of remote `pg_cron`; production was not modified. Migration-history
rows `016`–`020` are recorded with versions/names but `statements = NULL`.
Seeded task rewards in `019` remain `NULL` until product-approved reward values
are configured; do not invent reward amounts or weaken mandatory/optional tier
validation.

The abandoned duplicate `002_create_poi_tables.sql` was moved out of the active
migration directory to `supabase/legacy/`. It must not be applied.

`016_align_poi_schema.sql` is a forward-only reconciliation migration. It is
designed to preserve existing data and remote capacity/workload objects (such
as the `user_pois` capacity evaluation lock trigger) and abort when it encounters
an unrecognized schema, policy, trigger, foreign key, or privilege configuration.
Known Supabase default non-data table privileges granted to `authenticated`
(`MAINTAIN`, `REFERENCES`, `TRIGGER`, `TRUNCATE`) are normalized away.

## Application POI services

Canonical service:

- `apps/mobile/src/services/poi/poi.service.ts`
- `apps/mobile/src/services/poi/poi.types.ts`

The service resolves the authenticated Supabase session before ownership-scoped
reads or mutations. It exposes:

- `getActivePOICatalogue`
- `getUserPOISelections`
- `addUserPOISelection`
- `updateUserPOISelection` (partial update)
- `removeUserPOISelection`

Alternate POI service files are retained for compatibility and have no
application consumers; the canonical service above is the single application
path.

## Coins and streaks domain

Migrations `017`–`020` add coins, daily tasks, protected breaks, streak
progress, notifications, and maintenance auditing.

- `user_poi_status_history` is append-only and records `selected`, `active`,
  `paused`, `completed`, `archived`, and `removed` transitions by local date.
  `elixer_backfill_poi_history()` marks backfilled rows `source = 'backfill'`
  and makes them effective on the migration's local date rather than inventing
  a transition at `updated_at`/`created_at`. For legacy selections, trustworthy
  history begins on that backfill effective date; earlier dates are pre-history
  and are not evaluated as fabricated obligations or as no-POI days.
- `streak_records.trusted_history_started_on` freezes that cutover boundary and
  `carried_current_streak` / `carried_last_qualifying_date` preserve qualifying
  pre-history streaks without inventing daily progress. A broken pre-history
  day disproves an inconsistent stored carried streak; recalculations always
  replace only trusted-window days from `max(tracking_started_on,
  trusted_history_started_on)` and iterate calendar dates without DST gaps or
  duplicates. Existing best-streak values are never reduced.
- Missing, blank, or unrecognized stored timezones fall back deterministically
  to `UTC` in local-date functions; profile writes remain validated/rejected by
  the timezone trigger.
- Task generation and streak recalculation fail loudly when a current
  `user_pois` row has no matching history row. A genuine user with no POIs has
  no history rows and remains a valid `no_tasks` day, so incomplete history is
  distinguishable from a genuine no-POI day.
- `elixer_ensure_tasks_for_date` reconciles today's uncompleted optional
  assignments after same-day POI removal/archive/status changes. Already-assigned
  mandatory obligations, completed tasks, and all historical assignments remain
  untouched so POI changes cannot bypass the mandatory-task streak rule.
- Coin rewards in `019` remain `NULL` pending product approval; the schema
  preserves configured values on conflict.
- `elixer_run_maintenance()` is the in-transaction maintenance function entrypoint,
  serialized and audited in `elixer_maintenance_runs`; failed runs record
  `status = 'failed'`, `finished_at`, and `error_message`. The pg_cron job
  calls the separate transaction-controlling procedure
  `CALL public.elixer_run_scheduled_maintenance()`, which owns commit/rollback
  boundaries so success and failure audit rows persist. `020` configures the
  hourly `elixer-hourly-maintenance` pg_cron job and fails if pg_cron is
  unavailable. On Elixer-Dev (2026-12-24), `pg_cron` 1.6.4 is enabled and the
  job is active (`0 * * * *`, database `postgres`). The exact scheduled procedure
  was confirmed by a temporary pg_cron job; the probe artifacts were removed. The
  permanent job then executed naturally at 16:00 UTC: `cron.job_run_details`
  recorded jobid 1, runid 3 as `succeeded` (`CALL`, 16:00:00.150–16:00:00.564 UTC)
  and audit row `ab42e071-9651-44db-921c-62090f19fa18` recorded `succeeded` with
  zero expired/reminder/break counters and no error. One active job remains.

## Testing

Commands:

```powershell
cmd /c npm test --workspace @elixer/mobile -- --runInBand
& .\node_modules\.bin\tsc.cmd --noEmit -p apps/mobile/tsconfig.json
cmd /c npm run lint --workspace @elixer/mobile
```

React Native Testing Library v14 has async `render` and `fireEvent`; tests must
await them.

Local SQL verification was executed on 2026-12-22 in a disposable Docker
container (`supabase/postgres:17.4.1.075`, `elixer-sql-test`) against a local
database only. Exact local chain:

- Reset local `public` schema.
- Applied baseline migrations `001_create_user_profiles.sql`,
  `002_create_poi_management.sql`, `003_seed_poi_catalogue.sql`, then
  `016_align_poi_schema.sql`, `017_coins_streaks_schema.sql`,
  `018_coins_streaks_functions.sql`, `019_seed_coins_streaks_config.sql`, and
  `020_configure_coins_streaks_scheduler.sql` in the container's `postgres`
  database, where the image has `pg_cron` installed and configured. (`pg_cron`
  refuses installation in any other database unless `cron.database_name` is
  changed.) The `auth` schema/functions (`auth.users`, `auth.uid`) were
  supplied by the Supabase Postgres image.
- For authenticated-role runtime checks, manually granted local schema usage:
  `grant usage on schema public to authenticated; grant usage on schema public
  to anon;`. Installed `dblink` in `public` for the multi-session concurrency
  suite.

This local database is not identical to Elixer-Dev: it did not reproduce remote
migrations `004`–`015`, remote capacity/workload objects, remote auth/PostgREST
services, or production grants/extensions. Local SQL suite results:
`supabase/tests/coins_streaks.test.sql` passed **274 assertions**, including
historical cutover preservation, timezone/DST boundaries, late POI additions,
and app-independent maintenance behavior. Authenticated-role runtime checks in
`supabase/tests/coins_streaks_authenticated.test.sql` passed **12 assertions**
covering task retrieval, task completion, coin balance retrieval, protected-break
purchase/cancellation, RLS isolation, and unauthenticated rejection. This is a
local database-role simulation, not a full Expo -> Supabase Auth/PostgREST
runtime smoke test. `supabase/tests/coins_streaks_maintenance_scheduler.test.sql`
passed **21 assertions** covering durable failed/successful scheduled-maintenance
audits and retry behavior. `supabase/tests/coins_streaks_concurrency.test.sql`
passed **59 assertions** using independent dblink sessions, covering concurrent
task completion, duplicate rewards, coin spending, protected-break
activation/cancellation, the weekly protected-break limit, expiry, and task
generation. A local pg_cron check also scheduled temporary jobs that ran
`CALL public.elixer_run_scheduled_maintenance()`: the success run produced a
`succeeded` cron run and audit row, and a controlled missing-POI-history failure
produced a `failed` cron run plus a durable `failed` audit row with error
details. Temporary jobs and fixtures were removed.

Fresh disposable SQL rerun on 2026-12-24 (`supabase/postgres:17.4.1.075`,
container `elixer-sql-verify-20261224`): reset `public`, applied `001`–`003` and
`016`–`020`, enabled local `pg_cron` 1.6 as `supabase_admin`, installed
`dblink`, granted schema usage to `authenticated`/`anon`, and created disposable
`elixer_concurrency_login` (member of `authenticated`, no direct grants). All
four suites passed with no assertion failures: 274 + 12 + 21 + 59 assertions.
Post-run counts were zero for `auth.users`, all user/coin/break/notification
tables, and maintenance audit rows; one local cron job existed and no test data
remained. The container was removed after verification.

The SQL suite is not a substitute for authenticated runtime smoke tests or
remote verification. No remote database was contacted for that local run on
2026-12-22.

Remote Elixer-Dev runtime verification performed 2026-12-24 (Expo web +
Supabase Auth/PostgREST, not the local container): the deployed app completed
both mandatory test-account tasks (streak 1, best 1) and displayed the Coins &
Breaks screen. A controlled 900-coin fixture produced an expiry reminder that
was marked read, a scheduled next-day protected break reserved for 300 coins
(wallet 600, 1 of 2 weekly days used), and a cancellation with 300-coin refund
(wallet 900, 0 of 2 used); ledger entries and batch balances updated accordingly.
The fixture was then removed, leaving that account with 0 coins and 0 batches,
breaks, notifications, or transactions. Anonymous RPC/table calls were rejected
(401), direct authenticated reads of `app_settings` and `elixer_maintenance_runs`
and direct wallet PATCH writes were denied (403), and authenticated table reads
returned only that account's rows even though 3 wallet rows existed. The exact
scheduled maintenance `CALL` succeeded twice through a temporary pg_cron probe;
probe job/run/audit artifacts were removed. Remote migration history `016`–`020`
was confirmed. The permanent job's natural 16:00 UTC run then succeeded (runid 3
in `cron.job_run_details`; durable audit row `ab42e071-9651-44db-921c-62090f19fa18`
`status = 'succeeded'`, no error, all counters zero).

Final verification on 2026-12-24: TypeScript exit 0; Jest 9 suites / 66 tests
passed; Expo web export succeeded (24 bundles, 20 assets); Vitest 300 passed with
the pre-existing Windows executable-mode failure in
`localMigrationStrategy.test.ts`; Expo ESLint reported 10 pre-existing errors and
18 warnings in unrelated unchanged code (config auto-generated during lint and
removed afterward). Native Android/iOS runtime testing was unavailable: no
Android SDK/adb/emulator/AVD or device exists on this Windows host, and no
Xcode/iOS toolchain exists on Windows. Native Metro JS exports still succeeded
for both `--platform android` and `--platform ios` (one bundle each). SQL suites
were rerun as described above.

CI workflow bootstrap on `feat/ci-workflow` (2026-12-25, local checks only):
- Added committed `apps/mobile/eslint.config.js` and nullable lint dependencies
  `eslint` / `eslint-config-expo`; fixed the 10 pre-existing lint errors with
  targeted JSX escaping, an `app/index.tsx` dependency cleanup, and narrow
  `set-state-in-effect` suppressions for existing async/hydration effects. Lint
  now exits 0 with the 18 pre-existing warnings.
- Mobile Jest passed 9 suites / 66 tests. Root Vitest passed 301 tests after
  skipping the POSIX executable-bit assertion on Windows; Linux retains that
  check. Mobile and root TypeScript checks passed. `expo export --platform all`
  succeeded for iOS, Android, and web bundles using non-secret placeholder
  Supabase values.
- Added `.github/workflows/ci.yml` with `Lint and TypeScript`, `Unit tests`,
  `Expo build validation`, and `SQL migrations and tests` jobs, plus
  `CONTRIBUTING.md`, `.github/PULL_REQUEST_TEMPLATE.md`,
  `docs/CI_CD_WORKFLOW.md`, and `docs/INCIDENT_RESPONSE.md`. No deployment,
  image publishing, Dockerfiles, backend/admin services, or staging environment
  exist in the repository; those remain owner decisions.
- SQL CI job uses the disposable `supabase/postgres:17.4.1.075` image. Local
  parity validation on 2026-12-25 reset the disposable `public` schema (to remove
  the image's auto-expose default privileges that conflict with migration `016`),
  enabled `pg_cron`, applied the full `001`-`020` chain in single transactions,
  installed `dblink`, created `elixer_concurrency_login`, and ran the four suites
  as `supabase_admin`: 274 base, 12 authenticated, 59 concurrency, and 21
  scheduler assertions passed. Inside the database container the dblink
  connection targets `127.0.0.1:5432`; outer CI clients use `127.0.0.1:54322`.
- Integration on 2026-12-25: PR #17 (`feat/ci-workflow`) passed CI run
  `51783380098` and merged into `dev` at `cc9cfcc`. PR #16 (`feat/dashboard`)
  was updated with `origin/dev` at `96020ff`, passed CI run `51784240341`, and
  merged into `dev` at `c5dff36`. Post-merge `dev` CI run `51785111859` passed
  all four jobs (`Lint and TypeScript`, `Unit tests`, `Expo build validation`,
  `SQL migrations and tests`). The merges were authorized for `dev` only;
  `main` remained at `c609ad6` and no production release or remote database
  change was performed. Both PRs were merged after diff review and green CI
  with user authorization; GitHub recorded no formal approvals.
- GitHub API inspection returned 404 for branch protection on both `dev` and
  `main`, and the authenticated collaborator has no repository admin
  permission, so an administrator must configure protection and required
  checks. The workflow itself does not deploy anything. A follow-up governance
  change adds `.github/CODEOWNERS`, pins workflow actions to full commit SHAs,
  and records the completed integration status.

## Important constraints

- Do not apply SQL or contact a database without explicit authorization.
- Do not commit, stage, push, or rewrite history without explicit authorization.
- Supabase is linked to Elixer-Dev (`rgsgcusekwrjzcdgyfze`); CLI output labels
  that project "production", but its name/ref are the authorized Dev target.
  Production `huejnujlxzvwslrrmrxs` is strictly prohibited.
- Read-only remote inspection is allowed; remote writes, migrations, tests and
  `db push` require explicit product-owner approval.
- Remote applied versions are `001`–`020` on Elixer-Dev as of 2026-12-24.
  Remote `004`–`015` are capacity/workload migrations and must not be repaired or
  rewritten; remote `013`–`015` were preserved when local `016`–`020` were
  applied. Migration-history rows `016`–`020` have `statements = NULL`.
- Remote POI and coins objects were verified after deployment: POI
  triggers/functions, preserved capacity/workload objects, coins tables/RLS/
  grants, reward-tier trigger, `user_poi_status_history` trigger/backfill, and
  the active `elixer-hourly-maintenance` job (`0 * * * *`, database `postgres`).
  Remote `pg_cron` 1.6.4 is enabled. The exact scheduler procedure succeeded
  through a temporary pg_cron probe whose artifacts were removed.
- `supabase/config.toml` is not present locally.
- Local SQL verification used only disposable Docker containers
  (`elixer-sql-test` on 2026-12-22 and `elixer-sql-verify-20261224` on
  2026-12-24); neither is connected to Elixer-Dev or production.
- `apps/mobile/eslint.config.js` is intentionally committed so Expo lint uses a
  reproducible configuration; do not delete it or rely on auto-generation in CI.
- Pre-existing lint failures outside the POI work remain; do not conflate them
  with POI changes.
