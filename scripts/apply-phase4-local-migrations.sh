#!/usr/bin/env bash
set -euo pipefail

# Local-only remediation for the Phase 4 migration sequence.
# Migrations 013-015 must commit together: 013 installs a C = T approval RPC while
# 014's legacy constraints still expect C = LEAST(T, U), and 015 replaces 014's
# approval CHECK with a compatibility trigger. A psql error rolls back all three.
# Preconditions: Supabase local DB is running and migrations 001-012 are applied;
# 013, 014 and 015 are not yet recorded as applied. Stop app writes during upgrade.

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MIGRATIONS_DIR="$ROOT/supabase/migrations"
LOCAL_DB_URL="postgresql://postgres:postgres@127.0.0.1:54322/postgres"

if ! command -v psql >/dev/null 2>&1; then
  echo "psql is required to apply migrations 013-015 atomically." >&2
  exit 1
fi

SUPABASE_BIN="${SUPABASE_BIN:-}"
if [ -z "$SUPABASE_BIN" ]; then
  if ! SUPABASE_BIN="$(command -v supabase)"; then
    echo "supabase CLI is required to record applied migrations in local history." >&2
    exit 1
  fi
fi

already_applied="$(
  psql "$LOCAL_DB_URL" -X -At -v ON_ERROR_STOP=1 -c \
    "SELECT version FROM supabase_migrations.schema_migrations WHERE version IN ('013', '014', '015') ORDER BY version;"
)"
if [ -n "$already_applied" ]; then
  echo "Refusing to reapply migrations already recorded locally: $already_applied" >&2
  exit 1
fi

applied_baseline="$(
  psql "$LOCAL_DB_URL" -X -At -v ON_ERROR_STOP=1 -c \
    "SELECT COUNT(*) FROM supabase_migrations.schema_migrations WHERE version ~ '^(00[1-9]|01[0-2])$';"
)"
if [ "$applied_baseline" != "12" ]; then
  echo "Expected migrations 001-012 applied before this upgrade; found $applied_baseline." >&2
  exit 1
fi

psql "$LOCAL_DB_URL" -X --single-transaction -v ON_ERROR_STOP=1 \
  -f "$MIGRATIONS_DIR/013_dynamic_capacity_evaluation_approval.sql" \
  -f "$MIGRATIONS_DIR/014_dynamic_capacity_constraints_and_snapshot_integrity.sql" \
  -f "$MIGRATIONS_DIR/015_capacity_approval_compatibility_and_snapshot_integrity.sql"

if ! "$SUPABASE_BIN" migration repair --local --status applied 013 014 015; then
  echo "SQL committed, but local migration history repair failed. Do NOT rerun this script; run 'supabase migration repair --local --status applied 013 014 015' manually." >&2
  exit 1
fi
echo "Applied migrations 013-015 in one local transaction."
