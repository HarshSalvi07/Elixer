import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const MIGRATION_PATH = resolve(
  __dirname,
  '../../supabase/migrations/023_add_food_log_custom_portion.sql',
);

const sql = readFileSync(MIGRATION_PATH, 'utf8');

describe('migration 023 food log custom portions', () => {
  it('adds a nullable user-owned custom portion column without deleting data', () => {
    expect(sql).toMatch(/ALTER TABLE public\.user_food_logs/i);
    expect(sql).toMatch(/ADD COLUMN custom_portion JSONB/i);
    expect(sql).toMatch(/custom_portion IS NULL/i);
    expect(sql).not.toMatch(/\bDELETE\b/i);
    expect(sql).not.toMatch(/\bDROP\s+COLUMN\b/i);
    expect(sql).not.toMatch(/CREATE TABLE/i);
  });

  it('validates custom portion id, trimmed label and positive finite gram weight', () => {
    expect(sql).toMatch(/jsonb_typeof\(custom_portion\) = 'object'/i);
    expect(sql).toMatch(/custom_portion->'id'/i);
    expect(sql).toMatch(/custom_portion->'label'/i);
    expect(sql).toMatch(/custom_portion->'weightGrams'/i);
    expect(sql).toMatch(/weightGrams/i);
    expect(sql).toMatch(/> 0/i);
    expect(sql).toMatch(/NaN/i);
    expect(sql).toMatch(/Infinity/i);
  });

  it('only allows custom portions on portion amounts and keeps them tied to the same portion id', () => {
    expect(sql).toMatch(/amount_kind = 'portion'/i);
    expect(sql).toMatch(/amount_portion_id = custom_portion->>'id'/i);
  });
});
