import { parseNonNegativeNumber } from '@/services/capacity/capacity.time';
import type {
  CapacityAssessment,
  CapacityNormalizationError,
  CapacityNormalizationResult,
} from '@/services/capacity-evaluation/capacityEvaluation.types';

const MINUTES_PER_HOUR = 60;

function isFiniteNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function createError(
  code: CapacityNormalizationError['code'],
  field: CapacityNormalizationError['field'],
  message: string,
): CapacityNormalizationError {
  return { code, field, message };
}

export function normalizeSustainableHoursToMinutes(value: string): number | null {
  const hours = parseNonNegativeNumber(value);
  if (hours === null) return null;
  if (!Number.isFinite(hours)) return null;

  const minutes = Math.round(hours * MINUTES_PER_HOUR);
  if (!Number.isSafeInteger(minutes) || minutes < 0) return null;

  return minutes;
}

export function normalizeCapacityFromAssessment(
  assessment: Pick<CapacityAssessment, 'availability' | 'sustainable_workload'>,
): CapacityNormalizationResult {
  const errors: CapacityNormalizationError[] = [];

  const confirmed = assessment.availability.confirmedWeeklyMinutes;
  if (confirmed === null || confirmed === undefined) {
    errors.push(
      createError(
        'MISSING_CONFIRMED_AVAILABILITY',
        'availability.confirmedWeeklyMinutes',
        'Confirmed available time is required before Phase 4 evaluation.',
      ),
    );
  } else if (!isFiniteNonNegativeInteger(confirmed)) {
    errors.push(
      createError(
        'INVALID_CONFIRMED_AVAILABILITY',
        'availability.confirmedWeeklyMinutes',
        'Confirmed available time must be a whole number of minutes that is zero or greater.',
      ),
    );
  }

  const rawAdditionalHours = assessment.sustainable_workload.additionalWeeklyHours;
  const sustainableMinutes = normalizeSustainableHoursToMinutes(rawAdditionalHours);

  if (rawAdditionalHours.trim() === '') {
    errors.push(
      createError(
        'MISSING_SUSTAINABLE_HOURS',
        'sustainable_workload.additionalWeeklyHours',
        'Sustainable additional weekly hours are required before Phase 4 evaluation.',
      ),
    );
  } else if (sustainableMinutes === null) {
    errors.push(
      createError(
        'INVALID_SUSTAINABLE_HOURS',
        'sustainable_workload.additionalWeeklyHours',
        'Sustainable additional weekly hours must be a number that is zero or greater.',
      ),
    );
  }

  const timeAvailabilityMinutes =
    typeof confirmed === 'number' && isFiniteNonNegativeInteger(confirmed)
      ? confirmed
      : null;
  const sustainableCommitmentCapMinutes = sustainableMinutes;

  if (errors.length > 0 || timeAvailabilityMinutes === null || sustainableCommitmentCapMinutes === null) {
    return {
      ok: false,
      timeAvailabilityMinutes,
      sustainableCommitmentCapMinutes,
      usableCapacityMinutes: null,
      limitingFactor: null,
      errors,
    };
  }

  // Confirmed availability is the hard capacity boundary. Sustainable workload
  // remains a reference value and never reduces the available POI budget.
  const usableCapacityMinutes = timeAvailabilityMinutes;

  return {
    ok: true,
    timeAvailabilityMinutes,
    sustainableCommitmentCapMinutes,
    usableCapacityMinutes,
    limitingFactor: 'time',
    errors: [],
  };
}
