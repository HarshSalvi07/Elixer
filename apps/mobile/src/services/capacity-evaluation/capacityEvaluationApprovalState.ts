export type CapacityApprovalSustainabilityInput = {
  approvedWorkloadMinutes: number;
  availableBudgetMinutes: number | null;
  sustainableReferenceMinutes: number | null;
  acknowledged: boolean;
};

export type CapacityApprovalSustainabilityState = {
  withinBudget: boolean;
  aboveSustainability: boolean;
  acknowledgementRequired: boolean;
  acknowledgementSatisfied: boolean;
  budgetStatus: 'unavailable' | 'within' | 'over';
  sustainabilityStatus: 'unavailable' | 'within' | 'above';
};

export function getCapacityApprovalSustainabilityState(
  input: CapacityApprovalSustainabilityInput,
): CapacityApprovalSustainabilityState {
  const withinBudget =
    input.availableBudgetMinutes !== null &&
    input.approvedWorkloadMinutes <= input.availableBudgetMinutes;
  const aboveSustainability =
    input.sustainableReferenceMinutes !== null &&
    input.approvedWorkloadMinutes > input.sustainableReferenceMinutes;
  const acknowledgementRequired = withinBudget && aboveSustainability;

  return {
    withinBudget,
    aboveSustainability,
    acknowledgementRequired,
    acknowledgementSatisfied: !acknowledgementRequired || input.acknowledged,
    budgetStatus:
      input.availableBudgetMinutes === null ? 'unavailable' : withinBudget ? 'within' : 'over',
    sustainabilityStatus:
      input.sustainableReferenceMinutes === null
        ? 'unavailable'
        : aboveSustainability
          ? 'above'
          : 'within',
  };
}

export type CapacityApprovalContextKeyInput = {
  approvedPoiIds: readonly string[];
  approvedWorkloadMinutes: number;
  availableBudgetMinutes: number | null;
  sustainableReferenceMinutes: number | null;
  spareReserveMinutes: number | null;
  workspaceStatus: string | null;
  workspaceUpdatedAt: string | null;
  evaluationStatus: string | null;
  recommendedPoiIds: readonly string[];
};

export function buildCapacityApprovalContextKey(input: CapacityApprovalContextKeyInput): string {
  return JSON.stringify([
    input.approvedPoiIds,
    input.approvedWorkloadMinutes,
    input.availableBudgetMinutes,
    input.sustainableReferenceMinutes,
    input.spareReserveMinutes,
    input.workspaceStatus,
    input.workspaceUpdatedAt,
    input.evaluationStatus,
    input.recommendedPoiIds,
  ]);
}
