-- 1. Official POI Catalogue
CREATE TABLE public.poi_catalogue (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    name TEXT NOT NULL,

    description TEXT NOT NULL,

    category TEXT NOT NULL,

    is_active BOOLEAN NOT NULL DEFAULT TRUE,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT poi_catalogue_name_not_empty
        CHECK (LENGTH(TRIM(name)) > 0),

    CONSTRAINT poi_catalogue_category_not_empty
        CHECK (LENGTH(TRIM(category)) > 0)
);



-- 2. User POI Selections
CREATE TABLE public.user_pois (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    user_id UUID NOT NULL
        REFERENCES auth.users(id) ON DELETE CASCADE,

    poi_id UUID NOT NULL
        REFERENCES public.poi_catalogue(id) ON DELETE RESTRICT,

    baseline TEXT,

    target TEXT,

    priority TEXT NOT NULL DEFAULT 'medium',

    status TEXT NOT NULL DEFAULT 'selected',

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT user_pois_unique_selection
        UNIQUE (user_id, poi_id),

    CONSTRAINT user_pois_priority_valid
        CHECK (priority IN ('low', 'medium', 'high')),

    CONSTRAINT user_pois_status_valid
        CHECK (status IN ('selected', 'active', 'paused', 'completed'))
);


-- 3. POI Database Indexes
CREATE INDEX idx_poi_catalogue_active_category
ON public.poi_catalogue (category)
WHERE is_active = TRUE;

CREATE INDEX idx_user_pois_poi_id
ON public.user_pois (poi_id);


-- 4. Enable Row Level Security
ALTER TABLE public.poi_catalogue ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.user_pois ENABLE ROW LEVEL SECURITY;


-- 5. POI Catalogue policies
-- Regular authenticated users may read only active official POIs.
-- Catalogue write permissions are intentionally withheld until Elixer's
-- administrator authorization mechanism is formally established.
CREATE POLICY "Authenticated users can read active POIs"
ON public.poi_catalogue
FOR SELECT
TO authenticated
USING (is_active = TRUE);


-- 6. User POI policies
-- Users may manage only their own POI selections.
CREATE POLICY "Users can read their own POI selections"
ON public.user_pois
FOR SELECT
TO authenticated
USING (auth.uid() = user_id);

CREATE POLICY "Users can insert their own POI selections"
ON public.user_pois
FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own POI selections"
ON public.user_pois
FOR UPDATE
TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete their own POI selections"
ON public.user_pois
FOR DELETE
TO authenticated
USING (auth.uid() = user_id);


-- 7. Table privileges
-- RLS enforces row-level authorization; privileges are least-privilege.
REVOKE ALL ON TABLE public.poi_catalogue FROM PUBLIC;
REVOKE ALL ON TABLE public.poi_catalogue FROM anon;
GRANT SELECT ON TABLE public.poi_catalogue TO authenticated;

REVOKE ALL ON TABLE public.user_pois FROM PUBLIC;
REVOKE ALL ON TABLE public.user_pois FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.user_pois TO authenticated;