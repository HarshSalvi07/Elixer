import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = process.cwd();
const SCRIPT_PATH = resolve(ROOT, 'scripts/apply-phase4-local-migrations.sh');
const MIGRATIONS_DIR = resolve(ROOT, 'supabase/migrations');

function readFilesRecursively(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = resolve(dir, entry.name);
    return entry.isDirectory() ? readFilesRecursively(path) : [path];
  });
}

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
    if (process.platform !== 'win32') {
      expect(statSync(SCRIPT_PATH).mode & 0o111).not.toBe(0);
    }
  });

  it('hard-codes only the local Supabase connection and rejects remote or credential overrides', () => {
    const script = readFileSync(SCRIPT_PATH, 'utf8');
    const urls = script.match(/postgres(?:ql)?:\/\/[^\s"'`]+/g) ?? [];

    expect(urls).toEqual(['postgresql://postgres:postgres@127.0.0.1:54322/postgres']);
    expect(script).not.toMatch(/\.supabase\.co|https?:\/\//i);
    expect(script).not.toMatch(
      /\b(?:DATABASE_URL|PGHOST|PGPORT|PGUSER|PGPASSWORD|SUPABASE_URL|SUPABASE_ANON_KEY|SUPABASE_SERVICE_ROLE_KEY|SUPABASE_ACCESS_TOKEN)\b/,
    );
  });

  it('checks local migration preconditions and refuses unsafe reruns', () => {
    const script = readFileSync(SCRIPT_PATH, 'utf8');

    expect(script).toContain("version IN ('013', '014', '015')");
    expect(script).toContain('if [ -n "$already_applied" ]; then');
    expect(script).toContain('Refusing to reapply migrations already recorded locally');
    expect(script).toContain("WHERE version ~ '^(00[1-9]|01[0-2])$'");
    expect(script).toContain('if [ "$applied_baseline" != "12" ]; then');
    expect(script).toContain('Expected migrations 001-012 applied before this upgrade');
  });

  it('is a manual helper not executed by app startup or package scripts', () => {
    for (const packageFile of ['package.json', 'apps/mobile/package.json']) {
      const pkg = JSON.parse(readFileSync(resolve(ROOT, packageFile), 'utf8')) as {
        scripts?: Record<string, string>;
      };
      expect(Object.values(pkg.scripts ?? {}).join('\n')).not.toContain(
        'apply-phase4-local-migrations',
      );
    }

    for (const file of readFilesRecursively(resolve(ROOT, 'apps/mobile/src'))) {
      expect(readFileSync(file, 'utf8')).not.toContain('apply-phase4-local-migrations');
    }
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
