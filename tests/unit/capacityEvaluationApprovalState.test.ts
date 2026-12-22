import { describe, expect, it } from 'vitest';
import {
  buildCapacityApprovalContextKey,
  getCapacityApprovalSustainabilityState,
} from '@/services/capacity-evaluation/capacityEvaluationApprovalState';

describe('capacity approval UI state', () => {
  it('shows a budget violation instead of a sustainability acknowledgement when above B', () => {
    const state = getCapacityApprovalSustainabilityState({
      approvedWorkloadMinutes: 400,
      availableBudgetMinutes: 300,
      sustainableReferenceMinutes: 120,
      acknowledged: true,
    });

    expect(state.withinBudget).toBe(false);
    expect(state.budgetStatus).toBe('over');
    expect(state.aboveSustainability).toBe(true);
    expect(state.acknowledgementRequired).toBe(false);
    expect(state.acknowledgementSatisfied).toBe(true);
  });

  it('requires acknowledgement for a selection within B but above U', () => {
    const base = {
      approvedWorkloadMinutes: 200,
      availableBudgetMinutes: 300,
      sustainableReferenceMinutes: 120,
    };

    const unacknowledged = getCapacityApprovalSustainabilityState({
      ...base,
      acknowledged: false,
    });
    expect(unacknowledged.withinBudget).toBe(true);
    expect(unacknowledged.budgetStatus).toBe('within');
    expect(unacknowledged.aboveSustainability).toBe(true);
    expect(unacknowledged.sustainabilityStatus).toBe('above');
    expect(unacknowledged.acknowledgementRequired).toBe(true);
    expect(unacknowledged.acknowledgementSatisfied).toBe(false);

    const acknowledged = getCapacityApprovalSustainabilityState({
      ...base,
      acknowledged: true,
    });
    expect(acknowledged.acknowledgementRequired).toBe(true);
    expect(acknowledged.acknowledgementSatisfied).toBe(true);
  });

  it('does not require acknowledgement within U', () => {
    const state = getCapacityApprovalSustainabilityState({
      approvedWorkloadMinutes: 120,
      availableBudgetMinutes: 300,
      sustainableReferenceMinutes: 120,
      acknowledged: false,
    });
    expect(state.withinBudget).toBe(true);
    expect(state.aboveSustainability).toBe(false);
    expect(state.acknowledgementRequired).toBe(false);
    expect(state.acknowledgementSatisfied).toBe(true);
  });

  it('invalidates acknowledgement when selection, workload, reserve or evaluation state changes', () => {
    const base = {
      approvedPoiIds: ['poi-a'],
      approvedWorkloadMinutes: 300,
      availableBudgetMinutes: 300,
      sustainableReferenceMinutes: 120,
      spareReserveMinutes: 60,
      workspaceStatus: 'ready',
      workspaceUpdatedAt: '2026-12-14T13:00:00.000Z',
      evaluationStatus: 'ready',
      recommendedPoiIds: ['poi-a'],
    };
    const originalKey = buildCapacityApprovalContextKey(base);
    const acknowledgedKey = originalKey;

    const changed = [
      { ...base, approvedPoiIds: ['poi-b'] },
      { ...base, approvedWorkloadMinutes: 240 },
      { ...base, spareReserveMinutes: 90 },
      { ...base, workspaceUpdatedAt: '2026-12-14T14:00:00.000Z' },
      { ...base, evaluationStatus: 'blocked' },
      { ...base, recommendedPoiIds: ['poi-a', 'poi-b'] },
    ];

    for (const next of changed) {
      const nextKey = buildCapacityApprovalContextKey(next);
      expect(nextKey).not.toBe(originalKey);
      expect(acknowledgedKey === nextKey).toBe(false);
    }
    expect(buildCapacityApprovalContextKey({ ...base })).toBe(originalKey);
  });
});
