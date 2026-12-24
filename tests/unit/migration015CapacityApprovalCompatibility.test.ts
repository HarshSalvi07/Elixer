import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

const MIGRATIONS_DIR = resolve(process.cwd(), 'supabase/migrations');
const MIGRATION_015_PATH = resolve(
  MIGRATIONS_DIR,
  '015_capacity_approval_compatibility_and_snapshot_integrity.sql',
);

function readMigration015(): string {
  return readFileSync(MIGRATION_015_PATH, 'utf8');
}

describe('migration 015 static invariants (no PostgreSQL runtime)', () => {
  it('is the sequential migration after 014', () => {
    const files = readdirSync(MIGRATIONS_DIR)
      .filter((file) => /^\d{3}_.+\.sql$/.test(file))
      .sort();
    const capacityFiles = files.filter(
      (file) =>
        file.startsWith('013_dynamic_capacity_evaluation_approval') ||
        file.startsWith('014_dynamic_capacity_constraints_and_snapshot_integrity') ||
        file.startsWith('015_capacity_approval_compatibility_and_snapshot_integrity'),
    );
    expect(capacityFiles.at(-1)).toBe(
      '015_capacity_approval_compatibility_and_snapshot_integrity.sql',
    );
    expect(capacityFiles.map((file) => file.slice(0, 3))).toEqual([
      '013',
      '014',
      '015',
    ]);
    const baselineFiles = files.filter((file) => file.slice(0, 3) <= '015');
    expect(baselineFiles.map((file) => file.slice(0, 3))).toEqual(
      Array.from({ length: 15 }, (_, index) => String(index + 1).padStart(3, '0')),
    );
  });

  it('replaces the approval CHECK with a scoped invariant trigger that allows only legacy deactivation', () => {
    const sql = readMigration015();

    expect(sql).toMatch(
      /ALTER TABLE public\.user_capacity_evaluation_approvals\s+DROP CONSTRAINT IF EXISTS user_capacity_evaluation_approvals_usable_capacity_bounds_check;/,
    );
    expect(sql).not.toMatch(
      /ALTER TABLE public\.user_capacity_evaluation_approvals[\s\S]*ADD CONSTRAINT[\s\S]*usable_capacity_minutes = time_availability_minutes/,
    );
    expect(sql).toMatch(
      /CREATE OR REPLACE FUNCTION public\.elixer_capacity_evaluation_approval_invariant_guard\(\)/,
    );
    expect(sql).toMatch(
      /CREATE TRIGGER elixer_capacity_evaluation_approval_invariant_guard\s+BEFORE INSERT OR UPDATE ON public\.user_capacity_evaluation_approvals/,
    );
    expect(sql).toMatch(/EXECUTE FUNCTION public\.elixer_capacity_evaluation_approval_invariant_guard\(\)/);
    expect(sql).toMatch(/TG_OP = 'INSERT'/);
    expect(sql).toMatch(
      /NEW\.usable_capacity_minutes IS DISTINCT FROM NEW\.time_availability_minutes/,
    );
    expect(sql).toMatch(
      /OLD\.usable_capacity_minutes IS NOT DISTINCT FROM OLD\.time_availability_minutes/,
    );
    expect(sql).toMatch(/OLD\.is_active IS TRUE\s+AND NEW\.is_active IS FALSE\s+AND NEW\.superseded_at IS NOT NULL/);
    for (const column of [
      'id',
      'user_id',
      'capacity_assessment_updated_at',
      'poi_selection_fingerprint',
      'time_availability_minutes',
      'sustainable_commitment_cap_minutes',
      'usable_capacity_minutes',
      'spare_reserve_minutes',
      'effective_capacity_minutes',
      'recommended_poi_ids',
      'approved_poi_ids',
      'deferred_poi_ids',
      'decision_snapshot',
      'approved_at',
      'created_at',
    ]) {
      expect(sql).toContain(`NEW.${column} IS NOT DISTINCT FROM OLD.${column}`);
    }
  });

  it('keeps recommendation-deferred and user-decision-deferred validation separate', () => {
    const sql = readMigration015();

    expect(sql).not.toMatch(
      /v_workspace\.deferred_poi_ids IS DISTINCT FROM v_deferred_ids/,
    );
    expect(sql).not.toMatch(
      /v_workspace\.deferred_poi_ids IS DISTINCT FROM v_deferred_poi_ids/,
    );
    expect(sql).toMatch(/v_workspace\.recommended_poi_ids IS DISTINCT FROM/);
    expect(sql).toMatch(/v_workspace\.deferred_poi_ids IS DISTINCT FROM/);
    expect(sql).toMatch(/approved_poi_ids are not a subset of current provisional selections/);
    expect(sql).toMatch(/approved and deferred POI sets overlap/);
    expect(sql).toMatch(
      /deferred_poi_ids must be the exact complement of approved_poi_ids/,
    );
  });

  it('reconstructs recommendation, evaluation decisions and trace server-side from locked rows', () => {
    const sql = readMigration015();

    expect(sql).toMatch(/JOIN public\.poi_catalogue/);
    expect(sql).toMatch(/tmp_capacity_eval_subsets/);
    expect(sql).toMatch(/WITH RECURSIVE/);
    expect(sql).toMatch(/high_count DESC,\s*medium_count DESC,\s*low_count DESC,\s*total_adjusted_minutes ASC/);
    expect(sql).toMatch(/array_to_string\(poi_ids, ','\) COLLATE "C" ASC/);
    expect(sql).toMatch(/v_evaluated_combination_count/);
    expect(sql).toMatch(/v_feasible_combination_count/);
    expect(sql).toMatch(/DEFERRED_PROTECTED_BY_SPARE_RESERVE/);
    expect(sql).toMatch(/DEFERRED_EXCEEDS_EFFECTIVE_CAPACITY_ALONE/);
    expect(sql).toMatch(/DEFERRED_DOES_NOT_FIT_BEST_COMBINATION/);
    expect(sql).toMatch(/RECOMMENDED_BEST_COMBINATION/);

    for (const field of [
      'recommendedPoiIds',
      'deferredPoiIds',
      'userSelectablePoiIds',
      'decisions',
      'trace',
      'blockingErrors',
      'timeAvailabilityMinutes',
      'sustainableCommitmentCapMinutes',
      'usableCapacityMinutes',
      'spareReserveMinutes',
      'effectiveCapacityMinutes',
      'limitingFactor',
      'selectedPoiCount',
      'evaluatedCombinationCount',
      'feasibleCombinationCount',
      'bestCombination',
      'recommendedWorkloadMinutes',
      'remainingCapacityMinutes',
      'candidates',
    ]) {
      expect(sql).toContain(`'${field}'`);
    }
  });

  it('rebuilds decision_snapshot from an allowlist instead of preserving client-supplied authority', () => {
    const sql = readMigration015();

    expect(sql).not.toMatch(/v_decision_snapshot := pg_catalog\.jsonb_set\(/);
    expect(sql).not.toMatch(/v_decision_snapshot->'evaluation_result'/);
    expect(sql).toMatch(/v_decision_snapshot := pg_catalog\.jsonb_build_object\(/);
    expect(sql).toMatch(/'evaluation_result',\s*v_evaluation_result/);
    expect(sql).toMatch(/'recommended_poi_ids',\s*pg_catalog\.to_jsonb\(v_recommended_ids\)/);
    expect(sql).toMatch(/'approved_poi_ids',\s*pg_catalog\.to_jsonb\(v_approved_ids\)/);
    expect(sql).toMatch(/'deferred_poi_ids',\s*pg_catalog\.to_jsonb\(v_deferred_ids\)/);
  });

  it('preserves the RPC security boundary and historical approval rows', () => {
    const sql = readMigration015();

    expect(sql).toMatch(/SECURITY DEFINER/);
    expect(sql).toMatch(/SET search_path = pg_catalog, public, pg_temp/);
    expect(sql).toMatch(/auth\.uid\(\)/);
    expect(sql).toMatch(/pg_catalog\.pg_advisory_xact_lock/);
    expect(sql).toMatch(/FOR UPDATE/);
    expect(sql).toMatch(
      /UPDATE public\.user_capacity_evaluation_approvals\s+SET is_active = FALSE,\s+superseded_at = pg_catalog\.now\(\)/,
    );
    expect(sql).not.toMatch(/DELETE FROM public\.user_capacity_evaluation_approvals/);
    expect(sql).not.toMatch(/UPDATE public\.user_capacity_evaluation_approvals\s+SET[^;]*usable_capacity_minutes/);
    expect(sql).toMatch(
      /REVOKE ALL ON FUNCTION public\.approve_capacity_evaluation\(jsonb\) FROM PUBLIC;/,
    );
    expect(sql).toMatch(
      /REVOKE ALL ON FUNCTION public\.approve_capacity_evaluation\(jsonb\) FROM anon;/,
    );
    expect(sql).toMatch(
      /GRANT EXECUTE ON FUNCTION public\.approve_capacity_evaluation\(jsonb\) TO authenticated;/,
    );
  });
});
