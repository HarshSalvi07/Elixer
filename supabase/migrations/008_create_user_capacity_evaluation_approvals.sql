-- Elixer Core: user capacity evaluation approval snapshots (Phase 4 foundation)
-- Stores immutable explicit-approval snapshots for Phase 4 decisions.
-- Phase 5 must consume only the active approved snapshot for a user.

CREATE TABLE public.user_capacity_evaluation_approvals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,

    capacity_assessment_updated_at TIMESTAMPTZ NOT NULL,

    poi_selection_fingerprint TEXT NOT NULL,

    time_availability_minutes INTEGER NOT NULL,
    sustainable_commitment_cap_minutes INTEGER NOT NULL,
    usable_capacity_minutes INTEGER NOT NULL,
    spare_reserve_minutes INTEGER NOT NULL DEFAULT 0,
    effective_capacity_minutes INTEGER NOT NULL,

    recommended_poi_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
    approved_poi_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
    deferred_poi_ids JSONB NOT NULL DEFAULT '[]'::jsonb,

    decision_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,

    is_active BOOLEAN NOT NULL DEFAULT TRUE,

    approved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    superseded_at TIMESTAMPTZ,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT user_capacity_evaluation_approvals_time_availability_minutes_check
        CHECK (time_availability_minutes >= 0),

    CONSTRAINT user_capacity_evaluation_approvals_sustainable_commitment_cap_minutes_check
        CHECK (sustainable_commitment_cap_minutes >= 0),

    CONSTRAINT user_capacity_evaluation_approvals_usable_capacity_minutes_check
        CHECK (usable_capacity_minutes >= 0),

    CONSTRAINT user_capacity_evaluation_approvals_spare_reserve_minutes_check
        CHECK (spare_reserve_minutes >= 0),

    CONSTRAINT user_capacity_evaluation_approvals_effective_capacity_minutes_check
        CHECK (effective_capacity_minutes >= 0),

    CONSTRAINT user_capacity_evaluation_approvals_usable_capacity_bounds_check
        CHECK (
            usable_capacity_minutes = LEAST(
                time_availability_minutes,
                sustainable_commitment_cap_minutes
            )
        ),

    CONSTRAINT user_capacity_evaluation_approvals_effective_capacity_bounds_check
        CHECK (
            effective_capacity_minutes <= usable_capacity_minutes
            AND spare_reserve_minutes <= usable_capacity_minutes
            AND effective_capacity_minutes = (usable_capacity_minutes - spare_reserve_minutes)
        ),

    CONSTRAINT user_capacity_evaluation_approvals_recommended_poi_ids_array_check
        CHECK (jsonb_typeof(recommended_poi_ids) = 'array'),

    CONSTRAINT user_capacity_evaluation_approvals_approved_poi_ids_array_check
        CHECK (jsonb_typeof(approved_poi_ids) = 'array'),

    CONSTRAINT user_capacity_evaluation_approvals_deferred_poi_ids_array_check
        CHECK (jsonb_typeof(deferred_poi_ids) = 'array'),

    CONSTRAINT user_capacity_evaluation_approvals_superseded_at_check
        CHECK (
            (is_active = TRUE AND superseded_at IS NULL)
            OR (is_active = FALSE AND superseded_at IS NOT NULL)
        )
);

-- One active approval snapshot per user
CREATE UNIQUE INDEX user_capacity_evaluation_approvals_one_active_per_user_idx
ON public.user_capacity_evaluation_approvals (user_id)
WHERE is_active = TRUE;

-- Enable Row Level Security
ALTER TABLE public.user_capacity_evaluation_approvals ENABLE ROW LEVEL SECURITY;

-- Users may read only their own approval snapshots
CREATE POLICY "Users can read their own capacity evaluation approvals"
ON public.user_capacity_evaluation_approvals
FOR SELECT
TO authenticated
USING (auth.uid() = user_id);

-- Least-privilege table grants (approval snapshots are immutable for ordinary clients)
REVOKE ALL ON TABLE public.user_capacity_evaluation_approvals FROM PUBLIC;
REVOKE ALL ON TABLE public.user_capacity_evaluation_approvals FROM anon;
GRANT SELECT ON TABLE public.user_capacity_evaluation_approvals TO authenticated;
