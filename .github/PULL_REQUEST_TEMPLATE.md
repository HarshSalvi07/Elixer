## Summary

<!-- What changed and why? Keep this focused on one logical change. -->

## Scope

- [ ] Mobile app
- [ ] Database migration / SQL
- [ ] Shared tooling or CI
- [ ] Documentation only

## Verification

<!-- Paste the commands you ran and their results. Do not mark checks you did not run. -->

- [ ] `npm run lint --workspace @elixer/mobile`
- [ ] `node node_modules/typescript/bin/tsc --noEmit -p apps/mobile/tsconfig.json`
- [ ] `npm run test --workspace @elixer/mobile -- --runInBand`
- [ ] `npm test -- --run`
- [ ] `npm exec --workspace @elixer/mobile -- expo export --platform all --output-dir dist/ci-export`
- [ ] SQL verification suites on a disposable database, if migrations changed

## Database and environment impact

- [ ] No database or environment changes
- [ ] Forward-only migration added or updated; migration history was not rewritten
- [ ] `.env.example` updated without adding secrets
- [ ] No production or Elixer-Dev data was modified without explicit approval

## Review checklist

- [ ] Change is scoped and follows the workflow in `CONTRIBUTING.md`
- [ ] No secrets, service-role keys, local env files, or generated build output committed
- [ ] Authorization and RLS behavior reviewed, if applicable
- [ ] Tests cover the new or changed behavior
- [ ] Rollback or follow-up work is documented, if applicable
