# Elixer - POI Reconciliation and Application Service Consolidation

Implementation context saved for review and future sessions.

- Branch: `feat/poi-management`
- HEAD: `88d432d233246f0efc54f383dbfe93f8af153b6f`
- Date: 2026-12-13
- Reconciliation update (2026-12-20): the unapplied local migration formerly
  named `004_align_poi_schema.sql` is now `013_align_poi_schema.sql`, following
  remote capacity migrations `004`–`012`; see `poi-reconciliation-next-steps.md`.
  Other migration numbers and status statements below are historical.
- Remote inspection update (2026-12-22): Elixer-Dev now has capacity migrations
  at versions `013`–`015` with different names, so local `013`–`015` collide by
  version and require renumbering before remote application; remote `pg_cron` is
  also not installed. No remote writes have been performed.
- Integration update (2026-12-24): `feat/poi-management` was integrated into
  `dev`; the local POI/coins chain was renumbered forward-only to `016`–`020`
  after the applied capacity migrations `013`–`015`. Later statements in this
  document referring to `013`–`017` are historical.
- Remote deployment update (2026-12-24): after explicit approval and operator
  enablement of pg_cron, `016`–`020` were applied to Elixer-Dev only and verified
  at runtime; production was not modified. Statements below that no database
  migration or SQL was executed refer to the historical local implementation
  run, not the later authorized Elixer-Dev deployment. See
  `poi-reconciliation-next-steps.md` for current state and remaining follow-ups.
- Database migration applied during original implementation: **No** (file
  created/rewritten only; later applied to Elixer-Dev as noted above)
- SQL executed: **No**
- Git operations (stage/commit/push/merge/rebase/reset/stash): **None**
- Branch switches: **None**

## A. Implementation summary

Implemented and verified the approved POI reconciliation scope:

1. Consolidated the canonical POI service in
   `apps/mobile/src/services/poi/poi.service.ts`.
2. Expanded the canonical status model to all five statuses in
   `apps/mobile/src/services/poi/poi.types.ts`.
3. Added `UserPoiSelectionUpdate`; updates now accept a partial object and do not
   overwrite unrelated fields.
4. Added an authenticated-session ownership guard while preserving explicit
   `user_id` filters and RLS expectations.
5. Migrated `PoiSelectionForm` update calls to the partial update API and
   normalized empty baseline/target drafts to `null`.
6. Migrated `apps/mobile/src/app/(tabs)/pois.tsx` fully onto the canonical
   service/types.
7. Added the `archived` label to the dashboard status map.
8. Archived the abandoned duplicate `002` migration outside the active migration
   directory.
9. Rewrote `supabase/migrations/004_align_poi_schema.sql` as a 1,580-line,
   forward-only, precondition-heavy reconciliation migration.
10. Fixed all lint findings in `pois.tsx` and added service/component tests.
11. Added mobile Jest configuration and root/mobile test scripts.
12. Added project-context and next-step documentation.

The alternate POI service files remain in place but have no application
consumers.

## B. Exact file inventory

### Created or materially rewritten by this build work

- `supabase/migrations/004_align_poi_schema.sql` (rewritten; 1,580 lines)
- `supabase/legacy/002_create_poi_tables.sql` (moved/archived, contents preserved)
- `apps/mobile/jest.config.js`
- `apps/mobile/src/__tests__/pois-screen.test.tsx`
- `apps/mobile/src/services/poi/poi.service.test.ts`
- `docs/PROJECT_CONTEXT.md`
- `docs/poi-reconciliation-next-steps.md`
- `docs/poi-reconciliation-implementation.md` (this file)

### Modified by this build work

- `apps/mobile/src/app/(tabs)/pois.tsx`
- `apps/mobile/package.json`
- `package.json`
- `package-lock.json`

Previously modified POI/service files retained:

- `apps/mobile/src/services/poi/poi.types.ts`
- `apps/mobile/src/services/poi/poi.service.ts`
- `apps/mobile/src/components/onboarding/PoiSelectionForm.tsx`
- `apps/mobile/src/components/dashboard/InterestDomainCard.tsx`

### Untouched pre-existing tracked modifications

- `apps/mobile/src/app/(tabs)/index.tsx`
- `apps/mobile/src/app/_layout.tsx`
- `apps/mobile/src/lib/supabase/client.ts`
- `apps/mobile/src/services/profile/profile.service.ts`
- `apps/mobile/src/theme/ThemeProvider.tsx`
- `apps/mobile/src/theme/colors.ts`
- `apps/mobile/src/theme/index.ts`

