import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getUserProfile: vi.fn(),
  updateOnboardingStage: vi.fn(),
  getCapacityAssessment: vi.fn(),
  getUserPOISelections: vi.fn(),
  getActiveCapacityEvaluationApproval: vi.fn(),
}));

vi.mock('@/services/profile/profile.service', () => ({
  getUserProfile: mocks.getUserProfile,
  updateOnboardingStage: mocks.updateOnboardingStage,
}));

vi.mock('@/services/capacity/capacity.service', () => ({
  getCapacityAssessment: mocks.getCapacityAssessment,
}));

vi.mock('@/services/poi/poi.service', () => ({
  getUserPOISelections: mocks.getUserPOISelections,
}));

vi.mock('@/services/capacity-evaluation/capacityEvaluationApproval.service', () => ({
  getActiveCapacityEvaluationApproval: mocks.getActiveCapacityEvaluationApproval,
}));

import { buildPoiSelectionFingerprint } from '@/services/capacity-evaluation/poiSelectionFingerprint';
import {
  completePhase5Welcome,
  loadPhase5Welcome,
} from '@/services/capacity-evaluation/phase5Welcome.service';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const UPDATED_AT = '2026-12-20T12:00:00.000Z';
const APPROVED_WORKLOAD_MINUTES = 600;

const selections = [
  {
    poi_id: 'poi-approved',
    priority: 'high',
    status: 'selected',
    baseline: null,
    target: null,
    updated_at: UPDATED_AT,
  },
  {
    poi_id: 'poi-deferred',
    priority: 'low',
    status: 'selected',
    baseline: null,
    target: null,
    updated_at: UPDATED_AT,
  },
];

function makeAssessment(overrides: Record<string, any> = {}) {
  return {
    status: 'completed',
    updated_at: UPDATED_AT,
    availability: {
      calculatedWeeklyMinutes: 3600,
      confirmedWeeklyMinutes: 3360,
    },
    sustainable_workload: {
      additionalWeeklyHours: '42',
    },
    ...overrides,
  };
}

function makeApproval(overrides: Record<string, any> = {}) {
  const currentFingerprint = buildPoiSelectionFingerprint(selections as never).fingerprint;
  const approvedIds = ['poi-approved', 'poi-second'];
  return {
    id: 'approval-1',
    user_id: USER_ID,
    capacity_assessment_updated_at: UPDATED_AT,
    poi_selection_fingerprint: currentFingerprint,
    time_availability_minutes: 3360,
    sustainable_commitment_cap_minutes: 2520,
    usable_capacity_minutes: 3360,
    spare_reserve_minutes: 840,
    effective_capacity_minutes: 2520,
    recommended_poi_ids: approvedIds,
    approved_poi_ids: approvedIds,
    deferred_poi_ids: ['poi-deferred'],
    decision_snapshot: {
      kind: 'phase4_capacity_evaluation_approval',
      version: 1,
      capacity: {
        time_availability_minutes: 3360,
        sustainable_commitment_cap_minutes: 2520,
      },
      approved_poi_ids: approvedIds,
      deferred_poi_ids: ['poi-deferred'],
      approved_workload_minutes: APPROVED_WORKLOAD_MINUTES,
    },
    is_active: true,
    approved_at: UPDATED_AT,
    superseded_at: null,
    created_at: UPDATED_AT,
    ...overrides,
  };
}

