import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase/client', () => ({ supabase: {} }));

import {
  calculateProtectedReserveBudget,
  PROTECTED_DISCRETIONARY_RESERVE_MINUTES,
} from '@/services/capacity/capacity.sustainability';
import {
  buildCapacityEvaluationApprovalPayload,
  prepareCapacityEvaluation,
} from '@/services/capacity-evaluation/capacityEvaluationOrchestration.service';
import type {
  CapacityAssessment,
  CapacityEvaluationWorkspace,
  UserPoiPriority,
  UserPoiWorkloadEstimateUpsertInput,
} from '@/services/capacity-evaluation/capacityEvaluation.types';
import type { UserPoiSelectionWithCatalogue } from '@/services/poi/poi.types';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const ASSESSMENT_UPDATED_AT = '2026-12-14T12:00:00.000Z';
const SELECTION_UPDATED_AT = '2026-12-14T13:00:00.000Z';

type AssessmentSlice = Pick<CapacityAssessment, 'updated_at' | 'availability' | 'sustainable_workload'>;

function makeAssessment(tMinutes: number, sustainableHours?: string): AssessmentSlice {
  return {
    updated_at: ASSESSMENT_UPDATED_AT,
    availability: { confirmedWeeklyMinutes: tMinutes } as CapacityAssessment['availability'],
    sustainable_workload: {
      additionalWeeklyHours:
        sustainableHours ?? String(Math.max(0, tMinutes - PROTECTED_DISCRETIONARY_RESERVE_MINUTES) / 60),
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

function makeEstimate(poiId: string, minutes: number): UserPoiWorkloadEstimateUpsertInput {
  return {
    poi_id: poiId,
    original_weekly_minutes: minutes,
    adjusted_weekly_minutes: minutes,
    is_user_adjusted: false,
    commitment: {
      poiId,
      weeklyMinutes: minutes,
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

describe('automatic protected reserve policy', () => {
  it('uses the existing Phase 3 constant of 840 minutes', () => {
    expect(PROTECTED_DISCRETIONARY_RESERVE_MINUTES).toBe(840);
  });

  it.each([
    [4525, 840, 3685, 3685],
    [840, 840, 0, 0],
    [600, 600, 0, 0],
    [10080, 840, 9240, 9240],
  ])(
    'derives R, B and U for T=%i as R=%i, B=%i, U=%i',
    (tMinutes, expectedR, expectedB, expectedU) => {
      const budget = calculateProtectedReserveBudget(tMinutes);

      expect(budget.reserveMinutes).toBe(expectedR);
      expect(budget.workloadBudgetMinutes).toBe(expectedB);
      expect(budget.sustainableMinutes).toBe(expectedU);
    },
  );

  it.each([
    [4525, 840, 3685, 3685],
    [10080, 840, 9240, 9240],
  ])(
    'prepares Phase 4 with automatic capacity values for T=%i',
    (tMinutes, expectedR, expectedB, expectedU) => {
      const selections = [makeSelection('poi-a', 'high')];
      const estimates = [makeEstimate('poi-a', 300)];
      const prepared = prepareCapacityEvaluation({
        assessment: makeAssessment(tMinutes),
        provisionalSelections: selections,
        estimates,
      });

      expect(prepared.status).toBe('ready');
      expect(prepared.workspaceInput.time_availability_minutes).toBe(tMinutes);
      expect(prepared.workspaceInput.spare_reserve_minutes).toBe(expectedR);
      expect(prepared.workspaceInput.effective_capacity_minutes).toBe(expectedB);
      expect(prepared.workspaceInput.sustainable_commitment_cap_minutes).toBe(expectedU);
      expect(prepared.effectiveCapacityMinutes).toBe(expectedB);
      expect(prepared.spareReserveMinutes).toBe(expectedR);
      expect(prepared.evaluationResult.trace?.spareReserveMinutes).toBe(expectedR);
      expect(prepared.evaluationResult.trace?.effectiveCapacityMinutes).toBe(expectedB);
      expect(prepared.evaluationResult.trace?.recommendedWorkloadMinutes).toBeLessThanOrEqual(expectedB);
    },
  );

  it.each([
    [840, 840],
    [600, 600],
  ])('handles T=%i with R=T and a zero POI budget', (tMinutes, expectedR) => {
    const prepared = prepareCapacityEvaluation({
      assessment: makeAssessment(tMinutes),
      provisionalSelections: [makeSelection('poi-a', 'high')],
      estimates: [makeEstimate('poi-a', 30)],
    });

    expect(prepared.status).toBe('blocked');
    expect(prepared.workspaceInput.spare_reserve_minutes).toBe(expectedR);
    expect(prepared.workspaceInput.effective_capacity_minutes).toBe(0);
    expect(prepared.workspaceInput.status).toBe('blocked');
    expect(prepared.evaluationResult.recommendedPoiIds).toEqual([]);
  });

  it('caps recommendations and approval at B = T - R', () => {
    const assessment = makeAssessment(4525);
    const selections = [
      makeSelection('poi-a', 'high'),
      makeSelection('poi-b', 'low'),
    ];
    const estimates = [makeEstimate('poi-a', 3000), makeEstimate('poi-b', 700)];
    const prepared = prepareCapacityEvaluation({
      assessment,
      provisionalSelections: selections,
      estimates,
    });

    expect(prepared.workspaceInput.effective_capacity_minutes).toBe(3685);
    expect(prepared.evaluationResult.recommendedPoiIds).toEqual(['poi-a']);
    expect(prepared.evaluationResult.trace?.recommendedWorkloadMinutes).toBeLessThanOrEqual(3685);

    expect(() =>
      buildCapacityEvaluationApprovalPayload({
        assessment,
        workspace: makeWorkspace(prepared),
        provisionalSelections: selections,
        estimates,
        approvedPoiIds: ['poi-a', 'poi-b'],
        evaluationResult: prepared.evaluationResult,
      }),
    ).toThrow(/available POI workload budget/i);
  });

  it('keeps displayed workspace capacity values aligned with the evaluation engine trace', () => {
    const prepared = prepareCapacityEvaluation({
      assessment: makeAssessment(4525),
      provisionalSelections: [makeSelection('poi-a', 'high')],
      estimates: [makeEstimate('poi-a', 300)],
    });
    const trace = prepared.evaluationResult.trace;

    expect(trace).not.toBeNull();
    expect(prepared.workspaceInput.time_availability_minutes).toBe(trace?.timeAvailabilityMinutes);
    expect(prepared.workspaceInput.sustainable_commitment_cap_minutes).toBe(
      trace?.sustainableCommitmentCapMinutes,
    );
    expect(prepared.workspaceInput.spare_reserve_minutes).toBe(trace?.spareReserveMinutes);
    expect(prepared.workspaceInput.effective_capacity_minutes).toBe(
      trace?.effectiveCapacityMinutes,
    );
    expect(prepared.evaluationResult.recommendedPoiIds).toEqual(
      trace?.bestCombination?.poiIds ?? [],
    );
    expect(trace?.recommendedWorkloadMinutes).toBe(300);
  });

  it('preserves explicit sustainability acknowledgement for legacy U below the budget', () => {
    const assessment = makeAssessment(1200, '2'); // T=1200, U=120, R=840, B=360
    const selections = [makeSelection('poi-a', 'high')];
    const estimates = [makeEstimate('poi-a', 300)];
    const prepared = prepareCapacityEvaluation({
      assessment,
      provisionalSelections: selections,
      estimates,
    });

    expect(prepared.status).toBe('ready');
    expect(prepared.workspaceInput.spare_reserve_minutes).toBe(840);
    expect(prepared.workspaceInput.effective_capacity_minutes).toBe(360);
    expect(prepared.workspaceInput.sustainable_commitment_cap_minutes).toBe(120);

    const baseParams = {
      assessment,
      workspace: makeWorkspace(prepared),
      provisionalSelections: selections,
      estimates,
      approvedPoiIds: ['poi-a'],
      evaluationResult: prepared.evaluationResult,
    };

    expect(() => buildCapacityEvaluationApprovalPayload(baseParams)).toThrow(/acknowledgement/i);

    const payload = buildCapacityEvaluationApprovalPayload({
      ...baseParams,
      sustainabilityAcknowledged: true,
    });
    expect(payload.spare_reserve_minutes).toBe(840);
    expect(payload.effective_capacity_minutes).toBe(360);
    expect(payload.sustainability_acknowledged).toBe(true);
    expect(payload.decision_snapshot.sustainability_reference_minutes).toBe(120);
    expect(payload.decision_snapshot.workload_above_sustainability_minutes).toBe(180);
  });
});
