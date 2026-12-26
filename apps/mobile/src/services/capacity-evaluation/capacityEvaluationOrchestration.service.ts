import { getCapacityAssessment } from '@/services/capacity/capacity.service';
import type { CapacityAssessment } from '@/services/capacity/capacity.types';
import { calculateProtectedReserveBudget } from '@/services/capacity/capacity.sustainability';
import { getUserPOISelections } from '@/services/poi/poi.service';
import type { UserPoiSelectionWithCatalogue } from '@/services/poi/poi.types';
import { evaluateCapacityCombinations } from '@/services/capacity-evaluation/capacityEvaluation.engine';
import {
  approveCapacityEvaluation,
  getActiveCapacityEvaluationApproval,
} from '@/services/capacity-evaluation/capacityEvaluationApproval.service';
import type {
  ApproveCapacityEvaluationPayload,
  CapacityEvaluationApprovalSnapshot,
  CapacityEvaluationResult,
  CapacityEvaluationStaleness,
  CapacityEvaluationWorkspace,
  CapacityEvaluationWorkspaceUpsertInput,
  CapacityNormalizationResult,
  EvaluationCandidate,
  PoiSelectionFingerprint,
  PoiWorkloadDefault,
  PoiWorkloadDefaultsValidation,
  UserPoiWorkloadEstimate,
  UserPoiWorkloadEstimateUpsertInput,
} from '@/services/capacity-evaluation/capacityEvaluation.types';
import { normalizeCapacityFromAssessment } from '@/services/capacity-evaluation/capacityNormalization';
import {
  buildPoiSelectionFingerprint,
  DEFAULT_PROVISIONAL_POI_SELECTION_STATUSES,
} from '@/services/capacity-evaluation/poiSelectionFingerprint';
import {
  getActivePoiWorkloadDefaults,
  validatePoiWorkloadDefaults,
} from '@/services/capacity-evaluation/poiWorkloadDefaults.service';
import {
  buildInitialUserPoiWorkloadEstimates,
  getUserPoiWorkloadEstimates,
  upsertUserPoiWorkloadEstimates,
} from '@/services/capacity-evaluation/userPoiWorkloadEstimates.service';
import {
  getCapacityEvaluationStaleness,
  getCapacityEvaluationWorkspace,
  upsertCapacityEvaluationWorkspace,
} from '@/services/capacity-evaluation/capacityEvaluationWorkspace.service';

const PROVISIONAL_POI_STATUSES = new Set<UserPoiSelectionWithCatalogue['status']>(
  DEFAULT_PROVISIONAL_POI_SELECTION_STATUSES,
);

export type CapacityEvaluationLoadResult = {
  assessment: CapacityAssessment | null;
  provisionalSelections: UserPoiSelectionWithCatalogue[];
  defaults: PoiWorkloadDefault[];
  defaultsValidation: PoiWorkloadDefaultsValidation;
  existingEstimates: UserPoiWorkloadEstimate[];
  initializedEstimates: UserPoiWorkloadEstimateUpsertInput[];
  missingEstimateInputs: UserPoiWorkloadEstimateUpsertInput[];
  fingerprint: PoiSelectionFingerprint;
  normalization: CapacityNormalizationResult | null;
  workspace: CapacityEvaluationWorkspace | null;
  staleness: CapacityEvaluationStaleness;
  spareReserveMinutes: number;
  blockingReasons: string[];
};

export type PrepareCapacityEvaluationParams = {
  assessment: Pick<CapacityAssessment, 'updated_at' | 'availability' | 'sustainable_workload'>;
  provisionalSelections: readonly UserPoiSelectionWithCatalogue[];
  estimates: readonly (UserPoiWorkloadEstimate | UserPoiWorkloadEstimateUpsertInput)[];
  defaultsValidation?: PoiWorkloadDefaultsValidation;
};

export type PrepareCapacityEvaluationResult = {
  status: 'blocked' | 'ready';
  normalization: CapacityNormalizationResult;
  fingerprint: PoiSelectionFingerprint;
  candidates: EvaluationCandidate[];
  evaluationResult: CapacityEvaluationResult;
  workspaceInput: CapacityEvaluationWorkspaceUpsertInput;
  spareReserveMinutes: number;
  effectiveCapacityMinutes: number | null;
  blockingReasons: string[];
};

