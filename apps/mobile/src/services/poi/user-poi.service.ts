
import { supabase } from '@/lib/supabase/client';

export type UserPOIStatus =
  | 'selected'
  | 'active'
  | 'paused'
  | 'completed'
  | 'archived';

export type UserPOIPriority = 'low' | 'medium' | 'high';

export type UserPOI = {
  id: string;
  user_id: string;
  poi_id: string;
  baseline: string | null;
  target: string | null;
  priority: UserPOIPriority;
  status: UserPOIStatus;
  created_at: string;
  updated_at: string;
};

export type UserPOIUpdate = {
  baseline?: string | null;
  target?: string | null;
  priority?: UserPOIPriority;
  status?: UserPOIStatus;
};

/**
 * Fetches the POIs belonging to a specific user.
 */
export async function getUserPOIs(userId: string): Promise<UserPOI[]> {
  const { data, error } = await supabase
    .from('user_pois')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  if (error) {
    throw error;
  }

  return data ?? [];
}

/**
 * Adds an official catalogue POI to a user's collection.
 */
export async function addUserPOI(
  userId: string,
  poiId: string,
): Promise<UserPOI> {
  const { data, error } = await supabase
    .from('user_pois')
    .insert({
      user_id: userId,
      poi_id: poiId,
    })
    .select()
    .single();

  if (error) {
    throw error;
  }

  return data;
}

/**
 * Updates a user's POI details or status.
 */
export async function updateUserPOI(
  userPOIId: string,
  updates: UserPOIUpdate,
): Promise<UserPOI> {
  const { data, error } = await supabase
    .from('user_pois')
    .update(updates)
    .eq('id', userPOIId)
    .select()
    .single();

  if (error) {
    throw error;
  }

  return data;
}