describe('Phase 5 authoritative saved data loader', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getUserProfile.mockResolvedValue({ completed_stage: 3 });
    mocks.getCapacityAssessment.mockResolvedValue(makeAssessment());
    mocks.getUserPOISelections.mockResolvedValue(selections);
    mocks.getActiveCapacityEvaluationApproval.mockResolvedValue(makeApproval());
  });

  it('loads saved metrics and authoritative approved workload without mutating Phase 3 or 4 records', async () => {
    const result = await loadPhase5Welcome(USER_ID);

    expect(result.kind).toBe('ready');
    if (result.kind !== 'ready') return;

    expect(result.summary.weeklyAvailableMinutes).toBe(3600);
    expect(result.summary.sustainableWeeklyMinutes).toBe(2520);
    expect(result.summary.approvedPoiWorkloadMinutes).toBe(APPROVED_WORKLOAD_MINUTES);
    expect(result.summary.remaining.state).toBe('within');
    if (result.summary.remaining.state === 'within') {
      expect(result.summary.remaining.remainingMinutes).toBe(1920);
      expect(result.summary.remaining.category.label).toBe('Room to Explore');
    }

    expect(mocks.getUserProfile).toHaveBeenCalledTimes(1);
    expect(mocks.getCapacityAssessment).toHaveBeenCalledTimes(1);
    expect(mocks.getUserPOISelections).toHaveBeenCalledTimes(1);
    expect(mocks.getActiveCapacityEvaluationApproval).toHaveBeenCalledTimes(1);
    expect(mocks.updateOnboardingStage).not.toHaveBeenCalled();
  });

  it('uses the authoritative snapshot total rather than unapproved or deferred POIs', async () => {
    const result = await loadPhase5Welcome(USER_ID);
    expect(result.kind).toBe('ready');
    if (result.kind === 'ready') {
      expect(result.summary.approvedPoiWorkloadMinutes).toBe(600);
      expect(result.summary.approvedPoiWorkloadText).toBe('10 hr');
    }
  });

  it('redirects missing or draft Phase 3 data to Phase 3', async () => {
    mocks.getCapacityAssessment.mockResolvedValueOnce(null);
    expect(await loadPhase5Welcome(USER_ID)).toEqual({
      kind: 'redirect',
      href: '/(onboarding)/capacity-assessment',
    });

    mocks.getCapacityAssessment.mockResolvedValueOnce(makeAssessment({ status: 'draft' }));
    expect(await loadPhase5Welcome(USER_ID)).toEqual({
      kind: 'redirect',
      href: '/(onboarding)/capacity-assessment',
    });
  });

  it('redirects missing, inactive, stale or fingerprint-mismatched approvals to Phase 4', async () => {
    mocks.getActiveCapacityEvaluationApproval.mockResolvedValueOnce(null);
    expect(await loadPhase5Welcome(USER_ID)).toEqual({
      kind: 'redirect',
      href: '/(onboarding)/capacity-evaluation',
    });

    mocks.getActiveCapacityEvaluationApproval.mockResolvedValueOnce(makeApproval({ is_active: false }));
    expect(await loadPhase5Welcome(USER_ID)).toEqual({
      kind: 'redirect',
      href: '/(onboarding)/capacity-evaluation',
    });

    mocks.getActiveCapacityEvaluationApproval.mockResolvedValueOnce(
      makeApproval({ capacity_assessment_updated_at: '2026-12-19T12:00:00.000Z' }),
    );
    expect(await loadPhase5Welcome(USER_ID)).toEqual({
      kind: 'redirect',
      href: '/(onboarding)/capacity-evaluation',
    });

    const staleFingerprint = makeApproval({ poi_selection_fingerprint: 'stale-fingerprint' });
    mocks.getActiveCapacityEvaluationApproval.mockResolvedValueOnce(staleFingerprint);
    expect(await loadPhase5Welcome(USER_ID)).toEqual({
      kind: 'redirect',
      href: '/(onboarding)/capacity-evaluation',
    });
  });

  it('returns an error rather than zero for missing or malformed approved workload', async () => {
    const missingWorkload = makeApproval();
    delete (missingWorkload.decision_snapshot as Record<string, unknown>).approved_workload_minutes;
    mocks.getActiveCapacityEvaluationApproval.mockResolvedValue(missingWorkload);

    const result = await loadPhase5Welcome(USER_ID);
    expect(result.kind).toBe('error');
    if (result.kind === 'error') {
      expect(result.message).toMatch(/could not verify/i);
    }
  });

  it('rejects inconsistent confirmed availability or sustainable capacity', async () => {
    mocks.getCapacityAssessment.mockResolvedValueOnce(
      makeAssessment({
        availability: { calculatedWeeklyMinutes: 3600, confirmedWeeklyMinutes: 3300 },
      }),
    );
    expect((await loadPhase5Welcome(USER_ID)).kind).toBe('error');

    mocks.getCapacityAssessment.mockResolvedValueOnce(
      makeAssessment({
        sustainable_workload: { additionalWeeklyHours: '41' },
      }),
    );
    expect((await loadPhase5Welcome(USER_ID)).kind).toBe('error');
  });

  it('rejects malformed nested snapshot capacity values', async () => {
    const malformed = makeApproval();
    malformed.decision_snapshot.capacity = {
      time_availability_minutes: 3300,
      sustainable_commitment_cap_minutes: 2520,
    };
    mocks.getActiveCapacityEvaluationApproval.mockResolvedValue(malformed);

    expect((await loadPhase5Welcome(USER_ID)).kind).toBe('error');
  });

  it('rejects invalid saved calculated availability instead of fabricating zero', async () => {
    mocks.getCapacityAssessment.mockResolvedValueOnce(
      makeAssessment({
        availability: { calculatedWeeklyMinutes: null, confirmedWeeklyMinutes: 3360 },
      }),
    );
    expect((await loadPhase5Welcome(USER_ID)).kind).toBe('error');
  });

  it('redirects already completed users with valid data to the Dashboard', async () => {
    mocks.getUserProfile.mockResolvedValue({ completed_stage: 4 });
    expect(await loadPhase5Welcome(USER_ID)).toEqual({
      kind: 'redirect',
      href: '/(tabs)',
    });
  });

  it('returns a retryable error if loading services throw', async () => {
    mocks.getCapacityAssessment.mockRejectedValue(new Error('offline'));
    expect((await loadPhase5Welcome(USER_ID)).kind).toBe('error');
  });
});

describe('Phase 5 onboarding completion', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.updateOnboardingStage.mockResolvedValue(undefined);
  });

  it('persists completed_stage 4 through the existing stage service', async () => {
    await completePhase5Welcome(USER_ID);
    expect(mocks.updateOnboardingStage).toHaveBeenCalledTimes(1);
    expect(mocks.updateOnboardingStage).toHaveBeenCalledWith(USER_ID, 4);
  });

  it('deduplicates concurrent completion submissions', async () => {
    let resolveStage: () => void = () => {};
    mocks.updateOnboardingStage.mockImplementation(() => new Promise<void>((resolve) => {
      resolveStage = resolve;
    }));

    const first = completePhase5Welcome(USER_ID);
    const second = completePhase5Welcome(USER_ID);
    expect(mocks.updateOnboardingStage).toHaveBeenCalledTimes(1);

    resolveStage();
    await Promise.all([first, second]);
    expect(mocks.updateOnboardingStage).toHaveBeenCalledTimes(1);
  });

  it('allows retry after a failed completion write', async () => {
    mocks.updateOnboardingStage
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(undefined);

    await expect(completePhase5Welcome(USER_ID)).rejects.toThrow('offline');
    await expect(completePhase5Welcome(USER_ID)).resolves.toBeUndefined();
    expect(mocks.updateOnboardingStage).toHaveBeenCalledTimes(2);
  });
});