export type SaveCapacityEvaluationWorkspaceStateParams = {
  userId: string;
  workspaceInput: CapacityEvaluationWorkspaceUpsertInput;
  missingEstimatesToPersist?: readonly UserPoiWorkloadEstimateUpsertInput[];
};

export type SaveCapacityEvaluationWorkspaceStateResult = {
  workspace: CapacityEvaluationWorkspace;
  persistedEstimates: UserPoiWorkloadEstimate[];
};

export type BuildCapacityEvaluationApprovalPayloadParams = {
  assessment: Pick<CapacityAssessment, 'updated_at' | 'availability' | 'sustainable_workload'>;
  workspace: CapacityEvaluationWorkspace;
  provisionalSelections: readonly UserPoiSelectionWithCatalogue[];
  estimates: readonly (UserPoiWorkloadEstimate | UserPoiWorkloadEstimateUpsertInput)[];
  approvedPoiIds: readonly string[];
  evaluationResult: CapacityEvaluationResult;
  sustainabilityAcknowledged?: boolean;
};

function isFiniteNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function normalizePoiIds(poiIds: readonly string[]): string[] {
  const seen = new Set<string>();
  const normalized: string[] = [];
  for (const poiId of poiIds) {
    const trimmed = poiId.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    normalized.push(trimmed);
  }
  return normalized;
}

function normalizeApprovedPoiIdsForPayload(
  poiIds: readonly string[],
): { poiIds: string[]; error: string | null } {
  const seen = new Set<string>();
  const normalized: string[] = [];

  for (const rawPoiId of poiIds) {
    if (typeof rawPoiId !== 'string') {
      return { poiIds: [], error: 'Approved POI IDs must be strings.' };
    }

    const trimmed = rawPoiId.trim();
    if (!trimmed) {
      return { poiIds: [], error: 'Approved POI IDs must not be blank.' };
    }

    if (seen.has(trimmed)) {
      return { poiIds: [], error: 'Approved POI list contains duplicates.' };
    }

    seen.add(trimmed);
    normalized.push(trimmed);
  }

  return { poiIds: normalized, error: null };
}

function sameStringArray(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (let index = 0; index < a.length; index += 1) {
    if (a[index] !== b[index]) return false;
  }
  return true;
}

function normalizeEvaluationCandidateSnapshot(value: unknown): {
  poi_id: string;
  name: string;
  priority: string;
  original_weekly_minutes: number;
  adjusted_weekly_minutes: number;
} | null {
  if (!isRecord(value)) return null;
  if (
    typeof value.poi_id !== 'string' ||
    typeof value.name !== 'string' ||
    typeof value.priority !== 'string' ||
    !isFiniteNonNegativeInteger(value.original_weekly_minutes) ||
    !isFiniteNonNegativeInteger(value.adjusted_weekly_minutes)
  ) {
    return null;
  }

  return {
    poi_id: value.poi_id.trim(),
    name: value.name.trim(),
    priority: value.priority,
    original_weekly_minutes: value.original_weekly_minutes,
    adjusted_weekly_minutes: value.adjusted_weekly_minutes,
  };
}

function readStringArrayField(
  record: Record<string, unknown>,
  keys: readonly string[],
): string[] | null {
  for (const key of keys) {
    const value = record[key];
    if (isStringArray(value)) return value;
  }
  return null;
}

