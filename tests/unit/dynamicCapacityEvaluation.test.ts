import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase/client', () => ({ supabase: {} }));

import {
  compareCombinations,
  evaluateCapacityCombinations,
  evaluateSustainabilityStatus,
} from '@/services/capacity-evaluation/capacityEvaluation.engine';
import { normalizeCapacityFromAssessment } from '@/services/capacity-evaluation/capacityNormalization';
import {
  buildCapacityEvaluationApprovalPayload,
  prepareCapacityEvaluation,
} from '@/services/capacity-evaluation/capacityEvaluationOrchestration.service';
import type {
  CapacityAssessment,
  CapacityEvaluationWorkspace,
  EvaluatedCombination,
  UserPoiPriority,
} from '@/services/capacity-evaluation/capacityEvaluation.types';
import type { UserPoiSelectionWithCatalogue } from '@/services/poi/poi.types';
import type { UserPoiWorkloadEstimateUpsertInput } from '@/services/capacity-evaluation/capacityEvaluation.types';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const ASSESSMENT_UPDATED_AT = '2026-12-14T12:00:00.000Z';
const SELECTION_UPDATED_AT = '2026-12-14T13:00:00.000Z';

type AssessmentSlice = Pick<CapacityAssessment, 'updated_at' | 'availability' | 'sustainable_workload'>;

