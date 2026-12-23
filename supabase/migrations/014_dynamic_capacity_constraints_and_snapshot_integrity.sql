-- Elixer Core: dynamic capacity constraints and snapshot integrity (migration 014)
--
-- Replaces the legacy workspace/approval CHECK constraints that treated the
-- sustainability reference U as a capacity cap with C = T. Existing historical
-- rows remain valid via NOT VALID while new and updated rows enforce C = T.
--
-- Also hardens approve_capacity_evaluation payload validation so missing keys
-- (including sustainability_acknowledged) and non-boolean acknowledgements are
-- rejected explicitly, and rebuilds authoritative nested decision_snapshot
-- fields from server-locked values instead of trusting client-supplied totals.
--
-- Depends on migration 013 dynamic capacity approval function.

ALTER TABLE public.user_capacity_evaluations
  DROP CONSTRAINT IF EXISTS user_capacity_evaluations_usable_capacity_bounds_check;

ALTER TABLE public.user_capacity_evaluations
  ADD CONSTRAINT user_capacity_evaluations_usable_capacity_bounds_check
  CHECK (usable_capacity_minutes = time_availability_minutes) NOT VALID;

ALTER TABLE public.user_capacity_evaluation_approvals
  DROP CONSTRAINT IF EXISTS user_capacity_evaluation_approvals_usable_capacity_bounds_check;

ALTER TABLE public.user_capacity_evaluation_approvals
  ADD CONSTRAINT user_capacity_evaluation_approvals_usable_capacity_bounds_check
  CHECK (usable_capacity_minutes = time_availability_minutes) NOT VALID;

