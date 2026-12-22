import { describe, expect, it } from 'vitest';
import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = process.cwd();
const SCRIPT_PATH = resolve(ROOT, 'scripts/apply-phase4-local-migrations.sh');
const MIGRATIONS_DIR = resolve(ROOT, 'supabase/migrations');

describe('Phase 4 local migration strategy (static, no SQL execution)', () => {
  it('applies migrations 013, 014 and 015 in one psql transaction against local Supabase only', () => {
    const script = readFileSync(SCRIPT_PATH, 'utf8');

    expect(script.startsWith('#!/usr/bin/env bash')).toBe(true);
    expect(script).toMatch(/set -euo pipefail/);
    expect(script).toMatch(/command -v psql/);
    expect(script).toContain('postgresql://postgres:postgres@127.0.0.1:54322/postgres');
    expect(script).not.toMatch(/--remote|--linked|--db-url/);
    expect(script).toMatch(/--single-transaction/);
    expect(script).toMatch(/ON_ERROR_STOP=1/);
    expect(script).toContain('013_dynamic_capacity_evaluation_approval.sql');
    expect(script).toContain('014_dynamic_capacity_constraints_and_snapshot_integrity.sql');
    expect(script).toContain('015_capacity_approval_compatibility_and_snapshot_integrity.sql');
    expect(script.indexOf('013_dynamic_capacity_evaluation_approval.sql')).toBeLessThan(
      script.indexOf('014_dynamic_capacity_constraints_and_snapshot_integrity.sql'),
    );
    expect(script.indexOf('014_dynamic_capacity_constraints_and_snapshot_integrity.sql')).toBeLessThan(
      script.indexOf('015_capacity_approval_compatibility_and_snapshot_integrity.sql'),
    );
    expect(script).not.toMatch(/00[1-9]_|01[0-2]_/);
    expect(script).toMatch(
      /migration repair --local --status applied 013 014 015/,
    );
    expect(statSync(SCRIPT_PATH).mode & 0o111).not.toBe(0);
  });

  it('migration files 013-015 contain no top-level transaction control that could split the explicit transaction', () => {
    for (const file of [
      '013_dynamic_capacity_evaluation_approval.sql',
      '014_dynamic_capacity_constraints_and_snapshot_integrity.sql',
      '015_capacity_approval_compatibility_and_snapshot_integrity.sql',
    ]) {
      const sql = readFileSync(resolve(MIGRATIONS_DIR, file), 'utf8');
      expect(sql).not.toMatch(/^\s*(BEGIN|COMMIT|ROLLBACK)\s*;/m);
      expect(sql).not.toMatch(/no-transaction|transaction=false/i);
    }
  });
});
