import { supabase } from '@/lib/supabase/client';
import type { CapacityAssessment, CapacityAssessmentInput } from './capacity.types';

const CAPACITY_COLUMNS =
  'user_id, status, timezone, work_study_commitments, essential_responsibilities, sleep_recovery_energy, availability, sustainable_workload, multitasking_rating, completed_at, created_at, updated_at';

export async function getCapacityAssessment(
  userId: string,
): Promise<CapacityAssessment | null> {
  const { data, error } = await supabase
    .from('user_capacity_assessments')
    .select(CAPACITY_COLUMNS)
    .eq('user_id', userId)
    .maybeSingle();

  if (error) {
    throw error;
  }

  return (data as CapacityAssessment | null) ?? null;
}

export async function upsertCapacityAssessment(
  userId: string,
  input: CapacityAssessmentInput,
): Promise<CapacityAssessment> {
  const { data, error } = await supabase
    .from('user_capacity_assessments')
    .upsert(
      {
        user_id: userId,
        ...input,
        updated_at: new Date().toISOString(),
      },
      {
        onConflict: 'user_id',
      },
    )
    .select(CAPACITY_COLUMNS)
    .single();

  if (error) {
    throw error;
  }

  return data as CapacityAssessment;
}
