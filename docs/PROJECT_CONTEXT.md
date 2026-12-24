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
must not be repaired, replaced, or rewritten; local `016`–`020` are the only
versions not present remotely and remain unapplied pending explicit approval.
Migration `020` requires a privileged operator to
enable pg_cron in Elixer-Dev first (remote `pg_cron` is currently not installed
and schema `cron` is absent); it fails loudly if pg_cron or its `cron` schema
functions are unavailable. Seeded task rewards in `019` remain `NULL` until
product-approved reward values are configured; do not invent reward amounts or
weaken mandatory/optional tier validation.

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

Alternate POI service files are not part of the integrated `dev` tree; the
canonical service above is the single application path.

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
  unavailable. Local verification does not establish that the job is enabled or
  running in Elixer-Dev or production.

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

The SQL suite is not a substitute for authenticated runtime smoke tests or
remote verification. No remote database was contacted or modified for this
local run.

## Important constraints

- Do not apply SQL or contact a database without explicit authorization.
- Do not commit, stage, push, or rewrite history without explicit authorization.
- Supabase is linked to Elixer-Dev (`rgsgcusekwrjzcdgyfze`); CLI output labels
  that project "production", but its name/ref are the authorized Dev target.
  Production `huejnujlxzvwslrrmrxs` is strictly prohibited.
- Read-only remote inspection is allowed; remote writes, migrations, tests and
  `db push` require explicit product-owner approval.
- Remote applied versions are `001`–`015` (fresh read-only inspection on
  2026-12-22). Remote `013`–`015` are capacity migrations with different names
  (`dynamic_capacity_evaluation_approval`,
  `dynamic_capacity_constraints_and_snapshot_integrity`,
  `capacity_approval_compatibility_and_snapshot_integrity`), so local files
  `013`–`015` collide by version and must not be applied as-is. Local `016`–`017`
  remain unapplied remotely; no remote coins tables/functions exist yet.
- Remote POI schema, data, ACLs, and capacity/workload objects were inspected
  read-only and appear compatible with local `013`'s preflight (canonical
  columns/constraints/indexes/policies, no unsupported status/priority values,
  no duplicates, `poi_catalogue = 7`, `user_pois = 10`, capacity/workload objects
  and lock trigger present; remote updated-at trigger functions are absent and
  would be created by `013`). Remote `pg_cron` is **not installed** and schema
  `cron` is absent; `pg_cron` is available but superuser-only, and remote
  `postgres` is not a superuser. Elixer-Dev deployment is blocked until the
  `013`–`015` version collision is reconciled and an operator enables `pg_cron`.
- `supabase/config.toml` is not present locally.
- Local SQL verification used only the disposable Docker container
  `elixer-sql-test`; it is not connected to Elixer-Dev or production.
- `expo lint` auto-generates `apps/mobile/eslint.config.js` when no config is
  committed; remove that generated file after lint runs unless it is intentionally
  adopted.
- Pre-existing lint failures outside the POI work remain; do not conflate them
  with POI changes.
