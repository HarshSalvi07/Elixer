-- Elixer Core: central POI workload defaults (Phase 4 foundation)
-- One row per POI with a centrally maintained starting weekly workload estimate.
-- No numeric defaults are seeded here; estimates are managed outside client write access.

CREATE TABLE public.poi_workload_defaults (
    poi_id UUID PRIMARY KEY REFERENCES public.poi_catalogue(id) ON DELETE CASCADE,

    default_weekly_minutes INTEGER NOT NULL,

    is_active BOOLEAN NOT NULL DEFAULT TRUE,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT poi_workload_defaults_default_weekly_minutes_check
        CHECK (default_weekly_minutes >= 0)
);

-- Enable Row Level Security
ALTER TABLE public.poi_workload_defaults ENABLE ROW LEVEL SECURITY;

-- Authenticated users may read only active central POI workload defaults.
CREATE POLICY "Authenticated users can read active POI workload defaults"
ON public.poi_workload_defaults
FOR SELECT
TO authenticated
USING (is_active = TRUE);

-- Least-privilege table grants (central defaults are not client-writable)
REVOKE ALL ON TABLE public.poi_workload_defaults FROM PUBLIC;
REVOKE ALL ON TABLE public.poi_workload_defaults FROM anon;
GRANT SELECT ON TABLE public.poi_workload_defaults TO authenticated;