function makeAssessment(tMinutes: number, sustainableHours: string): AssessmentSlice {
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
  priority: UserPoiPriority,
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

function makeEstimate(
  poiId: string,
  adjustedWeeklyMinutes: number,
  confirmed = true,
): UserPoiWorkloadEstimateUpsertInput {
  return {
    poi_id: poiId,
    original_weekly_minutes: adjustedWeeklyMinutes,
    adjusted_weekly_minutes: adjustedWeeklyMinutes,
    is_user_adjusted: false,
    commitment: confirmed
      ? {
          poiId,
          weeklyMinutes: adjustedWeeklyMinutes,
          source: 'direct_user_entry',
          isUserAdjusted: false,
          confirmedAt: SELECTION_UPDATED_AT,
        }
      : undefined,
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

describe('Phase 4 dynamic capacity evaluation', () => {
  it('uses T - R rather than U - R when T is greater than U', () => {
    const assessment = makeAssessment(1200, '2'); // T = 20h, U = 2h, automatic R = 840, B = 360
    const selections = [makeSelection('poi-a', 'high'), makeSelection('poi-b', 'low')];
    const estimates = [makeEstimate('poi-a', 300), makeEstimate('poi-b', 60)];

    const prepared = prepareCapacityEvaluation({
      assessment,
      provisionalSelections: selections,
      estimates,
    });

    expect(prepared.status).toBe('ready');
    expect(prepared.normalization.usableCapacityMinutes).toBe(1200);
    expect(prepared.normalization.limitingFactor).toBe('time');
    expect(prepared.effectiveCapacityMinutes).toBe(360);
    expect(prepared.workspaceInput.spare_reserve_minutes).toBe(840);
    expect(prepared.workspaceInput.effective_capacity_minutes).toBe(360);
    expect(prepared.evaluationResult.status).toBe('ready');
    expect(prepared.evaluationResult.trace?.effectiveCapacityMinutes).toBe(360);
    expect(prepared.evaluationResult.recommendedPoiIds).toEqual(['poi-a', 'poi-b']);
    expect(prepared.evaluationResult.trace?.recommendedWorkloadMinutes).toBe(360);
  });

  it('keeps confirmed availability T as the hard limit when T is less than U', () => {
    const assessment = makeAssessment(1200, '10'); // T = 20h, U = 10h, automatic R = 840, B = 360
    const selections = [makeSelection('poi-a', 'high'), makeSelection('poi-b', 'low')];
    const estimates = [makeEstimate('poi-a', 200), makeEstimate('poi-b', 200)];

    const prepared = prepareCapacityEvaluation({
      assessment,
      provisionalSelections: selections,
      estimates,
    });

    expect(prepared.status).toBe('ready');
    expect(prepared.normalization.usableCapacityMinutes).toBe(1200);
    expect(prepared.workspaceInput.effective_capacity_minutes).toBe(360);
    expect(prepared.evaluationResult.recommendedPoiIds).toEqual(['poi-a']);
    expect(prepared.evaluationResult.trace?.recommendedWorkloadMinutes).toBe(200);

    const result = evaluateCapacityCombinations({
      candidates: [
        {
          poi_id: 'poi-a',
          name: 'POI poi-a',
          priority: 'high',
          original_weekly_minutes: 200,
          adjusted_weekly_minutes: 200,
          is_user_adjusted: false,
          commitment_confirmed: true,
        },
        {
          poi_id: 'poi-b',
          name: 'POI poi-b',
          priority: 'low',
          original_weekly_minutes: 200,
          adjusted_weekly_minutes: 200,
          is_user_adjusted: false,
          commitment_confirmed: true,
        },
      ],
      timeAvailabilityMinutes: 1200,
      sustainableCommitmentCapMinutes: 600,
      usableCapacityMinutes: 1200,
      spareReserveMinutes: 840,
      poiSelectionFingerprint: 'fingerprint',
      capacityAssessmentUpdatedAt: ASSESSMENT_UPDATED_AT,
    });
    expect(result.status).toBe('ready');
    expect(result.trace?.effectiveCapacityMinutes).toBe(360);
    expect(result.trace?.recommendedWorkloadMinutes).toBeLessThanOrEqual(360);
  });

  it('reduces the available POI budget by the automatic protected reserve', () => {
    const assessment = makeAssessment(1200, '10'); // automatic R = 840, B = 360
    const selections = [makeSelection('poi-a', 'high')];

    const overBudget = prepareCapacityEvaluation({
      assessment,
      provisionalSelections: selections,
      estimates: [makeEstimate('poi-a', 500)],
    });
    expect(overBudget.workspaceInput.spare_reserve_minutes).toBe(840);
    expect(overBudget.workspaceInput.effective_capacity_minutes).toBe(360);
    expect(overBudget.evaluationResult.status).toBe('blocked');
    expect(overBudget.evaluationResult.blockingErrors[0]).toContain(
      'available POI workload budget',
    );

    const withinBudget = prepareCapacityEvaluation({
      assessment,
      provisionalSelections: selections,
      estimates: [makeEstimate('poi-a', 300)],
    });
    expect(withinBudget.workspaceInput.effective_capacity_minutes).toBe(360);
    expect(withinBudget.evaluationResult.status).toBe('ready');
    expect(withinBudget.evaluationResult.recommendedPoiIds).toEqual(['poi-a']);
  });

  it('flags feasible combinations above U for sustainability validation', () => {
    const status = evaluateSustainabilityStatus(500, 120, 600);
    expect(status).toBe('needs_validation');
    expect(evaluateSustainabilityStatus(120, 120, 600)).toBe('within_estimate');
    expect(evaluateSustainabilityStatus(700, 120, 600)).toBe('infeasible');

    const prepared = prepareCapacityEvaluation({
      assessment: makeAssessment(1200, '2'),
      provisionalSelections: [makeSelection('poi-a', 'high')],
      estimates: [makeEstimate('poi-a', 300)],
    });
    const recommended = prepared.evaluationResult.trace?.recommendedWorkloadMinutes ?? 0;
    const u = prepared.normalization.sustainableCommitmentCapMinutes ?? 0;
    const b = prepared.workspaceInput.effective_capacity_minutes;
    expect(prepared.evaluationResult.status).toBe('ready');
    expect(recommended).toBeGreaterThan(u);
    expect(recommended).toBeLessThanOrEqual(b);
    expect(evaluateSustainabilityStatus(recommended, u, b)).toBe('needs_validation');
  });

  it('persists explicit acknowledgement and snapshots capacity values when approving above U', () => {
    const assessment = makeAssessment(1200, '2'); // T = 1200, U = 120, automatic R = 840, B = 360
    const selections = [makeSelection('poi-a', 'high'), makeSelection('poi-b', 'low')];
    const estimates = [makeEstimate('poi-a', 300), makeEstimate('poi-b', 200)];
    const prepared = prepareCapacityEvaluation({
      assessment,
      provisionalSelections: selections,
      estimates,
    });

    const payload = buildCapacityEvaluationApprovalPayload({
      assessment,
      workspace: makeWorkspace(prepared),
      provisionalSelections: selections,
      estimates,
      approvedPoiIds: ['poi-a'],
      evaluationResult: prepared.evaluationResult,
      sustainabilityAcknowledged: true,
    });

    expect(payload.sustainability_acknowledged).toBe(true);
    expect(payload.approved_poi_ids).toEqual(['poi-a']);
    expect(payload.deferred_poi_ids).toEqual(['poi-b']);
    expect(payload.time_availability_minutes).toBe(1200);
    expect(payload.sustainable_commitment_cap_minutes).toBe(120);
    expect(payload.usable_capacity_minutes).toBe(1200);
    expect(payload.spare_reserve_minutes).toBe(840);
    expect(payload.effective_capacity_minutes).toBe(360);
    expect(payload.decision_snapshot.sustainability_acknowledged).toBe(true);
    expect(payload.decision_snapshot.sustainability_reference_minutes).toBe(120);
    expect(payload.decision_snapshot.workload_above_sustainability_minutes).toBe(180);
    expect(payload.decision_snapshot.approved_workload_minutes).toBe(300);
  });

  it('rejects approval above U without explicit acknowledgement', () => {
    const assessment = makeAssessment(1200, '2'); // B = 360, U = 120
    const selections = [makeSelection('poi-a', 'high')];
    const estimates = [makeEstimate('poi-a', 300)];
    const prepared = prepareCapacityEvaluation({
      assessment,
      provisionalSelections: selections,
      estimates,
    });

    const params = {
      assessment,
      workspace: makeWorkspace(prepared),
      provisionalSelections: selections,
      estimates,
      approvedPoiIds: ['poi-a'],
      evaluationResult: prepared.evaluationResult,
    };

    expect(() => buildCapacityEvaluationApprovalPayload(params)).toThrow(/acknowledgement/i);
    expect(() =>
      buildCapacityEvaluationApprovalPayload({ ...params, sustainabilityAcknowledged: false }),
    ).toThrow(/acknowledgement/i);
  });

  it('does not require the extra acknowledgement when approved workload is within U', () => {
    const assessment = makeAssessment(1200, '10'); // U = 600 min, automatic B = 360
    const selections = [makeSelection('poi-a', 'high')];
    const estimates = [makeEstimate('poi-a', 300)];
    const prepared = prepareCapacityEvaluation({
      assessment,
      provisionalSelections: selections,
      estimates,
    });

    const payload = buildCapacityEvaluationApprovalPayload({
      assessment,
      workspace: makeWorkspace(prepared),
      provisionalSelections: selections,
      estimates,
      approvedPoiIds: ['poi-a'],
      evaluationResult: prepared.evaluationResult,
    });

    expect(payload.sustainability_acknowledged).toBe(false);
    expect(payload.decision_snapshot.workload_above_sustainability_minutes).toBe(0);
    expect(payload.approved_poi_ids).toEqual(['poi-a']);
  });

  it('rejects any approved combination exceeding T - R even with acknowledgement', () => {
    const assessment = makeAssessment(1200, '10'); // T = 1200, U = 600, auto R = 840, B = 360
    const selections = [makeSelection('poi-a', 'high'), makeSelection('poi-b', 'low')];
    const estimates = [makeEstimate('poi-a', 200), makeEstimate('poi-b', 200)];
    const prepared = prepareCapacityEvaluation({
      assessment,
      provisionalSelections: selections,
      estimates,
    });

    expect(prepared.evaluationResult.status).toBe('ready');
    expect(prepared.evaluationResult.recommendedPoiIds).toEqual(['poi-a']);

    expect(() =>
      buildCapacityEvaluationApprovalPayload({
        assessment,
        workspace: makeWorkspace(prepared),
        provisionalSelections: selections,
        estimates,
        approvedPoiIds: ['poi-a', 'poi-b'],
        evaluationResult: prepared.evaluationResult,
        sustainabilityAcknowledged: true,
      }),
    ).toThrow(/available POI workload budget/i);
  });

  it('still blocks evaluation when POI workload commitments are missing or unconfirmed', () => {
    const assessment = makeAssessment(1200, '10');
    const selections = [makeSelection('poi-a', 'high')];
    const estimates = [makeEstimate('poi-a', 300, false)];

    const prepared = prepareCapacityEvaluation({
      assessment,
      provisionalSelections: selections,
      estimates,
    });

    expect(prepared.status).toBe('blocked');
    expect(prepared.evaluationResult.status).toBe('blocked');
    expect(
      prepared.blockingReasons.some((reason) => /confirmed workload commitment/i.test(reason)),
    ).toBe(true);
  });

  it('preserves deterministic priority ranking and tie-breaking', () => {
    const high: EvaluatedCombination = {
      poiIds: ['poi-a'],
      totalAdjustedMinutes: 250,
      highCount: 1,
      mediumCount: 0,
      lowCount: 0,
    };
    const medium: EvaluatedCombination = {
      poiIds: ['poi-b'],
      totalAdjustedMinutes: 100,
      highCount: 0,
      mediumCount: 1,
      lowCount: 0,
    };
    expect(compareCombinations(high, medium)).toBeGreaterThan(0);

    const lighter: EvaluatedCombination = {
      poiIds: ['poi-a'],
      totalAdjustedMinutes: 90,
      highCount: 1,
      mediumCount: 0,
      lowCount: 0,
    };
    expect(compareCombinations(lighter, high)).toBeGreaterThan(0);

    const firstId: EvaluatedCombination = {
      poiIds: ['poi-a'],
      totalAdjustedMinutes: 100,
      highCount: 0,
      mediumCount: 0,
      lowCount: 1,
    };
    const secondId: EvaluatedCombination = {
      poiIds: ['poi-b'],
      totalAdjustedMinutes: 100,
      highCount: 0,
      mediumCount: 0,
      lowCount: 1,
    };
    expect(compareCombinations(firstId, secondId)).toBeGreaterThan(0);

    const assessment = makeAssessment(1200, '10'); // automatic B = 360
    const selections = [makeSelection('poi-b', 'medium'), makeSelection('poi-a', 'high')];
    const estimates = [makeEstimate('poi-a', 300), makeEstimate('poi-b', 100)];
    const prepared = prepareCapacityEvaluation({
      assessment,
      provisionalSelections: selections,
      estimates,
    });
    expect(prepared.evaluationResult.recommendedPoiIds).toEqual(['poi-a']);

    const tieAssessment = makeAssessment(1200, '10'); // automatic B = 360
    const tieSelections = [makeSelection('poi-b', 'low'), makeSelection('poi-a', 'low')];
    const tieEstimates = [makeEstimate('poi-a', 200), makeEstimate('poi-b', 200)];
    const tied = prepareCapacityEvaluation({
      assessment: tieAssessment,
      provisionalSelections: tieSelections,
      estimates: tieEstimates,
    });
    expect(tied.evaluationResult.recommendedPoiIds).toEqual(['poi-a']);
  });

  it('retains deferred POIs and approval snapshot behaviour', () => {
    const assessment = makeAssessment(1200, '10'); // automatic B = 360, both individually feasible but not together
    const selections = [makeSelection('poi-a', 'high'), makeSelection('poi-b', 'low')];
    const estimates = [makeEstimate('poi-a', 200), makeEstimate('poi-b', 200)];
    const prepared = prepareCapacityEvaluation({
      assessment,
      provisionalSelections: selections,
      estimates,
    });

    expect(prepared.evaluationResult.recommendedPoiIds).toEqual(['poi-a']);
    expect(prepared.evaluationResult.deferredPoiIds).toEqual(['poi-b']);

    const payload = buildCapacityEvaluationApprovalPayload({
      assessment,
      workspace: makeWorkspace(prepared),
      provisionalSelections: selections,
      estimates,
      approvedPoiIds: ['poi-a'],
      evaluationResult: prepared.evaluationResult,
    });

    expect(payload.recommended_poi_ids).toEqual(['poi-a']);
    expect(payload.approved_poi_ids).toEqual(['poi-a']);
    expect(payload.deferred_poi_ids).toEqual(['poi-b']);
    expect(payload.decision_snapshot.recommended_poi_ids).toEqual(['poi-a']);
    expect(payload.decision_snapshot.approved_poi_ids).toEqual(['poi-a']);
    expect(payload.decision_snapshot.deferred_poi_ids).toEqual(['poi-b']);
    expect(payload.decision_snapshot.kind).toBe('phase4_capacity_evaluation_approval');
    expect(payload.decision_snapshot.limiting_factor).toBeUndefined();
    expect(
      (payload.decision_snapshot.capacity as Record<string, unknown>).limiting_factor,
    ).toBe('time');
  });

  it('normalizes decimal sustainable hours to integer minutes and keeps U as reference', () => {
    const normalization = normalizeCapacityFromAssessment({
      availability: { confirmedWeeklyMinutes: 420 } as CapacityAssessment['availability'],
      sustainable_workload: {
        additionalWeeklyHours: '1.5',
      } as CapacityAssessment['sustainable_workload'],
    });

    expect(normalization.ok).toBe(true);
    expect(normalization.timeAvailabilityMinutes).toBe(420);
    expect(normalization.sustainableCommitmentCapMinutes).toBe(90);
    expect(normalization.usableCapacityMinutes).toBe(420);
    expect(normalization.limitingFactor).toBe('time');
  });

  it.each(['', 'not-a-number'])(
    'builds a valid blocked workspace with C = T when U is missing or invalid (%s)',
    (invalidU) => {
      const assessment = makeAssessment(1200, invalidU);
      const selections = [makeSelection('poi-a', 'high')];
      const estimates = [makeEstimate('poi-a', 300)];

      const prepared = prepareCapacityEvaluation({
        assessment,
        provisionalSelections: selections,
        estimates,
      });

      expect(prepared.status).toBe('blocked');
      expect(prepared.normalization.ok).toBe(false);
      expect(prepared.normalization.timeAvailabilityMinutes).toBe(1200);
      expect(prepared.normalization.sustainableCommitmentCapMinutes).toBeNull();
      expect(prepared.normalization.usableCapacityMinutes).toBeNull();
      expect(prepared.workspaceInput.status).toBe('blocked');
      expect(prepared.workspaceInput.time_availability_minutes).toBe(1200);
      expect(prepared.workspaceInput.sustainable_commitment_cap_minutes).toBe(0);
      expect(prepared.workspaceInput.usable_capacity_minutes).toBe(1200);
      expect(prepared.workspaceInput.spare_reserve_minutes).toBe(840);
      expect(prepared.workspaceInput.effective_capacity_minutes).toBe(360);
    },
  );

  it('uses the automatic protected reserve in blocked workspace fallback', () => {
    const prepared = prepareCapacityEvaluation({
      assessment: makeAssessment(1200, 'bad'),
      provisionalSelections: [makeSelection('poi-a', 'high')],
      estimates: [makeEstimate('poi-a', 300)],
    });

    expect(prepared.status).toBe('blocked');
    expect(prepared.workspaceInput.usable_capacity_minutes).toBe(1200);
    expect(prepared.workspaceInput.spare_reserve_minutes).toBe(840);
    expect(prepared.workspaceInput.effective_capacity_minutes).toBe(360);
  });

  it('accepts confirmed legacy adjusted and legacy unadjusted commitments', () => {
    const assessment = makeAssessment(1200, '10'); // automatic B = 360
    const selections = [makeSelection('poi-a', 'high'), makeSelection('poi-b', 'low')];
    const adjustedLegacy: UserPoiWorkloadEstimateUpsertInput = {
      poi_id: 'poi-a',
      original_weekly_minutes: 200,
      adjusted_weekly_minutes: 150,
      is_user_adjusted: true,
      commitment: {
        poiId: 'poi-a',
        weeklyMinutes: 150,
        source: 'legacy_user_adjusted',
        isUserAdjusted: true,
        confirmedAt: null,
      },
    };
    const unadjustedLegacy: UserPoiWorkloadEstimateUpsertInput = {
      poi_id: 'poi-b',
      original_weekly_minutes: 120,
      adjusted_weekly_minutes: 120,
      is_user_adjusted: false,
      commitment: {
        poiId: 'poi-b',
        weeklyMinutes: 120,
        source: 'legacy_unadjusted',
        isUserAdjusted: false,
        confirmedAt: SELECTION_UPDATED_AT,
      },
    };
    const estimates = [adjustedLegacy, unadjustedLegacy];
    const prepared = prepareCapacityEvaluation({
      assessment,
      provisionalSelections: selections,
      estimates,
    });

    expect(prepared.status).toBe('ready');
    expect(prepared.evaluationResult.recommendedPoiIds).toEqual(['poi-a', 'poi-b']);

    const payload = buildCapacityEvaluationApprovalPayload({
      assessment,
      workspace: makeWorkspace(prepared),
      provisionalSelections: selections,
      estimates,
      approvedPoiIds: ['poi-a', 'poi-b'],
      evaluationResult: prepared.evaluationResult,
    });
    expect(payload.decision_snapshot.approved_workload_minutes).toBe(270);
    expect(payload.decision_snapshot.sustainability_reference_minutes).toBe(600);
    expect(payload.approved_poi_ids).toEqual(['poi-a', 'poi-b']);
  });

  it('blocks unconfirmed legacy unadjusted commitments from approval', () => {
    const assessment = makeAssessment(1200, '10'); // automatic B = 360
    const selections = [makeSelection('poi-a', 'high')];
    const confirmed = [makeEstimate('poi-a', 200)];
    const unconfirmedLegacy: UserPoiWorkloadEstimateUpsertInput[] = [
      {
        poi_id: 'poi-a',
        original_weekly_minutes: 200,
        adjusted_weekly_minutes: 200,
        is_user_adjusted: false,
        existingCommitment: {
          poiId: 'poi-a',
          weeklyMinutes: 200,
          state: 'confirmation_required',
          source: 'legacy_unadjusted',
          isUserAdjusted: false,
          confirmedAt: null,
          createdAt: null,
          updatedAt: null,
        },
      },
    ];

    const preparedWithUnconfirmed = prepareCapacityEvaluation({
      assessment,
      provisionalSelections: selections,
      estimates: unconfirmedLegacy,
    });
    expect(preparedWithUnconfirmed.status).toBe('blocked');

    const preparedWithConfirmed = prepareCapacityEvaluation({
      assessment,
      provisionalSelections: selections,
      estimates: confirmed,
    });
    expect(() =>
      buildCapacityEvaluationApprovalPayload({
        assessment,
        workspace: makeWorkspace(preparedWithConfirmed),
        provisionalSelections: selections,
        estimates: unconfirmedLegacy,
        approvedPoiIds: ['poi-a'],
        evaluationResult: preparedWithConfirmed.evaluationResult,
      }),
    ).toThrow(/confirmed workload commitment/i);
  });

  it('keeps deferred POIs exempt from the approved commitment check', () => {
    const assessment = makeAssessment(1200, '10'); // automatic B = 360
    const selections = [makeSelection('poi-a', 'high'), makeSelection('poi-b', 'low')];
    const confirmed = [makeEstimate('poi-a', 200), makeEstimate('poi-b', 200)];
    const prepared = prepareCapacityEvaluation({
      assessment,
      provisionalSelections: selections,
      estimates: confirmed,
    });
    const unconfirmedDeferred: UserPoiWorkloadEstimateUpsertInput[] = [
      confirmed[0],
      {
        poi_id: 'poi-b',
        original_weekly_minutes: 200,
        adjusted_weekly_minutes: 200,
        is_user_adjusted: false,
        existingCommitment: {
          poiId: 'poi-b',
          weeklyMinutes: 200,
          state: 'confirmation_required',
          source: 'legacy_unadjusted',
          isUserAdjusted: false,
          confirmedAt: null,
          createdAt: null,
          updatedAt: null,
        },
      },
    ];

    const payload = buildCapacityEvaluationApprovalPayload({
      assessment,
      workspace: makeWorkspace(prepared),
      provisionalSelections: selections,
      estimates: unconfirmedDeferred,
      approvedPoiIds: ['poi-a'],
      evaluationResult: prepared.evaluationResult,
    });

    expect(payload.approved_poi_ids).toEqual(['poi-a']);
    expect(payload.deferred_poi_ids).toEqual(['poi-b']);
    expect(payload.decision_snapshot.deferred_poi_ids).toEqual(['poi-b']);
  });

  it('treats a non-boolean acknowledgement flag as unacknowledged', () => {
    const assessment = makeAssessment(1200, '2'); // B = 360, U = 120
    const selections = [makeSelection('poi-a', 'high')];
    const estimates = [makeEstimate('poi-a', 300)];
    const prepared = prepareCapacityEvaluation({
      assessment,
      provisionalSelections: selections,
      estimates,
    });

    expect(() =>
      buildCapacityEvaluationApprovalPayload({
        assessment,
        workspace: makeWorkspace(prepared),
        provisionalSelections: selections,
        estimates,
        approvedPoiIds: ['poi-a'],
        evaluationResult: prepared.evaluationResult,
        sustainabilityAcknowledged: 'true' as unknown as boolean,
      }),
    ).toThrow(/acknowledgement/i);
  });
});
