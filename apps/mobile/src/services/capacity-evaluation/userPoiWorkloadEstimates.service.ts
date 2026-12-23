import { supabase } from '@/lib/supabase/client';
import type {
  PoiWorkloadDefault,
  PoiWorkloadDefaultsValidation,
  UserPoiWorkloadEstimate,
  UserPoiWorkloadEstimateUpsertInput,
} from '@/services/capacity-evaluation/capacityEvaluation.types';
import { validatePoiWorkloadDefaults } from '@/services/capacity-evaluation/poiWorkloadDefaults.service';
import {
  mapUserPoiWorkloadEstimateLiveWrite,
  mapUserPoiWorkloadEstimatePersistenceRowToDomain,
  mapWorkloadSuggestionToPersistenceColumns,
} from '@/services/capacity-evaluation/workloadEstimationPersistence';
import type {
  UserPoiWorkloadEstimatePersistenceRow,
  WorkloadSuggestion,
} from '@/services/capacity-evaluation/workloadEstimationPersistence.types';

const USER_POI_WORKLOAD_ESTIMATE_COLUMNS = [
  'user_id',
  'poi_id',
  'original_weekly_minutes',
  'adjusted_weekly_minutes',
  'is_user_adjusted',
  'suggestion_weekly_minutes',
  'suggestion_rule_key',
  'suggestion_rule_version',
  'suggestion_source',
  'suggestion_confidence',
  'suggestion_explanation',
  'suggestion_inputs_snapshot',
  'suggestion_evaluated_at',
  'suggestion_approval_ref',
  'suggestion_approved_at',
  'suggestion_rationale',
  'suggestion_source_refs',
  'commitment_weekly_minutes',
  'commitment_source',
  'commitment_confirmed_at',
  'legacy_confirmation_required',
  'created_at',
  'updated_at',
].join(', ');

type BuildInitialUserPoiWorkloadEstimatesParams = {
  userId: string;
  selectedPoiIds: string[];
  defaultsByPoiId?: Record<string, PoiWorkloadDefault>;
  defaults?: readonly PoiWorkloadDefault[];
  existingEstimates?: readonly UserPoiWorkloadEstimate[];
};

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

function isPersistenceRow(value: unknown): value is UserPoiWorkloadEstimatePersistenceRow {
  if (!value || typeof value !== 'object') return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.user_id === 'string' &&
    typeof row.poi_id === 'string' &&
    typeof row.original_weekly_minutes === 'number' &&
    typeof row.adjusted_weekly_minutes === 'number' &&
    typeof row.is_user_adjusted === 'boolean' &&
    typeof row.created_at === 'string' &&
    typeof row.updated_at === 'string'
  );
}

