import type {
  UserPoiSelectionWithCatalogue,
} from '@/services/poi/poi.types';
import type { UserPoiWorkloadEstimateUpsertInput } from './capacityEvaluation.types';
import { formatHoursInput, parseHoursToMinutes } from './workloadHours';
import type { WorkloadCommitmentWrite } from './workloadEstimationPersistence.types';
import {
  validateWorkloadScheduleDraft,
  type WorkloadScheduleDrafts,
} from './workloadScheduleEditing';

export function makeDirectWorkloadCommitment(
  poiId: string,
  weeklyMinutes: number,
  originalWeeklyMinutes: number,
  confirmedAt: string,
): WorkloadCommitmentWrite {
  return {
    poiId,
    weeklyMinutes,
    source: 'direct_user_entry',
    isUserAdjusted: weeklyMinutes !== originalWeeklyMinutes,
    confirmedAt,
  };
}

export function isUserProvidedWorkloadEstimate(
  estimate: UserPoiWorkloadEstimateUpsertInput,
): boolean {
  const source = estimate.existingCommitment?.source ?? estimate.commitment?.source;
  const confirmed =
    estimate.existingCommitment?.state === 'confirmed' || Boolean(estimate.commitment);
  return (
    confirmed &&
    source === 'direct_user_entry' &&
    estimate.suggestion == null &&
    estimate.original_weekly_minutes === estimate.adjusted_weekly_minutes &&
    estimate.is_user_adjusted === false
  );
}

export function buildEditedUserPoiWorkloadEstimates(params: {
  provisionalSelections: readonly UserPoiSelectionWithCatalogue[];
  estimates: readonly UserPoiWorkloadEstimateUpsertInput[];
  hourDrafts: Record<string, string>;
  scheduleDrafts?: WorkloadScheduleDrafts;
  confirmedAt: string;
}): { estimates: UserPoiWorkloadEstimateUpsertInput[]; error: string | null } {
  const estimatesByPoiId = new Map(
    params.estimates.map((estimate) => [estimate.poi_id, estimate]),
  );
  const estimates: UserPoiWorkloadEstimateUpsertInput[] = [];

  for (const selection of params.provisionalSelections) {
    const poiId = selection.poi_id;
    const name = selection.poi_catalogue?.name?.trim() || poiId;
    const base = estimatesByPoiId.get(poiId);
    const scheduleDraft = params.scheduleDrafts?.[poiId];
    let scheduleMinutes: number | null = null;
    if (scheduleDraft) {
      const validation = validateWorkloadScheduleDraft(scheduleDraft, name);
      if (!validation.ok) {
        return { estimates: [], error: validation.error };
      }
      scheduleMinutes = validation.weeklyMinutes;
    }

    if (!base) {
      let parsed: number | null;
      if (scheduleMinutes !== null) {
        parsed = scheduleMinutes;
      } else {
        const raw = params.hourDrafts[poiId];
        if (raw === undefined || raw.trim() === '') continue;
        parsed = parseHoursToMinutes(raw);
        if (parsed === null) {
          return {
            estimates: [],
            error: `Enter a non-negative number of weekly hours for ${name}.`,
          };
        }
      }
      estimates.push({
        poi_id: poiId,
        original_weekly_minutes: parsed,
        adjusted_weekly_minutes: parsed,
        is_user_adjusted: false,
        commitment: makeDirectWorkloadCommitment(poiId, parsed, parsed, params.confirmedAt),
        suggestion: null,
        existingCommitment: null,
      });
      continue;
    }

    let parsed: number;
    if (scheduleMinutes !== null) {
      parsed = scheduleMinutes;
    } else {
      const raw = params.hourDrafts[poiId] ?? formatHoursInput(base.adjusted_weekly_minutes);
      const parsedHours = parseHoursToMinutes(raw);
      if (parsedHours === null) {
        return {
          estimates: [],
          error: `Enter a non-negative number of weekly hours for ${name}.`,
        };
      }
      parsed = parsedHours;
    }

    if (isUserProvidedWorkloadEstimate(base)) {
      const changed = parsed !== base.adjusted_weekly_minutes;
      estimates.push({
        ...base,
        original_weekly_minutes: parsed,
        adjusted_weekly_minutes: parsed,
        is_user_adjusted: false,
        commitment: changed
          ? makeDirectWorkloadCommitment(poiId, parsed, parsed, params.confirmedAt)
          : base.commitment,
        suggestion: null,
        existingCommitment: base.existingCommitment,
      });
      continue;
    }

    const changed = parsed !== base.adjusted_weekly_minutes;
    const alreadyConfirmed =
      base.existingCommitment?.state === 'confirmed' || Boolean(base.commitment);
    const confirmationCommitment: WorkloadCommitmentWrite =
      parsed === base.original_weekly_minutes
        ? {
            poiId,
            weeklyMinutes: parsed,
            source: 'legacy_unadjusted',
            isUserAdjusted: false,
            confirmedAt: params.confirmedAt,
          }
        : makeDirectWorkloadCommitment(
            poiId,
            parsed,
            base.original_weekly_minutes,
            params.confirmedAt,
          );

    estimates.push({
      ...base,
      adjusted_weekly_minutes: parsed,
      is_user_adjusted: parsed !== base.original_weekly_minutes,
      commitment: changed || !alreadyConfirmed
        ? confirmationCommitment
        : base.commitment,
      suggestion: base.suggestion,
      existingCommitment: base.existingCommitment,
    });
  }

  return { estimates, error: null };
}
