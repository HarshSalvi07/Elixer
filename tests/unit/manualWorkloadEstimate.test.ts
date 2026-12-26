import { beforeEach, describe, expect, it, vi } from 'vitest';

const harness = vi.hoisted(() => {
  type JsonRow = Record<string, unknown>;
  const now = '2026-12-14T13:00:00.000Z';
  const state: {
    assessment: unknown;
    selections: unknown[];
    workspace: unknown;
    defaults: JsonRow[];
    estimates: JsonRow[];
  } = {
    assessment: null,
    selections: [],
    workspace: null,
    defaults: [],
    estimates: [],
  };

  function hydrateEstimate(
    row: JsonRow,
    existing: JsonRow | undefined,
  ): JsonRow {
    const createdAt = typeof existing?.created_at === 'string' ? existing.created_at : now;
    const updatedAt = typeof row.updated_at === 'string' ? row.updated_at : now;
    const hasCommitment = typeof row.commitment_weekly_minutes === 'number';
    return {
      user_id: row.user_id,
      poi_id: row.poi_id,
      original_weekly_minutes: row.original_weekly_minutes,
      adjusted_weekly_minutes: row.adjusted_weekly_minutes,
      is_user_adjusted: row.is_user_adjusted,
      suggestion_weekly_minutes: existing?.suggestion_weekly_minutes ?? null,
      suggestion_rule_key: existing?.suggestion_rule_key ?? null,
      suggestion_rule_version: existing?.suggestion_rule_version ?? null,
      suggestion_source: existing?.suggestion_source ?? null,
      suggestion_confidence: existing?.suggestion_confidence ?? null,
      suggestion_explanation: existing?.suggestion_explanation ?? null,
      suggestion_inputs_snapshot: existing?.suggestion_inputs_snapshot ?? null,
      suggestion_evaluated_at: existing?.suggestion_evaluated_at ?? null,
      suggestion_approval_ref: existing?.suggestion_approval_ref ?? null,
      suggestion_approved_at: existing?.suggestion_approved_at ?? null,
      suggestion_rationale: existing?.suggestion_rationale ?? null,
      suggestion_source_refs: existing?.suggestion_source_refs ?? null,
      commitment_weekly_minutes: row.commitment_weekly_minutes ?? null,
      commitment_source: row.commitment_source ?? null,
      commitment_confirmed_at: row.commitment_confirmed_at ?? null,
      legacy_confirmation_required: hasCommitment
        ? Boolean(row.legacy_confirmation_required)
        : row.is_user_adjusted !== true,
      created_at: createdAt,
      updated_at: updatedAt,
    };
  }

  function makeQuery(table: 'poi_workload_defaults' | 'user_poi_workload_estimates') {
    const filters: Array<(row: JsonRow) => boolean> = [];
    let pendingUpsert: JsonRow[] | null = null;

    const chain = {
      select: () => chain,
      eq: (column: string, value: unknown) => {
        filters.push((row) => row[column] === value);
        return chain;
      },
      in: (column: string, values: unknown[]) => {
        filters.push((row) => values.includes(row[column]));
        return chain;
      },
      upsert: (rows: JsonRow[]) => {
        pendingUpsert = rows;
        return chain;
      },
      then: (
        onFulfilled?: (value: { data: unknown; error: null }) => unknown,
        onRejected?: (reason: unknown) => unknown,
      ) => {
        let data: JsonRow[];
        if (pendingUpsert) {
          data = [];
          for (const row of pendingUpsert) {
            const existingIndex = state.estimates.findIndex(
              (stored) =>
                stored.user_id === row.user_id && stored.poi_id === row.poi_id,
            );
            const existing =
              existingIndex >= 0 ? state.estimates[existingIndex] : undefined;
            const hydrated = hydrateEstimate(row, existing);
            if (existingIndex >= 0) state.estimates[existingIndex] = hydrated;
            else state.estimates.push(hydrated);
            data.push(hydrated);
          }
        } else {
          const rows =
            table === 'poi_workload_defaults' ? state.defaults : state.estimates;
          data = rows.filter((row) => filters.every((filter) => filter(row)));
        }
        return Promise.resolve({ data, error: null }).then(onFulfilled, onRejected);
      },
    };

    return chain;
  }

  return {
    state,
    supabase: {
      from: (table: 'poi_workload_defaults' | 'user_poi_workload_estimates') =>
        makeQuery(table),
    },
  };
});

