-- Elixer Core: canonical suggestion and commitment persistence (migration 011)
--
-- Legacy columns keep their original meanings and are never repurposed:
--   original_weekly_minutes = legacy central/default workload estimate
--   adjusted_weekly_minutes = legacy user-adjusted workload value
--   is_user_adjusted        = legacy adjustment indicator
--
-- Canonical suggestion and commitment values are stored in new nullable fields.
-- Historical rows keep canonical commitment fields NULL; only the legacy
-- confirmation flag is backfilled. original_weekly_minutes is NEVER copied into
-- a suggestion field.
--
-- LEGACY CONFIRMATION INVARIANT (H1):
-- A row with no canonical commitment that has is_user_adjusted = FALSE is an
-- *unconfirmed* legacy commitment and must carry
-- legacy_confirmation_required = TRUE. A legacy user-adjusted row preserves its
-- adjusted semantics with legacy_confirmation_required = FALSE. The flag is
-- derived from is_user_adjusted for legacy-only writes by the BEFORE ROW
-- trigger below, so older clients that never send the new columns cannot
-- silently mark an unconfirmed value as confirmed. Once a canonical commitment
-- exists it owns the flag explicitly, and legacy-derived sources must agree
-- with the legacy flag (see commitment_complete).
--
-- CANONICAL ACTIVATION:
-- Phase 4 now writes a canonical commitment for every explicit user action and
-- evaluation/approval require a confirmed canonical commitment. The transitional
-- mirror constraint keeps adjusted_weekly_minutes equal to the canonical
-- commitment while both representations exist. Remove that mirror when legacy
-- columns retire.

ALTER TABLE public.user_poi_workload_estimates
    ADD COLUMN suggestion_weekly_minutes INTEGER,

    ADD COLUMN suggestion_rule_key TEXT,

    ADD COLUMN suggestion_rule_version INTEGER,

    ADD COLUMN suggestion_source TEXT,

    ADD COLUMN suggestion_confidence TEXT,

    ADD COLUMN suggestion_explanation TEXT,

    ADD COLUMN suggestion_inputs_snapshot JSONB,

    ADD COLUMN suggestion_evaluated_at TIMESTAMPTZ,

    ADD COLUMN suggestion_approval_ref TEXT,

    ADD COLUMN suggestion_approved_at TIMESTAMPTZ,

    ADD COLUMN suggestion_rationale TEXT,

    ADD COLUMN suggestion_source_refs TEXT[],

    ADD COLUMN commitment_weekly_minutes INTEGER,

    ADD COLUMN commitment_source TEXT,

    ADD COLUMN commitment_confirmed_at TIMESTAMPTZ,

    ADD COLUMN legacy_confirmation_required BOOLEAN NOT NULL DEFAULT FALSE;

-- Backfill historical rows without inventing confirmation.
-- is_user_adjusted = TRUE is the established confirmed legacy_user_adjusted
-- value, so it receives a mirrored canonical commitment (confirmed_at stays
-- NULL, matching the legacy adjustment contract). is_user_adjusted = FALSE
-- stays canonical NULL and requires explicit confirmation.
-- The 009 BEFORE STATEMENT trigger rejects writes without auth.uid(), so disable
-- only that specific trigger for this backfill. The DO statement is atomic: if the
-- UPDATE fails, the statement rolls back, including the trigger disable, so the
-- trigger cannot remain disabled. Supabase also runs migrations in a transaction.
-- Legacy values are not modified.
DO $$
BEGIN
    ALTER TABLE public.user_poi_workload_estimates
        DISABLE TRIGGER user_poi_workload_estimates_capacity_eval_lock;

    UPDATE public.user_poi_workload_estimates
    SET commitment_weekly_minutes = CASE
            WHEN is_user_adjusted THEN adjusted_weekly_minutes
            ELSE NULL
        END,
        commitment_source = CASE
            WHEN is_user_adjusted THEN 'legacy_user_adjusted'
            ELSE NULL
        END,
        commitment_confirmed_at = NULL,
        legacy_confirmation_required = NOT is_user_adjusted;

    ALTER TABLE public.user_poi_workload_estimates
        ENABLE TRIGGER user_poi_workload_estimates_capacity_eval_lock;
END;
$$;

