-- Elixer Core: user food log persistence (migration 021)
-- Stores each user's food logs with immutable catalogue/source/profile snapshots.
-- Nutrition snapshots are preserved as JSONB, including explicit JSON null values
-- for missing nutrients and numeric zero for reported zero values.
--
-- No rows are seeded here. Apply this migration manually after review.

CREATE TABLE public.user_food_logs (
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,

    log_id TEXT NOT NULL,
    log_date DATE NOT NULL,
    revision INTEGER NOT NULL DEFAULT 1,

    canonical_food_id TEXT NOT NULL,
    source_record_id TEXT NOT NULL,
    source_id TEXT NOT NULL,
    source_version TEXT NOT NULL,
    profile_id TEXT NOT NULL,

    amount_kind TEXT NOT NULL,
    amount_quantity DOUBLE PRECISION NOT NULL,
    amount_unit TEXT NOT NULL,
    amount_portion_id TEXT,

    food JSONB NOT NULL,
    source_record JSONB NOT NULL,
    profile JSONB NOT NULL,
    standard_portions JSONB NOT NULL DEFAULT '[]'::JSONB,
    amount JSONB NOT NULL,
    nutrients JSONB NOT NULL,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    PRIMARY KEY (user_id, log_id),

    CONSTRAINT user_food_logs_log_id_not_empty
        CHECK (LENGTH(TRIM(log_id)) > 0),

    CONSTRAINT user_food_logs_canonical_food_id_not_empty
        CHECK (LENGTH(TRIM(canonical_food_id)) > 0),

    CONSTRAINT user_food_logs_source_record_id_not_empty
        CHECK (LENGTH(TRIM(source_record_id)) > 0),

    CONSTRAINT user_food_logs_source_id_valid
        CHECK (source_id IN ('usda_fdc_foundation', 'usda_fdc_sr_legacy')),

    CONSTRAINT user_food_logs_source_version_not_empty
        CHECK (LENGTH(TRIM(source_version)) > 0),

    CONSTRAINT user_food_logs_profile_id_not_empty
        CHECK (LENGTH(TRIM(profile_id)) > 0),

    CONSTRAINT user_food_logs_revision_positive
        CHECK (revision > 0),

    CONSTRAINT user_food_logs_amount_kind_valid
        CHECK (amount_kind IN ('grams', 'portion')),

    CONSTRAINT user_food_logs_amount_quantity_positive_finite
        CHECK (
            amount_quantity > 0
            AND amount_quantity <> 'NaN'::DOUBLE PRECISION
            AND amount_quantity <> 'Infinity'::DOUBLE PRECISION
            AND amount_quantity <> '-Infinity'::DOUBLE PRECISION
        ),

    CONSTRAINT user_food_logs_amount_unit_valid
        CHECK (amount_unit IN ('g', 'ml')),

    CONSTRAINT user_food_logs_amount_shape
        CHECK (
            (amount_kind = 'grams'
                AND amount_unit = 'g'
                AND amount_portion_id IS NULL)
            OR (amount_kind = 'portion'
                AND amount_portion_id IS NOT NULL
                AND LENGTH(TRIM(amount_portion_id)) > 0)
        ),

    CONSTRAINT user_food_logs_food_object
        CHECK (JSONB_TYPEOF(food) = 'object'),

    CONSTRAINT user_food_logs_source_record_object
        CHECK (JSONB_TYPEOF(source_record) = 'object'),

    CONSTRAINT user_food_logs_profile_object
        CHECK (JSONB_TYPEOF(profile) = 'object'),

    CONSTRAINT user_food_logs_standard_portions_array
        CHECK (JSONB_TYPEOF(standard_portions) = 'array'),

    CONSTRAINT user_food_logs_amount_object
        CHECK (JSONB_TYPEOF(amount) = 'object'),

    -- Preserve every canonical nutrient key. Missing nutrients stay JSON null;
    -- reported zero stays numeric 0. Unknown nutrient keys are rejected.
    CONSTRAINT user_food_logs_nutrients_shape
        CHECK (
            JSONB_TYPEOF(nutrients) = 'object'
            AND nutrients ?& ARRAY[
                'energy_kcal',
                'protein',
                'carbohydrate',
                'fat',
                'fibre',
                'sugar',
                'saturated_fat',
                'sodium'
            ]
            AND (nutrients - ARRAY[
                'energy_kcal',
                'protein',
                'carbohydrate',
                'fat',
                'fibre',
                'sugar',
                'saturated_fat',
                'sodium'
            ]) = '{}'::JSONB
        )
);

CREATE INDEX user_food_logs_user_date_idx
    ON public.user_food_logs (user_id, log_date, log_id);

-- Enable Row Level Security
ALTER TABLE public.user_food_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can read their own food logs"
ON public.user_food_logs
FOR SELECT
TO authenticated
USING (auth.uid() = user_id);

CREATE POLICY "Users can insert their own food logs"
ON public.user_food_logs
FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own food logs"
ON public.user_food_logs
FOR UPDATE
TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete their own food logs"
ON public.user_food_logs
FOR DELETE
TO authenticated
USING (auth.uid() = user_id);

-- Least-privilege table grants (RLS enforces row ownership)
REVOKE ALL ON TABLE public.user_food_logs FROM PUBLIC;
REVOKE ALL ON TABLE public.user_food_logs FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.user_food_logs TO authenticated;

-- Preserve catalogue identity, source record, profile and portion snapshots once
-- written. Only mutable log fields (date, amount, nutrients, revision) may change.
CREATE OR REPLACE FUNCTION public.enforce_user_food_log_snapshot_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
    IF NEW.user_id IS DISTINCT FROM OLD.user_id
        OR NEW.log_id IS DISTINCT FROM OLD.log_id
        OR NEW.canonical_food_id IS DISTINCT FROM OLD.canonical_food_id
        OR NEW.source_record_id IS DISTINCT FROM OLD.source_record_id
        OR NEW.source_id IS DISTINCT FROM OLD.source_id
        OR NEW.source_version IS DISTINCT FROM OLD.source_version
        OR NEW.profile_id IS DISTINCT FROM OLD.profile_id
        OR NEW.food IS DISTINCT FROM OLD.food
        OR NEW.source_record IS DISTINCT FROM OLD.source_record
        OR NEW.profile IS DISTINCT FROM OLD.profile
        OR NEW.standard_portions IS DISTINCT FROM OLD.standard_portions
        OR NEW.created_at IS DISTINCT FROM OLD.created_at
    THEN
        RAISE EXCEPTION 'user_food_logs immutable snapshot fields cannot be changed';
    END IF;

    IF NEW.revision <> OLD.revision + 1 THEN
        RAISE EXCEPTION 'user_food_logs revision must increment by one';
    END IF;

    NEW.updated_at := NOW();
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_user_food_log_snapshot_immutability() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.enforce_user_food_log_snapshot_immutability() TO authenticated;

DROP TRIGGER IF EXISTS user_food_logs_immutable_snapshot ON public.user_food_logs;
CREATE TRIGGER user_food_logs_immutable_snapshot
BEFORE UPDATE ON public.user_food_logs
FOR EACH ROW
EXECUTE FUNCTION public.enforce_user_food_log_snapshot_immutability();
