import { PROTECTED_DISCRETIONARY_RESERVE_MINUTES } from '@/services/capacity/capacity.sustainability';
import type { UserPoiSelectionWithCatalogue } from '@/services/poi/poi.types';
import type {
  CapacityEvaluationResult,
  CapacityEvaluationWorkspace,
  UserPoiWorkloadEstimateUpsertInput,
} from './capacityEvaluation.types';
import { isUserProvidedWorkloadEstimate } from './userPoiWorkloadEstimateEditing';
import {
  validateWorkloadScheduleDraft,
  type WorkloadScheduleDrafts,
} from './workloadScheduleEditing';
import {
  formatHoursDuration,
  formatHoursInput,
  formatWeeklyHours,
  parseHoursToMinutes,
} from './workloadHours';

export type CapacityEvaluationEstimateSource = 'elixer' | 'user' | 'missing';
export type CapacityEvaluationPoiStatus = 'ready' | 'missing' | 'invalid';
export type CapacityEvaluationFit =
  | 'incomplete'
  | 'fits'
  | 'over_capacity'
  | 'no_feasible_plan';

export type CapacityEvaluationPoiPresentation = {
  poiId: string;
  name: string;
  priorityLabel: string;
  draftHours: string;
  source: CapacityEvaluationEstimateSource;
  sourceLabel: string;
  status: CapacityEvaluationPoiStatus;
  estimateMinutes: number | null;
  helperText: string;
  errorText: string | null;
  originalText: string | null;
  decisionLabel: string | null;
  decisionTone: 'success' | 'warning' | 'neutral' | 'error';
};

export type CapacityEvaluationPresentation = {
  summary: {
    availableTimeText: string;
    protectedReserveText: string;
    protectedReserveNote: string;
    sustainableWorkloadText: string;
    availableForGoalsText: string;
    combinedWorkloadText: string;
    fit: CapacityEvaluationFit;
    fitTitle: string;
    fitMessage: string;
    includedPoiNames: string[];
    deferredPoiNames: string[];
  };
  pois: CapacityEvaluationPoiPresentation[];
};

type CapacityWorkspaceSummary = Pick<
  CapacityEvaluationWorkspace,
  | 'time_availability_minutes'
  | 'spare_reserve_minutes'
  | 'effective_capacity_minutes'
  | 'sustainable_commitment_cap_minutes'
>;