-- Suggestion constraints mirror the Stage 3B TypeScript suggestion contract:
-- either every suggestion field is NULL, or a complete approved-rule suggestion
-- is present with all required provenance.
ALTER TABLE public.user_poi_workload_estimates
    ADD CONSTRAINT user_poi_workload_estimates_suggestion_weekly_minutes_check
        CHECK (
            suggestion_weekly_minutes IS NULL
            OR suggestion_weekly_minutes >= 0
        ),

    ADD CONSTRAINT user_poi_workload_estimates_suggestion_rule_pair
        CHECK ((suggestion_rule_key IS NULL) = (suggestion_rule_version IS NULL)),

    ADD CONSTRAINT user_poi_workload_estimates_suggestion_rule_key_not_empty
        CHECK (
            suggestion_rule_key IS NULL
            OR LENGTH(TRIM(suggestion_rule_key)) > 0
        ),

    ADD CONSTRAINT user_poi_workload_estimates_suggestion_rule_version_positive
        CHECK (
            suggestion_rule_version IS NULL
            OR suggestion_rule_version > 0
        ),

    ADD CONSTRAINT user_poi_workload_estimates_suggestion_source_valid
        CHECK (
            suggestion_source IS NULL
            OR suggestion_source = 'approved_rule'
        ),

    ADD CONSTRAINT user_poi_workload_estimates_suggestion_confidence_valid
        CHECK (
            suggestion_confidence IS NULL
            OR suggestion_confidence IN (
                'high',
                'medium',
                'low',
                'user_reported',
                'unknown'
            )
        ),

    ADD CONSTRAINT user_poi_workload_estimates_suggestion_text_not_empty
        CHECK (
            (suggestion_explanation IS NULL
                OR LENGTH(TRIM(suggestion_explanation)) > 0)
            AND (suggestion_approval_ref IS NULL
                OR LENGTH(TRIM(suggestion_approval_ref)) > 0)
            AND (suggestion_rationale IS NULL
                OR LENGTH(TRIM(suggestion_rationale)) > 0)
        ),

    ADD CONSTRAINT user_poi_workload_estimates_suggestion_inputs_snapshot_object
        CHECK (
            suggestion_inputs_snapshot IS NULL
            OR JSONB_TYPEOF(suggestion_inputs_snapshot) = 'object'
        ),

    ADD CONSTRAINT user_poi_workload_estimates_suggestion_source_refs_valid
        CHECK (
            suggestion_source_refs IS NULL
            OR (
                CARDINALITY(suggestion_source_refs) > 0
                AND ARRAY_POSITION(suggestion_source_refs, NULL::TEXT) IS NULL
                AND NOT ('' = ANY (suggestion_source_refs))
            )
        ),

    ADD CONSTRAINT user_poi_workload_estimates_suggestion_complete
        CHECK (
            (
                suggestion_weekly_minutes IS NULL
                AND suggestion_rule_key IS NULL
                AND suggestion_rule_version IS NULL
                AND suggestion_source IS NULL
                AND suggestion_confidence IS NULL
                AND suggestion_explanation IS NULL
                AND suggestion_inputs_snapshot IS NULL
                AND suggestion_evaluated_at IS NULL
                AND suggestion_approval_ref IS NULL
                AND suggestion_approved_at IS NULL
                AND suggestion_rationale IS NULL
                AND suggestion_source_refs IS NULL
            )
            OR (
                suggestion_weekly_minutes IS NOT NULL
                AND suggestion_rule_key IS NOT NULL
                AND suggestion_rule_version IS NOT NULL
                AND suggestion_source = 'approved_rule'
                AND suggestion_confidence IS NOT NULL
                AND suggestion_explanation IS NOT NULL
                AND suggestion_inputs_snapshot IS NOT NULL
                AND suggestion_evaluated_at IS NOT NULL
                AND suggestion_approval_ref IS NOT NULL
                AND suggestion_approved_at IS NOT NULL
                AND suggestion_rationale IS NOT NULL
                AND suggestion_source_refs IS NOT NULL
            )
        );

