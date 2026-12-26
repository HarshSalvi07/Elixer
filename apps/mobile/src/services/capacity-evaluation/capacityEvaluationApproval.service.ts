import { supabase } from '@/lib/supabase/client';
import type {
  ApproveCapacityEvaluationPayload,
  CapacityEvaluationApprovalSnapshot,
} from '@/services/capacity-evaluation/capacityEvaluation.types';

const CAPACITY_EVALUATION_APPROVAL_COLUMNS =
  'id, user_id, capacity_assessment_updated_at, poi_selection_fingerprint, time_availability_minutes, sustainable_commitment_cap_minutes, usable_capacity_minutes, spare_reserve_minutes, effective_capacity_minutes, recommended_poi_ids, approved_poi_ids, deferred_poi_ids, decision_snapshot, is_active, approved_at, superseded_at, created_at';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function isApprovalSnapshotRow(value: unknown): value is CapacityEvaluationApprovalSnapshot {
  if (!isRecord(value)) return false;

  return (
    typeof value.id === 'string' &&
    typeof value.user_id === 'string' &&
    typeof value.capacity_assessment_updated_at === 'string' &&
    typeof value.poi_selection_fingerprint === 'string' &&
    typeof value.time_availability_minutes === 'number' &&
    typeof value.sustainable_commitment_cap_minutes === 'number' &&
    typeof value.usable_capacity_minutes === 'number' &&
    typeof value.spare_reserve_minutes === 'number' &&
    typeof value.effective_capacity_minutes === 'number' &&
    isStringArray(value.recommended_poi_ids) &&
    isStringArray(value.approved_poi_ids) &&
    isStringArray(value.deferred_poi_ids) &&
    isRecord(value.decision_snapshot) &&
    typeof value.is_active === 'boolean' &&
    typeof value.approved_at === 'string' &&
    (typeof value.superseded_at === 'string' || value.superseded_at === null) &&
    typeof value.created_at === 'string'
  );
}

export async function approveCapacityEvaluation(
  payload: ApproveCapacityEvaluationPayload,
): Promise<CapacityEvaluationApprovalSnapshot> {
  const { data, error } = await supabase.rpc('approve_capacity_evaluation', {
    p_payload: payload,
  });

  if (error) {
    throw error;
  }

  if (!isApprovalSnapshotRow(data)) {
    throw new Error('Capacity evaluation approval response is invalid.');
  }

  return data;
}

export async function getActiveCapacityEvaluationApproval(
  userId: string,
): Promise<CapacityEvaluationApprovalSnapshot | null> {
  const normalizedUserId = userId.trim();
  if (!normalizedUserId) {
    throw new Error('User id is required to load capacity evaluation approval.');
  }

  const { data, error } = await supabase
    .from('user_capacity_evaluation_approvals')
    .select(CAPACITY_EVALUATION_APPROVAL_COLUMNS)
    .eq('user_id', normalizedUserId)
    .eq('is_active', true)
    .maybeSingle();

  if (error) {
    throw error;
  }

  if (data === null) return null;
  if (!isApprovalSnapshotRow(data)) {
    throw new Error('Capacity evaluation approval data is invalid.');
  }

  return data;
}
