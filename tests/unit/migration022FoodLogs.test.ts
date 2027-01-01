import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const MIGRATION_PATH = resolve(
  __dirname,
  '../../supabase/migrations/022_add_food_log_meal_category_and_portion_quantity.sql',
);

const sql = readFileSync(MIGRATION_PATH, 'utf8');

describe('migration 022 food log meal category and portion quantity', () => {
  it('adds nullable meal category and portion quantity columns without deleting data', () => {
    expect(sql).toMatch(/ALTER TABLE public\.user_food_logs/i);
    expect(sql).toMatch(/ADD COLUMN meal_category TEXT/i);
    expect(sql).toMatch(/ADD COLUMN portion_quantity DOUBLE PRECISION/i);
    expect(sql).not.toMatch(/\bDELETE\b/i);
    expect(sql).not.toMatch(/\bDROP\s+COLUMN\b/i);
  });

  it('accepts only the six meal categories or legacy null values', () => {
    for (const category of [
      'breakfast',
      'post_breakfast',
      'lunch',
      'post_lunch',
      'dinner',
      'post_dinner',
    ]) {
      expect(sql).toContain(`'${category}'`);
    }
    expect(sql).toMatch(/meal_category IS NULL/i);
  });

  it('validates positive finite portion quantities and separates them from grams', () => {
    expect(sql).toMatch(/portion_quantity > 0/i);
    expect(sql).toMatch(/NaN/i);
    expect(sql).toMatch(/Infinity/i);
    expect(sql).toMatch(
      /amount_kind = 'grams' AND portion_quantity IS NULL/i,
    );
  });
});
