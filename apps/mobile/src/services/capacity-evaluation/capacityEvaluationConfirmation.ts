import type { CapacityAssessment } from '@/services/capacity/capacity.types';
import type { UserPoiSelectionWithCatalogue } from '@/services/poi/poi.types';
import {
  buildCapacityEvaluationApprovalPayload,
  prepareCapacityEvaluation,
  saveCapacityEvaluationWorkspaceState,
  submitCapacityEvaluationApproval,
} from './capacityEvaluationOrchestration.service';
import type {
  CapacityEvaluationApprovalSnapshot,
  CapacityEvaluationResult,
  CapacityEvaluationWorkspace,
  UserPoiWorkloadEstimate,
  UserPoiWorkloadEstimateUpsertInput,
} from './capacityEvaluation.types';
import { buildEditedUserPoiWorkloadEstimates } from './userPoiWorkloadEstimateEditing';
import type { WorkloadScheduleDrafts } from './workloadScheduleEditing';
import { upsertUserPoiWorkloadEstimates } from './userPoiWorkloadEstimates.service';

export class CapacityEvaluationConfirmationError extends Error {
  readonly cause?: unknown;

  constructor(message: string, cause?: unknown) {
    super(message);
    this.name = 'CapacityEvaluationConfirmationError';
    this.cause = cause;
  }
}

export function getCapacityEvaluationErrorMessage(error: unknown, fallback: string): string {
  return error instanceof CapacityEvaluationConfirmationError ? error.message : fallback;
}

export type ConfirmCapacityEvaluationWorkloadParams = {
  userId: string;
  assessment: Pick<CapacityAssessment, 'updated_at' | 'availability' | 'sustainable_workload'>;
  provisionalSelections: readonly UserPoiSelectionWithCatalogue[];
  existingEstimates: readonly UserPoiWorkloadEstimateUpsertInput[];
  hourDrafts: Readonly<Record<string, string>>;
  scheduleDrafts?: WorkloadScheduleDrafts;
  persistScheduleForPoi?: (poiId: string, schedule: WorkloadScheduleDrafts[string]) => Promise<void>;
  persistInputsForPoi?: (poiId: string) => Promise<void>;
  sustainabilityAcknowledged: boolean;
  confirmedAt?: string;
};

export type ConfirmCapacityEvaluationWorkloadResult = {
  estimates: UserPoiWorkloadEstimateUpsertInput[];
  evaluationResult: CapacityEvaluationResult;
  workspace: CapacityEvaluationWorkspace;
  snapshot: CapacityEvaluationApprovalSnapshot;
  effectiveCapacityMinutes: number | null;
  blockingReasons: string[];
};

function toUpsertInput(row: UserPoiWorkloadEstimate): UserPoiWorkloadEstimateUpsertInput {
  return {
    poi_id: row.poi_id,
    original_weekly_minutes: row.original_weekly_minutes,
    adjusted_weekly_minutes: row.adjusted_weekly_minutes,
    is_user_adjusted: row.is_user_adjusted,
    suggestion: row.suggestion,
    existingCommitment: row.commitment,
  };
}

function prepareErrorMessage(status: 'blocked' | 'ready', reasons: readonly string[]): string {
  if (reasons.some((reason) => /budget|over.*capacity|exceed/i.test(reason))) {
    return 'Your selected weekly commitments do not fit the time available for your selected goals. Lower one or more hours and try again.';
  }
  return status === 'blocked'
    ? 'Check your weekly hours for every selected area. Each selected area needs a valid weekly estimate before you can confirm.'
    : 'We could not prepare your weekly workload. Check your hours and try again.';
}

function payloadErrorMessage(error: unknown): CapacityEvaluationConfirmationError {
  const message = error instanceof Error ? error.message : '';
  if (/acknowledgement/i.test(message)) {
    return new CapacityEvaluationConfirmationError(
      'Please acknowledge that you want to continue above your sustainable workload estimate.',
      error,
    );
  }
  return new CapacityEvaluationConfirmationError(
    'We could not validate this weekly workload. Check your hours and try again.',
    error,
  );
}

