import { supabase } from '@/lib/supabase/client';
import type {
  PoiWorkloadDefault,
  PoiWorkloadDefaultIssue,
  PoiWorkloadDefaultsValidation,
} from '@/services/capacity-evaluation/capacityEvaluation.types';

const POI_WORKLOAD_DEFAULT_COLUMNS =
  'poi_id, default_weekly_minutes, is_active, created_at, updated_at';

function isFiniteNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function normalizePoiIds(poiIds: string[]): string[] {
  const seen = new Set<string>();
  const normalized: string[] = [];

  for (const poiId of poiIds) {
    const trimmed = poiId.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    normalized.push(trimmed);
  }

  return normalized;
}

function toIssue(
  poiId: string,
  reason: PoiWorkloadDefaultIssue['reason'],
  message: string,
): PoiWorkloadDefaultIssue {
  return { poi_id: poiId, reason, message };
}

function isPoiWorkloadDefaultRow(value: unknown): value is PoiWorkloadDefault {
  if (!value || typeof value !== 'object') return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.poi_id === 'string' &&
    typeof row.default_weekly_minutes === 'number' &&
    typeof row.is_active === 'boolean' &&
    typeof row.created_at === 'string' &&
    typeof row.updated_at === 'string'
  );
}

export async function getActivePoiWorkloadDefaults(
  poiIds: string[],
): Promise<PoiWorkloadDefault[]> {
  const uniquePoiIds = normalizePoiIds(poiIds);
  if (uniquePoiIds.length === 0) {
    return [];
  }

  const { data, error } = await supabase
    .from('poi_workload_defaults')
    .select(POI_WORKLOAD_DEFAULT_COLUMNS)
    .in('poi_id', uniquePoiIds)
    .eq('is_active', true);

  if (error) {
    throw error;
  }

  return (data ?? []).filter(isPoiWorkloadDefaultRow);
}

export function validatePoiWorkloadDefaults(
  requestedPoiIds: string[],
  defaults: readonly PoiWorkloadDefault[],
): PoiWorkloadDefaultsValidation {
  const uniqueRequestedPoiIds = normalizePoiIds(requestedPoiIds);
  const issues: PoiWorkloadDefaultIssue[] = [];
  const defaultsByPoiId: Record<string, PoiWorkloadDefault> = {};
  const seenPoiIds = new Set<string>();

  for (const row of defaults) {
    const poiId = row.poi_id.trim();
    if (!poiId) {
      continue;
    }

    if (seenPoiIds.has(poiId)) {
      issues.push(
        toIssue(
          poiId,
          'INVALID_DEFAULT_MINUTES',
          'More than one workload default was returned for this POI.',
        ),
      );
      // Keep the first valid row (if any) and do not treat duplicates as usable.
      delete defaultsByPoiId[poiId];
      continue;
    }

    seenPoiIds.add(poiId);

    if (row.is_active !== true) {
      issues.push(
        toIssue(
          poiId,
          'INACTIVE_DEFAULT',
          'The central workload default for this POI is inactive.',
        ),
      );
      continue;
    }

    if (!isFiniteNonNegativeInteger(row.default_weekly_minutes)) {
      issues.push(
        toIssue(
          poiId,
          'INVALID_DEFAULT_MINUTES',
          'The central workload default must be a whole number of minutes that is zero or greater.',
        ),
      );
      continue;
    }

    defaultsByPoiId[poiId] = row;
  }

  const missingPoiIds: string[] = [];
  for (const poiId of uniqueRequestedPoiIds) {
    if (defaultsByPoiId[poiId]) continue;

    missingPoiIds.push(poiId);

    // Avoid duplicate "missing" issue when we already reported a specific issue.
    const hasSpecificIssue = issues.some((issue) => issue.poi_id === poiId);
    if (!hasSpecificIssue) {
      issues.push(
        toIssue(
          poiId,
          'MISSING_DEFAULT',
          'No active central workload default was found for this selected POI.',
        ),
      );
    }
  }

  return {
    ok: issues.length === 0 && missingPoiIds.length === 0,
    defaultsByPoiId,
    issues,
    missingPoiIds,
  };
}
