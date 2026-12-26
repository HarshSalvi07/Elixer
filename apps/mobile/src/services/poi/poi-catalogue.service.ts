import { supabase } from '@/lib/supabase/client';
import type { PoiCatalogueItem } from '@/services/poi/poi.types';

export type POICatalogueItem = PoiCatalogueItem;

const POI_CATALOGUE_COLUMNS =
  'id, name, description, category, is_active, created_at, updated_at';

/**
 * Fetches all active POIs from the official catalogue.
 */
export async function getActivePOIs(): Promise<POICatalogueItem[]> {
  const { data, error } = await supabase
    .from('poi_catalogue')
    .select(POI_CATALOGUE_COLUMNS)
    .eq('is_active', true)
    .order('category', { ascending: true })
    .order('name', { ascending: true });

  if (error) {
    throw error;
  }

  return (data ?? []) as POICatalogueItem[];
}