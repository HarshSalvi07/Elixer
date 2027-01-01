import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const migrationPath = resolve(
  __dirname,
  '../../supabase/migrations/021_create_user_food_logs.sql',
);

function readMigration(): string {
  return readFileSync(migrationPath, 'utf8');
}

describe('migration 021 user food logs', () => {
  it('creates an owner-scoped food log table with snapshot columns', () => {
    const sql = readMigration();

    expect(sql).toMatch(/CREATE TABLE public\.user_food_logs/i);
    expect(sql).toMatch(/user_id UUID NOT NULL REFERENCES auth\.users\(id\) ON DELETE CASCADE/i);
    expect(sql).toMatch(/log_id TEXT NOT NULL/i);
    expect(sql).toMatch(/log_date DATE NOT NULL/i);
    expect(sql).toMatch(/PRIMARY KEY \(user_id, log_id\)/i);
    expect(sql).toMatch(/source_record_id TEXT NOT NULL/i);
    expect(sql).toMatch(/profile_id TEXT NOT NULL/i);
    expect(sql).toMatch(/amount_quantity DOUBLE PRECISION NOT NULL/i);
    expect(sql).toMatch(/food JSONB NOT NULL/i);
    expect(sql).toMatch(/source_record JSONB NOT NULL/i);
    expect(sql).toMatch(/profile JSONB NOT NULL/i);
    expect(sql).toMatch(/standard_portions JSONB NOT NULL/i);
    expect(sql).toMatch(/amount JSONB NOT NULL/i);
    expect(sql).toMatch(/nutrients JSONB NOT NULL/i);
    expect(sql).not.toMatch(/DROP TABLE/i);
  });

  it('enables RLS with owner-only policies for all operations', () => {
    const sql = readMigration();

    expect(sql).toMatch(/ALTER TABLE public\.user_food_logs ENABLE ROW LEVEL SECURITY/i);
    for (const action of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) {
      expect(sql).toMatch(
        new RegExp(
          `CREATE POLICY[\\s\\S]*?FOR ${action}\\s+TO authenticated[\\s\\S]*?auth\\.uid\\(\\) = user_id`,
          'i',
        ),
      );
    }
    expect(sql).toMatch(/REVOKE ALL ON TABLE public\.user_food_logs FROM PUBLIC/i);
    expect(sql).toMatch(/REVOKE ALL ON TABLE public\.user_food_logs FROM anon/i);
    expect(sql).toMatch(
      /GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public\.user_food_logs TO authenticated/i,
    );
  });

  it('protects source/profile snapshots and revision increments with a trigger', () => {
    const sql = readMigration();

    expect(sql).toMatch(/BEFORE UPDATE ON public\.user_food_logs/i);
    expect(sql).toMatch(/NEW\.profile IS DISTINCT FROM OLD\.profile/i);
    expect(sql).toMatch(/NEW\.source_record IS DISTINCT FROM OLD\.source_record/i);
    expect(sql).toMatch(/NEW\.food IS DISTINCT FROM OLD\.food/i);
    expect(sql).toMatch(/NEW\.standard_portions IS DISTINCT FROM OLD\.standard_portions/i);
    expect(sql).toMatch(/NEW\.revision <> OLD\.revision \+ 1/i);
  });

  it('enforces missing-versus-zero JSON preservation and positive quantities', () => {
    const sql = readMigration();

    expect(sql).toMatch(/amount_quantity > 0/i);
    expect(sql).toMatch(/amount_kind IN \('grams', 'portion'\)/i);
    expect(sql).toMatch(/nutrients \?& ARRAY\[/i);
    expect(sql).toMatch(/nutrients - ARRAY\[/i);
    expect(sql).toMatch(/jsonb_typeof\(standard_portions\) = 'array'/i);
  });
});