function assertEvaluationMatchesWorkspace(
  workspace: CapacityEvaluationWorkspace,
  evaluationResult: CapacityEvaluationResult,
): void {
  const workspaceResult = workspace.evaluation_result;
  if (!isRecord(workspaceResult)) {
    throw new Error('Workspace evaluation result is invalid.');
  }

  const status = workspaceResult.status;
  if (status !== evaluationResult.status) {
    throw new Error('Evaluation status does not match the persisted workspace evaluation.');
  }

  const workspaceRecommended = readStringArrayField(workspaceResult, ['recommendedPoiIds', 'recommended_poi_ids']);
  const workspaceDeferred = readStringArrayField(workspaceResult, ['deferredPoiIds', 'deferred_poi_ids']);
  if (!workspaceRecommended || !workspaceDeferred) {
    throw new Error('Workspace evaluation POI lists are invalid.');
  }

  if (!sameStringArray(normalizePoiIds(workspaceRecommended), normalizePoiIds(evaluationResult.recommendedPoiIds))) {
    throw new Error('Evaluation recommended POIs do not match the persisted workspace evaluation.');
  }

  if (!sameStringArray(normalizePoiIds(workspaceDeferred), normalizePoiIds(evaluationResult.deferredPoiIds))) {
    throw new Error('Evaluation deferred POIs do not match the persisted workspace evaluation.');
  }

  if (!sameStringArray(normalizePoiIds(workspace.recommended_poi_ids), normalizePoiIds(evaluationResult.recommendedPoiIds))) {
    throw new Error('Workspace recommended POIs do not match the evaluation result.');
  }

  if (!sameStringArray(normalizePoiIds(workspace.deferred_poi_ids), normalizePoiIds(evaluationResult.deferredPoiIds))) {
    throw new Error('Workspace deferred POIs do not match the evaluation result.');
  }

  const workspaceTrace = workspaceResult.trace;
  const evaluationTrace = evaluationResult.trace;
  const workspaceTraceRecord = isRecord(workspaceTrace) ? workspaceTrace : null;
  const evaluationTraceRecord = isRecord(evaluationTrace) ? evaluationTrace : null;

  if ((workspaceTraceRecord === null) !== (evaluationTraceRecord === null)) {
    throw new Error('Evaluation trace does not match the persisted workspace evaluation.');
  }

  if (workspaceTraceRecord && evaluationTraceRecord) {
    const workspaceCandidatesRaw = workspaceTraceRecord.candidates;
    const evaluationCandidatesRaw = evaluationTraceRecord.candidates;
    if (!Array.isArray(workspaceCandidatesRaw) || !Array.isArray(evaluationCandidatesRaw)) {
      throw new Error('Evaluation candidate snapshot is invalid.');
    }
    if (workspaceCandidatesRaw.length !== evaluationCandidatesRaw.length) {
      throw new Error('Evaluation candidate snapshot does not match the persisted workspace evaluation.');
    }

    for (let index = 0; index < workspaceCandidatesRaw.length; index += 1) {
      const workspaceCandidate = normalizeEvaluationCandidateSnapshot(workspaceCandidatesRaw[index]);
      const evaluationCandidate = normalizeEvaluationCandidateSnapshot(evaluationCandidatesRaw[index]);
      if (!workspaceCandidate || !evaluationCandidate) {
        throw new Error('Evaluation candidate snapshot is invalid.');
      }

      if (
        workspaceCandidate.poi_id !== evaluationCandidate.poi_id ||
        workspaceCandidate.name !== evaluationCandidate.name ||
        workspaceCandidate.priority !== evaluationCandidate.priority ||
        workspaceCandidate.original_weekly_minutes !== evaluationCandidate.original_weekly_minutes ||
        workspaceCandidate.adjusted_weekly_minutes !== evaluationCandidate.adjusted_weekly_minutes
      ) {
        throw new Error('Evaluation candidate workload snapshot does not match the persisted workspace evaluation.');
      }
    }
  }
}

function isProvisionallySelected(selection: UserPoiSelectionWithCatalogue): boolean {
  return PROVISIONAL_POI_STATUSES.has(selection.status);
}

function toEstimateInput(
  estimate: UserPoiWorkloadEstimate | UserPoiWorkloadEstimateUpsertInput,
): UserPoiWorkloadEstimateUpsertInput {
  if ('user_id' in estimate) {
    return {
      poi_id: estimate.poi_id.trim(),
      original_weekly_minutes: estimate.original_weekly_minutes,
      adjusted_weekly_minutes: estimate.adjusted_weekly_minutes,
      is_user_adjusted: estimate.is_user_adjusted,
      suggestion: estimate.suggestion,
      existingCommitment: estimate.commitment,
    };
  }
  return {
    poi_id: estimate.poi_id.trim(),
    original_weekly_minutes: estimate.original_weekly_minutes,
    adjusted_weekly_minutes: estimate.adjusted_weekly_minutes,
    is_user_adjusted: estimate.is_user_adjusted,
    commitment: estimate.commitment,
    suggestion: estimate.suggestion ?? null,
    existingCommitment: estimate.existingCommitment ?? null,
  };
}

function isConfirmedCommitment(
  estimate: UserPoiWorkloadEstimateUpsertInput | undefined,
): boolean {
  return (
    Boolean(estimate?.commitment) ||
    estimate?.existingCommitment?.state === 'confirmed'
  );
}

