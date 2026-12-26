-- Elixer Core: user capacity assessments (Onboarding Phase 3)
-- Stores draft/completed self-reported assessment inputs only.
-- Phase 4 evaluates feasibility; this table does not store verdicts.

CREATE TABLE public.user_capacity_assessments (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,

    status TEXT NOT NULL DEFAULT 'draft',
    timezone TEXT,

    -- Q1: work/study commitments (weekly schedule, fixed/variable, overnight, per-day customization)
    work_study_commitments JSONB NOT NULL DEFAULT '[]'::jsonb,

    -- Q2: essential recurring responsibilities (empty array = none declared)
    essential_responsibilities JSONB NOT NULL DEFAULT '[]'::jsonb,

    -- Q3: 7-day sleep schedule, recovery habits, energy patterns
    sleep_recovery_energy JSONB NOT NULL DEFAULT '{}'::jsonb,

    -- Q4: overlap-aware estimate + user-confirmed availability (stored separately)
    availability JSONB NOT NULL DEFAULT '{}'::jsonb,

    -- Q5: additional weekly hours + sustainability rating
    sustainable_workload JSONB NOT NULL DEFAULT '{}'::jsonb,

    -- Q6: self-reported multitasking capability (1-10)
    multitasking_rating SMALLINT,

    completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT user_capacity_assessments_status_check
        CHECK (status IN ('draft', 'completed')),

    CONSTRAINT user_capacity_assessments_multitasking_rating_check
        CHECK (
            multitasking_rating IS NULL
            OR (multitasking_rating >= 1 AND multitasking_rating <= 10)
        ),

    CONSTRAINT user_capacity_assessments_completed_at_check
        CHECK (
            (status = 'completed' AND completed_at IS NOT NULL)
            OR (status = 'draft' AND completed_at IS NULL)
        )
);

-- Enable Row Level Security
ALTER TABLE public.user_capacity_assessments ENABLE ROW LEVEL SECURITY;

-- Users may read only their own assessment
CREATE POLICY "Users can read their own capacity assessment"
ON public.user_capacity_assessments
FOR SELECT
TO authenticated
USING (auth.uid() = user_id);

-- Users may insert only their own assessment
CREATE POLICY "Users can insert their own capacity assessment"
ON public.user_capacity_assessments
FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = user_id);

-- Users may update only their own assessment
CREATE POLICY "Users can update their own capacity assessment"
ON public.user_capacity_assessments
FOR UPDATE
TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

-- Least-privilege table grants (RLS enforces row ownership)
REVOKE ALL ON TABLE public.user_capacity_assessments FROM PUBLIC;
REVOKE ALL ON TABLE public.user_capacity_assessments FROM anon;
GRANT SELECT, INSERT, UPDATE ON TABLE public.user_capacity_assessments TO authenticated;
