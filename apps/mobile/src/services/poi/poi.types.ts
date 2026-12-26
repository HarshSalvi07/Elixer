export type PoiCatalogueItem = {
  id: string;
  name: string;
  description: string;
  category: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type UserPoiPriority = 'low' | 'medium' | 'high';
export type UserPoiStatus =
  | 'selected'
  | 'active'
  | 'paused'
  | 'completed'
  | 'archived';

export type UserPoiSelection = {
  id: string;
  user_id: string;
  poi_id: string;
  baseline: string | null;
  target: string | null;
  priority: UserPoiPriority;
  status: UserPoiStatus;
  created_at: string;
  updated_at: string;
};

export type UserPoiSelectionUpdate = {
  baseline?: string | null;
  target?: string | null;
  priority?: UserPoiPriority;
  status?: UserPoiStatus;
};

export type UserPoiSelectionWithCatalogue = UserPoiSelection & {
  poi_catalogue: PoiCatalogueItem | null;
};
