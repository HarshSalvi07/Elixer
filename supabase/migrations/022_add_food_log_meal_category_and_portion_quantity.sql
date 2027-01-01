-- Elixer Core: meal category and portion quantity for user food logs (migration 022)
-- Adds nullable columns so existing rows remain readable and editable without data loss.
-- New rows written by the app require a meal category and store portion quantity separately
-- from the calculated gram/millilitre amount.
--
-- No rows are modified or deleted here. Apply this migration manually after review.

ALTER TABLE public.user_food_logs
    ADD COLUMN meal_category TEXT,
    ADD COLUMN portion_quantity DOUBLE PRECISION;

ALTER TABLE public.user_food_logs
    ADD CONSTRAINT user_food_logs_meal_category_valid
        CHECK (
            meal_category IS NULL
            OR meal_category IN (
                'breakfast',
                'post_breakfast',
                'lunch',
                'post_lunch',
                'dinner',
                'post_dinner'
            )
        );

ALTER TABLE public.user_food_logs
    ADD CONSTRAINT user_food_logs_portion_quantity_positive_finite
        CHECK (
            portion_quantity IS NULL
            OR (
                portion_quantity > 0
                AND portion_quantity <> 'NaN'::DOUBLE PRECISION
                AND portion_quantity <> 'Infinity'::DOUBLE PRECISION
                AND portion_quantity <> '-Infinity'::DOUBLE PRECISION
            )
        );

ALTER TABLE public.user_food_logs
    ADD CONSTRAINT user_food_logs_portion_quantity_shape
        CHECK (
            (amount_kind = 'grams' AND portion_quantity IS NULL)
            OR (
                amount_kind = 'portion'
                AND (
                    portion_quantity IS NULL
                    OR portion_quantity > 0
                )
            )
        );