vi.mock('@/lib/supabase/client', () => ({ supabase: harness.supabase }));
vi.mock('@/services/capacity/capacity.service', () => ({
  getCapacityAssessment: vi.fn(async () => harness.state.assessment),
}));
vi.mock('@/services/poi/poi.service', () => ({
  getUserPOISelections: vi.fn(async () => harness.state.selections),
}));
vi.mock('@/services/capacity-evaluation/capacityEvaluationWorkspace.service', () => ({
  getCapacityEvaluationWorkspace: vi.fn(async () => harness.state.workspace),
  getCapacityEvaluationStaleness: vi.fn(() => ({ isStale: false, reasons: [] })),
  upsertCapacityEvaluationWorkspace: vi.fn(async (userId: string, input: Record<string, unknown>) => ({
    user_id: userId,
    ...input,
    created_at: '2026-12-14T13:00:00.000Z',
    updated_at: '2026-12-14T13:00:00.000Z',
  })),
}));

import { PROTECTED_DISCRETIONARY_RESERVE_MINUTES } from '@/services/capacity/capacity.sustainability';
import {
  buildCapacityEvaluationApprovalPayload,
  loadCapacityEvaluationContext,
  prepareCapacityEvaluation,
} from '@/services/capacity-evaluation/capacityEvaluationOrchestration.service';
import { upsertUserPoiWorkloadEstimates } from '@/services/capacity-evaluation/userPoiWorkloadEstimates.service';
import {
  buildEditedUserPoiWorkloadEstimates,
  isUserProvidedWorkloadEstimate,
} from '@/services/capacity-evaluation/userPoiWorkloadEstimateEditing';
import type {
  CapacityAssessment,
  UserPoiWorkloadEstimateUpsertInput,
} from '@/services/capacity-evaluation/capacityEvaluation.types';
import type { UserPoiSelectionWithCatalogue } from '@/services/poi/poi.types';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const ASSESSMENT_UPDATED_AT = '2026-12-14T12:00:00.000Z';
const SELECTION_UPDATED_AT = '2026-12-14T13:00:00.000Z';
const CONFIRMED_AT = '2026-12-14T14:00:00.000Z';

type AssessmentSlice = Pick<
  CapacityAssessment,
  'updated_at' | 'availability' | 'sustainable_workload'
>;

function makeAssessment(tMinutes = 1200, sustainableHours = '10'): AssessmentSlice {
  return {
    updated_at: ASSESSMENT_UPDATED_AT,
    availability: { confirmedWeeklyMinutes: tMinutes } as CapacityAssessment['availability'],
    sustainable_workload: {
      additionalWeeklyHours: sustainableHours,
    } as CapacityAssessment['sustainable_workload'],
  };
}

function makeSelection(
  poiId: string,
  priority: 'high' | 'medium' | 'low' = 'high',
): UserPoiSelectionWithCatalogue {
  return {
    id: `selection-${poiId}`,
    user_id: USER_ID,
    poi_id: poiId,
    baseline: null,
    target: null,
    priority,
    status: 'selected',
    created_at: SELECTION_UPDATED_AT,
    updated_at: SELECTION_UPDATED_AT,
    poi_catalogue: {
      id: poiId,
      name: `POI ${poiId}`,
      description: '',
      category: 'test',
      is_active: true,
      created_at: SELECTION_UPDATED_AT,
      updated_at: SELECTION_UPDATED_AT,
    },
  };
}

function setDefaults(entries: Array<{ poiId: string; minutes: number }>): void {
  harness.state.defaults = entries.map((entry) => ({
    poi_id: entry.poiId,
    default_weekly_minutes: entry.minutes,
    is_active: true,
    created_at: SELECTION_UPDATED_AT,
    updated_at: SELECTION_UPDATED_AT,
  }));
}

