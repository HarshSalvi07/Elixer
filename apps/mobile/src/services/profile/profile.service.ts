import { supabase } from '@/lib/supabase/client';

export type PersonalFoundationData = {
  preferred_name: string;
  age: number;
  gender: string | null;
  height_cm: number | null;
  weight_kg: number;
  completed_stage: number;
};

<<<<<<< HEAD
export type UserProfile = PersonalFoundationData & {
  user_id: string;
=======
export type ProfileDetailsInput = Pick<
  PersonalFoundationData,
  'preferred_name' | 'age' | 'gender' | 'height_cm' | 'weight_kg'
>;

export type UserProfile = {
  user_id: string;
  preferred_name: string;
  age: number;
  gender: string | null;
  height_cm: number | null;
  weight_kg: number;
  completed_stage: number;
>>>>>>> a045035ccf25de994f00d76bb4cee53460d0ab14
  created_at: string;
  updated_at: string;
};

<<<<<<< HEAD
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
=======
const USER_PROFILE_COLUMNS =
  'user_id, preferred_name, age, gender, height_cm, weight_kg, completed_stage, created_at, updated_at';

export async function getUserProfile(userId: string): Promise<UserProfile | null> {
>>>>>>> a045035ccf25de994f00d76bb4cee53460d0ab14
  const { data, error } = await supabase
    .from('user_profiles')
    .select(USER_PROFILE_COLUMNS)
    .eq('user_id', userId)
    .maybeSingle();

  if (error) {
    throw error;
  }

  return (data as UserProfile | null) ?? null;
}

export async function updateProfileDetails(
  userId: string,
  input: ProfileDetailsInput,
): Promise<UserProfile> {
  const { preferred_name, age, gender, height_cm, weight_kg } = input;

  const { data, error } = await supabase
    .from('user_profiles')
    .update({
      preferred_name,
      age,
      gender,
      height_cm,
      weight_kg,
    })
    .eq('user_id', userId)
    .select(USER_PROFILE_COLUMNS)
    .single();

  if (error) {
    throw error;
  }

  const profile = (data as UserProfile | null) ?? null;

  if (
    !profile ||
    profile.preferred_name !== preferred_name ||
    profile.age !== age ||
    profile.gender !== gender ||
    profile.height_cm !== height_cm ||
    profile.weight_kg !== weight_kg
  ) {
    throw new Error(
      'We could not confirm your profile changes were saved. Please try again.',
    );
  }

  return profile;
}

export async function updateOnboardingStage(
  userId: string,
  stage: number,
): Promise<void> {
  const existing = await getUserProfile(userId);

  if (!existing) {
    throw new Error('Your profile could not be found. Please try again.');
  }

  const nextStage = Math.max(existing.completed_stage, stage);

  if (nextStage === existing.completed_stage) {
    return;
  }

  const { data, error } = await supabase
    .from('user_profiles')
    .update({
      completed_stage: nextStage,
      updated_at: new Date().toISOString(),
    })
    .eq('user_id', userId)
    .select('completed_stage')
    .single();

  if (error) {
    throw error;
  }

  if ((data as Pick<UserProfile, 'completed_stage'> | null)?.completed_stage !== nextStage) {
    throw new Error('We could not confirm your onboarding progress was saved. Please try again.');
  }
}

export async function savePersonalFoundation(
  userId: string,
  profileData: PersonalFoundationData,
) {
  const existing = await getUserProfile(userId);
  const completedStage = Math.max(existing?.completed_stage ?? 0, profileData.completed_stage);

  const { data, error } = await supabase
    .from('user_profiles')
    .upsert(
      {
        user_id: userId,
        ...profileData,
        completed_stage: completedStage,
        updated_at: new Date().toISOString(),
      },
      {
        onConflict: 'user_id',
      },
    )
    .select(USER_PROFILE_COLUMNS)
    .single();

  if (error) {
    throw error;
  }

  return data as UserProfile;
}