function validateEstimateInput(
  poiId: string,
  estimate: UserPoiWorkloadEstimateUpsertInput | undefined,
): string | null {
  if (!estimate) {
    return `Missing workload estimate for POI ${poiId}.`;
  }
  if (!isFiniteNonNegativeInteger(estimate.original_weekly_minutes)) {
    return `Original weekly minutes for POI ${poiId} must be a whole number that is zero or greater.`;
  }
  if (!isFiniteNonNegativeInteger(estimate.adjusted_weekly_minutes)) {
    return `Adjusted weekly minutes for POI ${poiId} must be a whole number that is zero or greater.`;
  }
  if (typeof estimate.is_user_adjusted !== 'boolean') {
    return `Adjustment flag for POI ${poiId} must be true or false.`;
  }
  return null;
}

function getCatalogueName(selection: UserPoiSelectionWithCatalogue): string | null {
  const name = selection.poi_catalogue?.name?.trim();
  if (!name) return null;
  return name;
}

function buildBlockedWorkspaceInput(params: {
  assessmentUpdatedAt: string;
  fingerprint: string;
  normalization: CapacityNormalizationResult;
  evaluationResult: CapacityEvaluationResult;
}): CapacityEvaluationWorkspaceUpsertInput {
  const t = params.normalization.timeAvailabilityMinutes ?? 0;
  const u = params.normalization.sustainableCommitmentCapMinutes ?? 0;
  const c = params.normalization.usableCapacityMinutes ?? t;
  const budget = calculateProtectedReserveBudget(t);

  return {
    status: 'blocked',
    capacity_assessment_updated_at: params.assessmentUpdatedAt,
    poi_selection_fingerprint: params.fingerprint,
    time_availability_minutes: t,
    sustainable_commitment_cap_minutes: u,
    usable_capacity_minutes: c,
    spare_reserve_minutes: budget.reserveMinutes,
    effective_capacity_minutes: budget.workloadBudgetMinutes,
    recommended_poi_ids: [],
    user_selected_poi_ids: [],
    deferred_poi_ids: params.evaluationResult.deferredPoiIds,
    evaluation_result: params.evaluationResult,
    last_evaluated_at: new Date().toISOString(),
  };
}

function buildReadyWorkspaceInput(params: {
  assessmentUpdatedAt: string;
  fingerprint: string;
  normalization: CapacityNormalizationResult;
  evaluationResult: CapacityEvaluationResult;
}): CapacityEvaluationWorkspaceUpsertInput {
  const t = params.normalization.timeAvailabilityMinutes;
  const u = params.normalization.sustainableCommitmentCapMinutes;
  const c = params.normalization.usableCapacityMinutes;

  if (t === null || u === null || c === null) {
    throw new Error('Cannot build a ready workspace input without normalized capacity values.');
  }

  const budget = calculateProtectedReserveBudget(t);
  if (!isFiniteNonNegativeInteger(budget.workloadBudgetMinutes)) {
    throw new Error('Effective capacity must be a whole number that is zero or greater.');
  }

  return {
    status: 'ready',
    capacity_assessment_updated_at: params.assessmentUpdatedAt,
    poi_selection_fingerprint: params.fingerprint,
    time_availability_minutes: t,
    sustainable_commitment_cap_minutes: u,
    usable_capacity_minutes: c,
    spare_reserve_minutes: budget.reserveMinutes,
    effective_capacity_minutes: budget.workloadBudgetMinutes,
    recommended_poi_ids: params.evaluationResult.recommendedPoiIds,
    user_selected_poi_ids: [],
    deferred_poi_ids: params.evaluationResult.deferredPoiIds,
    evaluation_result: params.evaluationResult,
    last_evaluated_at: new Date().toISOString(),
  };
}