function makeManualWrite(
  poiId: string,
  minutes: number,
): UserPoiWorkloadEstimateUpsertInput {
  return {
    poi_id: poiId,
    original_weekly_minutes: minutes,
    adjusted_weekly_minutes: minutes,
    is_user_adjusted: false,
    suggestion: null,
    commitment: {
      poiId,
      weeklyMinutes: minutes,
      source: 'direct_user_entry',
      isUserAdjusted: false,
      confirmedAt: CONFIRMED_AT,
    },
  };
}

function editAndCapture(
  context: Awaited<ReturnType<typeof loadCapacityEvaluationContext>>,
  hourDrafts: Record<string, string>,
) {
  return buildEditedUserPoiWorkloadEstimates({
    provisionalSelections: context.provisionalSelections,
    estimates: context.initializedEstimates,
    hourDrafts,
    confirmedAt: CONFIRMED_AT,
  });
}

async function persistAndReloadFlow(
  hourDrafts: Record<string, string>,
) {
  const loaded = await loadCapacityEvaluationContext({ userId: USER_ID });
  const edited = editAndCapture(loaded, hourDrafts);
  expect(edited.error).toBeNull();
  const changed = edited.estimates.filter((estimate) => {
    const before = loaded.initializedEstimates.find((item) => item.poi_id === estimate.poi_id);
    return (
      !before ||
      before.adjusted_weekly_minutes !== estimate.adjusted_weekly_minutes ||
      before.is_user_adjusted !== estimate.is_user_adjusted ||
      before.original_weekly_minutes !== estimate.original_weekly_minutes
    );
  });
  const persisted = changed.length > 0
    ? await upsertUserPoiWorkloadEstimates(USER_ID, changed)
    : [];
  const persistedByPoiId = new Map(persisted.map((row) => [row.poi_id, row]));
  const merged = edited.estimates.map((estimate) => {
    const row = persistedByPoiId.get(estimate.poi_id);
    if (!row) return estimate;
    return {
      poi_id: row.poi_id,
      original_weekly_minutes: row.original_weekly_minutes,
      adjusted_weekly_minutes: row.adjusted_weekly_minutes,
      is_user_adjusted: row.is_user_adjusted,
      suggestion: row.suggestion,
      existingCommitment: row.commitment,
    };
  });
  const reloaded = await loadCapacityEvaluationContext({ userId: USER_ID });
  const prepared = prepareCapacityEvaluation({
    assessment: loaded.assessment as CapacityAssessment,
    provisionalSelections: loaded.provisionalSelections,
    estimates: merged,
  });
  return { loaded, edited, persisted, merged, reloaded, prepared };
}

