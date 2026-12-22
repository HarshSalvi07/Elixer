-- Elixer Core: user POI workload estimates (Phase 4 foundation)
-- Stores user-owned original and adjusted weekly workload estimates per selected POI.
-- Original central default and user-adjusted value are kept separately.

CREATE TABLE public.user_poi_workload_estimates (
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,

    poi_id UUID NOT NULL REFERENCES public.poi_catalogue(id) ON DELETE RESTRICT,

    original_weekly_minutes INTEGER NOT NULL,

    adjusted_weekly_minutes INTEGER NOT NULL,

    is_user_adjusted BOOLEAN NOT NULL DEFAULT FALSE,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    PRIMARY KEY (user_id, poi_id),

    CONSTRAINT user_poi_workload_estimates_original_weekly_minutes_check
        CHECK (original_weekly_minutes >= 0),

    CONSTRAINT user_poi_workload_estimates_adjusted_weekly_minutes_check
        CHECK (adjusted_weekly_minutes >= 0)
);

-- Enable Row Level Security
ALTER TABLE public.user_poi_workload_estimates ENABLE ROW LEVEL SECURITY;

-- Users may read only their own POI workload estimates
CREATE POLICY "Users can read their own POI workload estimates"
ON public.user_poi_workload_estimates
FOR SELECT
TO authenticated
USING (auth.uid() = user_id);

-- Users may insert only their own POI workload estimates
CREATE POLICY "Users can insert their own POI workload estimates"
ON public.user_poi_workload_estimates
FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = user_id);

-- Users may update only their own POI workload estimates
CREATE POLICY "Users can update their own POI workload estimates"
ON public.user_poi_workload_estimates
FOR UPDATE
TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

-- Users may delete only their own POI workload estimates
CREATE POLICY "Users can delete their own POI workload estimates"
ON public.user_poi_workload_estimates
FOR DELETE
TO authenticated
USING (auth.uid() = user_id);

-- Least-privilege table grants (RLS enforces row ownership)
REVOKE ALL ON TABLE public.user_poi_workload_estimates FROM PUBLIC;
REVOKE ALL ON TABLE public.user_poi_workload_estimates FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.user_poi_workload_estimates TO authenticated;
