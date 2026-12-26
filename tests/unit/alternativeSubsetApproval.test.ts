import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase/client', () => ({ supabase: {} }));

import {
  buildCapacityEvaluationApprovalPayload,
  prepareCapacityEvaluation,
} from '@/services/capacity-evaluation/capacityEvaluationOrchestration.service';
import type {
  CapacityAssessment,
  CapacityEvaluationWorkspace,
  UserPoiPriority,
} from '@/services/capacity-evaluation/capacityEvaluation.types';
import type { UserPoiSelectionWithCatalogue } from '@/services/poi/poi.types';
import type { UserPoiWorkloadEstimateUpsertInput } from '@/services/capacity-evaluation/capacityEvaluation.types';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const ASSESSMENT_UPDATED_AT = '2026-12-14T12:00:00.000Z';
const SELECTION_UPDATED_AT = '2026-12-14T13:00:00.000Z';

type AssessmentSlice = Pick<CapacityAssessment, 'updated_at' | 'availability' | 'sustainable_workload'>;

function makeAssessment(tMinutes: number, sustainableHours = '10'): AssessmentSlice {
  return {
    updated_at: ASSESSMENT_UPDATED_AT,
    availability: { confirmedWeeklyMinutes: tMinutes } as CapacityAssessment['availability'],
    sustainable_workload: {
      additionalWeeklyHours: sustainableHours,
    } as CapacityAssessment['sustainable_workload'],
  };
}