describe('Phase 4 user-provided workload estimates', () => {
  beforeEach(() => {
    harness.state.assessment = makeAssessment();
    harness.state.selections = [makeSelection('poi-diet')];
    harness.state.workspace = null;
    harness.state.defaults = [];
    harness.state.estimates = [];
  });

  it('leaves missing defaults and estimates blocked without synthetic zero rows', async () => {
    const context = await loadCapacityEvaluationContext({ userId: USER_ID });

    expect(context.defaultsValidation.ok).toBe(false);
    expect(context.initializedEstimates).toEqual([]);
    expect(context.missingEstimateInputs).toEqual([]);
    expect(harness.state.estimates).toHaveLength(0);
    expect(
      context.blockingReasons.some((reason) => /Missing workload estimate/i.test(reason)),
    ).toBe(true);
    expect(
      context.blockingReasons.some((reason) => /central workload default/i.test(reason)),
    ).toBe(false);

    const prepared = prepareCapacityEvaluation({
      assessment: context.assessment as CapacityAssessment,
      provisionalSelections: context.provisionalSelections,
      estimates: context.initializedEstimates,
    });

    expect(prepared.status).toBe('blocked');
    expect(prepared.evaluationResult.recommendedPoiIds).toEqual([]);
    expect(
      prepared.blockingReasons.some((reason) => /Missing workload estimate/i.test(reason)),
    ).toBe(true);
    expect(
      prepared.blockingReasons.some((reason) => /central workload default/i.test(reason)),
    ).toBe(false);
  });

  it('does not block evaluation when a confirmed manual estimate exists without defaults', async () => {
    await upsertUserPoiWorkloadEstimates(USER_ID, [makeManualWrite('poi-diet', 240)]);

    const context = await loadCapacityEvaluationContext({ userId: USER_ID });
    const prepared = prepareCapacityEvaluation({
      assessment: context.assessment as CapacityAssessment,
      provisionalSelections: context.provisionalSelections,
      estimates: context.initializedEstimates,
    });

    expect(context.initializedEstimates).toHaveLength(1);
    expect(
      context.blockingReasons.some((reason) => /central workload default/i.test(reason)),
    ).toBe(false);
    expect(prepared.status).toBe('ready');
    expect(prepared.evaluationResult.recommendedPoiIds).toEqual(['poi-diet']);
  });

  it('creates a canonical direct_user_entry estimate from manual input', async () => {
    const { persisted } = await persistAndReloadFlow({ 'poi-diet': '4' });

    expect(persisted).toHaveLength(1);
    expect(persisted[0].commitment).toMatchObject({
      source: 'direct_user_entry',
      state: 'confirmed',
      weeklyMinutes: 240,
      confirmedAt: CONFIRMED_AT,
    });
    const raw = harness.state.estimates[0];
    expect(raw).toMatchObject({
      original_weekly_minutes: 240,
      adjusted_weekly_minutes: 240,
      is_user_adjusted: false,
      suggestion_weekly_minutes: null,
      commitment_weekly_minutes: 240,
      commitment_source: 'direct_user_entry',
      commitment_confirmed_at: CONFIRMED_AT,
      legacy_confirmation_required: false,
    });
  });

  it('does not create an estimate for blank manual input', async () => {
    const { edited, persisted, prepared } = await persistAndReloadFlow({
      'poi-diet': '   ',
    });

    expect(edited.error).toBeNull();
    expect(edited.estimates).toEqual([]);
    expect(persisted).toEqual([]);
    expect(harness.state.estimates).toHaveLength(0);
    expect(prepared.status).toBe('blocked');
  });

  it('keeps an explicit zero distinct from missing input', async () => {
    const { persisted, prepared } = await persistAndReloadFlow({ 'poi-diet': '0' });

    expect(persisted).toHaveLength(1);
    expect(persisted[0]).toMatchObject({
      original_weekly_minutes: 0,
      adjusted_weekly_minutes: 0,
      commitment: expect.objectContaining({
        source: 'direct_user_entry',
        state: 'confirmed',
        weeklyMinutes: 0,
      }),
    });
    expect(harness.state.estimates).toHaveLength(1);
    expect(prepared.status).toBe('ready');
  });

  it('persists a manual estimate and recognizes it as user-provided after reload', async () => {
    const { reloaded } = await persistAndReloadFlow({ 'poi-diet': '4' });

    expect(reloaded.initializedEstimates).toHaveLength(1);
    const estimate = reloaded.initializedEstimates[0];
    expect(estimate.adjusted_weekly_minutes).toBe(240);
    expect(estimate.existingCommitment).toMatchObject({
      source: 'direct_user_entry',
      state: 'confirmed',
      weeklyMinutes: 240,
    });
    expect(isUserProvidedWorkloadEstimate(estimate)).toBe(true);
  });

  it('uses manual estimates in recommendations', async () => {
    harness.state.selections = [
      makeSelection('poi-diet', 'high'),
      makeSelection('poi-move', 'low'),
      makeSelection('poi-sport', 'medium'),
    ];
    const { prepared } = await persistAndReloadFlow({
      'poi-diet': '5',
      'poi-move': '1',
      'poi-sport': '2',
    });

    expect(prepared.status).toBe('ready');
    expect(prepared.evaluationResult.recommendedPoiIds).toEqual(['poi-diet', 'poi-move']);
    expect(prepared.evaluationResult.trace?.recommendedWorkloadMinutes).toBe(360);
  });

  it('keeps approval blocked until every required manual estimate is valid and confirmed', async () => {
    harness.state.selections = [
      makeSelection('poi-diet', 'high'),
      makeSelection('poi-sport', 'low'),
    ];
    const firstOnly = await persistAndReloadFlow({
      'poi-diet': '4',
      'poi-sport': '',
    });

    expect(firstOnly.prepared.status).toBe('blocked');
    expect(
      firstOnly.prepared.blockingReasons.some((reason) =>
        /Missing workload estimate for POI poi-sport/.test(reason),
      ),
    ).toBe(true);
    expect(() =>
      buildCapacityEvaluationApprovalPayload({
        assessment: firstOnly.loaded.assessment as CapacityAssessment,
        workspace: {
          user_id: USER_ID,
          ...firstOnly.prepared.workspaceInput,
          created_at: SELECTION_UPDATED_AT,
          updated_at: SELECTION_UPDATED_AT,
        },
        provisionalSelections: firstOnly.loaded.provisionalSelections,
        estimates: firstOnly.merged,
        approvedPoiIds: ['poi-diet'],
        evaluationResult: firstOnly.prepared.evaluationResult,
      }),
    ).toThrow(/ready/i);

    const complete = await persistAndReloadFlow({
      'poi-diet': '4',
      'poi-sport': '2',
    });
    expect(complete.prepared.status).toBe('ready');
    expect(complete.prepared.evaluationResult.recommendedPoiIds).toContain('poi-diet');
  });

  it('does not recommend or approve manual workload above B', async () => {
    const { loaded, merged, prepared } = await persistAndReloadFlow({
      'poi-diet': '7',
    });

    expect(prepared.status).toBe('blocked');
    expect(prepared.evaluationResult.recommendedPoiIds).toEqual([]);
    expect(
      prepared.blockingReasons.some((reason) => /available POI workload budget/i.test(reason)),
    ).toBe(true);
    expect(() =>
      buildCapacityEvaluationApprovalPayload({
        assessment: loaded.assessment as CapacityAssessment,
        workspace: {
          user_id: USER_ID,
          ...prepared.workspaceInput,
          created_at: SELECTION_UPDATED_AT,
          updated_at: SELECTION_UPDATED_AT,
        },
        provisionalSelections: loaded.provisionalSelections,
        estimates: merged,
        approvedPoiIds: ['poi-diet'],
        evaluationResult: prepared.evaluationResult,
      }),
    ).toThrow(/ready/i);
  });

  it('preserves existing default-based estimates and their original workload values', async () => {
    setDefaults([{ poiId: 'poi-diet', minutes: 180 }]);

    const initial = await loadCapacityEvaluationContext({ userId: USER_ID });
    expect(initial.initializedEstimates).toHaveLength(1);
    expect(initial.initializedEstimates[0]).toMatchObject({
      original_weekly_minutes: 180,
      adjusted_weekly_minutes: 180,
      is_user_adjusted: false,
      commitment: null,
    });
    expect(isUserProvidedWorkloadEstimate(initial.initializedEstimates[0])).toBe(false);

    await upsertUserPoiWorkloadEstimates(USER_ID, initial.missingEstimateInputs);
    const loaded = await loadCapacityEvaluationContext({ userId: USER_ID });
    const confirmed = await upsertUserPoiWorkloadEstimates(USER_ID, [{
      ...loaded.initializedEstimates[0],
      commitment: {
        poiId: 'poi-diet',
        weeklyMinutes: 180,
        source: 'legacy_unadjusted',
        isUserAdjusted: false,
        confirmedAt: CONFIRMED_AT,
      },
    }]);
    expect(confirmed[0].original_weekly_minutes).toBe(180);

    const reloaded = await loadCapacityEvaluationContext({ userId: USER_ID });
    const edited = editAndCapture(reloaded, { 'poi-diet': '4' });
    expect(edited.error).toBeNull();
    expect(edited.estimates[0]).toMatchObject({
      original_weekly_minutes: 180,
      adjusted_weekly_minutes: 240,
      is_user_adjusted: true,
    });
    expect(edited.estimates[0].commitment).toMatchObject({
      source: 'direct_user_entry',
      weeklyMinutes: 240,
      isUserAdjusted: true,
    });
    expect(isUserProvidedWorkloadEstimate(edited.estimates[0])).toBe(false);

    await upsertUserPoiWorkloadEstimates(USER_ID, edited.estimates);
    const finalLoad = await loadCapacityEvaluationContext({ userId: USER_ID });
    expect(finalLoad.initializedEstimates[0]).toMatchObject({
      original_weekly_minutes: 180,
      adjusted_weekly_minutes: 240,
      is_user_adjusted: true,
    });
  });

  it('explicitly confirms an unchanged Elixer estimate without marking it user-provided', () => {
    const edited = buildEditedUserPoiWorkloadEstimates({
      provisionalSelections: [makeSelection('poi-diet')],
      estimates: [{
        poi_id: 'poi-diet',
        original_weekly_minutes: 180,
        adjusted_weekly_minutes: 180,
        is_user_adjusted: false,
        suggestion: null,
        existingCommitment: null,
      }],
      hourDrafts: { 'poi-diet': '3' },
      confirmedAt: CONFIRMED_AT,
    });

    expect(edited.error).toBeNull();
    expect(edited.estimates[0]).toMatchObject({
      original_weekly_minutes: 180,
      adjusted_weekly_minutes: 180,
      is_user_adjusted: false,
      commitment: {
        source: 'legacy_unadjusted',
        weeklyMinutes: 180,
        isUserAdjusted: false,
        confirmedAt: CONFIRMED_AT,
      },
    });
    expect(isUserProvidedWorkloadEstimate(edited.estimates[0])).toBe(false);
  });

  it('confirms an adjusted Elixer estimate while preserving its original value', () => {
    const edited = buildEditedUserPoiWorkloadEstimates({
      provisionalSelections: [makeSelection('poi-diet')],
      estimates: [{
        poi_id: 'poi-diet',
        original_weekly_minutes: 180,
        adjusted_weekly_minutes: 180,
        is_user_adjusted: false,
        suggestion: null,
        existingCommitment: null,
      }],
      hourDrafts: { 'poi-diet': '4' },
      confirmedAt: CONFIRMED_AT,
    });

    expect(edited.error).toBeNull();
    expect(edited.estimates[0]).toMatchObject({
      original_weekly_minutes: 180,
      adjusted_weekly_minutes: 240,
      is_user_adjusted: true,
      commitment: {
        source: 'direct_user_entry',
        weeklyMinutes: 240,
        isUserAdjusted: true,
        confirmedAt: CONFIRMED_AT,
      },
    });
    expect(isUserProvidedWorkloadEstimate(edited.estimates[0])).toBe(false);
  });

  it('preserves explicit sustainability acknowledgement for manual estimates', async () => {
    harness.state.assessment = makeAssessment(1200, '2'); // U=120, R=840, B=360
    const { loaded, merged, prepared } = await persistAndReloadFlow({
      'poi-diet': '5',
    });

    expect(prepared.status).toBe('ready');
    expect(prepared.workspaceInput.spare_reserve_minutes).toBe(
      PROTECTED_DISCRETIONARY_RESERVE_MINUTES,
    );
    expect(prepared.workspaceInput.effective_capacity_minutes).toBe(360);
    expect(prepared.workspaceInput.sustainable_commitment_cap_minutes).toBe(120);
    const workspace = {
      user_id: USER_ID,
      ...prepared.workspaceInput,
      created_at: SELECTION_UPDATED_AT,
      updated_at: SELECTION_UPDATED_AT,
    };
    const baseParams = {
      assessment: loaded.assessment as CapacityAssessment,
      workspace,
      provisionalSelections: loaded.provisionalSelections,
      estimates: merged,
      approvedPoiIds: ['poi-diet'],
      evaluationResult: prepared.evaluationResult,
    };

    expect(() => buildCapacityEvaluationApprovalPayload(baseParams)).toThrow(
      /acknowledgement/i,
    );
    const payload = buildCapacityEvaluationApprovalPayload({
      ...baseParams,
      sustainabilityAcknowledged: true,
    });
    expect(payload.sustainability_acknowledged).toBe(true);
    expect(payload.decision_snapshot.sustainability_reference_minutes).toBe(120);
    expect(payload.decision_snapshot.workload_above_sustainability_minutes).toBe(180);
  });
});