export async function loadCapacityEvaluationContext(params: {
  userId: string;
}): Promise<CapacityEvaluationLoadResult> {
  const userId = params.userId.trim();
  if (!userId) {
    throw new Error('User id is required to load capacity evaluation context.');
  }

  const [assessment, selections, workspace] = await Promise.all([
    getCapacityAssessment(userId),
    getUserPOISelections(userId),
    getCapacityEvaluationWorkspace(userId),
  ]);

  const provisionalSelections = selections.filter(isProvisionallySelected);
  const poiIds = normalizePoiIds(provisionalSelections.map((selection) => selection.poi_id));

  const fingerprint = buildPoiSelectionFingerprint(provisionalSelections, {
    includedStatuses: [...DEFAULT_PROVISIONAL_POI_SELECTION_STATUSES],
  });

  const [defaults, existingEstimates] = poiIds.length > 0
    ? await Promise.all([
        getActivePoiWorkloadDefaults(poiIds),
        getUserPoiWorkloadEstimates(userId, poiIds),
      ])
    : [[], []];

  const defaultsValidation = validatePoiWorkloadDefaults(poiIds, defaults);
  const normalization = assessment ? normalizeCapacityFromAssessment(assessment) : null;
  const normalizedAvailabilityMinutes = normalization?.timeAvailabilityMinutes ?? null;
  const spareReserveMinutes = normalizedAvailabilityMinutes === null
    ? 0
    : calculateProtectedReserveBudget(normalizedAvailabilityMinutes).reserveMinutes;

  const existingByPoiId = new Map<string, UserPoiWorkloadEstimate>();
  for (const estimate of existingEstimates) {
    const poiId = estimate.poi_id.trim();
    if (!poiId || existingByPoiId.has(poiId)) continue;
    existingByPoiId.set(poiId, estimate);
  }

  let initializedEstimates: UserPoiWorkloadEstimateUpsertInput[] = [];
  const missingEstimateInputs: UserPoiWorkloadEstimateUpsertInput[] = [];
  const blockingReasons: string[] = [];

  if (!assessment) {
    blockingReasons.push('Phase 3 capacity assessment is missing.');
  }

  if (normalization && !normalization.ok) {
    blockingReasons.push(...normalization.errors.map((error) => error.message));
  }

  for (const poiId of poiIds) {
    const existing = existingByPoiId.get(poiId);
    if (existing) {
      initializedEstimates.push(toEstimateInput(existing));
      continue;
    }

    const defaultRow = defaultsValidation.defaultsByPoiId[poiId];
    if (defaultRow) {
      const [estimate] = buildInitialUserPoiWorkloadEstimates({
        userId,
        selectedPoiIds: [poiId],
        defaultsByPoiId: { [poiId]: defaultRow },
      });
      if (estimate) {
        initializedEstimates.push(estimate);
        missingEstimateInputs.push(estimate);
      }
      continue;
    }

    blockingReasons.push(`Missing workload estimate for POI ${poiId}.`);
  }

  const staleness = getCapacityEvaluationStaleness({
    workspace,
    currentAssessmentUpdatedAt: assessment?.updated_at ?? null,
    currentPoiSelectionFingerprint: fingerprint.fingerprint,
  });

  return {
    assessment,
    provisionalSelections,
    defaults,
    defaultsValidation,
    existingEstimates,
    initializedEstimates,
    missingEstimateInputs,
    fingerprint,
    normalization,
    workspace,
    staleness,
    spareReserveMinutes,
    blockingReasons,
  };
}

