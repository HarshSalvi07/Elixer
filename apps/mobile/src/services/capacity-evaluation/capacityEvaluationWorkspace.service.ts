import { supabase } from '@/lib/supabase/client';
import type { CapacityAssessment } from '@/services/capacity/capacity.types';
import { calculateProtectedReserveBudget } from '@/services/capacity/capacity.sustainability';
import { normalizeCapacityFromAssessment } from '@/services/capacity-evaluation/capacityNormalization';
import type {
  CapacityEvaluationStaleness,
  CapacityEvaluationStalenessReason,
  CapacityEvaluationWorkspace,
  CapacityEvaluationWorkspaceUpsertInput,
  CapacityNormalizationResult,
} from '@/services/capacity-evaluation/capacityEvaluation.types';
import { isPoiSelectionFingerprintStale } from '@/services/capacity-evaluation/poiSelectionFingerprint';

const CAPACITY_EVALUATION_WORKSPACE_COLUMNS =
  'user_id, status, capacity_assessment_updated_at, poi_selection_fingerprint, time_availability_minutes, sustainable_commitment_cap_minutes, usable_capacity_minutes, spare_reserve_minutes, effective_capacity_minutes, recommended_poi_ids, user_selected_poi_ids, deferred_poi_ids, evaluation_result, last_evaluated_at, created_at, updated_at';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function isFiniteNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function isWorkspaceStatus(value: unknown): value is CapacityEvaluationWorkspace['status'] {
  return value === 'draft' || value === 'blocked' || value === 'ready';
}

function isWorkspaceRow(value: unknown): value is CapacityEvaluationWorkspace {
  if (!isRecord(value)) return false;

  return (
    typeof value.user_id === 'string' &&
    isWorkspaceStatus(value.status) &&
    typeof value.capacity_assessment_updated_at === 'string' &&
    typeof value.poi_selection_fingerprint === 'string' &&
    typeof value.time_availability_minutes === 'number' &&
    typeof value.sustainable_commitment_cap_minutes === 'number' &&
    typeof value.usable_capacity_minutes === 'number' &&
    typeof value.spare_reserve_minutes === 'number' &&
    typeof value.effective_capacity_minutes === 'number' &&
    isStringArray(value.recommended_poi_ids) &&
    isStringArray(value.user_selected_poi_ids) &&
    isStringArray(value.deferred_poi_ids) &&
    isRecord(value.evaluation_result) &&
    (typeof value.last_evaluated_at === 'string' || value.last_evaluated_at === null) &&
    typeof value.created_at === 'string' &&
    typeof value.updated_at === 'string'
  );
}

function assertValidWorkspaceInput(input: CapacityEvaluationWorkspaceUpsertInput): void {
  if (!isWorkspaceStatus(input.status)) {
    throw new Error('Capacity evaluation workspace status is invalid.');
  }

  if (!input.capacity_assessment_updated_at.trim()) {
    throw new Error('capacity_assessment_updated_at is required.');
  }

  if (!input.poi_selection_fingerprint.trim()) {
    throw new Error('poi_selection_fingerprint is required.');
  }

  const minuteFields: Array<[string, number]> = [
    ['time_availability_minutes', input.time_availability_minutes],
    ['sustainable_commitment_cap_minutes', input.sustainable_commitment_cap_minutes],
    ['usable_capacity_minutes', input.usable_capacity_minutes],
    ['spare_reserve_minutes', input.spare_reserve_minutes],
    ['effective_capacity_minutes', input.effective_capacity_minutes],
  ];

  for (const [name, value] of minuteFields) {
    if (!isFiniteNonNegativeInteger(value)) {
      throw new Error(`${name} must be a whole number of minutes that is zero or greater.`);
    }
  }

  const expectedUsable = input.time_availability_minutes;
  if (input.usable_capacity_minutes !== expectedUsable) {
    throw new Error('usable_capacity_minutes must equal time_availability_minutes (C = T).');
  }

  if (input.spare_reserve_minutes > input.time_availability_minutes) {
    throw new Error('spare_reserve_minutes cannot exceed time_availability_minutes (R <= T).');
  }

  if (input.effective_capacity_minutes !== input.usable_capacity_minutes - input.spare_reserve_minutes) {
    throw new Error('effective_capacity_minutes must equal usable_capacity_minutes minus spare_reserve_minutes.');
  }

  const expectedBudget = calculateProtectedReserveBudget(input.time_availability_minutes);
  if (input.spare_reserve_minutes !== expectedBudget.reserveMinutes) {
    throw new Error('spare_reserve_minutes must equal the automatic protected reserve (R = min(T, protected reserve)).');
  }
  if (input.effective_capacity_minutes !== expectedBudget.workloadBudgetMinutes) {
    throw new Error('effective_capacity_minutes must equal the automatic POI workload budget (B = T - R).');
  }

  if (!isStringArray(input.recommended_poi_ids)) {
    throw new Error('recommended_poi_ids must be an array of POI IDs.');
  }
  if (!isStringArray(input.user_selected_poi_ids)) {
    throw new Error('user_selected_poi_ids must be an array of POI IDs.');
  }
  if (!isStringArray(input.deferred_poi_ids)) {
    throw new Error('deferred_poi_ids must be an array of POI IDs.');
  }

  if (!isRecord(input.evaluation_result)) {
    throw new Error('evaluation_result must be a JSON object.');
  }

  if (input.last_evaluated_at !== null && typeof input.last_evaluated_at !== 'string') {
    throw new Error('last_evaluated_at must be an ISO timestamp string or null.');
  }
}

