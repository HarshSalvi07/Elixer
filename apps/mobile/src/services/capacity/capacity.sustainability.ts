import type {
  AvailabilityAssessment,
  CapacityAssessmentInput,
  EssentialResponsibility,
  SleepRecoveryEnergy,
  SustainableWorkload,
  WorkStudyCommitment,
} from './capacity.types';

export const PROTECTED_DISCRETIONARY_RESERVE_MINUTES = 840;

export type SustainabilityEstimateResult =
  | {
      ok: true;
      confirmedAvailableMinutes: number;
      reserveMinutes: number;
      sustainableMinutes: number;
      additionalWeeklyHours: string;
    }
  | {
      ok: false;
      error: 'MISSING_AVAILABILITY' | 'INVALID_AVAILABILITY';
      message: string;
    };

function isValidMinuteValue(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export function formatSustainableMinutesAsHours(minutes: number): string {
  if (!isValidMinuteValue(minutes)) {
    throw new Error('Sustainable workload minutes must be a non-negative whole number.');
  }
  return String(minutes / 60);
}

export type ProtectedReserveBudget = {
  reserveMinutes: number;
  workloadBudgetMinutes: number;
  sustainableMinutes: number;
};

export function calculateProtectedReserveBudget(
  confirmedAvailableMinutes: number,
): ProtectedReserveBudget {
  if (!isValidMinuteValue(confirmedAvailableMinutes)) {
    throw new Error('Confirmed available time must be a non-negative whole number of minutes.');
  }

  const reserveMinutes = Math.min(
    confirmedAvailableMinutes,
    PROTECTED_DISCRETIONARY_RESERVE_MINUTES,
  );

  return {
    reserveMinutes,
    workloadBudgetMinutes: confirmedAvailableMinutes - reserveMinutes,
    sustainableMinutes: Math.max(
      0,
      confirmedAvailableMinutes - PROTECTED_DISCRETIONARY_RESERVE_MINUTES,
    ),
  };
}

export function calculateSustainableEstimate(
  confirmedAvailableMinutes: unknown,
): SustainabilityEstimateResult {
  if (confirmedAvailableMinutes === null || confirmedAvailableMinutes === undefined) {
    return {
      ok: false,
      error: 'MISSING_AVAILABILITY',
      message: 'Confirmed available time is required to calculate sustainable workload.',
    };
  }

  if (!isValidMinuteValue(confirmedAvailableMinutes)) {
    return {
      ok: false,
      error: 'INVALID_AVAILABILITY',
      message: 'Confirmed available time must be a non-negative whole number of minutes.',
    };
  }

  const budget = calculateProtectedReserveBudget(confirmedAvailableMinutes);

  return {
    ok: true,
    confirmedAvailableMinutes,
    reserveMinutes: budget.reserveMinutes,
    sustainableMinutes: budget.sustainableMinutes,
    additionalWeeklyHours: formatSustainableMinutesAsHours(budget.sustainableMinutes),
  };
}

export function buildCapacityAssessmentInput(input: {
  timezone: string | null;
  workStudy: WorkStudyCommitment[];
  responsibilities: EssentialResponsibility[];
  sleepRecovery: SleepRecoveryEnergy;
  availability: AvailabilityAssessment;
  sustainable: SustainableWorkload;
  multitasking: number | null;
}): Omit<CapacityAssessmentInput, 'status' | 'completed_at'> {
  return applyAutomaticSustainability({
    timezone: input.timezone,
    work_study_commitments: input.workStudy,
    essential_responsibilities: input.responsibilities,
    sleep_recovery_energy: input.sleepRecovery,
    availability: input.availability,
    sustainable_workload: input.sustainable,
    multitasking_rating: input.multitasking,
  });
}

export function applyAutomaticSustainability<
  T extends Pick<CapacityAssessmentInput, 'availability' | 'sustainable_workload'>,
>(assessment: T): T {
  const estimate = calculateSustainableEstimate(assessment.availability.confirmedWeeklyMinutes);

  return {
    ...assessment,
    sustainable_workload: {
      ...assessment.sustainable_workload,
      additionalWeeklyHours: estimate.ok ? estimate.additionalWeeklyHours : '',
    } satisfies SustainableWorkload,
  };
}
