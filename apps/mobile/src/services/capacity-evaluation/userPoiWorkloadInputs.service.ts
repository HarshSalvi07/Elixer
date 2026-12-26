import { supabase } from '@/lib/supabase/client';
import {
  mapWorkloadInputEntryToPersistenceRow,
  mapWorkloadInputPersistenceRowToValue,
} from '@/services/capacity-evaluation/workloadEstimationPersistence';
import type {
  UserPoiWorkloadInputPersistenceRow,
  WorkloadInputEntry,
  WorkloadInputRecord,
} from '@/services/capacity-evaluation/workloadEstimationPersistence.types';
import {
  buildWorkloadScheduleInputEntries,
  isReservedWorkloadScheduleInputKey,
  parseStoredWorkloadSchedule,
  type WorkloadScheduleDraft,
} from '@/services/capacity-evaluation/workloadScheduleEditing';

const INPUT_COLUMNS = [
  'user_id',
  'poi_id',
  'input_key',
  'input_kind',
  'value_text',
  'value_number',
  'value_boolean',
  'rule_key',
  'rule_version',
  'created_at',
  'updated_at',
].join(', ');

function isInputRow(value: unknown): value is UserPoiWorkloadInputPersistenceRow {
  if (!value || typeof value !== 'object') return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.user_id === 'string' &&
    typeof row.poi_id === 'string' &&
    typeof row.input_key === 'string' &&
    typeof row.input_kind === 'string' &&
    typeof row.created_at === 'string' &&
    typeof row.updated_at === 'string'
  );
}

async function loadAllUserPoiWorkloadInputs(
  userId: string,
  poiId: string,
): Promise<WorkloadInputRecord[]> {
  const normalizedUserId = userId.trim();
  const normalizedPoiId = poiId.trim();
  if (!normalizedUserId || !normalizedPoiId) {
    throw new Error('User id and POI id are required to load workload inputs.');
  }

  const { data, error } = await supabase
    .from('user_poi_workload_inputs')
    .select(INPUT_COLUMNS)
    .eq('user_id', normalizedUserId)
    .eq('poi_id', normalizedPoiId);

  if (error) {
    throw error;
  }

  return ((data ?? []) as unknown[])
    .filter(isInputRow)
    .map(mapWorkloadInputPersistenceRowToValue);
}

export async function getUserPoiWorkloadInputs(
  userId: string,
  poiId: string,
): Promise<WorkloadInputRecord[]> {
  const records = await loadAllUserPoiWorkloadInputs(userId, poiId);
  return records.filter(
    (record) => !isReservedWorkloadScheduleInputKey(record.inputKey),
  );
}

export async function getUserPoiWorkloadSchedule(params: {
  userId: string;
  poiId: string;
  expectedWeeklyMinutes: number;
}): Promise<WorkloadScheduleDraft | null> {
  const records = await loadAllUserPoiWorkloadInputs(params.userId, params.poiId);
  return parseStoredWorkloadSchedule({
    records,
    expectedWeeklyMinutes: params.expectedWeeklyMinutes,
  });
}

async function upsertWorkloadInputRows(params: {
  userId: string;
  poiId: string;
  entries: WorkloadInputEntry[];
}): Promise<void> {
  const normalizedUserId = params.userId.trim();
  const normalizedPoiId = params.poiId.trim();
  if (!normalizedUserId || !normalizedPoiId) {
    throw new Error('User id and POI id are required to save workload inputs.');
  }
  if (params.entries.length === 0) return;

  const rows = params.entries.map((entry) =>
    mapWorkloadInputEntryToPersistenceRow({
      userId: normalizedUserId,
      entry: {
        ...entry,
        poiId: normalizedPoiId,
      },
    }),
  );

  const { error } = await supabase
    .from('user_poi_workload_inputs')
    .upsert(rows, { onConflict: 'user_id,poi_id,input_key' });

  if (error) {
    throw error;
  }
}

export async function upsertUserPoiWorkloadInputs(params: {
  userId: string;
  poiId: string;
  entries: WorkloadInputEntry[];
}): Promise<void> {
  if (
    params.entries.some((entry) =>
      isReservedWorkloadScheduleInputKey(entry.inputKey),
    )
  ) {
    throw new Error('Reserved workload schedule keys cannot be written as estimator inputs.');
  }
  await upsertWorkloadInputRows(params);
}

export async function upsertUserPoiWorkloadSchedule(params: {
  userId: string;
  poiId: string;
  schedule: WorkloadScheduleDraft;
}): Promise<void> {
  const entries = buildWorkloadScheduleInputEntries({
    poiId: params.poiId.trim(),
    schedule: params.schedule,
  });
  await upsertWorkloadInputRows({
    userId: params.userId,
    poiId: params.poiId,
    entries,
  });
}

export async function deleteUserPoiWorkloadInput(
  userId: string,
  poiId: string,
  inputKey: string,
): Promise<void> {
  const { error } = await supabase
    .from('user_poi_workload_inputs')
    .delete()
    .eq('user_id', userId.trim())
    .eq('poi_id', poiId.trim())
    .eq('input_key', inputKey.trim());

  if (error) {
    throw error;
  }
}
