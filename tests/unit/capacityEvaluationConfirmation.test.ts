import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  userId: '11111111-1111-4111-8111-111111111111',
  now: '2026-12-14T14:00:00.000Z',
  events: [] as string[],
  failAt: null as null | 'input' | 'upsert' | 'workspace' | 'approval',
  workspaceInputs: [] as Record<string, unknown>[],
  approvalPayloads: [] as Array<Record<string, any>>,
}));

vi.mock('@/lib/supabase/client', () => ({
  supabase: {},
}));

vi.mock('@/services/capacity-evaluation/userPoiWorkloadEstimates.service', () => ({
  upsertUserPoiWorkloadEstimates: vi.fn(async (userId: string, inputs: any[]) => {
    mocks.events.push('upsertEstimates');
    if (mocks.failAt === 'upsert') {
      throw new Error('database error at table user_poi_workload_estimates rpc approval');
    }
    return inputs.map((input) => {
      const commitment = input.commitment
        ? {
            poiId: input.poi_id,
            state: 'confirmed',
            source: input.commitment.source,
            weeklyMinutes: input.commitment.weeklyMinutes,
            isUserAdjusted: input.commitment.isUserAdjusted,
            confirmedAt: input.commitment.confirmedAt,
            createdAt: null,
            updatedAt: null,
          }
        : input.existingCommitment ?? null;
      return {
        user_id: userId,
        poi_id: input.poi_id,
        original_weekly_minutes: input.original_weekly_minutes,
        adjusted_weekly_minutes: input.adjusted_weekly_minutes,
        is_user_adjusted: input.is_user_adjusted,
        suggestion: input.suggestion ?? null,
        commitment,
        created_at: mocks.now,
        updated_at: mocks.now,
      };
    });
  }),
}));

vi.mock('@/services/capacity-evaluation/capacityEvaluationOrchestration.service', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('@/services/capacity-evaluation/capacityEvaluationOrchestration.service')
  >();
  return {
    ...actual,
    saveCapacityEvaluationWorkspaceState: vi.fn(async (params: any) => {
      mocks.events.push('saveWorkspace');
      if (mocks.failAt === 'workspace') {
        throw new Error('database error at user_capacity_evaluations constraint');
      }
      mocks.workspaceInputs.push(params.workspaceInput);
      const workspace = {
        user_id: params.userId,
        ...params.workspaceInput,
        created_at: mocks.now,
        updated_at: mocks.now,
      };
      return { workspace, persistedEstimates: [] };
    }),
    submitCapacityEvaluationApproval: vi.fn(async (params: any) => {
      mocks.events.push('approve');
      if (mocks.failAt === 'approval') {
        throw new Error('approve_capacity_evaluation rpc failed for 11111111-1111-4111-8111-111111111111');
      }
      mocks.approvalPayloads.push(params.payload);
      return {
        id: 'approval-1',
        user_id: mocks.userId,
        capacity_assessment_updated_at: params.payload.capacity_assessment_updated_at,
        poi_selection_fingerprint: params.payload.poi_selection_fingerprint,
        time_availability_minutes: params.payload.time_availability_minutes,
        sustainable_commitment_cap_minutes: params.payload.sustainable_commitment_cap_minutes,
        usable_capacity_minutes: params.payload.usable_capacity_minutes,
        spare_reserve_minutes: params.payload.spare_reserve_minutes,
        effective_capacity_minutes: params.payload.effective_capacity_minutes,
        recommended_poi_ids: params.payload.recommended_poi_ids,
        approved_poi_ids: params.payload.approved_poi_ids,
        deferred_poi_ids: params.payload.deferred_poi_ids,
        decision_snapshot: params.payload.decision_snapshot,
        is_active: true,
        approved_at: mocks.now,
        superseded_at: null,
        created_at: mocks.now,
      };
    }),
  };
});

import { confirmCapacityEvaluationWorkload } from '@/services/capacity-evaluation/capacityEvaluationConfirmation';
import type {
  CapacityAssessment,
  UserPoiWorkloadEstimateUpsertInput,
} from '@/services/capacity-evaluation/capacityEvaluation.types';
import type { UserPoiSelectionWithCatalogue } from '@/services/poi/poi.types';

const NOW = '2026-12-14T14:00:00.000Z';

type AssessmentSlice = Pick<
  CapacityAssessment,
  'updated_at' | 'availability' | 'sustainable_workload'
>;

function makeAssessment(tMinutes = 1200, sustainableHours = '10'): AssessmentSlice {
  return {
    updated_at: '2026-12-14T12:00:00.000Z',
    availability: { confirmedWeeklyMinutes: tMinutes } as CapacityAssessment['availability'],
    sustainable_workload: {
      additionalWeeklyHours: sustainableHours,
    } as CapacityAssessment['sustainable_workload'],
  };
}