CREATE OR REPLACE FUNCTION public.approve_capacity_evaluation(p_payload jsonb)
RETURNS public.user_capacity_evaluation_approvals
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_uid uuid;
  v_workspace public.user_capacity_evaluations%ROWTYPE;
  v_assessment public.user_capacity_assessments%ROWTYPE;
  v_active_approval_id uuid;
  v_inserted public.user_capacity_evaluation_approvals%ROWTYPE;

  v_payload jsonb := p_payload;
  v_payload_fp_text text;
  v_payload_fp_json jsonb;
  v_workspace_fp_json jsonb;
  v_db_fp_json jsonb;
  v_norm_payload_fp_json jsonb;
  v_norm_workspace_fp_json jsonb;

  v_capacity_assessment_updated_at timestamptz;
  v_time_availability_minutes integer;
  v_sustainable_commitment_cap_minutes integer;
  v_usable_capacity_minutes integer;
  v_spare_reserve_minutes integer;
  v_effective_capacity_minutes integer;
  v_sustainability_acknowledged boolean;

  v_t integer;
  v_u integer;
  v_c integer;
  v_b integer;

  v_sustainable_hours_text text;
  v_sustainable_hours numeric;
  v_u_rounded numeric;

  v_recommended_poi_ids jsonb;
  v_approved_poi_ids jsonb;
  v_deferred_poi_ids jsonb;
  v_decision_snapshot jsonb;

  v_recommended_ids text[];
  v_approved_ids text[];
  v_deferred_ids text[];
  v_provisional_ids text[];
  v_estimate_ids text[];
  v_approved_workload integer;
  v_min_adjusted integer;
  v_estimate_count integer;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION USING
      ERRCODE = '42501',
      MESSAGE = 'capacity_eval_approval: authentication required';
  END IF;

  IF v_payload IS NULL OR pg_catalog.jsonb_typeof(v_payload) <> 'object' THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'capacity_eval_approval: payload must be a JSON object';
  END IF;

  -- Strict payload shape: reject unknown keys.
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.jsonb_object_keys(v_payload) AS k(key)
    WHERE k.key NOT IN (
      'capacity_assessment_updated_at',
      'poi_selection_fingerprint',
      'time_availability_minutes',
      'sustainable_commitment_cap_minutes',
      'usable_capacity_minutes',
      'spare_reserve_minutes',
      'effective_capacity_minutes',
      'recommended_poi_ids',
      'approved_poi_ids',
      'deferred_poi_ids',
      'sustainability_acknowledged',
      'decision_snapshot'
    )
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'capacity_eval_approval: payload contains unknown keys';
  END IF;

  -- Explicit key-presence checks: jsonb_typeof of a missing key is NULL, so
  -- type-only comparisons can silently pass without this guard.
  IF NOT pg_catalog.jsonb_exists(v_payload, 'capacity_assessment_updated_at')
     OR NOT pg_catalog.jsonb_exists(v_payload, 'poi_selection_fingerprint')
     OR NOT pg_catalog.jsonb_exists(v_payload, 'time_availability_minutes')
     OR NOT pg_catalog.jsonb_exists(v_payload, 'sustainable_commitment_cap_minutes')
     OR NOT pg_catalog.jsonb_exists(v_payload, 'usable_capacity_minutes')
     OR NOT pg_catalog.jsonb_exists(v_payload, 'spare_reserve_minutes')
     OR NOT pg_catalog.jsonb_exists(v_payload, 'effective_capacity_minutes')
     OR NOT pg_catalog.jsonb_exists(v_payload, 'recommended_poi_ids')
     OR NOT pg_catalog.jsonb_exists(v_payload, 'approved_poi_ids')
     OR NOT pg_catalog.jsonb_exists(v_payload, 'deferred_poi_ids')
     OR NOT pg_catalog.jsonb_exists(v_payload, 'sustainability_acknowledged')
     OR NOT pg_catalog.jsonb_exists(v_payload, 'decision_snapshot') THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'capacity_eval_approval: missing required payload key';
  END IF;

  IF pg_catalog.jsonb_typeof(v_payload->'capacity_assessment_updated_at') <> 'string' THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'capacity_eval_approval: capacity_assessment_updated_at must be a string';
  END IF;

  BEGIN
    v_capacity_assessment_updated_at := (v_payload->>'capacity_assessment_updated_at')::timestamptz;
  EXCEPTION
    WHEN others THEN
      RAISE EXCEPTION USING
        ERRCODE = '22023',
        MESSAGE = 'capacity_eval_approval: capacity_assessment_updated_at must be a valid timestamptz';
  END;

  IF pg_catalog.jsonb_typeof(v_payload->'poi_selection_fingerprint') <> 'string'
     OR pg_catalog.btrim(v_payload->>'poi_selection_fingerprint') = '' THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'capacity_eval_approval: poi_selection_fingerprint must be a non-empty string';
  END IF;
  v_payload_fp_text := v_payload->>'poi_selection_fingerprint';

  BEGIN
    v_payload_fp_json := v_payload_fp_text::jsonb;
  EXCEPTION
    WHEN invalid_text_representation THEN
      RAISE EXCEPTION USING
        ERRCODE = '22023',
        MESSAGE = 'capacity_eval_approval: poi_selection_fingerprint must be valid JSON';
  END;

  IF pg_catalog.jsonb_typeof(v_payload->'time_availability_minutes') <> 'number'
     OR (v_payload->'time_availability_minutes')::numeric % 1 <> 0
     OR (v_payload->'time_availability_minutes')::numeric < 0
     OR (v_payload->'time_availability_minutes')::numeric > 2147483647 THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'capacity_eval_approval: time_availability_minutes must be a non-negative integer';
  END IF;
  v_time_availability_minutes := (v_payload->>'time_availability_minutes')::integer;

  IF pg_catalog.jsonb_typeof(v_payload->'sustainable_commitment_cap_minutes') <> 'number'
     OR (v_payload->'sustainable_commitment_cap_minutes')::numeric % 1 <> 0
     OR (v_payload->'sustainable_commitment_cap_minutes')::numeric < 0
     OR (v_payload->'sustainable_commitment_cap_minutes')::numeric > 2147483647 THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'capacity_eval_approval: sustainable_commitment_cap_minutes must be a non-negative integer';
  END IF;
  v_sustainable_commitment_cap_minutes := (v_payload->>'sustainable_commitment_cap_minutes')::integer;

  IF pg_catalog.jsonb_typeof(v_payload->'usable_capacity_minutes') <> 'number'
     OR (v_payload->'usable_capacity_minutes')::numeric % 1 <> 0
     OR (v_payload->'usable_capacity_minutes')::numeric < 0
     OR (v_payload->'usable_capacity_minutes')::numeric > 2147483647 THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'capacity_eval_approval: usable_capacity_minutes must be a non-negative integer';
  END IF;
  v_usable_capacity_minutes := (v_payload->>'usable_capacity_minutes')::integer;

  IF pg_catalog.jsonb_typeof(v_payload->'spare_reserve_minutes') <> 'number'
     OR (v_payload->'spare_reserve_minutes')::numeric % 1 <> 0
     OR (v_payload->'spare_reserve_minutes')::numeric < 0
     OR (v_payload->'spare_reserve_minutes')::numeric > 2147483647 THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'capacity_eval_approval: spare_reserve_minutes must be a non-negative integer';
  END IF;
  v_spare_reserve_minutes := (v_payload->>'spare_reserve_minutes')::integer;

  IF pg_catalog.jsonb_typeof(v_payload->'effective_capacity_minutes') <> 'number'
     OR (v_payload->'effective_capacity_minutes')::numeric % 1 <> 0
     OR (v_payload->'effective_capacity_minutes')::numeric < 0
     OR (v_payload->'effective_capacity_minutes')::numeric > 2147483647 THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'capacity_eval_approval: effective_capacity_minutes must be a non-negative integer';
  END IF;
  v_effective_capacity_minutes := (v_payload->>'effective_capacity_minutes')::integer;

  v_recommended_poi_ids := v_payload->'recommended_poi_ids';
  v_approved_poi_ids := v_payload->'approved_poi_ids';
  v_deferred_poi_ids := v_payload->'deferred_poi_ids';
  v_decision_snapshot := v_payload->'decision_snapshot';

  IF pg_catalog.jsonb_typeof(v_recommended_poi_ids) <> 'array' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'capacity_eval_approval: recommended_poi_ids must be an array';
  END IF;
  IF pg_catalog.jsonb_typeof(v_approved_poi_ids) <> 'array' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'capacity_eval_approval: approved_poi_ids must be an array';
  END IF;
  IF pg_catalog.jsonb_typeof(v_deferred_poi_ids) <> 'array' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'capacity_eval_approval: deferred_poi_ids must be an array';
  END IF;
  IF pg_catalog.jsonb_typeof(v_decision_snapshot) <> 'object' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'capacity_eval_approval: decision_snapshot must be a JSON object';
  END IF;
  IF NOT pg_catalog.jsonb_exists(v_payload, 'sustainability_acknowledged')
     OR pg_catalog.jsonb_typeof(v_payload->'sustainability_acknowledged') <> 'boolean' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'capacity_eval_approval: sustainability_acknowledged must be a boolean';
  END IF;
  v_sustainability_acknowledged := (v_payload->>'sustainability_acknowledged')::boolean;

  IF pg_catalog.jsonb_array_length(v_approved_poi_ids) = 0 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'capacity_eval_approval: approved_poi_ids must not be empty';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_catalog.jsonb_array_elements(v_recommended_poi_ids) AS t(item)
    WHERE pg_catalog.jsonb_typeof(t.item) <> 'string' OR pg_catalog.btrim(t.item #>> '{}') = ''
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'capacity_eval_approval: recommended_poi_ids must contain non-empty strings';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_catalog.jsonb_array_elements(v_approved_poi_ids) AS t(item)
    WHERE pg_catalog.jsonb_typeof(t.item) <> 'string' OR pg_catalog.btrim(t.item #>> '{}') = ''
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'capacity_eval_approval: approved_poi_ids must contain non-empty strings';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_catalog.jsonb_array_elements(v_deferred_poi_ids) AS t(item)
    WHERE pg_catalog.jsonb_typeof(t.item) <> 'string' OR pg_catalog.btrim(t.item #>> '{}') = ''
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'capacity_eval_approval: deferred_poi_ids must contain non-empty strings';
  END IF;

  SELECT pg_catalog.array_agg(value ORDER BY ord)
  INTO v_recommended_ids
  FROM (
    SELECT t.item #>> '{}' AS value, t.ordinality AS ord
    FROM pg_catalog.jsonb_array_elements(v_recommended_poi_ids) WITH ORDINALITY AS t(item, ordinality)
  ) s;

  SELECT pg_catalog.array_agg(value ORDER BY ord)
  INTO v_approved_ids
  FROM (
    SELECT t.item #>> '{}' AS value, t.ordinality AS ord
    FROM pg_catalog.jsonb_array_elements(v_approved_poi_ids) WITH ORDINALITY AS t(item, ordinality)
  ) s;

  SELECT pg_catalog.array_agg(value ORDER BY ord)
  INTO v_deferred_ids
  FROM (
    SELECT t.item #>> '{}' AS value, t.ordinality AS ord
    FROM pg_catalog.jsonb_array_elements(v_deferred_poi_ids) WITH ORDINALITY AS t(item, ordinality)
  ) s;

  v_recommended_ids := COALESCE(v_recommended_ids, ARRAY[]::text[]);
  v_approved_ids := COALESCE(v_approved_ids, ARRAY[]::text[]);
  v_deferred_ids := COALESCE(v_deferred_ids, ARRAY[]::text[]);

  IF (SELECT COUNT(*) FROM (SELECT DISTINCT pg_catalog.unnest(v_recommended_ids)) d) <> array_length(v_recommended_ids, 1) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'capacity_eval_approval: recommended_poi_ids must not contain duplicates';
  END IF;
  IF (SELECT COUNT(*) FROM (SELECT DISTINCT pg_catalog.unnest(v_approved_ids)) d) <> array_length(v_approved_ids, 1) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'capacity_eval_approval: approved_poi_ids must not contain duplicates';
  END IF;
  IF (SELECT COUNT(*) FROM (SELECT DISTINCT pg_catalog.unnest(v_deferred_ids)) d) <> array_length(v_deferred_ids, 1) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'capacity_eval_approval: deferred_poi_ids must not contain duplicates';
  END IF;

  -- Validate UUID format early (will also cast later).
  BEGIN
    PERFORM (pg_catalog.unnest(v_recommended_ids))::uuid;
    PERFORM (pg_catalog.unnest(v_approved_ids))::uuid;
    PERFORM (pg_catalog.unnest(v_deferred_ids))::uuid;
  EXCEPTION
    WHEN invalid_text_representation THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'capacity_eval_approval: POI ids must be valid UUIDs';
  END;

  -- Serialize per-user approval/mutation path before any row locks.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('elixer:capacity_eval_approval:' || v_uid::text, 0::bigint)
  );

  SELECT *
  INTO v_workspace
  FROM public.user_capacity_evaluations
  WHERE user_id = v_uid
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0002',
      MESSAGE = 'capacity_eval_approval: workspace not found';
  END IF;

  IF v_workspace.status <> 'ready' THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'capacity_eval_approval: workspace not ready';
  END IF;

  SELECT *
  INTO v_assessment
  FROM public.user_capacity_assessments
  WHERE user_id = v_uid
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0002',
      MESSAGE = 'capacity_eval_approval: assessment not found';
  END IF;

  IF v_workspace.capacity_assessment_updated_at IS DISTINCT FROM v_capacity_assessment_updated_at
     OR v_assessment.updated_at IS DISTINCT FROM v_capacity_assessment_updated_at THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'capacity_eval_approval: stale assessment timestamp';
  END IF;
  -- Workspace identity must match payload (prevents approving a different evaluation).
  IF v_workspace.time_availability_minutes <> v_time_availability_minutes
     OR v_workspace.sustainable_commitment_cap_minutes <> v_sustainable_commitment_cap_minutes
     OR v_workspace.usable_capacity_minutes <> v_usable_capacity_minutes
     OR v_workspace.spare_reserve_minutes <> v_spare_reserve_minutes
     OR v_workspace.effective_capacity_minutes <> v_effective_capacity_minutes THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'capacity_eval_approval: payload capacity values do not match workspace';
  END IF;

  IF v_workspace.recommended_poi_ids IS DISTINCT FROM v_recommended_poi_ids
     OR v_workspace.deferred_poi_ids IS DISTINCT FROM v_deferred_poi_ids THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'capacity_eval_approval: payload recommendation does not match workspace';
  END IF;

  -- Recompute T from authoritative assessment (confirmed availability only).
  IF pg_catalog.jsonb_typeof(v_assessment.availability->'confirmedWeeklyMinutes') <> 'number'
     OR ((v_assessment.availability->'confirmedWeeklyMinutes')::numeric % 1) <> 0
     OR ((v_assessment.availability->'confirmedWeeklyMinutes')::numeric < 0)
     OR ((v_assessment.availability->'confirmedWeeklyMinutes')::numeric > 2147483647) THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'capacity_eval_approval: invalid confirmed availability';
  END IF;
  v_t := (v_assessment.availability->>'confirmedWeeklyMinutes')::integer;

  -- Recompute U from authoritative assessment (sustainable additional hours).
  -- Accept decimal/scientific forms accepted by TS parseNonNegativeNumber()/JS Number(),
  -- reject empty/non-numeric/NaN/Infinity/negative/out-of-range.
  v_sustainable_hours_text := pg_catalog.btrim(COALESCE(v_assessment.sustainable_workload->>'additionalWeeklyHours', ''));
  IF v_sustainable_hours_text = '' THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'capacity_eval_approval: invalid sustainable workload';
  END IF;

  BEGIN
    v_sustainable_hours := v_sustainable_hours_text::numeric;
  EXCEPTION
    WHEN invalid_text_representation OR numeric_value_out_of_range THEN
      RAISE EXCEPTION USING
        ERRCODE = '22023',
        MESSAGE = 'capacity_eval_approval: invalid sustainable workload';
  END;

  -- numeric accepts NaN; reject NaN/negative explicitly. Guard defensively for non-finite text forms.
  IF v_sustainable_hours IS NULL
     OR v_sustainable_hours < 0
     OR (v_sustainable_hours::text) IN ('NaN', 'Infinity', '-Infinity') THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'capacity_eval_approval: invalid sustainable workload';
  END IF;

  v_u_rounded := pg_catalog.round(v_sustainable_hours * 60::numeric); -- half-up, non-negative
  IF v_u_rounded < 0 OR v_u_rounded > 2147483647::numeric THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'capacity_eval_approval: invalid sustainable workload';
  END IF;
  v_u := v_u_rounded::integer;

  v_c := v_t;
  IF v_spare_reserve_minutes > v_c THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'capacity_eval_approval: spare reserve exceeds confirmed availability';
  END IF;
  v_b := v_c - v_spare_reserve_minutes;

  IF v_time_availability_minutes <> v_t
     OR v_sustainable_commitment_cap_minutes <> v_u
     OR v_usable_capacity_minutes <> v_c
     OR v_effective_capacity_minutes <> v_b THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'capacity_eval_approval: payload capacity values do not match authoritative assessment';
  END IF;

  -- Lock provisional POI rows (selected + active) and capture canonical source.
  DROP TABLE IF EXISTS tmp_capacity_eval_pois;
  CREATE TEMP TABLE tmp_capacity_eval_pois (
    poi_id uuid NOT NULL,
    poi_id_text text NOT NULL,
    priority text NOT NULL,
    status text NOT NULL,
    baseline text NULL,
    target text NULL,
    updated_at timestamptz NOT NULL,
    updated_at_iso text NOT NULL
  ) ON COMMIT DROP;

  INSERT INTO tmp_capacity_eval_pois (
    poi_id,
    poi_id_text,
    priority,
    status,
    baseline,
    target,
    updated_at,
    updated_at_iso
  )
  SELECT
    p.poi_id,
    p.poi_id::text,
    p.priority,
    p.status,
    p.baseline,
    p.target,
    p.updated_at,
    public.elixer_capacity_eval_iso_utc_ms(p.updated_at)
  FROM public.user_pois AS p
  WHERE p.user_id = v_uid
    AND p.status IN ('selected', 'active')
  ORDER BY p.poi_id
  FOR UPDATE;

  SELECT COALESCE(pg_catalog.array_agg(poi_id_text ORDER BY poi_id_text), ARRAY[]::text[])
  INTO v_provisional_ids
  FROM tmp_capacity_eval_pois;

  IF array_length(v_provisional_ids, 1) IS NULL THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'capacity_eval_approval: no provisional POI selections';
  END IF;

  -- Reconstruct DB fingerprint v2 (canonical JS ISO-8601 UTC ms timestamps).
  SELECT pg_catalog.jsonb_build_object(
    'v', 2,
    'includedStatuses', pg_catalog.jsonb_build_array('active', 'selected'),
    'items', COALESCE(
      pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'poi_id', poi_id_text,
          'priority', priority,
          'status', status,
          'baseline', baseline,
          'target', target,
          'updated_at', updated_at_iso
        )
        ORDER BY poi_id_text
      ),
      '[]'::jsonb
    )
  )
  INTO v_db_fp_json
  FROM tmp_capacity_eval_pois;

  -- Parse and normalize workspace fingerprint JSON.
  BEGIN
    v_workspace_fp_json := v_workspace.poi_selection_fingerprint::jsonb;
  EXCEPTION
    WHEN invalid_text_representation THEN
      RAISE EXCEPTION USING
        ERRCODE = '22023',
        MESSAGE = 'capacity_eval_approval: workspace fingerprint is invalid JSON';
  END;

  -- Payload fingerprint root/top-level validation (before any jsonb_array_elements call).
  IF pg_catalog.jsonb_typeof(v_payload_fp_json) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'capacity_eval_approval: payload fingerprint must be a JSON object';
  END IF;
  IF NOT (v_payload_fp_json ? 'v')
     OR pg_catalog.jsonb_typeof(v_payload_fp_json->'v') <> 'number'
     OR (v_payload_fp_json->'v')::numeric IS DISTINCT FROM 2::numeric THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'capacity_eval_approval: payload fingerprint version mismatch';
  END IF;
  IF NOT (v_payload_fp_json ? 'includedStatuses')
     OR v_payload_fp_json->'includedStatuses' IS DISTINCT FROM pg_catalog.jsonb_build_array('active', 'selected') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'capacity_eval_approval: payload fingerprint includedStatuses mismatch';
  END IF;
  IF NOT (v_payload_fp_json ? 'items')
     OR pg_catalog.jsonb_typeof(v_payload_fp_json->'items') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'capacity_eval_approval: payload fingerprint items must be an array';
  END IF;

  -- Payload item shape validation (NULL-safe; missing required keys rejected explicitly).
  -- baseline/target may be JSON null or string, but must not be missing.
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.jsonb_array_elements(v_payload_fp_json->'items') AS t(item)
    WHERE CASE
      WHEN pg_catalog.jsonb_typeof(t.item) <> 'object' THEN true
      WHEN NOT (t.item ? 'poi_id') THEN true
      WHEN NOT (t.item ? 'priority') THEN true
      WHEN NOT (t.item ? 'status') THEN true
      WHEN NOT (t.item ? 'baseline') THEN true
      WHEN NOT (t.item ? 'target') THEN true
      WHEN NOT (t.item ? 'updated_at') THEN true
      WHEN pg_catalog.jsonb_typeof(t.item->'poi_id') <> 'string' THEN true
      WHEN pg_catalog.jsonb_typeof(t.item->'priority') <> 'string' THEN true
      WHEN pg_catalog.jsonb_typeof(t.item->'status') <> 'string' THEN true
      WHEN pg_catalog.jsonb_typeof(t.item->'baseline') NOT IN ('string', 'null') THEN true
      WHEN pg_catalog.jsonb_typeof(t.item->'target') NOT IN ('string', 'null') THEN true
      WHEN pg_catalog.jsonb_typeof(t.item->'updated_at') <> 'string' THEN true
      WHEN pg_catalog.btrim(t.item->>'poi_id') = '' THEN true
      WHEN pg_catalog.btrim(t.item->>'updated_at') = '' THEN true
      -- Require explicit Z or numeric UTC offset; reject impossible numeric offsets before cast.
      WHEN (t.item->>'updated_at') !~ '([zZ]|[+\-](?:[01][0-9]|2[0-3])(?::[0-5][0-9])?)$' THEN true
      ELSE false
    END
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'capacity_eval_approval: payload fingerprint item shape is invalid';
  END IF;

  -- Reject duplicate poi_id in payload fingerprint.
  IF EXISTS (
    SELECT 1
    FROM (
      SELECT t.item->>'poi_id' AS poi_id
      FROM pg_catalog.jsonb_array_elements(v_payload_fp_json->'items') AS t(item)
    ) AS s(poi_id)
    GROUP BY s.poi_id
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'capacity_eval_approval: payload fingerprint contains duplicate poi_id';
  END IF;

  -- Canonicalize payload fingerprint: normalize updated_at to JS ISO UTC ms and sort items by poi_id.
  BEGIN
    SELECT pg_catalog.jsonb_build_object(
      'v', 2,
      'includedStatuses', pg_catalog.jsonb_build_array('active', 'selected'),
      'items', COALESCE(
        pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object(
            'poi_id', t.item->>'poi_id',
            'priority', t.item->>'priority',
            'status', t.item->>'status',
            'baseline', CASE WHEN pg_catalog.jsonb_typeof(t.item->'baseline') = 'null' THEN NULL ELSE t.item->>'baseline' END,
            'target', CASE WHEN pg_catalog.jsonb_typeof(t.item->'target') = 'null' THEN NULL ELSE t.item->>'target' END,
            'updated_at', public.elixer_capacity_eval_iso_utc_ms((t.item->>'updated_at')::timestamptz)
          )
          ORDER BY t.item->>'poi_id'
        ),
        '[]'::jsonb
      )
    )
    INTO v_norm_payload_fp_json
    FROM pg_catalog.jsonb_array_elements(v_payload_fp_json->'items') AS t(item);
  EXCEPTION
    WHEN invalid_datetime_format OR datetime_field_overflow OR invalid_text_representation OR invalid_time_zone_displacement_value THEN
      RAISE EXCEPTION USING
        ERRCODE = '22023',
        MESSAGE = 'capacity_eval_approval: payload fingerprint updated_at is invalid';
  END;

  -- Workspace fingerprint root/top-level validation (before any jsonb_array_elements call).
  IF pg_catalog.jsonb_typeof(v_workspace_fp_json) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'capacity_eval_approval: workspace fingerprint must be a JSON object';
  END IF;
  IF NOT (v_workspace_fp_json ? 'v')
     OR pg_catalog.jsonb_typeof(v_workspace_fp_json->'v') <> 'number'
     OR (v_workspace_fp_json->'v')::numeric IS DISTINCT FROM 2::numeric THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'capacity_eval_approval: workspace fingerprint version mismatch';
  END IF;
  IF NOT (v_workspace_fp_json ? 'includedStatuses')
     OR v_workspace_fp_json->'includedStatuses' IS DISTINCT FROM pg_catalog.jsonb_build_array('active', 'selected') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'capacity_eval_approval: workspace fingerprint includedStatuses mismatch';
  END IF;
  IF NOT (v_workspace_fp_json ? 'items')
     OR pg_catalog.jsonb_typeof(v_workspace_fp_json->'items') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'capacity_eval_approval: workspace fingerprint items must be an array';
  END IF;

  -- Workspace item shape validation (NULL-safe; missing required keys rejected explicitly).
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.jsonb_array_elements(v_workspace_fp_json->'items') AS t(item)
    WHERE CASE
      WHEN pg_catalog.jsonb_typeof(t.item) <> 'object' THEN true
      WHEN NOT (t.item ? 'poi_id') THEN true
      WHEN NOT (t.item ? 'priority') THEN true
      WHEN NOT (t.item ? 'status') THEN true
      WHEN NOT (t.item ? 'baseline') THEN true
      WHEN NOT (t.item ? 'target') THEN true
      WHEN NOT (t.item ? 'updated_at') THEN true
      WHEN pg_catalog.jsonb_typeof(t.item->'poi_id') <> 'string' THEN true
      WHEN pg_catalog.jsonb_typeof(t.item->'priority') <> 'string' THEN true
      WHEN pg_catalog.jsonb_typeof(t.item->'status') <> 'string' THEN true
      WHEN pg_catalog.jsonb_typeof(t.item->'baseline') NOT IN ('string', 'null') THEN true
      WHEN pg_catalog.jsonb_typeof(t.item->'target') NOT IN ('string', 'null') THEN true
      WHEN pg_catalog.jsonb_typeof(t.item->'updated_at') <> 'string' THEN true
      WHEN pg_catalog.btrim(t.item->>'poi_id') = '' THEN true
      WHEN pg_catalog.btrim(t.item->>'updated_at') = '' THEN true
      -- Require explicit Z or numeric UTC offset; reject impossible numeric offsets before cast.
      WHEN (t.item->>'updated_at') !~ '([zZ]|[+\-](?:[01][0-9]|2[0-3])(?::[0-5][0-9])?)$' THEN true
      ELSE false
    END
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'capacity_eval_approval: workspace fingerprint item shape is invalid';
  END IF;

  -- Reject duplicate poi_id in workspace fingerprint.
  IF EXISTS (
    SELECT 1
    FROM (
      SELECT t.item->>'poi_id' AS poi_id
      FROM pg_catalog.jsonb_array_elements(v_workspace_fp_json->'items') AS t(item)
    ) AS s(poi_id)
    GROUP BY s.poi_id
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'capacity_eval_approval: workspace fingerprint contains duplicate poi_id';
  END IF;

  -- Canonicalize workspace fingerprint: normalize updated_at to JS ISO UTC ms and sort items by poi_id.
  BEGIN
    SELECT pg_catalog.jsonb_build_object(
      'v', 2,
      'includedStatuses', pg_catalog.jsonb_build_array('active', 'selected'),
      'items', COALESCE(
        pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object(
            'poi_id', t.item->>'poi_id',
            'priority', t.item->>'priority',
            'status', t.item->>'status',
            'baseline', CASE WHEN pg_catalog.jsonb_typeof(t.item->'baseline') = 'null' THEN NULL ELSE t.item->>'baseline' END,
            'target', CASE WHEN pg_catalog.jsonb_typeof(t.item->'target') = 'null' THEN NULL ELSE t.item->>'target' END,
            'updated_at', public.elixer_capacity_eval_iso_utc_ms((t.item->>'updated_at')::timestamptz)
          )
          ORDER BY t.item->>'poi_id'
        ),
        '[]'::jsonb
      )
    )
    INTO v_norm_workspace_fp_json
    FROM pg_catalog.jsonb_array_elements(v_workspace_fp_json->'items') AS t(item);
  EXCEPTION
    WHEN invalid_datetime_format OR datetime_field_overflow OR invalid_text_representation OR invalid_time_zone_displacement_value THEN
      RAISE EXCEPTION USING
        ERRCODE = '22023',
        MESSAGE = 'capacity_eval_approval: workspace fingerprint updated_at is invalid';
  END;

  -- Reconstructed DB fingerprint must match both workspace and payload fingerprints.
  IF v_norm_payload_fp_json IS DISTINCT FROM v_db_fp_json
     OR v_norm_workspace_fp_json IS DISTINCT FROM v_db_fp_json THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'capacity_eval_approval: stale or mismatched POI selection fingerprint';
  END IF;
  -- Recommended IDs must match workspace (identity) and be subset of current provisional set.
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.unnest(v_recommended_ids) AS rid
    WHERE NOT EXISTS (SELECT 1 FROM tmp_capacity_eval_pois p WHERE p.poi_id_text = rid)
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'capacity_eval_approval: recommended_poi_ids are not a subset of current provisional selections';
  END IF;

  -- Product rule: user may approve any feasible non-empty subset of current provisional
  -- selections. approved_poi_ids MUST NOT be required to equal recommended_poi_ids.
  -- Recommended IDs are workspace identity; approved/deferred are the user's final choice.
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.unnest(v_approved_ids) AS aid
    WHERE NOT EXISTS (SELECT 1 FROM tmp_capacity_eval_pois p WHERE p.poi_id_text = aid)
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'capacity_eval_approval: approved_poi_ids are not a subset of current provisional selections';
  END IF;

  -- Deferred IDs must be subset of current provisional selections.
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.unnest(v_deferred_ids) AS did
    WHERE NOT EXISTS (SELECT 1 FROM tmp_capacity_eval_pois p WHERE p.poi_id_text = did)
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'capacity_eval_approval: deferred_poi_ids are not a subset of current provisional selections';
  END IF;

  -- No overlap between approved and deferred.
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.unnest(v_approved_ids) AS aid
    JOIN pg_catalog.unnest(v_deferred_ids) AS did ON did = aid
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'capacity_eval_approval: approved and deferred POI sets overlap';
  END IF;

  -- Deferred must be exact complement of approved within provisional set.
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.unnest(v_provisional_ids) AS pid
    WHERE NOT EXISTS (SELECT 1 FROM pg_catalog.unnest(v_approved_ids) a WHERE a = pid)
      AND NOT EXISTS (SELECT 1 FROM pg_catalog.unnest(v_deferred_ids) d WHERE d = pid)
  ) OR EXISTS (
    SELECT 1
    FROM pg_catalog.unnest(v_approved_ids) AS aid
    WHERE NOT EXISTS (SELECT 1 FROM pg_catalog.unnest(v_provisional_ids) p WHERE p = aid)
  ) OR EXISTS (
    SELECT 1
    FROM pg_catalog.unnest(v_deferred_ids) AS did
    WHERE NOT EXISTS (SELECT 1 FROM pg_catalog.unnest(v_provisional_ids) p WHERE p = did)
  ) OR (array_length(v_approved_ids, 1) + array_length(v_deferred_ids, 1) <> array_length(v_provisional_ids, 1)) THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'capacity_eval_approval: deferred_poi_ids must be the exact complement of approved_poi_ids';
  END IF;

  -- Lock and validate workload estimates for every provisional POI.
  DROP TABLE IF EXISTS tmp_capacity_eval_estimates;
  CREATE TEMP TABLE tmp_capacity_eval_estimates (
    poi_id uuid NOT NULL,
    poi_id_text text NOT NULL,
    original_weekly_minutes integer NOT NULL,
    adjusted_weekly_minutes integer NOT NULL,
    is_user_adjusted boolean NOT NULL,
    commitment_weekly_minutes integer,
    commitment_source text,
    commitment_confirmed_at timestamptz,
    legacy_confirmation_required boolean NOT NULL
  ) ON COMMIT DROP;

  INSERT INTO tmp_capacity_eval_estimates (
    poi_id,
    poi_id_text,
    original_weekly_minutes,
    adjusted_weekly_minutes,
    is_user_adjusted,
    commitment_weekly_minutes,
    commitment_source,
    commitment_confirmed_at,
    legacy_confirmation_required
  )
  SELECT
    e.poi_id,
    e.poi_id::text,
    e.original_weekly_minutes,
    e.adjusted_weekly_minutes,
    e.is_user_adjusted,
    e.commitment_weekly_minutes,
    e.commitment_source,
    e.commitment_confirmed_at,
    e.legacy_confirmation_required
  FROM public.user_poi_workload_estimates AS e
  WHERE e.user_id = v_uid
    AND e.poi_id = ANY (SELECT p.poi_id FROM tmp_capacity_eval_pois p)
  ORDER BY e.poi_id
  FOR UPDATE;

  SELECT COUNT(*)::integer, COALESCE(pg_catalog.array_agg(poi_id_text ORDER BY poi_id_text), ARRAY[]::text[])
  INTO v_estimate_count, v_estimate_ids
  FROM tmp_capacity_eval_estimates;

  IF v_estimate_count <> array_length(v_provisional_ids, 1)
     OR v_estimate_ids IS DISTINCT FROM v_provisional_ids THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0002',
      MESSAGE = 'capacity_eval_approval: valid workload estimates are required for every provisional POI';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM tmp_capacity_eval_estimates
    WHERE original_weekly_minutes < 0
       OR adjusted_weekly_minutes < 0
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'capacity_eval_approval: workload estimates must be non-negative integers';
  END IF;

  -- Only POIs in the approved combination must hold a confirmed canonical
  -- commitment. Deferred POIs remain part of the exact complement above but are
  -- intentionally not subject to this eligibility check.
  IF EXISTS (
    SELECT 1
    FROM tmp_capacity_eval_estimates e
    WHERE e.poi_id_text = ANY (v_approved_ids)
      AND (
        e.commitment_weekly_minutes IS NULL
        OR e.legacy_confirmation_required
        OR e.commitment_weekly_minutes < 0
        OR e.commitment_weekly_minutes <> e.adjusted_weekly_minutes
        OR e.commitment_source IS NULL
        OR e.commitment_source NOT IN (
          'direct_user_entry',
          'user_derived',
          'legacy_user_adjusted',
          'legacy_unadjusted'
        )
        OR (
          e.commitment_source IN ('direct_user_entry', 'user_derived')
          AND e.commitment_confirmed_at IS NULL
        )
        OR (
          e.commitment_source = 'legacy_user_adjusted'
          AND (e.is_user_adjusted IS NOT TRUE OR e.commitment_confirmed_at IS NOT NULL)
        )
        OR (
          e.commitment_source = 'legacy_unadjusted'
          AND (e.is_user_adjusted IS NOT FALSE OR e.commitment_confirmed_at IS NULL)
        )
      )
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'capacity_eval_approval: approved POIs require a confirmed canonical workload commitment';
  END IF;

  -- Ensure there is at least one feasible non-empty combination.
  SELECT MIN(adjusted_weekly_minutes)
  INTO v_min_adjusted
  FROM tmp_capacity_eval_estimates;

  IF v_min_adjusted IS NULL OR v_min_adjusted > v_b THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'capacity_eval_approval: no feasible non-empty combination';
  END IF;

  -- Approved workload from locked canonical commitment values only.
  SELECT COALESCE(SUM(e.commitment_weekly_minutes), 0)::integer
  INTO v_approved_workload
  FROM tmp_capacity_eval_estimates e
  WHERE e.poi_id_text = ANY (v_approved_ids);

  IF v_approved_workload > v_b THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'capacity_eval_approval: approved workload exceeds available POI workload budget';
  END IF;

  IF v_approved_workload > v_u AND v_sustainability_acknowledged IS NOT TRUE THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'capacity_eval_approval: approved workload exceeds initial sustainability estimate without acknowledgement';
  END IF;

  -- Rebuild authoritative nested snapshot fields from server-locked values.
  -- Preserve unrelated metadata (evaluation decisions/candidates, custom keys).
  v_decision_snapshot := pg_catalog.jsonb_set(
    v_decision_snapshot,
    '{kind}',
    pg_catalog.to_jsonb('phase4_capacity_evaluation_approval'::text),
    TRUE
  );
  v_decision_snapshot := pg_catalog.jsonb_set(
    v_decision_snapshot,
    '{version}',
    pg_catalog.to_jsonb(1),
    TRUE
  );
  v_decision_snapshot := pg_catalog.jsonb_set(
    v_decision_snapshot,
    '{capacity_assessment_updated_at}',
    pg_catalog.to_jsonb(public.elixer_capacity_eval_iso_utc_ms(v_assessment.updated_at)),
    TRUE
  );
  v_decision_snapshot := pg_catalog.jsonb_set(
    v_decision_snapshot,
    '{poi_selection_fingerprint}',
    pg_catalog.to_jsonb(v_workspace.poi_selection_fingerprint),
    TRUE
  );
  v_decision_snapshot := pg_catalog.jsonb_set(
    v_decision_snapshot,
    '{decided_at}',
    pg_catalog.to_jsonb(public.elixer_capacity_eval_iso_utc_ms(pg_catalog.now())),
    TRUE
  );
  v_decision_snapshot := pg_catalog.jsonb_set(
    v_decision_snapshot,
    '{capacity}',
    pg_catalog.jsonb_build_object(
      'time_availability_minutes', v_t,
      'sustainable_commitment_cap_minutes', v_u,
      'usable_capacity_minutes', v_c,
      'spare_reserve_minutes', v_spare_reserve_minutes,
      'effective_capacity_minutes', v_b,
      'limiting_factor', 'time'
    ),
    TRUE
  );
  v_decision_snapshot := pg_catalog.jsonb_set(
    v_decision_snapshot,
    '{recommended_poi_ids}',
    pg_catalog.to_jsonb(v_workspace.recommended_poi_ids),
    TRUE
  );
  v_decision_snapshot := pg_catalog.jsonb_set(
    v_decision_snapshot,
    '{approved_poi_ids}',
    pg_catalog.to_jsonb(v_approved_ids),
    TRUE
  );
  v_decision_snapshot := pg_catalog.jsonb_set(
    v_decision_snapshot,
    '{deferred_poi_ids}',
    pg_catalog.to_jsonb(v_deferred_ids),
    TRUE
  );
  v_decision_snapshot := pg_catalog.jsonb_set(
    v_decision_snapshot,
    '{approved_workload_minutes}',
    pg_catalog.to_jsonb(v_approved_workload),
    TRUE
  );
  v_decision_snapshot := pg_catalog.jsonb_set(
    v_decision_snapshot,
    '{sustainability_reference_minutes}',
    pg_catalog.to_jsonb(v_u),
    TRUE
  );
  v_decision_snapshot := pg_catalog.jsonb_set(
    v_decision_snapshot,
    '{workload_above_sustainability_minutes}',
    pg_catalog.to_jsonb(GREATEST(0, v_approved_workload - v_u)),
    TRUE
  );
  v_decision_snapshot := pg_catalog.jsonb_set(
    v_decision_snapshot,
    '{sustainability_acknowledged}',
    pg_catalog.to_jsonb(v_sustainability_acknowledged),
    TRUE
  );

  -- Sanitize authority mirrors inside the preserved evaluation_result object.
  IF pg_catalog.jsonb_typeof(v_decision_snapshot->'evaluation_result') = 'object' THEN
    v_decision_snapshot := pg_catalog.jsonb_set(
      v_decision_snapshot,
      '{evaluation_result,status}',
      pg_catalog.to_jsonb('ready'::text),
      TRUE
    );
    v_decision_snapshot := pg_catalog.jsonb_set(
      v_decision_snapshot,
      '{evaluation_result,recommendedPoiIds}',
      pg_catalog.to_jsonb(v_workspace.recommended_poi_ids),
      TRUE
    );
    v_decision_snapshot := pg_catalog.jsonb_set(
      v_decision_snapshot,
      '{evaluation_result,deferredPoiIds}',
      pg_catalog.to_jsonb(v_workspace.deferred_poi_ids),
      TRUE
    );
    v_decision_snapshot := pg_catalog.jsonb_set(
      v_decision_snapshot,
      '{evaluation_result,blockingErrors}',
      '[]'::jsonb,
      TRUE
    );
    IF pg_catalog.jsonb_typeof(v_decision_snapshot->'evaluation_result'->'trace') = 'object' THEN
      v_decision_snapshot := pg_catalog.jsonb_set(
        v_decision_snapshot,
        '{evaluation_result,trace,timeAvailabilityMinutes}',
        pg_catalog.to_jsonb(v_t),
        TRUE
      );
      v_decision_snapshot := pg_catalog.jsonb_set(
        v_decision_snapshot,
        '{evaluation_result,trace,sustainableCommitmentCapMinutes}',
        pg_catalog.to_jsonb(v_u),
        TRUE
      );
      v_decision_snapshot := pg_catalog.jsonb_set(
        v_decision_snapshot,
        '{evaluation_result,trace,usableCapacityMinutes}',
        pg_catalog.to_jsonb(v_c),
        TRUE
      );
      v_decision_snapshot := pg_catalog.jsonb_set(
        v_decision_snapshot,
        '{evaluation_result,trace,spareReserveMinutes}',
        pg_catalog.to_jsonb(v_spare_reserve_minutes),
        TRUE
      );
      v_decision_snapshot := pg_catalog.jsonb_set(
        v_decision_snapshot,
        '{evaluation_result,trace,effectiveCapacityMinutes}',
        pg_catalog.to_jsonb(v_b),
        TRUE
      );
      v_decision_snapshot := pg_catalog.jsonb_set(
        v_decision_snapshot,
        '{evaluation_result,trace,limitingFactor}',
        pg_catalog.to_jsonb('time'::text),
        TRUE
      );
    END IF;
  END IF;

  -- Serialize/supersede previous active approval.
  SELECT id
  INTO v_active_approval_id
  FROM public.user_capacity_evaluation_approvals
  WHERE user_id = v_uid
    AND is_active = TRUE
  FOR UPDATE;

  IF FOUND THEN
    UPDATE public.user_capacity_evaluation_approvals
    SET is_active = FALSE,
        superseded_at = pg_catalog.now()
    WHERE id = v_active_approval_id
      AND user_id = v_uid
      AND is_active = TRUE;
  END IF;

  BEGIN
    INSERT INTO public.user_capacity_evaluation_approvals (
      user_id,
      capacity_assessment_updated_at,
      poi_selection_fingerprint,
      time_availability_minutes,
      sustainable_commitment_cap_minutes,
      usable_capacity_minutes,
      spare_reserve_minutes,
      effective_capacity_minutes,
      recommended_poi_ids,
      approved_poi_ids,
      deferred_poi_ids,
      decision_snapshot,
      is_active,
      approved_at,
      superseded_at
    )
    VALUES (
      v_uid,
      v_assessment.updated_at,
      v_workspace.poi_selection_fingerprint,
      v_t,
      v_u,
      v_c,
      v_spare_reserve_minutes,
      v_b,
      v_workspace.recommended_poi_ids,
      pg_catalog.to_jsonb(v_approved_ids),
      pg_catalog.to_jsonb(v_deferred_ids),
      v_decision_snapshot,
      TRUE,
      pg_catalog.now(),
      NULL
    )
    RETURNING *
    INTO v_inserted;
  EXCEPTION
    WHEN unique_violation THEN
      -- Active-approval partial unique index race; caller may retry after re-reading state.
      RAISE EXCEPTION USING
        ERRCODE = '23505',
        MESSAGE = 'capacity_eval_approval: active approval conflict, retry';
  END;

  RETURN v_inserted;
END;
$$;

COMMENT ON FUNCTION public.approve_capacity_evaluation(jsonb) IS
  'Atomically approves a capacity evaluation under dynamic capacity: B = T - R, the approved workload is computed from locked canonical commitments and must fit B, and workload above the initial sustainability reference U requires explicit acknowledgement. Deferred POIs are not required to be commitment-eligible.';

REVOKE ALL ON FUNCTION public.approve_capacity_evaluation(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.approve_capacity_evaluation(jsonb) FROM anon;
GRANT EXECUTE ON FUNCTION public.approve_capacity_evaluation(jsonb) TO authenticated;
