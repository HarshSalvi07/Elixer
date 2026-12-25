
import { supabase } from '@/lib/supabase/client';

export type PersonalFoundationData = {
  preferred_name: string;
  age: number;
  gender: string | null;
  height_cm: number | null;
  weight_kg: number;
  completed_stage: number;
};

export type UserProfile = PersonalFoundationData & {
  user_id: string;
  created_at: string;
  updated_at: string;
};

export async function getUserProfile(
  userId: string,
): Promise<UserProfile | null> {
  const { data, error } = await supabase
    .from('user_profiles')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle();

  if (error) {
    throw error;
  }

  return (data as UserProfile | null) ?? null;
}

export async function updateOnboardingStage(
  userId: string,
  completedStage: number,
): Promise<UserProfile> {
  const { data, error } = await supabase
    .from('user_profiles')
    .update({
      completed_stage: completedStage,
      updated_at: new Date().toISOString(),
    })
    .eq('user_id', userId)
    .select('*')
    .single();

  if (error) {
    throw error;
  }

  return data as UserProfile;
}

export async function savePersonalFoundation(
  userId: string,
  profileData: PersonalFoundationData,
) {
  const { data, error } = await supabase
    .from('user_profiles')
    .upsert(
      {
        user_id: userId,
        ...profileData,
        updated_at: new Date().toISOString(),
      },
      {
        onConflict: 'user_id',
      },
    )
    .select()
    .single();

  if (error) {
    throw error;
  }

  return data;
}