export async function confirmCapacityEvaluationWorkload(
  params: ConfirmCapacityEvaluationWorkloadParams,
): Promise<ConfirmCapacityEvaluationWorkloadResult> {
  if (params.provisionalSelections.length === 0) {
    throw new CapacityEvaluationConfirmationError(
      'Select at least one growth area before confirming your weekly workload.',
    );
  }

  const confirmedAt = params.confirmedAt ?? new Date().toISOString();
  const edited = buildEditedUserPoiWorkloadEstimates({
    provisionalSelections: params.provisionalSelections,
    estimates: params.existingEstimates,
    hourDrafts: { ...params.hourDrafts },
    scheduleDrafts: params.scheduleDrafts,
    confirmedAt,
  });
  if (edited.error) {
    throw new CapacityEvaluationConfirmationError(edited.error);
  }

  const previewPrepared = prepareCapacityEvaluation({
    assessment: params.assessment,
    provisionalSelections: params.provisionalSelections,
    estimates: edited.estimates,
  });
  if (
    previewPrepared.status !== 'ready' ||
    previewPrepared.evaluationResult.status !== 'ready' ||
    previewPrepared.evaluationResult.recommendedPoiIds.length === 0
  ) {
    throw new CapacityEvaluationConfirmationError(
      prepareErrorMessage(previewPrepared.status, previewPrepared.blockingReasons),
    );
  }

  // Validate the complete approval payload before any persistence so an
  // acknowledgement or validation problem cannot leave partial writes.
  try {
    buildCapacityEvaluationApprovalPayload({
      assessment: params.assessment,
      workspace: {
        user_id: params.userId,
        ...previewPrepared.workspaceInput,
        created_at: confirmedAt,
        updated_at: confirmedAt,
      },
      provisionalSelections: params.provisionalSelections,
      estimates: edited.estimates,
      approvedPoiIds: previewPrepared.evaluationResult.recommendedPoiIds,
      evaluationResult: previewPrepared.evaluationResult,
      sustainabilityAcknowledged: params.sustainabilityAcknowledged,
    });
  } catch (error) {
    throw payloadErrorMessage(error);
  }

  if (params.persistScheduleForPoi || params.persistInputsForPoi) {
    for (const selection of params.provisionalSelections) {
      const scheduleDraft = params.scheduleDrafts?.[selection.poi_id];
      if (params.persistScheduleForPoi && scheduleDraft?.touched) {
        try {
          await params.persistScheduleForPoi(selection.poi_id, scheduleDraft);
        } catch (error) {
          throw new CapacityEvaluationConfirmationError(
            "We couldn't save your weekly schedule details. Check your connection and try again.",
            error,
          );
        }
      }
      if (params.persistInputsForPoi) {
        try {
          await params.persistInputsForPoi(selection.poi_id);
        } catch (error) {
          throw new CapacityEvaluationConfirmationError(
            "We couldn't save your workload details. Check your connection and try again.",
            error,
          );
        }
      }
    }
  }

  const existingByPoiId = new Map(
    params.existingEstimates.map((estimate) => [estimate.poi_id, estimate]),
  );
  const toPersist = edited.estimates.filter((estimate) => {
    const existing = existingByPoiId.get(estimate.poi_id);
    if (!existing) return true;
    if (estimate.commitment != null) return true;
    return (
      estimate.original_weekly_minutes !== existing.original_weekly_minutes ||
      estimate.adjusted_weekly_minutes !== existing.adjusted_weekly_minutes ||
      estimate.is_user_adjusted !== existing.is_user_adjusted
    );
  });

  let mergedEstimates = edited.estimates;
  if (toPersist.length > 0) {
    let persisted: UserPoiWorkloadEstimate[];
    try {
      persisted = await upsertUserPoiWorkloadEstimates(params.userId, toPersist);
    } catch (error) {
      throw new CapacityEvaluationConfirmationError(
        "We couldn't save your weekly estimates. Check your connection and try again.",
        error,
      );
    }
    if (persisted.length !== toPersist.length) {
      throw new CapacityEvaluationConfirmationError(
        "We couldn't save your weekly estimates. Check your connection and try again.",
      );
    }
    const persistedByPoiId = new Map(persisted.map((row) => [row.poi_id, row]));
    mergedEstimates = edited.estimates.map((estimate) => {
      const row = persistedByPoiId.get(estimate.poi_id);
      return row ? toUpsertInput(row) : estimate;
    });
  }

  const prepared = prepareCapacityEvaluation({
    assessment: params.assessment,
    provisionalSelections: params.provisionalSelections,
    estimates: mergedEstimates,
  });
  if (
    prepared.status !== 'ready' ||
    prepared.evaluationResult.status !== 'ready' ||
    prepared.evaluationResult.recommendedPoiIds.length === 0
  ) {
    throw new CapacityEvaluationConfirmationError(
      "Your estimates were saved, but we couldn't prepare a feasible plan. Adjust your hours and try again.",
    );
  }

  let workspace: CapacityEvaluationWorkspace;
  try {
    const saved = await saveCapacityEvaluationWorkspaceState({
      userId: params.userId,
      workspaceInput: prepared.workspaceInput,
      missingEstimatesToPersist: [],
    });
    workspace = saved.workspace;
  } catch (error) {
    throw new CapacityEvaluationConfirmationError(
      "Your estimates were saved, but we couldn't update your evaluation. Please try again to finish confirmation.",
      error,
    );
  }

  let payload;
  try {
    payload = buildCapacityEvaluationApprovalPayload({
      assessment: params.assessment,
      workspace,
      provisionalSelections: params.provisionalSelections,
      estimates: mergedEstimates,
      approvedPoiIds: prepared.evaluationResult.recommendedPoiIds,
      evaluationResult: prepared.evaluationResult,
      sustainabilityAcknowledged: params.sustainabilityAcknowledged,
    });
  } catch (error) {
    throw payloadErrorMessage(error);
  }

  let snapshot: CapacityEvaluationApprovalSnapshot;
  try {
    snapshot = await submitCapacityEvaluationApproval({ payload });
  } catch (error) {
    throw new CapacityEvaluationConfirmationError(
      'Your latest workload was saved, but approval did not complete. Please try again to approve it.',
      error,
    );
  }

  return {
    estimates: mergedEstimates,
    evaluationResult: prepared.evaluationResult,
    workspace,
    snapshot,
    effectiveCapacityMinutes: prepared.effectiveCapacityMinutes,
    blockingReasons: prepared.blockingReasons,
  };
}
