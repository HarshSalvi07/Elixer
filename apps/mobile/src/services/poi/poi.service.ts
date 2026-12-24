import { supabase } from '@/lib/supabase/client';
import type {
  PoiCatalogueItem,
  UserPoiSelection,
  UserPoiSelectionUpdate,
  UserPoiSelectionWithCatalogue,
} from '@/services/poi/poi.types';

const POI_CATALOGUE_COLUMNS =
  'id, name, description, category, is_active, created_at, updated_at';

const USER_POI_COLUMNS =
  'id, user_id, poi_id, baseline, target, priority, status, created_at, updated_at';

async function resolveAuthenticatedUserId(userId: string): Promise<string> {
  const { data, error } = await supabase.auth.getSession();

  if (error) {
    throw error;
  }

  const authenticatedUserId = data.session?.user.id;

  if (!authenticatedUserId) {
    throw new Error('You must be signed in to manage your POI selections.');
  }

  if (authenticatedUserId !== userId) {
    throw new Error('You can only manage your own POI selections.');
  }

  return authenticatedUserId;
}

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
  const ownerId = await resolveAuthenticatedUserId(userId);

  const { data, error } = await supabase
    .from('user_pois')
    .select(`${USER_POI_COLUMNS}, poi_catalogue (${POI_CATALOGUE_COLUMNS})`)
    .eq('user_id', ownerId)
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
  const ownerId = await resolveAuthenticatedUserId(userId);

  const { data, error } = await supabase
    .from('user_pois')
    .insert({
      user_id: ownerId,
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
  const ownerId = await resolveAuthenticatedUserId(userId);

  const { data, error } = await supabase
    .from('user_pois')
    .delete()
    .eq('user_id', ownerId)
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
  updates: UserPoiSelectionUpdate,
): Promise<UserPoiSelection> {
  const ownerId = await resolveAuthenticatedUserId(userId);

  const payload: UserPoiSelectionUpdate = {};

  if (updates.baseline !== undefined) {
    payload.baseline = updates.baseline;
  }

  if (updates.target !== undefined) {
    payload.target = updates.target;
  }

  if (updates.priority !== undefined) {
    payload.priority = updates.priority;
  }

  if (updates.status !== undefined) {
    payload.status = updates.status;
  }

  if (Object.keys(payload).length === 0) {
    throw new Error('No POI selection updates were provided.');
  }

  const { data, error } = await supabase
    .from('user_pois')
    .update(payload)
    .eq('user_id', ownerId)
    .eq('poi_id', poiId)
    .select(USER_POI_COLUMNS)
    .single();

  if (error) {
    throw error;
  }

  return data as UserPoiSelection;
}