export function prepareCapacityEvaluation(
  params: PrepareCapacityEvaluationParams,
): PrepareCapacityEvaluationResult {
  const provisionalSelections = params.provisionalSelections.filter(isProvisionallySelected);
  const fingerprint = buildPoiSelectionFingerprint(provisionalSelections, {
    includedStatuses: [...DEFAULT_PROVISIONAL_POI_SELECTION_STATUSES],
  });

  const normalization = normalizeCapacityFromAssessment(params.assessment);
  const blockingReasons: string[] = [];

  if (!normalization.ok) {
    blockingReasons.push(...normalization.errors.map((error) => error.message));
  }

  const automaticBudget = normalization.timeAvailabilityMinutes === null
    ? null
    : calculateProtectedReserveBudget(normalization.timeAvailabilityMinutes);
  const automaticReserveMinutes = automaticBudget?.reserveMinutes ?? 0;

  const estimatesByPoiId = new Map<string, UserPoiWorkloadEstimateUpsertInput>();
  for (const estimate of params.estimates) {
    const input = toEstimateInput(estimate);
    if (!input.poi_id || estimatesByPoiId.has(input.poi_id)) continue;
    estimatesByPoiId.set(input.poi_id, input);
  }

  const candidates: EvaluationCandidate[] = [];
  for (const selection of provisionalSelections) {
    const poiId = selection.poi_id.trim();
    if (!poiId) {
      blockingReasons.push('A provisional POI selection is missing a POI id.');
      continue;
    }

    const name = getCatalogueName(selection);
    if (!name) {
      blockingReasons.push(`Missing catalogue name for provisional POI ${poiId}.`);
      continue;
    }

    const estimate = estimatesByPoiId.get(poiId);
    const estimateError = validateEstimateInput(poiId, estimate);
    if (estimateError) {
      blockingReasons.push(estimateError);
      continue;
    }

    const validEstimate = estimate as UserPoiWorkloadEstimateUpsertInput;
    if (!isConfirmedCommitment(validEstimate)) {
      blockingReasons.push(
        `POI ${poiId} requires an explicit confirmed workload commitment before evaluation.`,
      );
    }
    candidates.push({
      poi_id: poiId,
      name,
      priority: selection.priority,
      original_weekly_minutes: validEstimate.original_weekly_minutes,
      adjusted_weekly_minutes: validEstimate.adjusted_weekly_minutes,
      is_user_adjusted: validEstimate.is_user_adjusted,
      commitment_confirmed: isConfirmedCommitment(validEstimate),
    });
  }

  const effectiveCapacityMinutes = automaticBudget?.workloadBudgetMinutes ?? null;

  const canEvaluate =
    blockingReasons.length === 0 &&
    normalization.ok &&
    normalization.timeAvailabilityMinutes !== null &&
    normalization.sustainableCommitmentCapMinutes !== null &&
    normalization.usableCapacityMinutes !== null &&
    effectiveCapacityMinutes !== null &&
    isFiniteNonNegativeInteger(effectiveCapacityMinutes);

  const evaluationResult = canEvaluate
    ? evaluateCapacityCombinations({
        candidates,
        timeAvailabilityMinutes: normalization.timeAvailabilityMinutes as number,
        sustainableCommitmentCapMinutes: normalization.sustainableCommitmentCapMinutes as number,
        usableCapacityMinutes: normalization.usableCapacityMinutes as number,
        spareReserveMinutes: automaticReserveMinutes,
        poiSelectionFingerprint: fingerprint.fingerprint,
        capacityAssessmentUpdatedAt: params.assessment.updated_at,
      })
    : {
        status: 'blocked' as const,
        recommendedPoiIds: [],
        deferredPoiIds: normalizePoiIds(provisionalSelections.map((selection) => selection.poi_id)),
        userSelectablePoiIds: [],
        decisions: [],
        trace: null,
        blockingErrors: blockingReasons.length > 0 ? blockingReasons : ['Capacity evaluation input is invalid.'],
      };

  if (evaluationResult.status === 'blocked') {
    blockingReasons.push(...evaluationResult.blockingErrors);
  }

  const dedupedBlockingReasons = Array.from(new Set(blockingReasons));

  const blockedEvaluationResult: CapacityEvaluationResult = {
    ...(evaluationResult.status === 'blocked' ? evaluationResult : { ...evaluationResult, status: 'blocked' as const }),
    status: 'blocked',
    recommendedPoiIds: evaluationResult.status === 'ready' ? [] : evaluationResult.recommendedPoiIds,
    userSelectablePoiIds: evaluationResult.status === 'ready' ? [] : evaluationResult.userSelectablePoiIds,
    deferredPoiIds:
      evaluationResult.status === 'ready'
        ? normalizePoiIds(provisionalSelections.map((selection) => selection.poi_id))
        : evaluationResult.deferredPoiIds,
    blockingErrors:
      dedupedBlockingReasons.length > 0 ? dedupedBlockingReasons : evaluationResult.blockingErrors,
  };

  const workspaceInput = evaluationResult.status === 'ready' && canEvaluate
    ? buildReadyWorkspaceInput({
        assessmentUpdatedAt: params.assessment.updated_at,
        fingerprint: fingerprint.fingerprint,
        normalization,
        evaluationResult,
      })
    : buildBlockedWorkspaceInput({
        assessmentUpdatedAt: params.assessment.updated_at,
        fingerprint: fingerprint.fingerprint,
        normalization,
        evaluationResult: blockedEvaluationResult,
      });

  return {
    status: workspaceInput.status === 'ready' ? 'ready' : 'blocked',
    normalization,
    fingerprint,
    candidates,
    evaluationResult: workspaceInput.status === 'ready' ? evaluationResult : blockedEvaluationResult,
    workspaceInput,
    spareReserveMinutes: automaticReserveMinutes,
    effectiveCapacityMinutes,
    blockingReasons: dedupedBlockingReasons,
  };
}