### Untouched pre-existing untracked files

- `apps/mobile/src/components/dashboard/` (except the status-label change in
  `InterestDomainCard.tsx`)
- `apps/mobile/src/hooks/use-dashboard-data.ts`
- `apps/mobile/src/services/poi/poi-catalogue.service.ts` (retained, unused)
- `apps/mobile/src/services/poi/user-poi.service.ts` (retained, unused)

### Untouched tracked migrations

- `supabase/migrations/001_create_user_profiles.sql`
- `supabase/migrations/002_create_poi_management.sql`
- `supabase/migrations/003_seed_poi_catalogue.sql`

### Transient tool artifact

- `apps/mobile/eslint.config.js`
  - `expo lint` auto-generated it because no ESLint config is committed.
  - Removed after each lint run; not part of the working tree.

## C. Important diffs

### `poi.types.ts`

- `UserPoiStatus` is now:
  `'selected' | 'active' | 'paused' | 'completed' | 'archived'`.
- Added `UserPoiSelectionUpdate` with optional `baseline`, `target`, `priority`,
  and `status`; `baseline` and `target` allow `string | null`.

### `poi.service.ts`

- Added `resolveAuthenticatedUserId(userId)`:
  - reads `supabase.auth.getSession()`;
  - throws on session error or missing session;
  - rejects a supplied user ID that differs from the authenticated identity;
  - returns the authenticated owner ID used in queries.
- Ownership reads and mutations filter by that authenticated owner ID.
- `updateUserPOISelection` accepts
  `(userId, poiId, updates: UserPoiSelectionUpdate)`.
  - Only defined keys are copied into the update payload.
  - Unrelated fields, including `status`, are not overwritten.
  - Empty update objects throw a clear error.

### `PoiSelectionForm.tsx`

- Added `normalizeGoalText`, which trims and converts empty input to `null`.
- Add-then-update and existing-update paths use the partial update API with
  normalized `baseline`/`target` and the selected `priority`.
- Existing add/update/remove flow, saved-selection loading, loading state, and
  error handling remain intact.

### `pois.tsx`

- Imports only from the canonical POI service/types.
- Loads with `getActivePOICatalogue` and `getUserPOISelections`.
- Adds with `addUserPOISelection`.
- Updates by `(user.id, selection.poi_id)` using the partial update object.
- Merges update results into local state so unrelated local fields survive.
- Preserves newest-first display order.
- Empty baseline/target are normalized with `.trim() || null`.
- Loading state is derived from a single `loadedUserId` plus auth loading state.
- Effect-driven fetching uses cancellation; the retry handler is stable.
- All lint findings in this file are resolved.

### `InterestDomainCard.tsx`

- `STATUS_LABEL` now includes `archived: 'Archived'`, making the record
  exhaustive for all five statuses.

### `004_align_poi_schema.sql`

See section G.

## D. Requirement compliance

| Objective | Status | Notes |
| --- | --- | --- |
| A. Consolidate POI services | Completed | Canonical service supports catalogue, selections, add, partial update, status update, and remove. Alternate files retained. |
| B. Reconcile POI types | Completed | Five-status union and partial update type added; dashboard label map updated; stored statuses are not converted. |
| C. Update onboarding | Completed | Canonical API calls updated; empty draft normalization added. |
| D. Update POI management screen | Completed | Screen uses canonical service/types; add/load/edit/priority/baseline/target behavior preserved; lint fixed. |
| E. Create migration 004 | Completed (file only) | Forward-only SQL created; not applied or executed. |
| F. Remove obsolete service dependencies | Completed | No application consumer imports the alternate services. Files retained as instructed. |
| G. Add maintainable tests | Completed | 8 service tests + 4 component tests pass. |
| H. Preserve unrelated work | Completed | No unrelated source edits or Git writes. |

## E. Defect register

1. **High (unverified): migration `004` has not been executed.**
   - No `psql`, Supabase CLI/link, credentials, or local database is configured.
   - SQL syntax and catalog behavior were reviewed statically only.

