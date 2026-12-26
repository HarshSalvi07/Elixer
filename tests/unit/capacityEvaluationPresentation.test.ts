import { describe, expect, it } from 'vitest';
import { buildCapacityEvaluationPresentation } from '@/services/capacity-evaluation/capacityEvaluationPresentation';
import type {
  CapacityEvaluationResult,
  UserPoiWorkloadEstimateUpsertInput,
} from '@/services/capacity-evaluation/capacityEvaluation.types';
import type { UserPoiSelectionWithCatalogue } from '@/services/poi/poi.types';

const CONFIRMED_AT = '2026-12-14T14:00:00.000Z';

function makeSelection(
  poiId: string,
  name: string,
  priority: 'high' | 'medium' | 'low' = 'high',
): UserPoiSelectionWithCatalogue {
  return {
    id: `selection-${poiId}`,
    user_id: 'user-1',
    poi_id: poiId,
    baseline: null,
    target: null,
    priority,
    status: 'selected',
    created_at: CONFIRMED_AT,
    updated_at: CONFIRMED_AT,
    poi_catalogue: {
      id: poiId,
      name,
      description: '',
      category: 'test',
      is_active: true,
      created_at: CONFIRMED_AT,
      updated_at: CONFIRMED_AT,
    },
  };
}

function makeEstimate(
  poiId: string,
  minutes: number,
  overrides: Partial<UserPoiWorkloadEstimateUpsertInput> = {},
): UserPoiWorkloadEstimateUpsertInput {
  return {
    poi_id: poiId,
    original_weekly_minutes: minutes,
    adjusted_weekly_minutes: minutes,
    is_user_adjusted: false,
    suggestion: null,
    existingCommitment: null,
    ...overrides,
  };
}

function makeEvaluationResult(
  recommendedPoiIds: string[],
  deferredPoiIds: string[],
  status: 'ready' | 'blocked' = 'ready',
): CapacityEvaluationResult {
  return {
    status,
    recommendedPoiIds,
    deferredPoiIds,
    userSelectablePoiIds: [],
    decisions: [],
    trace: null,
    blockingErrors: [],
  };
}

function makeWorkspace() {
  return {
    time_availability_minutes: 1200,
    spare_reserve_minutes: 840,
    effective_capacity_minutes: 360,
    sustainable_commitment_cap_minutes: 600,
  };
}

