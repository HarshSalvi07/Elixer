
-- Elixer: POI Management
-- Creates the official POI catalogue and user-specific POI records.

-- ============================================
-- 1. OFFICIAL POI CATALOGUE
-- ============================================

CREATE TABLE public.poi_catalogue (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    name TEXT NOT NULL UNIQUE,
    description TEXT NOT NULL,
    category TEXT NOT NULL,

    is_active BOOLEAN NOT NULL DEFAULT TRUE,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);


-- ============================================
-- 2. USER POIS
-- ============================================

CREATE TABLE public.user_pois (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    user_id UUID NOT NULL
        REFERENCES auth.users(id) ON DELETE CASCADE,

    poi_id UUID NOT NULL
        REFERENCES public.poi_catalogue(id) ON DELETE RESTRICT,

    baseline TEXT,
    target TEXT,

    priority TEXT NOT NULL DEFAULT 'medium'
        CHECK (priority IN ('low', 'medium', 'high')),

    status TEXT NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'paused', 'completed', 'archived')),

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT unique_user_poi UNIQUE (user_id, poi_id)
);


-- ============================================
-- 3. INDEXES
-- ============================================

CREATE INDEX idx_user_pois_status
ON public.user_pois(user_id, status);


-- ============================================
-- 4. UPDATED_AT TRIGGER
-- ============================================

CREATE OR REPLACE FUNCTION public.set_user_pois_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$;

CREATE TRIGGER update_user_pois_updated_at
BEFORE UPDATE ON public.user_pois
FOR EACH ROW
EXECUTE FUNCTION public.set_user_pois_updated_at();


-- ============================================
-- 5. ENABLE ROW LEVEL SECURITY
-- ============================================

ALTER TABLE public.poi_catalogue ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_pois ENABLE ROW LEVEL SECURITY;


-- ============================================
-- 6. POI CATALOGUE POLICIES
-- ============================================

CREATE POLICY "Authenticated users can view active POIs"
ON public.poi_catalogue
FOR SELECT
TO authenticated
USING (is_active = TRUE);


-- Catalogue modifications are reserved for
-- authorized administrative operations.


-- ============================================
-- 7. USER POI POLICIES
-- ============================================

CREATE POLICY "Users can read their own POIs"
ON public.user_pois
FOR SELECT
TO authenticated
USING (auth.uid() = user_id);


CREATE POLICY "Users can insert their own active POIs"
ON public.user_pois
FOR INSERT
TO authenticated
WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
        SELECT 1
        FROM public.poi_catalogue
        WHERE poi_catalogue.id = user_pois.poi_id
        AND poi_catalogue.is_active = TRUE
    )
);


CREATE POLICY "Users can update their own POIs"
ON public.user_pois
FOR UPDATE
TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);


-- ============================================
-- 8. GRANT PERMISSIONS
-- ============================================

GRANT SELECT
ON public.poi_catalogue
TO authenticated;

GRANT SELECT, INSERT, UPDATE
ON public.user_pois
TO authenticated;