-- Commitment constraints mirror the Stage 3B TypeScript commitment union.
--   * No canonical commitment: the confirmation flag is derived from the legacy
--     is_user_adjusted value, so an unconfirmed legacy row cannot look confirmed.
--   * Canonical commitment present: a confirmation-required commitment must be a
--     legacy-unadjusted value with no confirmation timestamp, and legacy-derived
--     sources must agree with the legacy is_user_adjusted flag. This prevents
--     contradictory canonical and legacy provenance.
ALTER TABLE public.user_poi_workload_estimates
    ADD CONSTRAINT user_poi_workload_estimates_commitment_weekly_minutes_check
        CHECK (
            commitment_weekly_minutes IS NULL
            OR commitment_weekly_minutes >= 0
        ),

    ADD CONSTRAINT user_poi_workload_estimates_commitment_source_valid
        CHECK (
            commitment_source IS NULL
            OR commitment_source IN (
                'direct_user_entry',
                'user_derived',
                'legacy_user_adjusted',
                'legacy_unadjusted'
            )
        ),

    ADD CONSTRAINT user_poi_workload_estimates_commitment_complete
        CHECK (
            (
                commitment_weekly_minutes IS NULL
                AND commitment_source IS NULL
                AND commitment_confirmed_at IS NULL
                AND legacy_confirmation_required = (NOT is_user_adjusted)
            )
            OR (
                commitment_weekly_minutes IS NOT NULL
                AND commitment_source IS NOT NULL
                AND (
                    legacy_confirmation_required = FALSE
                    OR (
                        legacy_confirmation_required = TRUE
                        AND commitment_source = 'legacy_unadjusted'
                        AND commitment_confirmed_at IS NULL
                    )
                )
                AND (
                    commitment_source IN ('direct_user_entry', 'user_derived')
                    OR (commitment_source = 'legacy_user_adjusted' AND is_user_adjusted = TRUE)
                    OR (commitment_source = 'legacy_unadjusted' AND is_user_adjusted = FALSE)
                )
                -- A legacy-unadjusted canonical commitment is either still
                -- unconfirmed (flag TRUE) or explicitly confirmed (timestamp set).
                AND (
                    commitment_source <> 'legacy_unadjusted'
                    OR legacy_confirmation_required = TRUE
                    OR commitment_confirmed_at IS NOT NULL
                )
            )
        ),

    -- Transitional mirror: while legacy columns remain the evaluation surface,
    -- a canonical commitment must equal the legacy adjusted value.
    ADD CONSTRAINT user_poi_workload_estimates_commitment_mirrors_adjusted
        CHECK (
            commitment_weekly_minutes IS NULL
            OR commitment_weekly_minutes = adjusted_weekly_minutes
        );

-- Future legacy-only writes (including older clients) derive the confirmation
-- flag from is_user_adjusted, so an unconfirmed legacy value cannot be stored as
-- confirmed. Canonical commitments keep the flag the writer supplied.
-- The same row guard rejects whitespace-only source references, which a CHECK
-- constraint cannot express because PostgreSQL CHECK forbids subqueries.
CREATE OR REPLACE FUNCTION public.elixer_user_poi_workload_estimate_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
    -- Legacy-only writers (including older clients) do not send canonical
    -- columns. Clear stale canonical values when they change legacy data so the
    -- row falls back to legacy semantics instead of failing or going stale.
    IF TG_OP = 'UPDATE'
        AND NEW.commitment_weekly_minutes IS NOT DISTINCT FROM OLD.commitment_weekly_minutes
        AND NEW.commitment_source IS NOT DISTINCT FROM OLD.commitment_source
        AND NEW.commitment_confirmed_at IS NOT DISTINCT FROM OLD.commitment_confirmed_at
        AND (
            NEW.original_weekly_minutes IS DISTINCT FROM OLD.original_weekly_minutes
            OR NEW.adjusted_weekly_minutes IS DISTINCT FROM OLD.adjusted_weekly_minutes
            OR NEW.is_user_adjusted IS DISTINCT FROM OLD.is_user_adjusted
        )
    THEN
        NEW.commitment_weekly_minutes := NULL;
        NEW.commitment_source := NULL;
        NEW.commitment_confirmed_at := NULL;
    END IF;

    IF NEW.commitment_weekly_minutes IS NULL THEN
        NEW.legacy_confirmation_required := NOT NEW.is_user_adjusted;
    END IF;

    IF NEW.suggestion_source_refs IS NOT NULL THEN
        IF EXISTS (
            SELECT 1
            FROM unnest(NEW.suggestion_source_refs) AS source_ref
            WHERE LENGTH(TRIM(source_ref)) = 0
        ) THEN
            RAISE EXCEPTION USING
                ERRCODE = '23514',
                MESSAGE = 'suggestion_source_refs must not contain empty or whitespace-only references';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

COMMENT ON FUNCTION public.elixer_user_poi_workload_estimate_guard() IS
    'BEFORE ROW guard: derives legacy_confirmation_required from is_user_adjusted for legacy-only rows and rejects whitespace-only suggestion source references.';

DROP TRIGGER IF EXISTS user_poi_workload_estimates_guard ON public.user_poi_workload_estimates;
CREATE TRIGGER user_poi_workload_estimates_guard
BEFORE INSERT OR UPDATE ON public.user_poi_workload_estimates
FOR EACH ROW
EXECUTE FUNCTION public.elixer_user_poi_workload_estimate_guard();

COMMENT ON TABLE public.user_poi_workload_estimates IS
    'Legacy columns retain original meanings. Canonical suggestion/commitment fields are active in Phase 4; evaluation and approval require a confirmed canonical commitment, while historical adjusted rows are backfilled as confirmed legacy_user_adjusted.';

COMMENT ON COLUMN public.user_poi_workload_estimates.legacy_confirmation_required IS
    'TRUE means the legacy unadjusted value must be explicitly confirmed before it may be used for evaluation. Derived from is_user_adjusted for legacy-only rows; owned by a canonical commitment once present.';