2. **High (deployment risk): grant validation may abort on Supabase defaults.**
   - Some Supabase projects grant broad table privileges to `authenticated` by
     default.
   - `004` aborts on unexpected `authenticated` privileges instead of silently
     revoking them.
   - Confirm current grants before applying; decide whether to revoke manually
     or deliberately revise the migration.

3. **Medium (environment unknown): live schema and migration history unknown.**
   - The mobile `.env` points to a Supabase target, but it was not queried.
   - Applied migration state and actual policy/grant state are unknown.

4. **Low (pre-existing): overall Expo lint is not clean.**
   - 5 errors and 2 warnings remain outside POI scope:
     - `apps/mobile/src/app/(auth)/login.tsx:186`
     - `apps/mobile/src/components/onboarding/PersonalFoundationForm.tsx:254,258,368`
     - `apps/mobile/src/hooks/use-color-scheme.web.ts:11`
     - unused `spacing`/`radius` warnings in login and onboarding.
   - `pois.tsx` itself is clean.

5. **Low (tooling): no committed ESLint configuration.**
   - `expo lint` reports "No ESLint config found" and auto-creates
     `apps/mobile/eslint.config.js`.
   - The generated file is removed after lint runs.

6. **Low (test tooling): `react-server-dom-webpack` peer warning.**
   - `jest-expo` reports the peer as missing, but the current service and
     component suites pass.

7. **Low (retained files): alternate POI services remain.**
   - `poi-catalogue.service.ts` and `user-poi.service.ts` are unused by the
     application but retained per instruction.

8. **Informational (static review limits):**
   - Unique-index checks do not inspect nulls-not-distinct, collation, opclass,
     or sort options.
   - FK checks do not inspect deferrability/match options.
   - Trigger-function checks do not inspect `proconfig`/security-definer flags.
   - These are residual risks to validate against the real schema.

## F. Verification results

### Branch and tree

- `git branch --show-current` -> `feat/poi-management`
- `git rev-parse HEAD` -> `88d432d233246f0efc54f383dbfe93f8af153b6f`
- Working tree still contains the pre-existing WIP plus the POI/test/doc
  additions.

### Tests

Command:

```powershell
cmd /c npm test --workspace @elixer/mobile -- --runInBand
```

Result:

```text
Test Suites: 2 passed, 2 total
Tests:       12 passed, 12 total
Snapshots:   0 total
```

Coverage:

- 8 service tests:
  - authentication guard;
  - active catalogue filter/order;
  - owner filter;
  - add defaults;
  - partial update without overwriting status;
  - empty update rejection;
  - delete failure.
- 4 component tests:
  - auth-loading state;
  - unauthenticated prompt;
  - authenticated load/display;
  - failed-load retry.

Note: React Native Testing Library v14 has async `render` and `fireEvent`; the
tests await both.

### TypeScript

Command:

```powershell
& .\node_modules\.bin\tsc.cmd --noEmit -p apps/mobile/tsconfig.json
```

Result: exit code `0`, no output.

Test files use `/// <reference types="jest" />` because the Expo base tsconfig
does not automatically surface the Jest globals in this workspace.

### Lint

Command:

```powershell
cmd /c npm run lint --workspace @elixer/mobile
```

Result: exit code `1`; 5 errors, 2 warnings, all pre-existing and outside POI
scope. No `pois.tsx` finding remains. `eslint.config.js` was auto-generated and
removed.

### Whitespace / diff check

Command:

```powershell
git diff --check
```

Result: exit code `0`; only CRLF conversion warnings for pre-existing files.

### Migration static checks

`004_align_poi_schema.sql`:

- 1,580 lines
- 16 `do $migration$` blocks
- 32 `$migration$` tags (balanced)
- 5 `create policy` statements
- no `BEGIN`/`COMMIT`
- no `__APPEND__` markers
- no backslash meta-commands

Archive:

- `supabase/legacy/002_create_poi_tables.sql`
- SHA256: `D2B1E02FDB993BD2963499629713C062EC4463DFC88A97E62B0E397A5385685E`

## G. Database migration review

### What `004_align_poi_schema.sql` changes

- Verifies required tables, columns, and column types before modification.
- Adds `poi_catalogue.updated_at` only when missing.
- Backfills only `NULL` `updated_at` values from `created_at`/`now()`.
- Sets `updated_at` default to `now()` and `NOT NULL`.
- Ensures a catalogue `updated_at` trigger without duplicating an equivalent one.
- Verifies catalogue name uniqueness and aborts on duplicate names before adding
  a unique constraint.