function makeSelection(
  poiId: string,
  name: string,
  priority: 'high' | 'medium' | 'low' = 'high',
): UserPoiSelectionWithCatalogue {
  return {
    id: `selection-${poiId}`,
    user_id: mocks.userId,
    poi_id: poiId,
    baseline: null,
    target: null,
    priority,
    status: 'selected',
    created_at: NOW,
    updated_at: NOW,
    poi_catalogue: {
      id: poiId,
      name,
      description: '',
      category: 'test',
      is_active: true,
      created_at: NOW,
      updated_at: NOW,
    },
  };
}

function defaultEstimate(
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

function makeDeps(overrides: Partial<Parameters<typeof confirmCapacityEvaluationWorkload>[0]> = {}) {
  return {
    userId: mocks.userId,
    assessment: makeAssessment() as CapacityAssessment,
    provisionalSelections: [makeSelection('poi-diet', 'Diet', 'high')],
    existingEstimates: [] as UserPoiWorkloadEstimateUpsertInput[],
    hourDrafts: { 'poi-diet': '4' },
    confirmedAt: NOW,
    persistInputsForPoi: vi.fn(async (poiId: string) => {
      mocks.events.push(`input:${poiId}`);
      if (mocks.failAt === 'input') {
        throw new Error('input persistence exploded');
      }
    }),
    sustainabilityAcknowledged: false,
    ...overrides,
  };
}

describe('Phase 4 final confirmation orchestration', () => {
  beforeEach(() => {
    mocks.events = [];
    mocks.failAt = null;
    mocks.workspaceInputs = [];
    mocks.approvalPayloads = [];
  });

  it('persists inputs, estimates, workspace and approval in order for a feasible subset', async () => {
    const result = await confirmCapacityEvaluationWorkload(
      makeDeps({
        provisionalSelections: [
          makeSelection('poi-diet', 'Diet', 'high'),
          makeSelection('poi-sport', 'Sports', 'low'),
        ],
        hourDrafts: { 'poi-diet': '4', 'poi-sport': '3' },
      }),
    );

    expect(mocks.events).toEqual([
      'input:poi-diet',
      'input:poi-sport',
      'upsertEstimates',
      'saveWorkspace',
      'approve',
    ]);
    expect(mocks.workspaceInputs).toHaveLength(1);
    expect(mocks.workspaceInputs[0]).toMatchObject({
      status: 'ready',
      spare_reserve_minutes: 840,
      effective_capacity_minutes: 360,
      recommended_poi_ids: ['poi-diet'],
      deferred_poi_ids: ['poi-sport'],
    });
    expect(mocks.approvalPayloads).toHaveLength(1);
    expect(mocks.approvalPayloads[0]).toMatchObject({
      approved_poi_ids: ['poi-diet'],
      deferred_poi_ids: ['poi-sport'],
      effective_capacity_minutes: 360,
    });
    expect(result.snapshot.approved_poi_ids).toEqual(['poi-diet']);
    expect(result.evaluationResult.recommendedPoiIds).toEqual(['poi-diet']);
  });

  it('stops before any persistence when manual hours are invalid', async () => {
    await expect(
      confirmCapacityEvaluationWorkload(makeDeps({ hourDrafts: { 'poi-diet': 'abc' } })),
    ).rejects.toThrow(/weekly hours for Diet/i);

    expect(mocks.events).toEqual([]);
    expect(mocks.approvalPayloads).toEqual([]);
  });

  it('does not persist or approve blank missing estimates', async () => {
    await expect(
      confirmCapacityEvaluationWorkload(makeDeps({ hourDrafts: { 'poi-diet': '   ' } })),
    ).rejects.toThrow(/weekly hours/i);

    expect(mocks.events).toEqual([]);
  });

  it('requires explicit sustainability acknowledgement before any write', async () => {
    const deps = makeDeps({
      assessment: makeAssessment(1200, '2') as CapacityAssessment,
      hourDrafts: { 'poi-diet': '5' },
    });

    await expect(confirmCapacityEvaluationWorkload(deps)).rejects.toThrow(/acknowledge/i);
    expect(mocks.events).toEqual([]);

    mocks.events = [];
    const result = await confirmCapacityEvaluationWorkload({
      ...deps,
      sustainabilityAcknowledged: true,
    });
    expect(result.snapshot.approved_poi_ids).toEqual(['poi-diet']);
    expect(mocks.approvalPayloads[0].sustainability_acknowledged).toBe(true);
    expect(mocks.events).toEqual([
      'input:poi-diet',
      'upsertEstimates',
      'saveWorkspace',
      'approve',
    ]);
  });

  it('stops and reports a safe error when persisting estimator inputs fails', async () => {
    mocks.failAt = 'input';
    await expect(confirmCapacityEvaluationWorkload(makeDeps())).rejects.toThrow(
      /couldn.t save your workload details/i,
    );
    expect(mocks.events).toEqual(['input:poi-diet']);
  });

  it('stops after estimate persistence failure without saving a workspace or approving', async () => {
    mocks.failAt = 'upsert';
    await expect(confirmCapacityEvaluationWorkload(makeDeps())).rejects.toThrow(
      /couldn.t save your weekly estimates/i,
    );
    expect(mocks.events).toEqual(['input:poi-diet', 'upsertEstimates']);
    expect(mocks.approvalPayloads).toEqual([]);
  });

  it('stops after workspace save failure without approving and does not report success', async () => {
    mocks.failAt = 'workspace';
    await expect(confirmCapacityEvaluationWorkload(makeDeps())).rejects.toThrow(
      /saved.*couldn.t update your evaluation|couldn.t update your evaluation/i,
    );
    expect(mocks.events).toEqual(['input:poi-diet', 'upsertEstimates', 'saveWorkspace']);
    expect(mocks.approvalPayloads).toEqual([]);
  });

  it('reports an incomplete approval without returning a snapshot when approval fails', async () => {
    mocks.failAt = 'approval';
    await expect(confirmCapacityEvaluationWorkload(makeDeps())).rejects.toThrow(
      /approval did not complete/i,
    );
    expect(mocks.events).toEqual([
      'input:poi-diet',
      'upsertEstimates',
      'saveWorkspace',
      'approve',
    ]);
    expect(mocks.approvalPayloads).toEqual([]);
  });

  it('explicitly confirms an unchanged Elixer default without marking it user-provided', async () => {
    const result = await confirmCapacityEvaluationWorkload(
      makeDeps({
        existingEstimates: [defaultEstimate('poi-diet', 180)],
        hourDrafts: { 'poi-diet': '3' },
      }),
    );

    const upserted = vi.mocked(
      (await import('@/services/capacity-evaluation/userPoiWorkloadEstimates.service'))
        .upsertUserPoiWorkloadEstimates,
    ).mock.calls[0][1][0];
    expect(upserted).toMatchObject({
      original_weekly_minutes: 180,
      adjusted_weekly_minutes: 180,
      is_user_adjusted: false,
      commitment: {
        source: 'legacy_unadjusted',
        weeklyMinutes: 180,
        isUserAdjusted: false,
      },
    });
    expect(result.snapshot.approved_poi_ids).toEqual(['poi-diet']);
  });

  it('preserves the original Elixer value when confirming an adjusted estimate', async () => {
    await confirmCapacityEvaluationWorkload(
      makeDeps({
        existingEstimates: [defaultEstimate('poi-diet', 180)],
        hourDrafts: { 'poi-diet': '4' },
      }),
    );

    const upserted = vi.mocked(
      (await import('@/services/capacity-evaluation/userPoiWorkloadEstimates.service'))
        .upsertUserPoiWorkloadEstimates,
    ).mock.calls[0][1][0];
    expect(upserted).toMatchObject({
      original_weekly_minutes: 180,
      adjusted_weekly_minutes: 240,
      is_user_adjusted: true,
      commitment: {
        source: 'direct_user_entry',
        weeklyMinutes: 240,
        isUserAdjusted: true,
      },
    });
  });

  it('does not rewrite an already confirmed unchanged manual estimate', async () => {
    const result = await confirmCapacityEvaluationWorkload(
      makeDeps({
        existingEstimates: [
          defaultEstimate('poi-diet', 240, {
            existingCommitment: {
              poiId: 'poi-diet',
              state: 'confirmed',
              source: 'direct_user_entry',
              weeklyMinutes: 240,
              isUserAdjusted: false,
              confirmedAt: NOW,
              createdAt: null,
              updatedAt: null,
            },
          }),
        ],
        hourDrafts: { 'poi-diet': '4' },
      }),
    );

    expect(mocks.events).toEqual(['input:poi-diet', 'saveWorkspace', 'approve']);
    expect(result.snapshot.approved_poi_ids).toEqual(['poi-diet']);
  });

  it('persists touched schedule metadata before its derived weekly estimate and approval', async () => {
    const persistScheduleForPoi = vi.fn(
      async (poiId: string, draft: { minutesPerOccurrence: number | null; days: string[]; touched: boolean }) => {
        mocks.events.push(`schedule:${poiId}`);
        expect(draft).toEqual({
          minutesPerOccurrence: 90,
          days: ['monday', 'wednesday', 'friday'],
          touched: true,
        });
      },
    );

    const result = await confirmCapacityEvaluationWorkload(
      makeDeps({
        scheduleDrafts: {
          'poi-diet': {
            minutesPerOccurrence: 90,
            days: ['monday', 'wednesday', 'friday'],
            touched: true,
          },
        },
        persistScheduleForPoi,
      }),
    );

    expect(mocks.events).toEqual([
      'schedule:poi-diet',
      'input:poi-diet',
      'upsertEstimates',
      'saveWorkspace',
      'approve',
    ]);
    expect(persistScheduleForPoi).toHaveBeenCalledTimes(1);
    const upserted = vi.mocked(
      (await import('@/services/capacity-evaluation/userPoiWorkloadEstimates.service'))
        .upsertUserPoiWorkloadEstimates,
    ).mock.calls[0][1][0];
    expect(upserted).toMatchObject({
      adjusted_weekly_minutes: 270,
      is_user_adjusted: false,
      commitment: {
        source: 'direct_user_entry',
        weeklyMinutes: 270,
        isUserAdjusted: false,
      },
    });
    expect(result.snapshot.approved_poi_ids).toEqual(['poi-diet']);
  });

  it('blocks incomplete touched schedules before persisting metadata, estimates, or approval', async () => {
    const persistScheduleForPoi = vi.fn(async () => {
      mocks.events.push('schedule:poi-diet');
    });

    await expect(
      confirmCapacityEvaluationWorkload(
        makeDeps({
          scheduleDrafts: {
            'poi-diet': {
              minutesPerOccurrence: null,
              days: ['monday'],
              touched: true,
            },
          },
          persistScheduleForPoi,
        }),
      ),
    ).rejects.toThrow(/choose how long.*diet|duration/i);

    expect(persistScheduleForPoi).not.toHaveBeenCalled();
    expect(mocks.events).toEqual([]);
    expect(mocks.approvalPayloads).toEqual([]);
  });

  it('stops before estimator inputs or estimates when schedule metadata persistence fails', async () => {
    const persistScheduleForPoi = vi.fn(async () => {
      mocks.events.push('schedule:poi-diet');
      throw new Error('schedule metadata write failed');
    });

    await expect(
      confirmCapacityEvaluationWorkload(
        makeDeps({
          scheduleDrafts: {
            'poi-diet': {
              minutesPerOccurrence: 90,
              days: ['monday', 'wednesday', 'friday'],
              touched: true,
            },
          },
          persistScheduleForPoi,
        }),
      ),
    ).rejects.toThrow(/save your weekly schedule|workload details/i);

    expect(mocks.events).toEqual(['schedule:poi-diet']);
    expect(mocks.approvalPayloads).toEqual([]);
  });

  it('stops after schedule metadata succeeds when estimate persistence fails without approving', async () => {
    mocks.failAt = 'upsert';
    const persistScheduleForPoi = vi.fn(async (poiId: string) => {
      mocks.events.push(`schedule:${poiId}`);
    });

    await expect(
      confirmCapacityEvaluationWorkload(
        makeDeps({
          scheduleDrafts: {
            'poi-diet': {
              minutesPerOccurrence: 90,
              days: ['monday', 'wednesday', 'friday'],
              touched: true,
            },
          },
          persistScheduleForPoi,
        }),
      ),
    ).rejects.toThrow(/couldn.t save your weekly estimates/i);

    expect(mocks.events).toEqual([
      'schedule:poi-diet',
      'input:poi-diet',
      'upsertEstimates',
    ]);
    expect(mocks.approvalPayloads).toEqual([]);
  });

  it('does not rewrite untouched loaded schedule metadata while preserving the weekly estimate', async () => {
    const persistScheduleForPoi = vi.fn(async () => {
      mocks.events.push('schedule:poi-diet');
    });

    const result = await confirmCapacityEvaluationWorkload(
      makeDeps({
        existingEstimates: [defaultEstimate('poi-diet', 270)],
        hourDrafts: { 'poi-diet': '4.5' },
        scheduleDrafts: {
          'poi-diet': {
            minutesPerOccurrence: 90,
            days: ['monday', 'wednesday', 'friday'],
            touched: false,
          },
        },
        persistScheduleForPoi,
      }),
    );

    expect(persistScheduleForPoi).not.toHaveBeenCalled();
    expect(mocks.events).toEqual([
      'input:poi-diet',
      'upsertEstimates',
      'saveWorkspace',
      'approve',
    ]);
    expect(result.estimates[0]).toMatchObject({
      original_weekly_minutes: 270,
      adjusted_weekly_minutes: 270,
    });
  });
});
