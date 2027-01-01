-- Elixer Core: user-owned custom food portions on food logs (migration 023)
-- Stores a custom portion snapshot on the owning user's log row so it can be
-- reconstructed after restart. Custom portions are never written to the
-- catalogue or shared with other users. Existing rows remain untouched.
--
-- No rows are modified or deleted here. Apply this migration manually after review.

ALTER TABLE public.user_food_logs
    ADD COLUMN custom_portion JSONB;

ALTER TABLE public.user_food_logs
    ADD CONSTRAINT user_food_logs_custom_portion_valid
        CHECK (
            custom_portion IS NULL
            OR (
                jsonb_typeof(custom_portion) = 'object'
                AND jsonb_typeof(custom_portion->'id') = 'string'
                AND btrim(custom_portion->>'id') <> ''
                AND jsonb_typeof(custom_portion->'label') = 'string'
                AND btrim(custom_portion->>'label') <> ''
                AND custom_portion->>'label' = btrim(custom_portion->>'label')
                AND CASE
                    WHEN jsonb_typeof(custom_portion->'weightGrams') = 'number'
                    THEN (custom_portion->>'weightGrams')::DOUBLE PRECISION > 0
                        AND (custom_portion->>'weightGrams')::DOUBLE PRECISION <> 'NaN'::DOUBLE PRECISION
                        AND (custom_portion->>'weightGrams')::DOUBLE PRECISION <> 'Infinity'::DOUBLE PRECISION
                        AND (custom_portion->>'weightGrams')::DOUBLE PRECISION <> '-Infinity'::DOUBLE PRECISION
                    ELSE FALSE
                END
            )
        );

ALTER TABLE public.user_food_logs
    ADD CONSTRAINT user_food_logs_custom_portion_shape
        CHECK (
            custom_portion IS NULL
            OR (
                amount_kind = 'portion'
                AND amount_portion_id = custom_portion->>'id'
                AND amount_unit = 'g'
                AND standard_portions = '[]'::JSONB
            )
        );
