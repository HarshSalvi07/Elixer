import { describe, expect, it, vi } from 'vitest';

import {
  PHASE5_DASHBOARD_ROUTE,
  PHASE5_WELCOME_ROUTE,
  buildPhase5WelcomeSummary,
  parseAuthoritativeApprovedWorkload,
  resolveApprovedUserRoute,
  resolveOnboardingRootRoute,
  resolvePhase4PostApprovalRoute,
  runPhase4ApprovalTransition,
  runPhase5CompletionTransition,
} from '@/services/capacity-evaluation/phase5Welcome';

describe('Phase 5 remaining capacity classification', () => {
  function summary(sustainableMinutes: number, approvedPoiWorkloadMinutes: number) {
    const result = buildPhase5WelcomeSummary({
      calculatedAvailableMinutes: 60 * 80,
      sustainableWeeklyMinutes: sustainableMinutes,
      approvedPoiWorkloadMinutes,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);
    return result.summary;
  }

  it('classifies the exact 75, 50 and 25 percent boundaries', () => {
    const room = summary(1200, 300);
    expect(room.remaining.state).toBe('within');
    if (room.remaining.state === 'within') {
      expect(room.remaining.remainingMinutes).toBe(900);
      expect(room.remaining.percentage).toBe(75);
      expect(room.remaining.percentageText).toBe('75%');
      expect(room.remaining.category.label).toBe('Room to Explore');
    }

    const good = summary(1200, 600);
    expect(good.remaining.state).toBe('within');
    if (good.remaining.state === 'within') {
      expect(good.remaining.percentage).toBe(50);
      expect(good.remaining.category.label).toBe('Good Position to Grow');
    }

    const thoughtful = summary(1200, 900);
    expect(thoughtful.remaining.state).toBe('within');
    if (thoughtful.remaining.state === 'within') {
      expect(thoughtful.remaining.percentage).toBe(25);
      expect(thoughtful.remaining.category.label).toBe('Grow Thoughtfully');
    }
  });

  it('uses unrounded capacity for categories near boundaries', () => {
    const justBelowRoom = summary(10000, 2501);
    expect(justBelowRoom.remaining.state).toBe('within');
    if (justBelowRoom.remaining.state === 'within') {
      expect(justBelowRoom.remaining.percentage).toBeCloseTo(74.99);
      expect(justBelowRoom.remaining.percentageText).toBe('75%');
      expect(justBelowRoom.remaining.category.label).toBe('Good Position to Grow');
    }

    const justBelowGood = summary(10000, 5001);
    expect(justBelowGood.remaining.state).toBe('within');
    if (justBelowGood.remaining.state === 'within') {
      expect(justBelowGood.remaining.percentageText).toBe('50%');
      expect(justBelowGood.remaining.category.label).toBe('Grow Thoughtfully');
    }

    const justBelowThoughtful = summary(10000, 7501);
    expect(justBelowThoughtful.remaining.state).toBe('within');
    if (justBelowThoughtful.remaining.state === 'within') {
      expect(justBelowThoughtful.remaining.percentageText).toBe('25%');
      expect(justBelowThoughtful.remaining.category.label).toBe('Protect Your Current Balance');
    }
  });

  it('supports 100% remaining and an approved workload of zero', () => {
    const result = summary(2520, 0);
    expect(result.remaining.state).toBe('within');
    if (result.remaining.state === 'within') {
      expect(result.remaining.remainingMinutes).toBe(2520);
      expect(result.remaining.percentageText).toBe('100%');
      expect(result.remaining.category.label).toBe('Room to Explore');
    }
    expect(result.approvedPoiWorkloadText).toBe('0 min');
  });

  it('classifies zero remaining as Protect Your Current Balance', () => {
    const result = summary(1200, 1200);
    expect(result.remaining.state).toBe('within');
    if (result.remaining.state === 'within') {
      expect(result.remaining.remainingMinutes).toBe(0);
      expect(result.remaining.percentageText).toBe('0%');
      expect(result.remaining.category.label).toBe('Protect Your Current Balance');
    }
  });

  it('reports over-capacity workload separately instead of negative headroom', () => {
    const result = summary(1200, 1320);
    expect(result.remaining.state).toBe('over_capacity');
    if (result.remaining.state === 'over_capacity') {
      expect(result.remaining.overageMinutes).toBe(120);
      expect(result.remaining.overageText).toBe('2 hr');
      expect(result.remaining.title).toBe('Above Sustainable Capacity');
    }
  });

  it('handles zero sustainable capacity without dividing and warns when workload is positive', () => {
    const zeroWithNoWorkload = summary(0, 0);
    expect(zeroWithNoWorkload.remaining.state).toBe('no_sustainable_capacity');
    if (zeroWithNoWorkload.remaining.state === 'no_sustainable_capacity') {
      expect(zeroWithNoWorkload.remaining.warningText).toBeNull();
    }

    const zeroWithWorkload = summary(0, 150);
    expect(zeroWithWorkload.remaining.state).toBe('no_sustainable_capacity');
    if (zeroWithWorkload.remaining.state === 'no_sustainable_capacity') {
      expect(zeroWithWorkload.remaining.overageMinutes).toBe(150);
      expect(zeroWithWorkload.remaining.warningText).toContain('2 hr 30 min');
    }
  });

  it('rejects missing or invalid saved metric values rather than treating them as zero', () => {
    for (const input of [
      { calculatedAvailableMinutes: undefined, sustainableWeeklyMinutes: 1200, approvedPoiWorkloadMinutes: 100 },
      { calculatedAvailableMinutes: 4000, sustainableWeeklyMinutes: null, approvedPoiWorkloadMinutes: 100 },
      { calculatedAvailableMinutes: 4000, sustainableWeeklyMinutes: 1200, approvedPoiWorkloadMinutes: undefined },
      { calculatedAvailableMinutes: 4000, sustainableWeeklyMinutes: -1, approvedPoiWorkloadMinutes: 100 },
      { calculatedAvailableMinutes: 4000, sustainableWeeklyMinutes: 1200, approvedPoiWorkloadMinutes: 1.5 },
    ]) {
      expect(buildPhase5WelcomeSummary(input as never).ok).toBe(false);
    }
  });

  it('formats readable hours and minutes', () => {
    const result = summary(10080, 2520);
    expect(result.weeklyAvailableText).toBe('80 hr');
    expect(result.sustainableWeeklyText).toBe('168 hr');
    expect(result.approvedPoiWorkloadText).toBe('42 hr');
    if (result.remaining.state === 'within') {
      expect(result.remaining.remainingText).toBe('126 hr');
    }

    const partial = summary(630, 150);
    expect(partial.sustainableWeeklyText).toBe('10 hr 30 min');
    expect(partial.approvedPoiWorkloadText).toBe('2 hr 30 min');
    if (partial.remaining.state === 'within') {
      expect(partial.remaining.remainingText).toBe('8 hr');
    }
  });
});

describe('Phase 5 approval snapshot parsing', () => {
  const approvalIds = ['poi-approved', 'poi-second'];

  function snapshot(overrides: Record<string, unknown> = {}) {
    return {
      kind: 'phase4_capacity_evaluation_approval',
      version: 1,
      capacity: {
        time_availability_minutes: 3600,
        sustainable_commitment_cap_minutes: 2520,
      },
      approved_poi_ids: approvalIds,
      deferred_poi_ids: ['poi-deferred'],
      approved_workload_minutes: 600,
      ...overrides,
    };
  }

  it('reads the authoritative approved workload and excludes deferred entries', () => {
    expect(parseAuthoritativeApprovedWorkload(snapshot(), approvalIds)).toEqual({
      approvedWorkloadMinutes: 600,
      timeAvailabilityMinutes: 3600,
      sustainableCommitmentCapMinutes: 2520,
    });
  });

  it('rejects missing, malformed or mismatched approval data', () => {
    expect(parseAuthoritativeApprovedWorkload(snapshot({ approved_workload_minutes: undefined }), approvalIds)).toBeNull();
    expect(parseAuthoritativeApprovedWorkload(snapshot({ approved_workload_minutes: -1 }), approvalIds)).toBeNull();
    expect(parseAuthoritativeApprovedWorkload(snapshot({ approved_workload_minutes: '600' }), approvalIds)).toBeNull();
    expect(parseAuthoritativeApprovedWorkload(snapshot({ approved_poi_ids: ['poi-approved'] }), approvalIds)).toBeNull();
    expect(parseAuthoritativeApprovedWorkload(snapshot({ kind: 'other' }), approvalIds)).toBeNull();
    expect(parseAuthoritativeApprovedWorkload(snapshot({ capacity: null }), approvalIds)).toBeNull();
  });
});

describe('Phase 5 routing helpers', () => {
  it('routes fresh approved users to Welcome before stage 4 and Dashboard after stage 4', () => {
    expect(resolveApprovedUserRoute(0)).toBe(PHASE5_WELCOME_ROUTE);
    expect(resolveApprovedUserRoute(3)).toBe(PHASE5_WELCOME_ROUTE);
    expect(resolveApprovedUserRoute(4)).toBe(PHASE5_DASHBOARD_ROUTE);
    expect(resolveApprovedUserRoute(5)).toBe(PHASE5_DASHBOARD_ROUTE);
  });

  it('preserves incomplete and stale onboarding routing', () => {
    expect(resolveOnboardingRootRoute({
      assessmentStatus: 'completed',
      completedStage: 3,
      hasCurrentApproval: true,
      hasPoiSelections: true,
    })).toBe(PHASE5_WELCOME_ROUTE);
    expect(resolveOnboardingRootRoute({
      assessmentStatus: 'completed',
      completedStage: 4,
      hasCurrentApproval: true,
      hasPoiSelections: true,
    })).toBe(PHASE5_DASHBOARD_ROUTE);
    expect(resolveOnboardingRootRoute({
      assessmentStatus: 'completed',
      completedStage: 4,
      hasCurrentApproval: false,
      hasPoiSelections: true,
    })).toBe('/(onboarding)/capacity-evaluation');
    expect(resolveOnboardingRootRoute({
      assessmentStatus: 'draft',
      completedStage: 4,
      hasCurrentApproval: false,
      hasPoiSelections: true,
    })).toBe('/(onboarding)/capacity-assessment');
    expect(resolveOnboardingRootRoute({
      assessmentStatus: null,
      completedStage: 2,
      hasCurrentApproval: false,
      hasPoiSelections: false,
    })).toBe('/(onboarding)/capacity-assessment');
    expect(resolveOnboardingRootRoute({
      assessmentStatus: null,
      completedStage: 1,
      hasCurrentApproval: false,
      hasPoiSelections: true,
    })).toBe('/(onboarding)/capacity-assessment');
    expect(resolveOnboardingRootRoute({
      assessmentStatus: null,
      completedStage: 1,
      hasCurrentApproval: false,
      hasPoiSelections: false,
    })).toBe('/(onboarding)/poi-selection');
    expect(resolveOnboardingRootRoute({
      assessmentStatus: null,
      completedStage: 0,
      hasCurrentApproval: false,
      hasPoiSelections: false,
    })).toBe('/(onboarding)/personal-foundation');
  });

  it('only transitions from Phase 4 to Welcome outside preview mode', () => {
    expect(resolvePhase4PostApprovalRoute(false)).toBe(PHASE5_WELCOME_ROUTE);
    expect(resolvePhase4PostApprovalRoute(true)).toBeNull();
  });

  it('navigates after successful Phase 4 approval only', async () => {
    const navigate = vi.fn();
    const result = await runPhase4ApprovalTransition({
      previewMode: false,
      approval: async () => ({ approved: true }),
      navigate,
    });

    expect(result).toEqual({ approved: true });
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith(PHASE5_WELCOME_ROUTE);
  });

  it('does not navigate when Phase 4 approval fails', async () => {
    const navigate = vi.fn();
    await expect(
      runPhase4ApprovalTransition({
        previewMode: false,
        approval: async () => {
          throw new Error('approval failed');
        },
        navigate,
      }),
    ).rejects.toThrow('approval failed');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('does not navigate when Phase 4 preview mode is active', async () => {
    const navigate = vi.fn();
    await runPhase4ApprovalTransition({
      previewMode: true,
      approval: async () => ({ approved: true }),
      navigate,
    });
    expect(navigate).not.toHaveBeenCalled();
  });

  it('navigates to the Dashboard only after Phase 5 completion succeeds', async () => {
    const events: string[] = [];
    const navigate = vi.fn(() => events.push('navigate'));

    await runPhase5CompletionTransition({
      completion: async () => {
        events.push('persist');
      },
      navigate,
    });

    expect(events).toEqual(['persist', 'navigate']);
    expect(navigate).toHaveBeenCalledWith(PHASE5_DASHBOARD_ROUTE);
  });

  it('does not navigate to the Dashboard when Phase 5 completion fails', async () => {
    const navigate = vi.fn();

    await expect(
      runPhase5CompletionTransition({
        completion: async () => {
          throw new Error('not saved');
        },
        navigate,
      }),
    ).rejects.toThrow('not saved');
    expect(navigate).not.toHaveBeenCalled();
  });
});
