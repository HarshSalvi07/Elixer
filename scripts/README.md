# Phase 4 Local Migration Helper

`apply-phase4-local-migrations.sh` applies migrations `013`–`015` to a local Supabase Postgres database in one transaction, then records them in local migration history.

## Prerequisites

- Local Supabase stack running (`supabase start`).
- `psql` installed.
- Supabase CLI available as `supabase` (or via `SUPABASE_BIN`).
- Migrations `001`–`012` already applied, and `013`–`015` not yet recorded.
- Stop application writes during the upgrade.

## Why 013–015 run together

Migration `013` installs the `C = T` approval RPC, while `014`'s legacy constraints still expect `C = LEAST(T, U)`. Migration `015` replaces `014`'s approval check with a compatibility trigger. Applying them as one transaction ensures a failure rolls back all three; keep them together in numeric order.

## Local-only safety

The script uses the fixed local database URL (`127.0.0.1:54322`) and `supabase migration repair --local`. It modifies only the local database and has no remote-project support. Never use it against Elixer-Dev or Primary, or any linked remote Supabase project.

## Usage

Run it manually from the repository root after the prerequisites are met:

```bash
./scripts/apply-phase4-local-migrations.sh
```

The helper is not invoked by app startup, package scripts, or tests. If the SQL transaction succeeds but local migration repair fails, do not rerun the script; run the repair command it prints manually.
