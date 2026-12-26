# Contributing to Elixer

These rules apply to every contributor, including maintainers. The target CI/CD architecture is described in `docs/diagrams/06-infrastructure/ci-cd-and-git-branching.md`; the checks that currently exist are documented in `docs/CI_CD_WORKFLOW.md`.

## Branch and pull request workflow

1. Create a feature branch from the latest `origin/dev`:
   - `feat/<short-name>` for features, including dashboard work
   - `fix/<short-name>` for defects
   - `chore/<short-name>` for tooling and CI
   - `docs/<short-name>` for documentation
2. Make one logical change per branch and open a pull request into `dev`.
3. Use the pull request template and report only checks you actually ran.
4. Do not push directly to `dev` or `main`, force-push, rewrite shared history, or delete retired branches without owner approval.
5. Release changes move from `dev` to `main` through a separate reviewed pull request.

`main` is production-facing and `dev` is the integration branch. Removed or retired branches, including `feat/poi-management`, are historical references and must not be modified or deleted without explicit owner approval.

## Local setup

Use Node.js 22 to match CI and npm (the repository has a single workspace lockfile).

```bash
npm ci --no-audit --no-fund
```

Run the checks before opening a PR:

```bash
npm run lint --workspace @elixer/mobile
npm exec --workspace @elixer/mobile -- expo customize tsconfig.json
node node_modules/typescript/bin/tsc --noEmit -p apps/mobile/tsconfig.json
node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json
npm run test --workspace @elixer/mobile -- --runInBand
npm test -- --run
```

For a build smoke test, provide non-production Supabase placeholder values and export the bundles:

```bash
EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 \
EXPO_PUBLIC_SUPABASE_ANON_KEY=ci-placeholder-anon-key \
npm exec --workspace @elixer/mobile -- expo export --platform all --output-dir dist/ci-export
```

On Windows PowerShell, set the two variables with `$env:EXPO_PUBLIC_SUPABASE_URL` and `$env:EXPO_PUBLIC_SUPABASE_ANON_KEY`, use `npm.cmd`, and do not commit generated files such as `expo-env.d.ts`, `.expo/`, or `dist/`.

## Database and SQL rules

- Never run migrations, SQL tests, repairs, or data changes against production or any remote project without explicit owner approval.
- `Elixer-Dev` is the only shared development database. Disposable local containers are preferred for SQL verification.
- Applied migration files are immutable. Add a new forward-only migration instead of editing history; never repair or rewrite remote migration history.
- Never apply the retired files under `supabase/legacy/`.
- SQL suites under `supabase/tests/` are destructive by design and only run against a disposable database.
- Review RLS policies and least-privilege grants whenever a table or function changes.

## Secrets and configuration

- Never commit `.env`, `.env.*`, service-role keys, access tokens, database passwords, or generated credentials. Only `.env.example` belongs in Git.
- Do not use production credentials in CI or local tests. CI uses non-secret placeholder mobile environment values for build validation only.
- If a secret is exposed, rotate it first, then follow `docs/INCIDENT_RESPONSE.md`.

## Review and merge

- Every change requires a pull request and a passing CI run.
- At least one reviewer must approve; the repository owner approves release PRs into `main`.
- Required CI checks are `Lint and TypeScript`, `Unit tests`, `Expo build validation`, and `SQL migrations and tests`.
- Do not bypass required checks. Fix the branch or document an owner-approved exception.
- `.github/CODEOWNERS` requests the repository owner for all paths; an administrator must enable required Code Owner review for it to be enforced.
- Branch protection on `dev` and `main` must be configured by a repository administrator; CI cannot enable it. See `docs/CI_CD_WORKFLOW.md`.

## Incidents

Follow `docs/INCIDENT_RESPONSE.md` for credential exposure, data-integrity issues, bad migrations, and failed releases.