function toUserPoiWorkloadEstimate(
  row: UserPoiWorkloadEstimatePersistenceRow,
): UserPoiWorkloadEstimate {
  const domain = mapUserPoiWorkloadEstimatePersistenceRowToDomain(row);
  return {
    user_id: row.user_id,
    poi_id: row.poi_id,
    original_weekly_minutes: row.original_weekly_minutes,
    adjusted_weekly_minutes: row.adjusted_weekly_minutes,
    is_user_adjusted: row.is_user_adjusted,
    suggestion: domain.suggestion,
    commitment: domain.commitment,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function assertValidEstimateInput(
  input: UserPoiWorkloadEstimateUpsertInput,
): void {
  const poiId = input.poi_id.trim();
  if (!poiId) {
    throw new Error('POI workload estimate poi_id is required.');
  }

  if (!isFiniteNonNegativeInteger(input.original_weekly_minutes)) {
    throw new Error(
      `Original weekly minutes for POI ${poiId} must be a whole number that is zero or greater.`,
    );
  }

  if (!isFiniteNonNegativeInteger(input.adjusted_weekly_minutes)) {
    throw new Error(
      `Adjusted weekly minutes for POI ${poiId} must be a whole number that is zero or greater.`,
    );
  }

  if (typeof input.is_user_adjusted !== 'boolean') {
    throw new Error(`is_user_adjusted for POI ${poiId} must be true or false.`);
  }
}

function formatDefaultIssues(validation: PoiWorkloadDefaultsValidation): string {
  return validation.issues
    .map((issue) => `${issue.poi_id}: ${issue.message}`)
    .join(' ');
}

export async function getUserPoiWorkloadEstimates(
  userId: string,
  poiIds?: string[],
): Promise<UserPoiWorkloadEstimate[]> {
  const normalizedUserId = userId.trim();
  if (!normalizedUserId) {
    throw new Error('User id is required to load POI workload estimates.');
  }

  const uniquePoiIds = poiIds ? normalizePoiIds(poiIds) : null;
  if (uniquePoiIds && uniquePoiIds.length === 0) {
    return [];
  }

  let query = supabase
    .from('user_poi_workload_estimates')
    .select(USER_POI_WORKLOAD_ESTIMATE_COLUMNS)
    .eq('user_id', normalizedUserId);

  if (uniquePoiIds) {
    query = query.in('poi_id', uniquePoiIds);
  }

  const { data, error } = await query;

  if (error) {
    throw error;
  }

  return ((data ?? []) as unknown[])
    .filter(isPersistenceRow)
    .map(toUserPoiWorkloadEstimate);
}

export async function upsertUserPoiWorkloadEstimates(
  userId: string,
  estimates: UserPoiWorkloadEstimateUpsertInput[],
): Promise<UserPoiWorkloadEstimate[]> {
  const normalizedUserId = userId.trim();
  if (!normalizedUserId) {
    throw new Error('User id is required to save POI workload estimates.');
  }

  if (estimates.length === 0) {
    return [];
  }

  const deduped = new Map<string, UserPoiWorkloadEstimateUpsertInput>();
  for (const estimate of estimates) {
    assertValidEstimateInput(estimate);
    const poiId = estimate.poi_id.trim();
    deduped.set(poiId, {
      poi_id: poiId,
      original_weekly_minutes: estimate.original_weekly_minutes,
      adjusted_weekly_minutes: estimate.adjusted_weekly_minutes,
      is_user_adjusted: estimate.is_user_adjusted,
      commitment: estimate.commitment ?? null,
    });
  }

  const updatedAt = new Date().toISOString();
  const rows = Array.from(deduped.values()).map((estimate) =>
    mapUserPoiWorkloadEstimateLiveWrite({
      userId: normalizedUserId,
      poiId: estimate.poi_id,
      legacy: {
        originalWeeklyMinutes: estimate.original_weekly_minutes,
        adjustedWeeklyMinutes: estimate.adjusted_weekly_minutes,
        isUserAdjusted: estimate.is_user_adjusted,
      },
      commitment: estimate.commitment ?? null,
      updatedAt,
    }),
  );

  const { data, error } = await supabase
    .from('user_poi_workload_estimates')
    .upsert(rows, { onConflict: 'user_id,poi_id' })
    .select(USER_POI_WORKLOAD_ESTIMATE_COLUMNS);

  if (error) {
    throw error;
  }

  return ((data ?? []) as unknown[])
    .filter(isPersistenceRow)
    .map(toUserPoiWorkloadEstimate);
}

export async function upsertUserPoiWorkloadSuggestion(params: {
  userId: string;
  poiId: string;
  legacy: {
    originalWeeklyMinutes: number;
    adjustedWeeklyMinutes: number;
    isUserAdjusted: boolean;
  };
  suggestion: WorkloadSuggestion | null;
}): Promise<void> {
  const columns = mapWorkloadSuggestionToPersistenceColumns({
    userId: params.userId,
    poiId: params.poiId,
    legacy: params.legacy,
    suggestion: params.suggestion,
  });

  const { error } = await supabase
    .from('user_poi_workload_estimates')
    .update(columns)
    .eq('user_id', params.userId.trim())
    .eq('poi_id', params.poiId.trim());

  if (error) {
    throw error;
  }
}

export function buildInitialUserPoiWorkloadEstimates(
  params: BuildInitialUserPoiWorkloadEstimatesParams,
): UserPoiWorkloadEstimateUpsertInput[] {
  const normalizedUserId = params.userId.trim();
  if (!normalizedUserId) {
    throw new Error('User id is required to build POI workload estimates.');
  }

  const selectedPoiIds = normalizePoiIds(params.selectedPoiIds);
  if (selectedPoiIds.length === 0) {
    return [];
  }

  const defaultsValidation = params.defaults
    ? validatePoiWorkloadDefaults(selectedPoiIds, params.defaults)
    : null;

  const defaultsByPoiId = params.defaultsByPoiId ?? defaultsValidation?.defaultsByPoiId ?? null;
  if (!defaultsByPoiId) {
    throw new Error(
      'Central workload defaults are required to build POI workload estimates.',
    );
  }

  if (defaultsValidation && !defaultsValidation.ok) {
    throw new Error(
      `Cannot build POI workload estimates because central defaults are missing or invalid. ${formatDefaultIssues(defaultsValidation)}`,
    );
  }

  const existingByPoiId = new Map<string, UserPoiWorkloadEstimate>();
  for (const estimate of params.existingEstimates ?? []) {
    if (estimate.user_id !== normalizedUserId) continue;
    const poiId = estimate.poi_id.trim();
    if (!poiId || existingByPoiId.has(poiId)) continue;
    existingByPoiId.set(poiId, estimate);
  }

  return selectedPoiIds.map((poiId) => {
    const existing = existingByPoiId.get(poiId);
    if (existing) {
      // Preserve user-owned values (including adjusted minutes) as-is.
      assertValidEstimateInput({
        poi_id: poiId,
        original_weekly_minutes: existing.original_weekly_minutes,
        adjusted_weekly_minutes: existing.adjusted_weekly_minutes,
        is_user_adjusted: existing.is_user_adjusted,
      });

      return {
        poi_id: poiId,
        original_weekly_minutes: existing.original_weekly_minutes,
        adjusted_weekly_minutes: existing.adjusted_weekly_minutes,
        is_user_adjusted: existing.is_user_adjusted,
        commitment: null,
        suggestion: existing.suggestion,
        existingCommitment: existing.commitment,
      };
    }

    const centralDefault = defaultsByPoiId[poiId];
    if (!centralDefault || !isFiniteNonNegativeInteger(centralDefault.default_weekly_minutes)) {
      throw new Error(
        `Cannot build POI workload estimate for ${poiId} because its central default is missing or invalid.`,
      );
    }

    return {
      poi_id: poiId,
      original_weekly_minutes: centralDefault.default_weekly_minutes,
      adjusted_weekly_minutes: centralDefault.default_weekly_minutes,
      is_user_adjusted: false,
      commitment: null,
    };
  });
}