describe('Phase 4 capacity evaluation presentation', () => {
  it('summarizes capacity in human language without technical variables', () => {
    const presentation = buildCapacityEvaluationPresentation({
      provisionalSelections: [makeSelection('poi-diet', 'Diet')],
      estimates: [makeEstimate('poi-diet', 180)],
      hourDrafts: {},
      workspace: makeWorkspace(),
      evaluationResult: makeEvaluationResult(['poi-diet'], []),
    });

    expect(presentation.summary).toMatchObject({
      availableTimeText: '20 hr/wk',
      protectedReserveText: '14 hr/wk',
      sustainableWorkloadText: '10 hr/wk',
      availableForGoalsText: '6 hr/wk',
      combinedWorkloadText: '3 hr/wk',
      fit: 'fits',
    });
    expect(presentation.summary.fitTitle).toBe('Your selected commitments fit');
    expect(presentation.summary.protectedReserveNote).toMatch(/14 hours/i);
    expect(JSON.stringify(presentation.summary)).not.toMatch(/\b[TRUB]\b|UUID|[0-9a-f]{8}-[0-9a-f]{4}/i);
    expect(presentation.pois[0]).toMatchObject({
      name: 'Diet',
      source: 'elixer',
      sourceLabel: 'Elixer estimate',
      status: 'ready',
      estimateMinutes: 180,
      decisionLabel: 'Included in the recommended plan',
    });
  });

  it('shows an honest manual-entry prompt for a missing estimate instead of zero', () => {
    const presentation = buildCapacityEvaluationPresentation({
      provisionalSelections: [makeSelection('poi-diet', 'Diet')],
      estimates: [],
      hourDrafts: {},
      workspace: makeWorkspace(),
      evaluationResult: null,
    });

    expect(presentation.pois[0]).toMatchObject({
      draftHours: '',
      source: 'missing',
      status: 'missing',
      estimateMinutes: null,
    });
    expect(presentation.pois[0].errorText).toBeNull();
    expect(presentation.pois[0].helperText).toMatch(/enter your planned weekly commitment/i);
    expect(presentation.summary.combinedWorkloadText).toBe('Not ready');
    expect(presentation.summary.fit).toBe('incomplete');
    expect(presentation.summary.fitMessage).toMatch(/enter weekly hours for every selected area/i);
  });

  it('accepts an explicit zero as a valid user-provided commitment', () => {
    const presentation = buildCapacityEvaluationPresentation({
      provisionalSelections: [makeSelection('poi-diet', 'Diet')],
      estimates: [],
      hourDrafts: { 'poi-diet': '0' },
      workspace: makeWorkspace(),
      evaluationResult: makeEvaluationResult(['poi-diet'], []),
    });

    expect(presentation.pois[0]).toMatchObject({
      draftHours: '0',
      source: 'user',
      sourceLabel: 'Your estimate',
      status: 'ready',
      estimateMinutes: 0,
    });
    expect(presentation.summary.combinedWorkloadText).toBe('0 hr/wk');
    expect(presentation.summary.fit).toBe('fits');
  });

  it('preserves the original Elixer estimate separately from a user adjustment', () => {
    const presentation = buildCapacityEvaluationPresentation({
      provisionalSelections: [makeSelection('poi-diet', 'Diet')],
      estimates: [makeEstimate('poi-diet', 180)],
      hourDrafts: { 'poi-diet': '4' },
      workspace: makeWorkspace(),
      evaluationResult: makeEvaluationResult(['poi-diet'], []),
    });

    expect(presentation.pois[0]).toMatchObject({
      source: 'user',
      sourceLabel: 'Your adjustment',
      estimateMinutes: 240,
      originalText: 'Original Elixer estimate: 3 hr/wk',
    });
  });

  it('labels a previously adjusted Elixer estimate as the user adjustment after reload', () => {
    const presentation = buildCapacityEvaluationPresentation({
      provisionalSelections: [makeSelection('poi-diet', 'Diet')],
      estimates: [
        makeEstimate('poi-diet', 180, {
          adjusted_weekly_minutes: 240,
          is_user_adjusted: true,
          existingCommitment: {
            poiId: 'poi-diet',
            state: 'confirmed',
            source: 'direct_user_entry',
            weeklyMinutes: 240,
            isUserAdjusted: true,
            confirmedAt: CONFIRMED_AT,
            createdAt: null,
            updatedAt: null,
          },
        }),
      ],
      hourDrafts: { 'poi-diet': '4' },
      workspace: makeWorkspace(),
      evaluationResult: makeEvaluationResult(['poi-diet'], []),
    });

    expect(presentation.pois[0]).toMatchObject({
      source: 'user',
      sourceLabel: 'Your adjustment',
      estimateMinutes: 240,
      originalText: 'Original Elixer estimate: 3 hr/wk',
    });
  });

  it('keeps user-provided estimates clearly labelled without an original Elixer value', () => {
    const presentation = buildCapacityEvaluationPresentation({
      provisionalSelections: [makeSelection('poi-diet', 'Diet')],
      estimates: [
        makeEstimate('poi-diet', 240, {
          existingCommitment: {
            poiId: 'poi-diet',
            state: 'confirmed',
            source: 'direct_user_entry',
            weeklyMinutes: 240,
            isUserAdjusted: false,
            confirmedAt: CONFIRMED_AT,
            createdAt: null,
            updatedAt: null,
          },
        }),
      ],
      hourDrafts: { 'poi-diet': '4' },
      workspace: makeWorkspace(),
      evaluationResult: makeEvaluationResult(['poi-diet'], []),
    });

    expect(presentation.pois[0]).toMatchObject({
      source: 'user',
      sourceLabel: 'Your estimate',
      originalText: null,
    });
  });

  it('shows included and deferred areas when the selected workload is over capacity', () => {
    const presentation = buildCapacityEvaluationPresentation({
      provisionalSelections: [
        makeSelection('poi-diet', 'Diet', 'high'),
        makeSelection('poi-sport', 'Sports', 'low'),
      ],
      estimates: [],
      hourDrafts: { 'poi-diet': '4', 'poi-sport': '3' },
      workspace: makeWorkspace(),
      evaluationResult: makeEvaluationResult(['poi-diet'], ['poi-sport']),
    });

    expect(presentation.summary).toMatchObject({
      combinedWorkloadText: '7 hr/wk',
      fit: 'over_capacity',
      includedPoiNames: ['Diet'],
      deferredPoiNames: ['Sports'],
    });
    expect(presentation.summary.fitMessage).toMatch(/starting with Diet/i);
    expect(presentation.summary.fitMessage).toMatch(/deferring Sports/i);
    expect(JSON.stringify(presentation.summary)).not.toMatch(/\b[TRUB]\b|UUID|[0-9a-f]{8}-[0-9a-f]{4}/i);
    expect(presentation.pois[0].decisionLabel).toBe('Included in the recommended plan');
    expect(presentation.pois[1].decisionLabel).toBe('Deferred for now');
  });

  it('explains when no feasible combination exists', () => {
    const presentation = buildCapacityEvaluationPresentation({
      provisionalSelections: [makeSelection('poi-diet', 'Diet')],
      estimates: [],
      hourDrafts: { 'poi-diet': '8' },
      workspace: makeWorkspace(),
      evaluationResult: makeEvaluationResult([], ['poi-diet'], 'blocked'),
    });

    expect(presentation.summary.fit).toBe('no_feasible_plan');
    expect(presentation.summary.fitMessage).toMatch(/do not fit/i);
    expect(presentation.summary.fitMessage).not.toMatch(/budget|\bB\b/i);
  });

  it('shows a specific validation message without leaking raw identifiers for invalid input', () => {
    const presentation = buildCapacityEvaluationPresentation({
      provisionalSelections: [makeSelection('poi-diet', 'Diet')],
      estimates: [],
      hourDrafts: { 'poi-diet': 'not-a-number' },
      workspace: makeWorkspace(),
      evaluationResult: null,
    });

    expect(presentation.pois[0]).toMatchObject({
      draftHours: 'not-a-number',
      status: 'invalid',
      estimateMinutes: null,
    });
    expect(presentation.pois[0].errorText).toMatch(/Diet/);
    expect(presentation.pois[0].errorText).not.toContain('poi-diet');
    expect(presentation.summary.fit).toBe('incomplete');
  });

  it('presents a touched weekly schedule as the derived weekly commitment', () => {
    const presentation = buildCapacityEvaluationPresentation({
      provisionalSelections: [makeSelection('poi-diet', 'Diet')],
      estimates: [],
      hourDrafts: {},
      scheduleDrafts: {
        'poi-diet': {
          minutesPerOccurrence: 90,
          days: ['monday', 'wednesday', 'friday'],
          touched: true,
        },
      },
      workspace: makeWorkspace(),
      evaluationResult: makeEvaluationResult(['poi-diet'], []),
    });

    expect(presentation.pois[0]).toMatchObject({
      draftHours: '4.5',
      source: 'user',
      sourceLabel: 'Your estimate',
      status: 'ready',
      estimateMinutes: 270,
    });
    expect(presentation.summary.combinedWorkloadText).toBe('4.5 hr/wk');
    expect(presentation.summary.fit).toBe('fits');
  });

  it('shows a schedule validation error for an incomplete touched schedule', () => {
    const presentation = buildCapacityEvaluationPresentation({
      provisionalSelections: [makeSelection('poi-diet', 'Diet')],
      estimates: [makeEstimate('poi-diet', 180)],
      hourDrafts: { 'poi-diet': '3' },
      scheduleDrafts: {
        'poi-diet': {
          minutesPerOccurrence: null,
          days: ['monday'],
          touched: true,
        },
      },
      workspace: makeWorkspace(),
      evaluationResult: null,
    });

    expect(presentation.pois[0]).toMatchObject({
      source: 'elixer',
      status: 'invalid',
      estimateMinutes: null,
    });
    expect(presentation.pois[0].errorText).toMatch(/how long.*Diet/i);
    expect(presentation.summary.combinedWorkloadText).toBe('Not ready');
    expect(presentation.summary.fit).toBe('incomplete');
  });

  it('keeps a loaded matching schedule labelled as the Elixer estimate', () => {
    const presentation = buildCapacityEvaluationPresentation({
      provisionalSelections: [makeSelection('poi-diet', 'Diet')],
      estimates: [makeEstimate('poi-diet', 270)],
      hourDrafts: { 'poi-diet': '4.5' },
      scheduleDrafts: {
        'poi-diet': {
          minutesPerOccurrence: 90,
          days: ['monday', 'wednesday', 'friday'],
          touched: false,
        },
      },
      workspace: makeWorkspace(),
      evaluationResult: makeEvaluationResult(['poi-diet'], []),
    });

    expect(presentation.pois[0]).toMatchObject({
      source: 'elixer',
      sourceLabel: 'Elixer estimate',
      status: 'ready',
      estimateMinutes: 270,
    });
  });
});
