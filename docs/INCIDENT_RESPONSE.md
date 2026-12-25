# Incident Response Runbook

This runbook covers repository, CI, database, and credential incidents for Elixer. The project does not yet have automated staging deployments, on-call tooling, or a dedicated security team; the repository owner coordinates response and external communications.

## Severity guide

- **Critical**: exposed service-role or database credentials, confirmed production data exposure or loss, or a broken authentication/authorization boundary.
- **High**: failed production change, unintended migration with user impact, widespread login/task/coin failure, or CI/release compromise.
- **Normal**: limited defect with a workaround and no confirmed data or secret exposure.

When unsure, treat suspected secret exposure or data corruption as Critical until the owner confirms otherwise.

## Immediate steps

1. Stop the harm first: pause the release, disable the affected feature or route, or revoke the exposed credential. Do not wait for a full root-cause analysis.
2. Preserve evidence: note timestamps, workflow run URLs, commit SHAs, affected users/environments, and relevant logs. Never paste secrets, access tokens, or full connection strings into issues or chat.
3. Notify the repository owner with the severity, affected environment, current impact, and actions already taken.
4. Assign one incident lead and one communication thread. Keep production and `Elixer-Dev` changes limited to approved mitigation steps.
5. Record decisions and follow-ups in a private incident note or issue without sensitive values.

## Credential exposure

If a service-role key, database password, access token, or CI secret may be exposed:

1. Rotate/revoke the credential in the owning provider first (Supabase, GitHub, registry, or deployment platform).
2. Remove the secret from active use and check logs for unauthorized access during the exposure window.
3. Treat committed secrets as compromised even if the commit is deleted; rotate before cleaning up history.
4. Do not rewrite shared Git history or force-push as an incident response step. Coordinate any history cleanup separately after rotation.
5. Add or update a preventive check if the exposure came from repository or CI configuration.

The mobile `EXPO_PUBLIC_SUPABASE_ANON_KEY` is a public client key, not a secret, but it still must not be confused with the service-role key. RLS and database grants are the protection boundary for client access.

## Database or migration incident

1. Stop applying further migrations and freeze related PRs.
2. Do not edit applied migration files, run `migration repair`, rewrite migration history, or apply the retired files under `supabase/legacy/`.
3. Identify the exact migration/version, affected tables/functions, and whether the issue is in production or `Elixer-Dev`. Never test fixes against production.
4. Prefer a reviewed, forward-only corrective migration on a disposable database first. If data loss is possible, coordinate restore/backup recovery with the repository owner before making destructive changes.
5. Verify RLS, grants, and security-definer functions after mitigation, then rerun both unit and SQL suites.

## Authentication, RLS, or authorization incident

1. Restrict the affected feature or route using the smallest safe control.
2. Confirm whether the issue is in RLS, table/column grants, an RPC, or client routing. Do not weaken RLS as a quick fix.
3. Add a regression test that demonstrates the unauthorized access or failure before shipping the fix.
4. Rotate credentials if the issue suggests compromise, and review logs for affected accounts.

## Failed CI or release

1. Do not bypass required checks, force-push, or merge with failing checks.
2. Fix on a feature branch and merge through `dev`; use a reviewed hotfix PR for urgent production fixes.
3. If a release already shipped, identify the last good revision and revert through a new commit/PR. If mobile distribution is involved later, use the store/EAS rollback controls once those exist.
4. Document any manual mitigation that must be repeated until automation is added.

## Closure and follow-up

- Confirm the immediate cause is removed and monitoring/smoke checks pass.
- Record a short timeline, root cause, impact, mitigation, and preventive actions.
- Assign owners and due dates for preventive work, including missing CI or staging controls when relevant.
- Update this runbook and `docs/CI_CD_WORKFLOW.md` if the response exposed an undocumented gap.
