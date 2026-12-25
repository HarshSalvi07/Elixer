# CI/CD Workflow

The repository uses GitHub Actions for continuous integration. The target architecture in `docs/diagrams/06-infrastructure/ci-cd-and-git-branching.md` includes Docker image publishing and staging deployment, but those stages are not implemented in this repository yet. This document separates what CI actually verifies from the remaining platform work.

## Implemented workflow

Workflow file: `.github/workflows/ci.yml`

Triggers:

- Pull requests targeting `dev` or `main`
- Pushes to `dev` or `main`
- Manual `workflow_dispatch`

The workflow has read-only repository permissions, uses a Node.js 22 cache, pins third-party actions (`actions/checkout` and `actions/setup-node` v4.4.0) to full commit SHAs, and cancels superseded runs on the same pull request or ref. It does not publish packages, images, or deployments and does not use Supabase credentials.

| Check | What it runs |
| --- | --- |
| `Lint and TypeScript` | `npm ci`, Expo ESLint, Expo TypeScript declaration generation, mobile and root `tsc --noEmit` |
| `Unit tests` | Mobile Jest (`--runInBand`) and root Vitest (`--run`) |
| `Expo build validation` | `expo export --platform all` with non-secret placeholder `EXPO_PUBLIC_*` values |
| `SQL migrations and tests` | Ephemeral `supabase/postgres:17.4.1.075` database, migrations `001`-`020`, then all four SQL suites |

Build validation exports Android and iOS Metro bundles plus the server-rendered web bundle. It does not produce signed native binaries and is not a substitute for native device testing or an app-store build.

## SQL verification job

The database job runs against a disposable service container only:

1. Enable `pg_cron` and grant the `cron` schema to `postgres` so migration `020` can configure its job.
2. Drop and recreate the disposable `public` schema. The image's auto-expose default privileges differ from the managed project; recreating `public` removes those defaults and matches the clean local verification strategy. This is required for migration `016`'s least-privilege preflight.
3. Apply every migration in `supabase/migrations/` in order, each in its own `--single-transaction` call.
4. Install `dblink`, grant `public` schema usage to `authenticated` and `anon`, and create the low-privilege `elixer_concurrency_login` role used by the multi-session test.
5. Run the four SQL suites sequentially:
   - `supabase/tests/coins_streaks.test.sql`
   - `supabase/tests/coins_streaks_authenticated.test.sql`
   - `supabase/tests/coins_streaks_concurrency.test.sql`
   - `supabase/tests/coins_streaks_maintenance_scheduler.test.sql`

The test commands connect as the image's `supabase_admin` superuser. The suites explicitly switch to `authenticated` (or `anon`/unauthenticated) for authorization assertions. `dblink` opens an internal connection to `127.0.0.1:5432` inside the database container; the outer client connects through the published `127.0.0.1:54322` port. Test passwords are disposable local values, never repository or project credentials.

Local parity validation on 2026-12-25 against the same image and full `001`-`020` chain passed all suites: `274` base assertions, `12` authenticated checks, `59` concurrency assertions, and `21` scheduler assertions. No remote database was contacted.

## Local checks

See `CONTRIBUTING.md` for the exact local commands. The checks mirror the workflow, with two platform notes:

- Expo declaration generation (`expo customize tsconfig.json`) is needed before mobile `tsc` in a clean checkout because `expo-env.d.ts` is intentionally ignored.
- The root Vitest executable-bit assertion runs on POSIX hosts. Windows skips that specific mode assertion because git file modes are not materialized there; Linux CI still enforces the tracked executable bit.

## Branch protection and review settings

CI cannot configure repository protection. A repository administrator must apply these settings to `dev` and `main`:

- Require a pull request before merging.
- Require at least one approval; require the repository owner for release PRs into `main`.
- Require review from Code Owners; `.github/CODEOWNERS` requests the repository owner for all paths.
- Dismiss stale approvals when new commits are pushed.
- Require branches to be up to date before merging.
- Require conversation resolution.
- Require these checks: `Lint and TypeScript`, `Unit tests`, `Expo build validation`, `SQL migrations and tests`.
- Disallow force pushes and branch deletion.
- Restrict direct pushes and bypass permissions to repository administrators.

As of 2026-12-25, GitHub API inspection returned 404 for branch protection on both `dev` and `main`. These settings remain unverified until an administrator configures them in GitHub. Do not report branch protection as enabled from the workflow file, `CODEOWNERS`, or the CI run alone.

## Staging and deployment gap assessment

Current repository facts:

- The only application in this checkout is the Expo mobile app. There is no backend, admin application, AI service, Dockerfile, Compose file, container registry configuration, EAS build/deploy configuration, staging environment configuration, or deployment workflow.
- `docs/diagrams/06-infrastructure/` describes a target architecture with Docker images, a registry, staging, and production promotion. Those are design targets, not implemented capabilities.
- CI performs build validation only. There is no automated staging deployment, image publishing, or production promotion.
- `Elixer-Dev` is a shared Supabase development project, not a disposable CI service or a staging deployment target. CI must never connect to it.

Before adding deployment automation, owners should decide and approve:

1. Which services actually exist and need container images or app builds; add Dockerfiles and local Compose only for those real services.
2. A private container registry and immutable image tags/digests, with a tested post-build image job.
3. A staging Supabase project and staging environment separate from `Elixer-Dev` and production, with secrets stored only in protected GitHub Environments.
4. A staging deployment workflow gated on `dev` checks and manual approval, plus migration application with forward-only rollback procedures.
5. A release PR flow from `dev` to `main` with owner approval, post-deploy smoke tests, and monitoring/incident access.

Until those pieces exist, the CI workflow must stay honest about its limits: lint, typecheck, unit tests, bundle export, and disposable SQL verification only.

## Incident response

See `docs/INCIDENT_RESPONSE.md`.