export function buildCapacityEvaluationPresentation(params: {
  provisionalSelections: readonly UserPoiSelectionWithCatalogue[];
  estimates: readonly UserPoiWorkloadEstimateUpsertInput[];
  hourDrafts: Readonly<Record<string, string>>;
  scheduleDrafts?: WorkloadScheduleDrafts;
  workspace: CapacityWorkspaceSummary | null;
  evaluationResult: CapacityEvaluationResult | null;
}): CapacityEvaluationPresentation {
  const estimatesByPoiId = new Map(
    params.estimates.map((estimate) => [estimate.poi_id, estimate]),
  );
  const selectedNames = new Map<string, string>();
  const nameForSelection = (selection: UserPoiSelectionWithCatalogue): string => {
    const name = selection.poi_catalogue?.name?.trim();
    return name || 'Selected growth area';
  };
  for (const selection of params.provisionalSelections) {
    selectedNames.set(selection.poi_id, nameForSelection(selection));
  }

  const recommendedSet = new Set(
    params.evaluationResult?.status === 'ready'
      ? params.evaluationResult.recommendedPoiIds
      : [],
  );

  const pois = params.provisionalSelections.map((selection) => {
    const poiId = selection.poi_id;
    const name = nameForSelection(selection);
    const base = estimatesByPoiId.get(poiId);
    const scheduleDraft = params.scheduleDrafts?.[poiId];
    const scheduleValidation = scheduleDraft
      ? validateWorkloadScheduleDraft(scheduleDraft, name)
      : null;
    const scheduleWeeklyMinutes =
      scheduleValidation?.ok === true ? scheduleValidation.weeklyMinutes : null;
    const draftHours =
      scheduleWeeklyMinutes !== null
        ? formatHoursInput(scheduleWeeklyMinutes)
        : params.hourDrafts[poiId] ?? (base ? formatHoursInput(base.adjusted_weekly_minutes) : '');

    const priorityLabel =
      selection.priority === 'high'
        ? 'High priority'
        : selection.priority === 'medium'
          ? 'Medium priority'
          : 'Low priority';

    if (scheduleValidation && !scheduleValidation.ok) {
      const baseIsUserProvided = base ? isUserProvidedWorkloadEstimate(base) : false;
      return {
        poiId,
        name,
        priorityLabel,
        draftHours: '',
        source: base ? (baseIsUserProvided ? 'user' : 'elixer') : 'user',
        sourceLabel: base
          ? baseIsUserProvided
            ? 'Your estimate'
            : 'Elixer estimate'
          : 'Needs your input',
        status: 'invalid',
        estimateMinutes: null,
        helperText: 'Choose how long each occurrence takes and which days it applies to.',
        errorText: scheduleValidation.error,
        originalText: null,
        decisionLabel: null,
        decisionTone: 'neutral',
      } satisfies CapacityEvaluationPoiPresentation;
    }

    if (scheduleWeeklyMinutes === null && draftHours.trim() === '') {
      const missingWithoutBase = !base;
      return {
        poiId,
        name,
        priorityLabel,
        draftHours,
        source: missingWithoutBase ? 'missing' : 'elixer',
        sourceLabel: missingWithoutBase ? 'Needs your input' : 'Elixer estimate',
        status: missingWithoutBase ? 'missing' : 'invalid',
        estimateMinutes: null,
        helperText: missingWithoutBase
          ? 'Elixer does not have enough information to estimate this area yet. Enter your planned weekly commitment.'
          : 'Enter how many hours per week you want to commit to this area.',
        errorText: missingWithoutBase
          ? null
          : `Enter weekly hours for ${name}.`,
        originalText: null,
        decisionLabel: null,
        decisionTone: 'neutral',
      } satisfies CapacityEvaluationPoiPresentation;
    }

    const parsed =
      scheduleWeeklyMinutes !== null
        ? scheduleWeeklyMinutes
        : parseHoursToMinutes(draftHours);
    if (parsed === null) {
      return {
        poiId,
        name,
        priorityLabel,
        draftHours,
        source: base ? (isUserProvidedWorkloadEstimate(base) ? 'user' : 'elixer') : 'user',
        sourceLabel: base
          ? isUserProvidedWorkloadEstimate(base)
            ? 'Your estimate'
            : 'Elixer estimate'
          : 'Needs your input',
        status: 'invalid',
        estimateMinutes: null,
        helperText: 'Enter a valid number of weekly hours to continue.',
        errorText: `Enter a valid number of weekly hours for ${name}.`,
        originalText: null,
        decisionLabel: null,
        decisionTone: 'error',
      } satisfies CapacityEvaluationPoiPresentation;
    }

    const baseIsUserProvided = base ? isUserProvidedWorkloadEstimate(base) : false;
    const baseHasUserAdjustment =
      Boolean(base) &&
      !baseIsUserProvided &&
      (base!.is_user_adjusted ||
        base!.existingCommitment?.source === 'legacy_user_adjusted' ||
        (base!.existingCommitment?.source === 'direct_user_entry' &&
          base!.original_weekly_minutes !== base!.adjusted_weekly_minutes));
    const isElixerEstimate =
      Boolean(base) &&
      !baseIsUserProvided &&
      !baseHasUserAdjustment &&
      parsed === base!.adjusted_weekly_minutes;
    const source: CapacityEvaluationEstimateSource =
      base && isElixerEstimate ? 'elixer' : 'user';
    const sourceLabel = !base
      ? 'Your estimate'
      : baseIsUserProvided
        ? 'Your estimate'
        : isElixerEstimate
          ? 'Elixer estimate'
          : 'Your adjustment';

    const hasGenuineOriginal =
      Boolean(base) &&
      !baseIsUserProvided &&
      (base!.adjusted_weekly_minutes !== base!.original_weekly_minutes ||
        parsed !== base!.original_weekly_minutes);
    const originalText = hasGenuineOriginal
      ? `Original Elixer estimate: ${formatWeeklyHours(base!.original_weekly_minutes)}`
      : null;

    const decisionLabel =
      params.evaluationResult?.status === 'ready'
        ? recommendedSet.has(poiId)
          ? 'Included in the recommended plan'
          : 'Deferred for now'
        : null;
    const decisionTone =
      params.evaluationResult?.status === 'ready'
        ? recommendedSet.has(poiId)
          ? 'success'
          : 'warning'
        : 'neutral';

    const helperText =
      baseIsUserProvided || !base
        ? 'This is your own weekly commitment.'
        : baseHasUserAdjustment
          ? 'Your adjustment is saved separately from the original Elixer estimate.'
          : isElixerEstimate
            ? 'Elixer estimated this from the available information.'
            : 'Your adjustment will be saved separately from the original Elixer estimate.';

    return {
      poiId,
      name,
      priorityLabel,
      draftHours,
      source,
      sourceLabel,
      status: 'ready',
      estimateMinutes: parsed,
      helperText,
      errorText: null,
      originalText,
      decisionLabel,
      decisionTone,
    } satisfies CapacityEvaluationPoiPresentation;
  });

  const allReady = pois.length > 0 && pois.every((poi) => poi.status === 'ready');
  const totalMinutes = allReady
    ? pois.reduce((total, poi) => total + (poi.estimateMinutes ?? 0), 0)
    : null;
  const combinedWorkloadText =
    totalMinutes === null ? 'Not ready' : formatWeeklyHours(totalMinutes);

  const capacity = params.workspace?.effective_capacity_minutes ?? null;
  const includedPoiNames =
    params.evaluationResult?.status === 'ready'
      ? params.evaluationResult.recommendedPoiIds.map(
          (poiId) => selectedNames.get(poiId) ?? 'Selected growth area',
        )
      : [];
  const deferredPoiNames =
    params.evaluationResult?.status === 'ready'
      ? params.evaluationResult.deferredPoiIds.map(
          (poiId) => selectedNames.get(poiId) ?? 'Selected growth area',
        )
      : [];

  let fit: CapacityEvaluationFit;
  let fitTitle: string;
  let fitMessage: string;

  if (pois.length === 0) {
    fit = 'incomplete';
    fitTitle = 'Add a growth area to continue';
    fitMessage = 'Select at least one growth area before confirming your weekly workload.';
  } else if (!allReady || totalMinutes === null) {
    fit = 'incomplete';
    fitTitle = 'Add your weekly estimates';
    fitMessage = 'Enter weekly hours for every selected area to see whether your plan fits.';
  } else if (capacity === null) {
    fit = 'incomplete';
    fitTitle = 'Available time unavailable';
    fitMessage = 'We could not read your available weekly time. Check your capacity assessment and try again.';
  } else if (
    params.evaluationResult?.status !== 'ready' ||
    includedPoiNames.length === 0
  ) {
    fit = 'no_feasible_plan';
    fitTitle = 'No feasible plan yet';
    fitMessage =
      'Your selected weekly commitments do not fit the time available for your selected goals. Lower one or more estimates and try again.';
  } else if (totalMinutes > capacity) {
    fit = 'over_capacity';
    fitTitle = 'Your commitments need more time than is available';
    const includedList = includedPoiNames.join(', ');
    const deferredList = deferredPoiNames.join(', ');
    fitMessage =
      `Your weekly commitments total ${formatWeeklyHours(totalMinutes)}, which is ${formatHoursDuration(totalMinutes - capacity)} more than the ${formatWeeklyHours(capacity)} available for your selected goals. ` +
      `Elixer recommends starting with ${includedList}` +
      (deferredList ? ` and deferring ${deferredList}.` : '.') +
      ' Adjust your hours or confirm to approve that starting plan.';
  } else {
    fit = 'fits';
    fitTitle = 'Your selected commitments fit';
    fitMessage = `Your weekly commitments total ${formatWeeklyHours(totalMinutes)} and fit within the ${formatWeeklyHours(capacity)} available for your selected goals.`;
    if (deferredPoiNames.length > 0) {
      fitMessage += ` Elixer recommends starting with ${includedPoiNames.join(', ')} and deferring ${deferredPoiNames.join(', ')}.`;
    }
  }

  const protectedReserveMinutes =
    params.workspace?.spare_reserve_minutes ?? PROTECTED_DISCRETIONARY_RESERVE_MINUTES;

  return {
    summary: {
      availableTimeText: formatWeeklyHours(params.workspace?.time_availability_minutes),
      protectedReserveText: formatWeeklyHours(protectedReserveMinutes),
      protectedReserveNote: `Automatically set aside: up to ${PROTECTED_DISCRETIONARY_RESERVE_MINUTES / 60} hours each week, capped at your available time.`,
      sustainableWorkloadText: formatWeeklyHours(
        params.workspace?.sustainable_commitment_cap_minutes,
      ),
      availableForGoalsText: formatWeeklyHours(capacity),
      combinedWorkloadText,
      fit,
      fitTitle,
      fitMessage,
      includedPoiNames,
      deferredPoiNames,
    },
    pois,
  };
}
