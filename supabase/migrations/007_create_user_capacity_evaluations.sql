-- Elixer Core: user capacity evaluation workspace (Phase 4 foundation)
-- Stores one current Phase 4 draft/blocked/ready evaluation workspace per user.
-- Recommendations are workspace state only; explicit approval is stored separately.

CREATE TABLE public.user_capacity_evaluations (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,

    status TEXT NOT NULL DEFAULT 'draft',

    capacity_assessment_updated_at TIMESTAMPTZ NOT NULL,

    poi_selection_fingerprint TEXT NOT NULL,

    time_availability_minutes INTEGER NOT NULL,
    sustainable_commitment_cap_minutes INTEGER NOT NULL,
    usable_capacity_minutes INTEGER NOT NULL,
    spare_reserve_minutes INTEGER NOT NULL DEFAULT 0,
    effective_capacity_minutes INTEGER NOT NULL,

    recommended_poi_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
    user_selected_poi_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
    deferred_poi_ids JSONB NOT NULL DEFAULT '[]'::jsonb,

    evaluation_result JSONB NOT NULL DEFAULT '{}'::jsonb,

    last_evaluated_at TIMESTAMPTZ,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT user_capacity_evaluations_status_check
        CHECK (status IN ('draft', 'blocked', 'ready')),

    CONSTRAINT user_capacity_evaluations_time_availability_minutes_check
        CHECK (time_availability_minutes >= 0),

    CONSTRAINT user_capacity_evaluations_sustainable_commitment_cap_minutes_check
        CHECK (sustainable_commitment_cap_minutes >= 0),

    CONSTRAINT user_capacity_evaluations_usable_capacity_minutes_check
        CHECK (usable_capacity_minutes >= 0),

    CONSTRAINT user_capacity_evaluations_spare_reserve_minutes_check
        CHECK (spare_reserve_minutes >= 0),

    CONSTRAINT user_capacity_evaluations_effective_capacity_minutes_check
        CHECK (effective_capacity_minutes >= 0),

    CONSTRAINT user_capacity_evaluations_usable_capacity_bounds_check
        CHECK (
            usable_capacity_minutes = LEAST(
                time_availability_minutes,
                sustainable_commitment_cap_minutes
            )
        ),

    CONSTRAINT user_capacity_evaluations_effective_capacity_bounds_check
        CHECK (
            effective_capacity_minutes <= usable_capacity_minutes
            AND spare_reserve_minutes <= usable_capacity_minutes
            AND effective_capacity_minutes = (usable_capacity_minutes - spare_reserve_minutes)
        ),

    CONSTRAINT user_capacity_evaluations_recommended_poi_ids_array_check
        CHECK (jsonb_typeof(recommended_poi_ids) = 'array'),

    CONSTRAINT user_capacity_evaluations_user_selected_poi_ids_array_check
        CHECK (jsonb_typeof(user_selected_poi_ids) = 'array'),

    CONSTRAINT user_capacity_evaluations_deferred_poi_ids_array_check
        CHECK (jsonb_typeof(deferred_poi_ids) = 'array')
);

-- Enable Row Level Security
ALTER TABLE public.user_capacity_evaluations ENABLE ROW LEVEL SECURITY;

-- Users may read only their own capacity evaluation workspace
CREATE POLICY "Users can read their own capacity evaluation workspace"
ON public.user_capacity_evaluations
FOR SELECT
TO authenticated
USING (auth.uid() = user_id);

-- Users may insert only their own capacity evaluation workspace
CREATE POLICY "Users can insert their own capacity evaluation workspace"
ON public.user_capacity_evaluations
FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = user_id);

-- Users may update only their own capacity evaluation workspace
CREATE POLICY "Users can update their own capacity evaluation workspace"
ON public.user_capacity_evaluations
FOR UPDATE
TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

-- Least-privilege table grants (RLS enforces row ownership)
REVOKE ALL ON TABLE public.user_capacity_evaluations FROM PUBLIC;
REVOKE ALL ON TABLE public.user_capacity_evaluations FROM anon;
GRANT SELECT, INSERT, UPDATE ON TABLE public.user_capacity_evaluations TO authenticated;
