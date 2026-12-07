import { supabase } from '@/lib/supabase/client';
import type {
  PoiCatalogueItem,
  UserPoiPriority,
  UserPoiSelection,
  UserPoiSelectionWithCatalogue,
} from '@/services/poi/poi.types';

const POI_CATALOGUE_COLUMNS =
  'id, name, description, category, is_active, created_at, updated_at';

const USER_POI_COLUMNS =
  'id, user_id, poi_id, baseline, target, priority, status, created_at, updated_at';

export async function getActivePOICatalogue(): Promise<PoiCatalogueItem[]> {
  const { data, error } = await supabase
    .from('poi_catalogue')
    .select(POI_CATALOGUE_COLUMNS)
    .eq('is_active', true)
    .order('category', { ascending: true })
    .order('name', { ascending: true });

  if (error) {
    throw error;
  }

  return (data ?? []) as PoiCatalogueItem[];
}

export async function getUserPOISelections(
  userId: string,
): Promise<UserPoiSelectionWithCatalogue[]> {
  const { data, error } = await supabase
    .from('user_pois')
    .select(`${USER_POI_COLUMNS}, poi_catalogue (${POI_CATALOGUE_COLUMNS})`)
    .eq('user_id', userId)
    .order('created_at', { ascending: true });

  if (error) {
    throw error;
  }

  return (data ?? []) as unknown as UserPoiSelectionWithCatalogue[];
}

export async function addUserPOISelection(
  userId: string,
  poiId: string,
): Promise<UserPoiSelection> {
  const { data, error } = await supabase
    .from('user_pois')
    .insert({
      user_id: userId,
      poi_id: poiId,
    })
    .select(USER_POI_COLUMNS)
    .single();

  if (error) {
    throw error;
  }

  return data as UserPoiSelection;
}

export async function removeUserPOISelection(
  userId: string,
  poiId: string,
): Promise<void> {
  const { data, error } = await supabase
    .from('user_pois')
    .delete()
    .eq('user_id', userId)
    .eq('poi_id', poiId)
    .select('id');

  if (error) {
    throw error;
  }

  if (!data || data.length === 0) {
    throw new Error('POI selection was not deleted.');
  }
}

export async function updateUserPOISelection(
  userId: string,
  poiId: string,
  baseline: string,
  target: string,
  priority: UserPoiPriority,
): Promise<UserPoiSelection> {
  const { data, error } = await supabase
    .from('user_pois')
    .update({
      baseline,
      target,
      priority,
    })
    .eq('user_id', userId)
    .eq('poi_id', poiId)
    .select(USER_POI_COLUMNS)
    .single();

  if (error) {
    throw error;
  }

  return data as UserPoiSelection;
}