- Validates all stored `status` values against the five-status set and all
  `priority` values against `low|medium|high`; unsupported values abort.
- Replaces only recognized CHECK constraints that reference `status` or
  `priority` and adds canonical five-status and three-priority checks.
- Sets the default status to `active`; it does not rewrite stored statuses.
- Verifies or adds unique `(user_id, poi_id)` protection after a duplicate check.
- Detects equivalent indexes before creating `idx_poi_catalogue_active_category`
  or `idx_user_pois_poi_id`.
- Ensures a `user_pois.updated_at` trigger without duplicating an equivalent one.
- Verifies `user_id -> auth.users(id) ON DELETE CASCADE` and
  `poi_id -> poi_catalogue(id) ON DELETE RESTRICT`, aborting on mismatch.
- Enables RLS without changing FORCE ROW LEVEL SECURITY.
- Validates every existing policy against known historical/canonical definitions,
  aborts on unknown/restrictive/wrong-role/wrong-expression policies, then drops
  known policies and creates canonical ones.
- Validates table and column ACLs, aborts on unexpected roles/privileges, then
  revokes and re-grants canonical least-privilege table access.
- Preserves `service_role` grants.

### Canonical final policies

`public.poi_catalogue`:

- `Authenticated users can read active POI catalogue`
  - SELECT for `authenticated`
  - USING `is_active = true`

`public.user_pois`:

- `Users can view their own POI selections`
  - SELECT for `authenticated`
  - USING `auth.uid() = user_id`
- `Users can create their own POI selections`
  - INSERT for `authenticated`
  - WITH CHECK `auth.uid() = user_id` and an active catalogue row exists
- `Users can update their own POI selections`
  - UPDATE for `authenticated`
  - USING/WITH CHECK `auth.uid() = user_id`
- `Users can delete their own POI selections`
  - DELETE for `authenticated`
  - USING `auth.uid() = user_id`

### Canonical final grants

- `poi_catalogue`: `SELECT` to `authenticated`
- `user_pois`: `SELECT, INSERT, UPDATE, DELETE` to `authenticated`
- `PUBLIC` and `anon`: no table/column privileges
- `service_role`: preserved
- Other roles/column grants: abort rather than silently revoke

### What it preserves

- POI table identities, records, IDs, and existing timestamps.
- Existing stored status values, including `selected`.
- Existing POI catalogue and user selection data.
- Existing equivalent triggers and indexes.
- Existing FK definitions when they match the expected contract.
- `service_role` permissions.

### Preconditions that abort

- Missing tables or required columns.
- Duplicate catalogue names.
- Unsupported status or priority values.
- Duplicate `(user_id, poi_id)` rows.
- Unexpected foreign-key target or delete behavior.
- Unknown or unexpected RLS policies.
- Name collisions where an index/trigger name exists but is not equivalent.
- Unexpected triggers or non-equivalent trigger functions.
- Unexpected table or column ACLs.

### Still requires database verification

- Actual SQL execution against a disposable/dev database.
- Confirmation of the live schema variant.
- Confirmation of current policy and grant state.
- Confirmation that `auth.users` and `auth.uid()` are available as expected.
- Confirmation that the chosen Supabase runner wraps the file transactionally.
- Resolution of any broad default `authenticated` grants before applying.

## H. Regression assessment

### Reviewed statically

1. Onboarding POI selection: canonical calls retained; normalization added.
2. Existing saved selections: loaded through the canonical joined query.
3. POI management loading: canonical catalogue/selections queries.
4. POI addition: canonical add with authenticated owner guard.
5. POI editing: canonical partial update by `(user_id, poi_id)`.
6. Priority updates: included only when supplied.
7. Baseline/target updates: trimmed and normalized to `null` when empty.
8. POI removal: canonical service still supports it; no UI added.
9. Dashboard POI display: still consumes canonical selection type.
10. All five status labels: exhaustive label map updated.
11. POI screen loading/retry/error paths: component-tested.
12. Service ownership guard and partial update behavior: unit-tested.

### Behavior preserved deliberately

- `pois.tsx` still displays selections newest-first.
- Updates do not send `status`, so existing statuses are not overwritten.
- Alternate service files remain available but unused.
- `004` preserves stored status values and data.

### Not tested