export async function saveCapacityEvaluationWorkspaceState(
  params: SaveCapacityEvaluationWorkspaceStateParams,
): Promise<SaveCapacityEvaluationWorkspaceStateResult> {
  const userId = params.userId.trim();
  if (!userId) {
    throw new Error('User id is required to save capacity evaluation workspace state.');
  }

  const missingEstimatesToPersist = (params.missingEstimatesToPersist ?? []).map(toEstimateInput);
  const persistedEstimates = missingEstimatesToPersist.length > 0
    ? await upsertUserPoiWorkloadEstimates(userId, missingEstimatesToPersist)
    : [];

  const workspace = await upsertCapacityEvaluationWorkspace(userId, params.workspaceInput);

  return { workspace, persistedEstimates };
}

export function buildCapacityEvaluationApprovalPayload(
  params: BuildCapacityEvaluationApprovalPayloadParams,
): ApproveCapacityEvaluationPayload {
  const provisionalSelections = params.provisionalSelections.filter(isProvisionallySelected);
  const fingerprint = buildPoiSelectionFingerprint(provisionalSelections, {
    includedStatuses: [...DEFAULT_PROVISIONAL_POI_SELECTION_STATUSES],
  });

  if (!params.assessment.updated_at.trim()) {
    throw new Error('Capacity assessment updated_at is required for approval.');
  }

  if (params.workspace.status !== 'ready') {
    throw new Error('Capacity evaluation workspace must be ready before approval.');
  }

  if (params.workspace.capacity_assessment_updated_at !== params.assessment.updated_at) {
    throw new Error('Capacity assessment has changed since the workspace was evaluated.');
  }

  if (params.workspace.poi_selection_fingerprint !== fingerprint.fingerprint) {
    throw new Error('POI selections have changed since the workspace was evaluated.');
  }

  const normalization = normalizeCapacityFromAssessment(params.assessment);
  if (
    !normalization.ok ||
    normalization.timeAvailabilityMinutes === null ||
    normalization.sustainableCommitmentCapMinutes === null ||
    normalization.usableCapacityMinutes === null
  ) {
    throw new Error('Capacity normalization is invalid; approval payload cannot be built.');
  }

  const workspaceMinutesMatch =
    params.workspace.time_availability_minutes === normalization.timeAvailabilityMinutes &&
    params.workspace.sustainable_commitment_cap_minutes === normalization.sustainableCommitmentCapMinutes &&
    params.workspace.usable_capacity_minutes === normalization.usableCapacityMinutes;

  if (!workspaceMinutesMatch) {
    throw new Error('Workspace capacity values do not match the current capacity assessment.');
  }

  const expectedBudget = calculateProtectedReserveBudget(
    normalization.timeAvailabilityMinutes,
  );
  const reserve = expectedBudget.reserveMinutes;
  if (params.workspace.spare_reserve_minutes !== reserve) {
    throw new Error(
      'Workspace spare reserve does not match the automatic protected reserve (R = min(T, 840)).',
    );
  }

  const effectiveCapacityMinutes = expectedBudget.workloadBudgetMinutes;
  if (params.workspace.effective_capacity_minutes !== effectiveCapacityMinutes) {
    throw new Error(
      'Workspace effective capacity does not match the automatic POI workload budget (B = T - R).',
    );
  }

  if (params.evaluationResult.status !== 'ready') {
    throw new Error('Only a ready evaluation result can be approved.');
  }

  const provisionalIds = normalizePoiIds(provisionalSelections.map((selection) => selection.poi_id));
  const provisionalIdSet = new Set(provisionalIds);

  assertEvaluationMatchesWorkspace(params.workspace, params.evaluationResult);

  const recommendedPoiIds = normalizePoiIds(params.workspace.recommended_poi_ids);

  for (const poiId of recommendedPoiIds) {
    if (!provisionalIdSet.has(poiId)) {
      throw new Error('Recommended POIs must belong to the current provisional POI selection.');
    }
  }

  const approvedIdValidation = normalizeApprovedPoiIdsForPayload(params.approvedPoiIds);
  if (approvedIdValidation.error) {
    throw new Error(approvedIdValidation.error);
  }
  const approvedPoiIds = approvedIdValidation.poiIds;
  if (approvedPoiIds.length === 0) {
    throw new Error('Select at least one POI to approve.');
  }

  const approvedSet = new Set<string>();
  for (const poiId of approvedPoiIds) {
    approvedSet.add(poiId);
    if (!provisionalIdSet.has(poiId)) {
      throw new Error('Approved POIs must be a subset of the current provisional POI selection.');
    }
  }

  const estimatesByPoiId = new Map<string, UserPoiWorkloadEstimateUpsertInput>();
  for (const estimate of params.estimates) {
    const input = toEstimateInput(estimate);
    if (!input.poi_id || estimatesByPoiId.has(input.poi_id)) continue;
    estimatesByPoiId.set(input.poi_id, input);
  }

  let approvedWorkloadMinutes = 0;
  for (const poiId of approvedPoiIds) {
    const estimate = estimatesByPoiId.get(poiId);
    const estimateError = validateEstimateInput(poiId, estimate);
    if (estimateError) {
      throw new Error(estimateError);
    }
    const confirmedEstimate = estimate as UserPoiWorkloadEstimateUpsertInput;
    if (!isConfirmedCommitment(confirmedEstimate)) {
      throw new Error(
        `POI ${poiId} requires an explicit confirmed workload commitment before approval.`,
      );
    }
    if (
      confirmedEstimate.commitment &&
      confirmedEstimate.commitment.weeklyMinutes !== confirmedEstimate.adjusted_weekly_minutes
    ) {
      throw new Error(`POI ${poiId} canonical commitment does not match adjusted weekly minutes.`);
    }
    approvedWorkloadMinutes += confirmedEstimate.adjusted_weekly_minutes;
  }

  if (approvedWorkloadMinutes > effectiveCapacityMinutes) {
    throw new Error('Approved POI workload exceeds the available POI workload budget (B = T - R).');
  }

  const sustainabilityAcknowledged = params.sustainabilityAcknowledged === true;
  if (
    approvedWorkloadMinutes > normalization.sustainableCommitmentCapMinutes &&
    !sustainabilityAcknowledged
  ) {
    throw new Error(
      'Approved POI workload exceeds the initial sustainability estimate; explicit acknowledgement is required.',
    );
  }

  const deferredPoiIds = provisionalIds.filter((poiId) => !approvedSet.has(poiId));

  const decisionSnapshot: Record<string, unknown> = {
    kind: 'phase4_capacity_evaluation_approval',
    version: 1,
    decided_at: new Date().toISOString(),
    capacity_assessment_updated_at: params.assessment.updated_at,
    poi_selection_fingerprint: fingerprint.fingerprint,
    capacity: {
      time_availability_minutes: normalization.timeAvailabilityMinutes,
      sustainable_commitment_cap_minutes: normalization.sustainableCommitmentCapMinutes,
      usable_capacity_minutes: normalization.usableCapacityMinutes,
      spare_reserve_minutes: reserve,
      effective_capacity_minutes: effectiveCapacityMinutes,
      limiting_factor: normalization.limitingFactor,
    },
    recommended_poi_ids: recommendedPoiIds,
    approved_poi_ids: approvedPoiIds,
    deferred_poi_ids: deferredPoiIds,
    approved_workload_minutes: approvedWorkloadMinutes,
    sustainability_reference_minutes: normalization.sustainableCommitmentCapMinutes,
    workload_above_sustainability_minutes: Math.max(
      0,
      approvedWorkloadMinutes - normalization.sustainableCommitmentCapMinutes,
    ),
    sustainability_acknowledged: sustainabilityAcknowledged,
    evaluation_result: params.evaluationResult,
  };

  return {
    capacity_assessment_updated_at: params.assessment.updated_at,
    poi_selection_fingerprint: fingerprint.fingerprint,
    time_availability_minutes: normalization.timeAvailabilityMinutes,
    sustainable_commitment_cap_minutes: normalization.sustainableCommitmentCapMinutes,
    usable_capacity_minutes: normalization.usableCapacityMinutes,
    spare_reserve_minutes: reserve,
    effective_capacity_minutes: effectiveCapacityMinutes,
    recommended_poi_ids: recommendedPoiIds,
    approved_poi_ids: approvedPoiIds,
    deferred_poi_ids: deferredPoiIds,
    sustainability_acknowledged: sustainabilityAcknowledged,
    decision_snapshot: decisionSnapshot,
  };
}

export async function submitCapacityEvaluationApproval(params: {
  payload: ApproveCapacityEvaluationPayload;
}): Promise<CapacityEvaluationApprovalSnapshot> {
  return approveCapacityEvaluation(params.payload);
}

export async function loadActiveCapacityEvaluationApproval(params: {
  userId: string;
}): Promise<CapacityEvaluationApprovalSnapshot | null> {
  return getActiveCapacityEvaluationApproval(params.userId);
}
