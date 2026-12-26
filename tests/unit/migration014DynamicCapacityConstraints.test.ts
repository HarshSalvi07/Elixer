import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

const MIGRATIONS_DIR = resolve(process.cwd(), 'supabase/migrations');
const MIGRATION_014_PATH = resolve(
  MIGRATIONS_DIR,
  '014_dynamic_capacity_constraints_and_snapshot_integrity.sql',
);

function readMigration014(): string {
  return readFileSync(MIGRATION_014_PATH, 'utf8');
}

describe('migration 014 static invariants (no PostgreSQL runtime)', () => {
  it('is the sequential migration after 013', () => {
    const files = readdirSync(MIGRATIONS_DIR)
      .filter((file) => /^\d{3}_.+\.sql$/.test(file))
      .sort();
    const capacityFiles = files.filter(
      (file) =>
        file.startsWith('013_dynamic_capacity_evaluation_approval') ||
        file.startsWith('014_dynamic_capacity_constraints_and_snapshot_integrity') ||
        file.startsWith('015_capacity_approval_compatibility_and_snapshot_integrity'),
    );
    expect(capacityFiles).toEqual([
      '013_dynamic_capacity_evaluation_approval.sql',
      '014_dynamic_capacity_constraints_and_snapshot_integrity.sql',
      '015_capacity_approval_compatibility_and_snapshot_integrity.sql',
    ]);
    const baselineFiles = files.filter((file) => file.slice(0, 3) <= '014');
    expect(baselineFiles.map((file) => file.slice(0, 3))).toEqual(
      Array.from({ length: 14 }, (_, index) => String(index + 1).padStart(3, '0')),
    );
  });

  it('replaces both obsolete C = LEAST(T, U) checks with NOT VALID C = T constraints', () => {
    const sql = readMigration014();

    for (const table of [
      'user_capacity_evaluations',
      'user_capacity_evaluation_approvals',
    ]) {
      expect(sql).toMatch(
        new RegExp(
          `ALTER TABLE public\\.${table}[\\s\\S]*DROP CONSTRAINT(?: IF EXISTS)? ${table}_usable_capacity_bounds_check;`,
        ),
      );
      expect(sql).toMatch(
        new RegExp(
          `ALTER TABLE public\\.${table}[\\s\\S]*ADD CONSTRAINT ${table}_usable_capacity_bounds_check\\s+CHECK \\(usable_capacity_minutes = time_availability_minutes\\) NOT VALID;`,
        ),
      );
    }
    expect(sql).not.toMatch(/CHECK\s*\(\s*usable_capacity_minutes\s*=\s*LEAST/);
  });

  it('rejects missing required payload keys, including sustainability_acknowledged', () => {
    const sql = readMigration014();

    expect(sql).toMatch(/jsonb_exists\(v_payload, 'sustainability_acknowledged'\)/);
    for (const key of [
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
    ]) {
      expect(sql).toContain(`'${key}'`);
    }
    expect(sql).toMatch(/Missing required payload key|missing required payload key/i);
    expect(sql).toMatch(
      /NOT pg_catalog\.jsonb_exists\(v_payload, 'sustainability_acknowledged'\)[\s\S]*jsonb_typeof\(v_payload->'sustainability_acknowledged'\) <> 'boolean'/,
    );
  });

  it('overwrites client-supplied snapshot capacity, workload, IDs and sustainability fields server-side', () => {
    const sql = readMigration014();

    for (const path of [
      '{capacity}',
      '{approved_workload_minutes}',
      '{recommended_poi_ids}',
      '{approved_poi_ids}',
      '{deferred_poi_ids}',
      '{decided_at}',
      '{kind}',
      '{version}',
      '{evaluation_result,status}',
      '{evaluation_result,recommendedPoiIds}',
      '{evaluation_result,deferredPoiIds}',
      '{evaluation_result,blockingErrors}',
      '{evaluation_result,trace,timeAvailabilityMinutes}',
      '{evaluation_result,trace,sustainableCommitmentCapMinutes}',
      '{evaluation_result,trace,usableCapacityMinutes}',
      '{evaluation_result,trace,spareReserveMinutes}',
      '{evaluation_result,trace,effectiveCapacityMinutes}',
      '{evaluation_result,trace,limitingFactor}',
      '{sustainability_reference_minutes}',
      '{workload_above_sustainability_minutes}',
      '{sustainability_acknowledged}',
      '{capacity_assessment_updated_at}',
      '{poi_selection_fingerprint}',
    ]) {
      expect(sql).toContain(`'${path}'`);
    }
    expect(sql).toMatch(/pg_catalog\.jsonb_set\(\s*v_decision_snapshot,\s*'\{capacity\}'/);
    expect(sql).toMatch(
      /pg_catalog\.jsonb_build_object\(\s*'time_availability_minutes', v_t,\s*'sustainable_commitment_cap_minutes', v_u,\s*'usable_capacity_minutes', v_c,\s*'spare_reserve_minutes', v_spare_reserve_minutes,\s*'effective_capacity_minutes', v_b,\s*'limiting_factor', 'time'\s*\)/,
    );
    expect(sql).toMatch(/v_approved_workload/);
  });

  it('keeps authoritative calculation, deferred exemption and inherited security safeguards', () => {
    const sql = readMigration014();

    expect(sql).toMatch(/v_c := v_t;/);
    expect(sql).toMatch(/v_b := v_c - v_spare_reserve_minutes;/);
    expect(sql).toMatch(/v_approved_workload > v_b/);
    expect(sql).toMatch(/v_approved_workload > v_u AND v_sustainability_acknowledged IS NOT TRUE/);
    expect(sql).toMatch(/WHERE e\.poi_id_text = ANY \(v_approved_ids\)/);
    expect(sql).toMatch(/SECURITY DEFINER/);
    expect(sql).toMatch(/SET search_path = pg_catalog, public, pg_temp/);
    expect(sql).toMatch(/pg_catalog\.pg_advisory_xact_lock/);
    expect(sql).toMatch(/auth\.uid\(\)/);
    expect(sql).toMatch(/FOR UPDATE/);
    expect(sql).toMatch(/SET is_active = FALSE,\s*superseded_at = pg_catalog\.now\(\)/);
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.approve_capacity_evaluation\(jsonb\) FROM PUBLIC;/);
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.approve_capacity_evaluation\(jsonb\) FROM anon;/);
    expect(sql).toMatch(/GRANT EXECUTE ON FUNCTION public\.approve_capacity_evaluation\(jsonb\) TO authenticated;/);
  });
});