- Emulator/device runtime test.
- Supabase integration test.
- Migration execution.
- RLS policy execution with real JWTs.

## I. Test coverage details

### `poi.service.test.ts`

- `getUserPOISelections` rejects missing sessions.
- `getUserPOISelections` rejects mismatched user IDs.
- `getActivePOICatalogue` filters active rows and orders by category/name.
- `getUserPOISelections` filters by owner and joins catalogue.
- `addUserPOISelection` inserts owner/POI and returns the selection.
- `updateUserPOISelection` sends only provided fields and preserves status.
- `updateUserPOISelection` rejects an empty update.
- `removeUserPOISelection` rejects when no row is deleted.

### `pois-screen.test.tsx`

- Auth loading state renders and skips catalogue loading.
- Unauthenticated state shows the sign-in prompt.
- Authenticated state loads and renders catalogue/selections.
- Failed load shows the error and retry re-fetches successfully.

## J. Remaining work

1. Human review of all diffs and migration.
2. Confirm database target and applied migration state.
3. Run read-only catalog inspection; resolve any abort conditions.
4. Apply `004` to a disposable database first, with explicit authorization.
5. Verify post-migration schema, policies, grants, and RLS behavior.
6. Run runtime/emulator smoke tests for onboarding, POI management, and dashboard.
7. Decide whether to commit an ESLint configuration.
8. Decide whether to fix pre-existing lint errors separately.
9. Decide whether/when to remove the alternate POI service files.
10. Review and split commits from the whole working tree.

## K. GitHub checkpoint proposal (not executed)

Do not stage, commit, or push without independent review. Suggested logical
commits:

1. `feat(poi): consolidate canonical POI service and status model`
   - `poi.types.ts`
   - `poi.service.ts`

2. `refactor(poi): migrate onboarding and POI screen to canonical service`
   - `PoiSelectionForm.tsx`
   - `pois.tsx`

3. `fix(mobile): clean up POI screen loading and state handling`
   - the `pois.tsx` loading/effect/retry changes

4. `feat(db): add forward-only POI schema reconciliation migration`
   - `supabase/migrations/004_align_poi_schema.sql`
   - `supabase/legacy/002_create_poi_tables.sql`

5. `chore(test): add mobile Jest and POI service/screen tests`
   - `apps/mobile/jest.config.js`
   - `apps/mobile/src/services/poi/poi.service.test.ts`
   - `apps/mobile/src/__tests__/pois-screen.test.tsx`
   - `apps/mobile/package.json`
   - `package.json`
   - `package-lock.json`

6. `docs: record POI reconciliation context and next steps`
   - `docs/PROJECT_CONTEXT.md`
   - `docs/poi-reconciliation-next-steps.md`
   - `docs/poi-reconciliation-implementation.md`

Keep unrelated pre-existing WIP out of these commits. `pois.tsx` already
contained pre-existing POI screen work; review the whole file before committing.

## L. Build-mode and database-access constraints

- Local edits, tests, and dependency installation were authorized.
- No staging, commits, pushes, merges, rebases, resets, stashes, cleans, fetches,
  pulls, or branch switches were performed.
- No SQL was executed.
- No migrations were applied.
- No Supabase target was changed.
- `.env` was not modified.
- The live database target remains unverified.

## M. Risks and open questions

1. Does the live database have broad default privileges for `authenticated`?
2. Does the live schema match canonical `002` or archived legacy `002`?
3. Are there duplicate names/selections or unsupported status values?
4. Is the catalogue name unique protection present as a constraint or only an
   index?
5. Are existing policies/triggers/FKs exactly within the recognized variants?
6. Will the chosen migration runner wrap `004` in a single transaction?
7. Should the alternate POI service files be deleted or retained?
8. Should the generated ESLint configuration be adopted?
9. Should the pre-existing lint errors be fixed in a separate change?
10. Should unique-index nulls/collation/opclass and FK deferrability checks be
    added before applying `004`?

## N. Recommended next actions

1. Review this document and the full working-tree diff.
2. Confirm the database target and run the read-only inspection queries in
   `docs/poi-reconciliation-next-steps.md`.
3. Resolve any abort conditions, especially broad `authenticated` grants.
4. Test `004` on a disposable database with representative data.
5. Apply only after explicit authorization and verification.
6. Run runtime smoke tests.
7. Split and commit the reviewed changes; keep unrelated WIP separate.