export async function getCapacityEvaluationWorkspace(
  userId: string,
): Promise<CapacityEvaluationWorkspace | null> {
  const normalizedUserId = userId.trim();
  if (!normalizedUserId) {
    throw new Error('User id is required to load capacity evaluation workspace.');
  }

  const { data, error } = await supabase
    .from('user_capacity_evaluations')
    .select(CAPACITY_EVALUATION_WORKSPACE_COLUMNS)
    .eq('user_id', normalizedUserId)
    .maybeSingle();

  if (error) {
    throw error;
  }

  if (data === null) return null;
  if (!isWorkspaceRow(data)) {
    throw new Error('Capacity evaluation workspace data is invalid.');
  }

  return data;
}

export async function upsertCapacityEvaluationWorkspace(
  userId: string,
  input: CapacityEvaluationWorkspaceUpsertInput,
): Promise<CapacityEvaluationWorkspace> {
  const normalizedUserId = userId.trim();
  if (!normalizedUserId) {
    throw new Error('User id is required to save capacity evaluation workspace.');
  }

  assertValidWorkspaceInput(input);

  const { data, error } = await supabase
    .from('user_capacity_evaluations')
    .upsert(
      {
        user_id: normalizedUserId,
        ...input,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' },
    )
    .select(CAPACITY_EVALUATION_WORKSPACE_COLUMNS)
    .single();

  if (error) {
    throw error;
  }

  if (!isWorkspaceRow(data)) {
    throw new Error('Saved capacity evaluation workspace data is invalid.');
  }

  return data;
}

export function getCapacityEvaluationStaleness(params: {
  workspace: CapacityEvaluationWorkspace | null;
  currentAssessmentUpdatedAt: string | null | undefined;
  currentPoiSelectionFingerprint: string;
}): CapacityEvaluationStaleness {
  const reasons: CapacityEvaluationStalenessReason[] = [];

  if (!params.workspace) {
    reasons.push('MISSING_WORKSPACE');
  } else {
    if (!params.currentAssessmentUpdatedAt) {
      reasons.push('ASSESSMENT_UPDATED_AT_MISMATCH');
    } else if (
      params.workspace.capacity_assessment_updated_at !== params.currentAssessmentUpdatedAt
    ) {
      reasons.push('ASSESSMENT_UPDATED_AT_MISMATCH');
    }

    if (
      isPoiSelectionFingerprintStale(
        params.currentPoiSelectionFingerprint,
        params.workspace.poi_selection_fingerprint,
      )
    ) {
      reasons.push('POI_SELECTION_FINGERPRINT_MISMATCH');
    }
  }

  return {
    isStale: reasons.length > 0,
    reasons,
  };
}

export function canUseCapacityEvaluationWorkspace(params: {
  workspace: CapacityEvaluationWorkspace | null;
  assessment: Pick<CapacityAssessment, 'updated_at' | 'availability' | 'sustainable_workload'> | null;
  currentPoiSelectionFingerprint: string;
}): {
  canUse: boolean;
  reasons: string[];
  staleness: CapacityEvaluationStaleness;
  normalization: CapacityNormalizationResult | null;
} {
  const reasons: string[] = [];
  const assessment = params.assessment;

  if (!assessment) {
    return {
      canUse: false,
      reasons: ['Phase 3 capacity assessment is missing.'],
      staleness: getCapacityEvaluationStaleness({
        workspace: params.workspace,
        currentAssessmentUpdatedAt: null,
        currentPoiSelectionFingerprint: params.currentPoiSelectionFingerprint,
      }),
      normalization: null,
    };
  }

  const normalization = normalizeCapacityFromAssessment(assessment);
  if (!normalization.ok) {
    reasons.push(
      ...normalization.errors.map((error) => error.message),
      'Capacity normalization is invalid; evaluation workspace cannot be treated as ready.',
    );
  }

  const staleness = getCapacityEvaluationStaleness({
    workspace: params.workspace,
    currentAssessmentUpdatedAt: assessment.updated_at,
    currentPoiSelectionFingerprint: params.currentPoiSelectionFingerprint,
  });

  if (staleness.reasons.includes('MISSING_WORKSPACE')) {
    reasons.push('No saved capacity evaluation workspace exists.');
  }
  if (staleness.reasons.includes('ASSESSMENT_UPDATED_AT_MISMATCH')) {
    reasons.push('Phase 3 capacity assessment has changed since this evaluation was saved.');
  }
  if (staleness.reasons.includes('POI_SELECTION_FINGERPRINT_MISMATCH')) {
    reasons.push('Phase 2 POI selections or priorities have changed since this evaluation was saved.');
  }

  if (params.workspace?.status !== 'ready') {
    reasons.push('Capacity evaluation workspace is not marked ready.');
  }

  return {
    canUse: reasons.length === 0 && !staleness.isStale && normalization.ok && params.workspace?.status === 'ready',
    reasons,
    staleness,
    normalization,
  };
}
