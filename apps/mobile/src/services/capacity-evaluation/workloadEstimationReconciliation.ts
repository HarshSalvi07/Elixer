import type {
  WorkloadCommitment,
  WorkloadLegacyConfirmation,
  WorkloadRecalculationOutcome,
  WorkloadReconciliationResult,
  WorkloadSuggestion,
} from './workloadEstimationPersistence.types';

export function reconcileWorkloadEstimation(params: {
  currentSuggestion: WorkloadSuggestion | null;
  existingCommitment: WorkloadCommitment | null;
  recalculation?: WorkloadRecalculationOutcome;
  legacyConfirmation?: WorkloadLegacyConfirmation | null;
}): WorkloadReconciliationResult {
  let suggestion = params.currentSuggestion;

  if (params.recalculation?.state === 'completed') {
    suggestion =
      params.recalculation.result.state === 'suggestion_available'
        ? params.recalculation.result
        : null;
  }

  let commitment = params.existingCommitment;

  if (
    commitment?.state === 'confirmation_required' &&
    params.legacyConfirmation?.confirmed === true
  ) {
    commitment = {
      ...commitment,
      state: 'confirmed',
      confirmedAt: params.legacyConfirmation.confirmedAt,
    };
  }

  return { suggestion, commitment };
}
