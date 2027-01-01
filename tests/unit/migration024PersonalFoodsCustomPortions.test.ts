import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const MIGRATION_PATH = resolve(
  __dirname,
  '../../supabase/migrations/024_add_personal_foods_and_reusable_custom_portions.sql',
);

const sql = readFileSync(MIGRATION_PATH, 'utf8');

describe('migration 024 personal foods and reusable custom portions', () => {
  it('extends source ids and permits custom portions alongside standard portions', () => {
    expect(sql).toMatch(/DROP CONSTRAINT user_food_logs_source_id_valid/i);
    expect(sql).toMatch(/ADD CONSTRAINT user_food_logs_source_id_valid/i);
    expect(sql).toMatch(/'elixer_authored'/i);
    expect(sql).toMatch(/DROP CONSTRAINT user_food_logs_custom_portion_shape/i);
    expect(sql).toMatch(/ADD CONSTRAINT user_food_logs_custom_portion_shape/i);
    expect(sql).toMatch(/amount_kind = 'portion'/i);
    expect(sql).toMatch(/amount_portion_id = custom_portion->>'id'/i);
    expect(sql).not.toMatch(/standard_portions = '\[\]'::JSONB/i);
  });

  it('creates user-owned personal food and custom portion tables with owner keys', () => {
    expect(sql).toMatch(/CREATE TABLE public\.user_personal_foods/i);
    expect(sql).toMatch(/user_id UUID NOT NULL REFERENCES auth\.users\(id\)/i);
    expect(sql).toMatch(/PRIMARY KEY \(user_id, food_id\)/i);
    expect(sql).toMatch(/CREATE TABLE public\.user_custom_portions/i);
    expect(sql).toMatch(/PRIMARY KEY \(user_id, portion_id\)/i);
    expect(sql).toMatch(/food_id TEXT NOT NULL/i);
  });

  it('prevents duplicate names and labels per owner and food', () => {
    expect(sql).toMatch(
      /CREATE UNIQUE INDEX user_personal_foods_user_name_unique_idx[\s\S]*?\(user_id, LOWER\(BTRIM\(name\)\)\)/i,
    );
    expect(sql).toMatch(
      /CREATE UNIQUE INDEX user_custom_portions_user_food_label_unique_idx[\s\S]*?\(user_id, food_id, LOWER\(BTRIM\(label\)\)\)/i,
    );
  });

  it('validates nutrition and portion bounds including non-finite values', () => {
    expect(sql).toMatch(/LENGTH\(TRIM\(name\)\) > 0/i);
    expect(sql).toMatch(/calories_per_100g >= 0/i);
    expect(sql).toMatch(/calories_per_100g <= 900/i);
    expect(sql).toMatch(
      /protein_per_100g \+ carbohydrate_per_100g \+ fat_per_100g <= 105/i,
    );
    expect(sql).toMatch(/weight_grams > 0/i);
    expect(sql).toMatch(/weight_grams <= 1e9/i);
    expect(sql).toMatch(/<> 'NaN'::DOUBLE PRECISION/i);
    expect(sql).toMatch(/<> 'Infinity'::DOUBLE PRECISION/i);
    expect(sql).toMatch(/<> '-Infinity'::DOUBLE PRECISION/i);
  });

  it('enables row level security and owner-only policies on both tables', () => {
    expect(sql).toMatch(/ALTER TABLE public\.user_personal_foods ENABLE ROW LEVEL SECURITY/i);
    expect(sql).toMatch(/ALTER TABLE public\.user_custom_portions ENABLE ROW LEVEL SECURITY/i);
    for (const table of ['user_personal_foods', 'user_custom_portions']) {
      expect(sql).toMatch(
        new RegExp(`ON public\\.${table}[\\s\\S]*?USING \\(auth\\.uid\\(\\) = user_id\\)`, 'i'),
      );
      expect(sql).toMatch(
        new RegExp(`ON public\\.${table}[\\s\\S]*?WITH CHECK \\(auth\\.uid\\(\\) = user_id\\)`, 'i'),
      );
    }
    expect(sql).toMatch(/REVOKE ALL ON TABLE public\.user_personal_foods FROM PUBLIC/i);
    expect(sql).toMatch(/REVOKE ALL ON TABLE public\.user_personal_foods FROM anon/i);
    expect(sql).toMatch(/REVOKE ALL ON TABLE public\.user_custom_portions FROM PUBLIC/i);
    expect(sql).toMatch(/REVOKE ALL ON TABLE public\.user_custom_portions FROM anon/i);
  });

  it('leaves historical food log snapshots untouched', () => {
    expect(sql).not.toMatch(/\bDELETE\s+FROM\b/i);
    expect(sql).not.toMatch(/\bDROP\s+COLUMN\b/i);
    expect(sql).not.toMatch(/\bUPDATE\s+public\.user_food_logs\b/i);
    expect(sql).not.toMatch(/\bTRUNCATE\b/i);
  });
});
