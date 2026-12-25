import { supabase } from '@/lib/supabase/client';

export type POICatalogueItem = {
  id: string;
  name: string;
  description: string;
  category: string;
  is_active: boolean;
  created_at: string;
};

/**
 * Fetches all active POIs from the official catalogue.
 */
export async function getActivePOIs(): Promise<POICatalogueItem[]> {
  const { data, error } = await supabase
    .from('poi_catalogue')
    .select('id, name, description, category, is_active, created_at')
    .eq('is_active', true)
    .order('category', { ascending: true })
    .order('name', { ascending: true });

  if (error) {
    throw error;
  }

  return data ?? [];
}