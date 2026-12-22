-- Elixer Core: user POI workload inputs (migration 010)
-- Stores user-provided, POI-specific estimation inputs for the hybrid workload
-- estimation flow. Missing inputs are represented by all three value columns
-- being NULL; explicit zero remains a present value.
--
-- No seed rows or default estimation values are created here.

CREATE TABLE public.user_poi_workload_inputs (
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,

    poi_id UUID NOT NULL REFERENCES public.poi_catalogue(id) ON DELETE RESTRICT,

    input_key TEXT NOT NULL,

    input_kind TEXT NOT NULL,

    value_text TEXT,
    -- NUMERIC. Integer-kind values live here and must stay within the JS
    -- safe-integer range enforced below. Decimal inputs use canonical
    -- value_text so no numeric precision is lost in serialization.
    value_number NUMERIC,
    value_boolean BOOLEAN,

    rule_key TEXT,
    rule_version INTEGER,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    PRIMARY KEY (user_id, poi_id, input_key),

    CONSTRAINT user_poi_workload_inputs_input_kind_valid
        CHECK (input_kind IN (
            'non_negative_integer',
            'non_negative_decimal',
            'boolean',
            'enum'
        )),

    CONSTRAINT user_poi_workload_inputs_input_key_not_empty
        CHECK (LENGTH(TRIM(input_key)) > 0),

    CONSTRAINT user_poi_workload_inputs_rule_pair
        CHECK ((rule_key IS NULL) = (rule_version IS NULL)),

    CONSTRAINT user_poi_workload_inputs_rule_key_not_empty
        CHECK (rule_key IS NULL OR LENGTH(TRIM(rule_key)) > 0),

    CONSTRAINT user_poi_workload_inputs_rule_version_positive
        CHECK (rule_version IS NULL OR rule_version > 0),

    -- Missing input = all value columns NULL. Explicit zero is a present value.
    CONSTRAINT user_poi_workload_inputs_single_value
        CHECK (NUM_NONNULLS(value_text, value_number, value_boolean) <= 1),

    CONSTRAINT user_poi_workload_inputs_value_number_finite
        CHECK (
            value_number IS NULL
            OR (
                value_number <> 'NaN'::NUMERIC
                AND value_number <> 'Infinity'::NUMERIC
                AND value_number <> '-Infinity'::NUMERIC
            )
        ),

    CONSTRAINT user_poi_workload_inputs_value_number_nonnegative
        CHECK (value_number IS NULL OR value_number >= 0),

    CONSTRAINT user_poi_workload_inputs_integer_whole
        CHECK (
            input_kind <> 'non_negative_integer'
            OR value_number IS NULL
            OR value_number = TRUNC(value_number)
        ),

    -- Match TypeScript Number.isSafeInteger: values above 2^53-1 cannot round
    -- trip through a JS number without precision loss.
    CONSTRAINT user_poi_workload_inputs_integer_safe
        CHECK (
            input_kind <> 'non_negative_integer'
            OR value_number IS NULL
            OR value_number <= 9007199254740991
        ),

    CONSTRAINT user_poi_workload_inputs_value_kind_match
        CHECK (
            (input_kind = 'non_negative_integer'
                AND value_text IS NULL
                AND value_boolean IS NULL)
            OR (input_kind = 'non_negative_decimal'
                AND value_number IS NULL
                AND value_boolean IS NULL)
            OR (input_kind = 'boolean'
                AND value_text IS NULL
                AND value_number IS NULL)
            OR (input_kind = 'enum'
                AND value_number IS NULL
                AND value_boolean IS NULL)
        ),

    CONSTRAINT user_poi_workload_inputs_decimal_canonical
        CHECK (
            input_kind <> 'non_negative_decimal'
            OR value_text IS NULL
            OR (
                value_text ~ '^(0|[1-9][0-9]*)([.][0-9]+)?$'
                AND LENGTH(value_text) <= 1000
            )
        ),

    CONSTRAINT user_poi_workload_inputs_enum_text_not_empty
        CHECK (
            input_kind <> 'enum'
            OR value_text IS NULL
            OR LENGTH(TRIM(value_text)) > 0
        )
);

-- Enable Row Level Security
ALTER TABLE public.user_poi_workload_inputs ENABLE ROW LEVEL SECURITY;

-- Users may read only their own POI workload inputs
CREATE POLICY "Users can read their own POI workload inputs"
ON public.user_poi_workload_inputs
FOR SELECT
TO authenticated
USING (auth.uid() = user_id);

-- Users may insert only their own POI workload inputs
CREATE POLICY "Users can insert their own POI workload inputs"
ON public.user_poi_workload_inputs
FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = user_id);

-- Users may update only their own POI workload inputs
CREATE POLICY "Users can update their own POI workload inputs"
ON public.user_poi_workload_inputs
FOR UPDATE
TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

-- Users may delete only their own POI workload inputs
CREATE POLICY "Users can delete their own POI workload inputs"
ON public.user_poi_workload_inputs
FOR DELETE
TO authenticated
USING (auth.uid() = user_id);

-- Least-privilege table grants (RLS enforces row ownership)
REVOKE ALL ON TABLE public.user_poi_workload_inputs FROM PUBLIC;
REVOKE ALL ON TABLE public.user_poi_workload_inputs FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.user_poi_workload_inputs TO authenticated;

-- Reuse the exact 009 per-user advisory lock function on workload-input writes.
-- This keeps input mutations in the same serialization domain as capacity
-- evaluation approval and the other protected Phase 4 tables.
DROP TRIGGER IF EXISTS user_poi_workload_inputs_capacity_eval_lock ON public.user_poi_workload_inputs;
CREATE TRIGGER user_poi_workload_inputs_capacity_eval_lock
BEFORE INSERT OR UPDATE OR DELETE ON public.user_poi_workload_inputs
FOR EACH STATEMENT
EXECUTE FUNCTION public.elixer_capacity_eval_lock_user_trigger();