function makeSelection(poiId: string, priority: UserPoiPriority): UserPoiSelectionWithCatalogue {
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

function makeEstimate(poiId: string, adjustedWeeklyMinutes: number): UserPoiWorkloadEstimateUpsertInput {
  return {
    poi_id: poiId,
    original_weekly_minutes: adjustedWeeklyMinutes,
    adjusted_weekly_minutes: adjustedWeeklyMinutes,
    is_user_adjusted: false,
    commitment: {
      poiId,
      weeklyMinutes: adjustedWeeklyMinutes,
      source: 'direct_user_entry',
      isUserAdjusted: false,
      confirmedAt: SELECTION_UPDATED_AT,
    },
  };
}

function makeWorkspace(
  prepared: ReturnType<typeof prepareCapacityEvaluation>,
): CapacityEvaluationWorkspace {
  return {
    user_id: USER_ID,
    ...prepared.workspaceInput,
    created_at: SELECTION_UPDATED_AT,
    updated_at: SELECTION_UPDATED_AT,
  };
}

function setup(params: {
  tMinutes: number;
  selections: UserPoiSelectionWithCatalogue[];
  estimates: UserPoiWorkloadEstimateUpsertInput[];
}) {
  const assessment = makeAssessment(params.tMinutes);
  const prepared = prepareCapacityEvaluation({
    assessment,
    provisionalSelections: params.selections,
    estimates: params.estimates,
  });
  expect(prepared.evaluationResult.status).toBe('ready');

  return {
    assessment,
    prepared,
    buildPayload: (approvedPoiIds: string[], payloadEstimates = params.estimates) =>
      buildCapacityEvaluationApprovalPayload({
        assessment,
        workspace: makeWorkspace(prepared),
        provisionalSelections: params.selections,
        estimates: payloadEstimates,
        approvedPoiIds,
        evaluationResult: prepared.evaluationResult,
      }),
  };
}

describe('Phase 4 feasible subset approval contract', () => {
  it('approves the full recommended combination', () => {
    const selections = [makeSelection('poi-a', 'high'), makeSelection('poi-b', 'low')];
    const estimates = [makeEstimate('poi-a', 100), makeEstimate('poi-b', 100)];
    const { prepared, buildPayload } = setup({ tMinutes: 1200, selections, estimates });

    expect(prepared.evaluationResult.recommendedPoiIds).toEqual(['poi-a', 'poi-b']);
    const payload = buildPayload(['poi-a', 'poi-b']);

    expect(payload.recommended_poi_ids).toEqual(['poi-a', 'poi-b']);
    expect(payload.approved_poi_ids).toEqual(['poi-a', 'poi-b']);
    expect(payload.deferred_poi_ids).toEqual([]);
    expect(payload.decision_snapshot.recommended_poi_ids).toEqual(['poi-a', 'poi-b']);
    expect(payload.decision_snapshot.approved_poi_ids).toEqual(['poi-a', 'poi-b']);
    expect(payload.decision_snapshot.deferred_poi_ids).toEqual([]);
  });

  it('approves a strict subset and keeps recommendation-deferred separate from decision-deferred', () => {
    const selections = [makeSelection('poi-a', 'high'), makeSelection('poi-b', 'low')];
    const estimates = [makeEstimate('poi-a', 100), makeEstimate('poi-b', 100)];
    const { prepared, buildPayload } = setup({ tMinutes: 1200, selections, estimates });

    expect(prepared.evaluationResult.recommendedPoiIds).toEqual(['poi-a', 'poi-b']);
    expect(prepared.evaluationResult.deferredPoiIds).toEqual([]);
    expect(prepared.workspaceInput.deferred_poi_ids).toEqual([]);

    const payload = buildPayload(['poi-a']);

    expect(payload.recommended_poi_ids).toEqual(['poi-a', 'poi-b']);
    expect(payload.approved_poi_ids).toEqual(['poi-a']);
    expect(payload.deferred_poi_ids).toEqual(['poi-b']);
    expect(payload.decision_snapshot.recommended_poi_ids).toEqual(['poi-a', 'poi-b']);
    expect(payload.decision_snapshot.deferred_poi_ids).toEqual(['poi-b']);
    const snapshotEvaluation = payload.decision_snapshot.evaluation_result as Record<string, unknown>;
    expect(snapshotEvaluation.deferredPoiIds).toEqual([]);
  });

  it('approves a different feasible combination than the recommended one', () => {
    const selections = [
      makeSelection('poi-a', 'high'),
      makeSelection('poi-b', 'low'),
      makeSelection('poi-c', 'low'),
    ];
    const estimates = [
      makeEstimate('poi-a', 150),
      makeEstimate('poi-b', 150),
      makeEstimate('poi-c', 150),
    ];
    const { prepared, buildPayload } = setup({ tMinutes: 1200, selections, estimates });

    expect(prepared.evaluationResult.recommendedPoiIds).toEqual(['poi-a', 'poi-b']);
    expect(prepared.evaluationResult.deferredPoiIds).toEqual(['poi-c']);

    const payload = buildPayload(['poi-b', 'poi-c']);

    expect(payload.recommended_poi_ids).toEqual(['poi-a', 'poi-b']);
    expect(payload.approved_poi_ids).toEqual(['poi-b', 'poi-c']);
    expect(payload.deferred_poi_ids).toEqual(['poi-a']);
    expect(payload.decision_snapshot.recommended_poi_ids).toEqual(['poi-a', 'poi-b']);
    expect(payload.decision_snapshot.approved_poi_ids).toEqual(['poi-b', 'poi-c']);
    expect(payload.decision_snapshot.deferred_poi_ids).toEqual(['poi-a']);
    const snapshotEvaluation = payload.decision_snapshot.evaluation_result as Record<string, unknown>;
    expect(snapshotEvaluation.deferredPoiIds).toEqual(['poi-c']);
  });

  it('rejects an alternative approved combination that exceeds the dynamic budget B', () => {
    const selections = [
      makeSelection('poi-a', 'high'),
      makeSelection('poi-b', 'low'),
      makeSelection('poi-c', 'low'),
    ];
    const estimates = [
      makeEstimate('poi-a', 100),
      makeEstimate('poi-b', 100),
      makeEstimate('poi-c', 150),
    ];
    const { prepared, buildPayload } = setup({ tMinutes: 1040, selections, estimates });

    expect(prepared.evaluationResult.recommendedPoiIds).toEqual(['poi-a', 'poi-b']);
    expect(() => buildPayload(['poi-a', 'poi-c'])).toThrow(
      /available POI workload budget/i,
    );
  });

  it('rejects an unconfirmed POI in an alternative approved combination', () => {
    const selections = [
      makeSelection('poi-a', 'high'),
      makeSelection('poi-b', 'low'),
      makeSelection('poi-c', 'low'),
    ];
    const estimates = [
      makeEstimate('poi-a', 100),
      makeEstimate('poi-b', 100),
      makeEstimate('poi-c', 100),
    ];
    const { buildPayload } = setup({ tMinutes: 1200, selections, estimates });
    const unconfirmedC: UserPoiWorkloadEstimateUpsertInput = {
      poi_id: 'poi-c',
      original_weekly_minutes: 100,
      adjusted_weekly_minutes: 100,
      is_user_adjusted: false,
      existingCommitment: {
        poiId: 'poi-c',
        weeklyMinutes: 100,
        state: 'confirmation_required',
        source: 'legacy_unadjusted',
        isUserAdjusted: false,
        confirmedAt: null,
        createdAt: null,
        updatedAt: null,
      },
    };

    expect(() =>
      buildPayload(['poi-b', 'poi-c'], [estimates[0], estimates[1], unconfirmedC]),
    ).toThrow(/confirmed workload commitment/i);
  });

  it('rejects an empty approved combination', () => {
    const selections = [makeSelection('poi-a', 'high')];
    const estimates = [makeEstimate('poi-a', 100)];
    const { buildPayload } = setup({ tMinutes: 1200, selections, estimates });

    expect(() => buildPayload([])).toThrow(/Select at least one POI to approve/);
  });
});
