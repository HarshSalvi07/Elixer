-- Elixer Core: user-owned personal foods and reusable custom portions (migration 024)
-- Personal foods live only in their owner's library. Reusable custom portions can
-- belong to any catalogue or personal food and are scoped to the owning user.
-- Existing food log snapshots remain untouched and immutable. Apply manually after
-- reviewing migrations 021-023. No rows are modified or deleted here.

ALTER TABLE public.user_food_logs
    DROP CONSTRAINT user_food_logs_source_id_valid;

ALTER TABLE public.user_food_logs
    ADD CONSTRAINT user_food_logs_source_id_valid
        CHECK (
            source_id IN (
                'usda_fdc_foundation',
                'usda_fdc_sr_legacy',
                'elixer_authored'
            )
        );

ALTER TABLE public.user_food_logs
    DROP CONSTRAINT user_food_logs_custom_portion_shape;

ALTER TABLE public.user_food_logs
    ADD CONSTRAINT user_food_logs_custom_portion_shape
        CHECK (
            custom_portion IS NULL
            OR (
                amount_kind = 'portion'
                AND amount_portion_id = custom_portion->>'id'
                AND amount_unit = 'g'
            )
        );

CREATE TABLE public.user_personal_foods (
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    food_id TEXT NOT NULL,
    name TEXT NOT NULL,
    calories_per_100g DOUBLE PRECISION NOT NULL,
    protein_per_100g DOUBLE PRECISION NOT NULL,
    carbohydrate_per_100g DOUBLE PRECISION NOT NULL,
    fat_per_100g DOUBLE PRECISION NOT NULL,
    fibre_per_100g DOUBLE PRECISION,
    description TEXT,
    category TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    PRIMARY KEY (user_id, food_id),

    CONSTRAINT user_personal_foods_food_id_not_empty
        CHECK (LENGTH(TRIM(food_id)) > 0),
    CONSTRAINT user_personal_foods_name_not_empty
        CHECK (LENGTH(TRIM(name)) > 0),
    CONSTRAINT user_personal_foods_name_trimmed
        CHECK (name = BTRIM(name)),
    CONSTRAINT user_personal_foods_calories_valid
        CHECK (
            calories_per_100g >= 0
            AND calories_per_100g <= 900
            AND calories_per_100g <> 'NaN'::DOUBLE PRECISION
            AND calories_per_100g <> 'Infinity'::DOUBLE PRECISION
            AND calories_per_100g <> '-Infinity'::DOUBLE PRECISION
        ),
    CONSTRAINT user_personal_foods_protein_valid
        CHECK (
            protein_per_100g >= 0
            AND protein_per_100g <> 'NaN'::DOUBLE PRECISION
            AND protein_per_100g <> 'Infinity'::DOUBLE PRECISION
            AND protein_per_100g <> '-Infinity'::DOUBLE PRECISION
        ),
    CONSTRAINT user_personal_foods_carbohydrate_valid
        CHECK (
            carbohydrate_per_100g >= 0
            AND carbohydrate_per_100g <> 'NaN'::DOUBLE PRECISION
            AND carbohydrate_per_100g <> 'Infinity'::DOUBLE PRECISION
            AND carbohydrate_per_100g <> '-Infinity'::DOUBLE PRECISION
        ),
    CONSTRAINT user_personal_foods_fat_valid
        CHECK (
            fat_per_100g >= 0
            AND fat_per_100g <> 'NaN'::DOUBLE PRECISION
            AND fat_per_100g <> 'Infinity'::DOUBLE PRECISION
            AND fat_per_100g <> '-Infinity'::DOUBLE PRECISION
        ),
    CONSTRAINT user_personal_foods_fibre_valid
        CHECK (
            fibre_per_100g IS NULL
            OR (
                fibre_per_100g >= 0
                AND fibre_per_100g <> 'NaN'::DOUBLE PRECISION
                AND fibre_per_100g <> 'Infinity'::DOUBLE PRECISION
                AND fibre_per_100g <> '-Infinity'::DOUBLE PRECISION
            )
        ),
    CONSTRAINT user_personal_foods_macros_valid
        CHECK (
            protein_per_100g + carbohydrate_per_100g + fat_per_100g <= 105
        )
);

CREATE UNIQUE INDEX user_personal_foods_user_name_unique_idx
    ON public.user_personal_foods (user_id, LOWER(BTRIM(name)));

ALTER TABLE public.user_personal_foods ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can read their own personal foods"
ON public.user_personal_foods
FOR SELECT
TO authenticated
USING (auth.uid() = user_id);

CREATE POLICY "Users can insert their own personal foods"
ON public.user_personal_foods
FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own personal foods"
ON public.user_personal_foods
FOR UPDATE
TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete their own personal foods"
ON public.user_personal_foods
FOR DELETE
TO authenticated
USING (auth.uid() = user_id);

REVOKE ALL ON TABLE public.user_personal_foods FROM PUBLIC;
REVOKE ALL ON TABLE public.user_personal_foods FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.user_personal_foods TO authenticated;

CREATE TABLE public.user_custom_portions (
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    portion_id TEXT NOT NULL,
    food_id TEXT NOT NULL,
    label TEXT NOT NULL,
    weight_grams DOUBLE PRECISION NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    PRIMARY KEY (user_id, portion_id),

    CONSTRAINT user_custom_portions_portion_id_not_empty
        CHECK (LENGTH(TRIM(portion_id)) > 0),
    CONSTRAINT user_custom_portions_food_id_not_empty
        CHECK (LENGTH(TRIM(food_id)) > 0),
    CONSTRAINT user_custom_portions_label_not_empty
        CHECK (LENGTH(TRIM(label)) > 0),
    CONSTRAINT user_custom_portions_label_trimmed
        CHECK (label = BTRIM(label)),
    CONSTRAINT user_custom_portions_weight_positive_finite
        CHECK (
            weight_grams > 0
            AND weight_grams <= 1e9
            AND weight_grams <> 'NaN'::DOUBLE PRECISION
            AND weight_grams <> 'Infinity'::DOUBLE PRECISION
            AND weight_grams <> '-Infinity'::DOUBLE PRECISION
        )
);

CREATE UNIQUE INDEX user_custom_portions_user_food_label_unique_idx
    ON public.user_custom_portions (user_id, food_id, LOWER(BTRIM(label)));

ALTER TABLE public.user_custom_portions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can read their own custom portions"
ON public.user_custom_portions
FOR SELECT
TO authenticated
USING (auth.uid() = user_id);

CREATE POLICY "Users can insert their own custom portions"
ON public.user_custom_portions
FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own custom portions"
ON public.user_custom_portions
FOR UPDATE
TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete their own custom portions"
ON public.user_custom_portions
FOR DELETE
TO authenticated
USING (auth.uid() = user_id);

REVOKE ALL ON TABLE public.user_custom_portions FROM PUBLIC;
REVOKE ALL ON TABLE public.user_custom_portions FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.user_custom_portions TO authenticated;
