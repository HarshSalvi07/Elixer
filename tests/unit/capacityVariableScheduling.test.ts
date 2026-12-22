import { describe, expect, it } from 'vitest';

import {
  calculateAvailability,
  recalculateAvailabilityAfterUpstreamEdit,
  recalculateAvailabilityKeepingConfirmation,
} from '@/services/capacity/capacity.availability';
import {
  applyAutomaticSustainability,
  buildCapacityAssessmentInput,
} from '@/services/capacity/capacity.sustainability';
import type {
  AvailabilityAssessment,
  DayOfWeek,
  EssentialResponsibility,
  SleepRecoveryEnergy,
  WorkStudyCommitment,
} from '@/services/capacity/capacity.types';
import { DAYS_OF_WEEK } from '@/services/capacity/capacity.types';
import {
  variableCommitmentWeeklyMinutes,
} from '@/services/capacity/capacity.scheduleEditing';

function makeCommitment(overrides: Partial<WorkStudyCommitment> = {}): WorkStudyCommitment {
  return {
    id: 'commitment-1',
    type: 'work',
    label: 'Job',
    mode: 'variable',
    daySchedules: DAYS_OF_WEEK.map((day) => ({
      day,
      enabled: false,
      startTime: '09:00',
      endTime: '17:00',
      isOvernight: false,
    })),
    variableWeeklyHours: '',
    variableKnownDays: [],
    variableKnownTimesNote: '',
    notes: '',
    ...overrides,
  };
}

function makeSleepRecovery(): SleepRecoveryEnergy {
  return {
    sleepByDay: {} as Record<DayOfWeek, SleepRecoveryEnergy['sleepByDay'][DayOfWeek]>,
    recoveryMinutesPerDay: '0',
    recoveryActivities: '',
    energy: { morning: 'high', afternoon: 'high', evening: 'high', night: 'high' },
  };
}

function makeResponsibility(
  frequency: EssentialResponsibility['frequency'],
  minutes: string,
  days: DayOfWeek[] = [],
): EssentialResponsibility {
  return {
    id: `resp-${frequency}`,
    type: 'household',
    label: 'Task',
    frequency,
    days,
    approximateMinutesPerOccurrence: minutes,
    notes: '',
  };
}

describe('per-occurrence variable commitments', () => {
  it('calculates weekly minutes from time per occurrence and unique selected days', () => {
    const commitment = makeCommitment({
      variableMinutesPerOccurrence: '180',
      variableKnownDays: ['monday', 'wednesday', 'friday'],
    });

    expect(variableCommitmentWeeklyMinutes(commitment)).toBe(540);
    expect(
      calculateAvailability([commitment], [], makeSleepRecovery()).breakdown?.workStudyMinutes,
    ).toBe(540);
  });

  it('counts duplicate selected days only once', () => {
    const commitment = makeCommitment({
      variableMinutesPerOccurrence: '90',
      variableKnownDays: ['tuesday', 'tuesday', 'thursday'],
    });

    expect(variableCommitmentWeeklyMinutes(commitment)).toBe(180);
  });

  it('treats blank per-occurrence minutes separately from explicit zero', () => {
    const blank = makeCommitment({
      variableMinutesPerOccurrence: '',
      variableKnownDays: ['monday'],
    });
    const zero = makeCommitment({
      variableMinutesPerOccurrence: '0',
      variableKnownDays: ['monday'],
    });

    expect(variableCommitmentWeeklyMinutes(blank)).toBeNull();
    expect(variableCommitmentWeeklyMinutes(zero)).toBe(0);
    expect(
      calculateAvailability([blank, zero], [], makeSleepRecovery()).breakdown?.workStudyMinutes,
    ).toBe(0);
  });

  it('preserves legacy weekly hours without multiplying by known days or adding the new field', () => {
    const legacy = makeCommitment({
      variableWeeklyHours: '10',
      variableKnownDays: ['monday', 'tuesday', 'wednesday'],
    });
    const migrated = makeCommitment({
      variableWeeklyHours: '10',
      variableMinutesPerOccurrence: '60',
      variableKnownDays: ['monday', 'tuesday'],
    });

    expect(variableCommitmentWeeklyMinutes(legacy)).toBe(600);
    expect(variableCommitmentWeeklyMinutes(migrated)).toBe(120);
    expect(
      calculateAvailability([legacy, migrated], [], makeSleepRecovery()).breakdown
        ?.workStudyMinutes,
    ).toBe(720);
  });
});

describe('responsibility frequency totals', () => {
  it.each([
    ['daily', 'daily', [], 7],
    ['weekdays', 'weekdays', [], 5],
    ['weekends', 'weekends', [], 2],
    ['weekly', 'weekly', [], 1],
    ['custom', 'custom', ['monday', 'wednesday', 'friday'], 3],
  ] as const)(
    'keeps %s frequency semantics unchanged',
    (_label, frequency, days, multiplier) => {
      const responsibilities = [makeResponsibility(frequency, '30', [...days])];

      expect(
        calculateAvailability([], responsibilities, makeSleepRecovery()).breakdown
          ?.essentialResponsibilityMinutes,
      ).toBe(30 * multiplier);
    },
  );
});

describe('availability confirmation during form flow', () => {
  it('keeps a saved manual confirmation when upstream inputs were not edited', () => {
    const sleepRecovery = makeSleepRecovery();
    const base = calculateAvailability([], [], sleepRecovery);
    const loaded: AvailabilityAssessment = {
      ...base,
      confirmedWeeklyMinutes: 123,
      isUserAdjusted: true,
      notes: 'keep my note',
    };

    const recalculated = recalculateAvailabilityKeepingConfirmation(
      loaded,
      [makeCommitment({ variableMinutesPerOccurrence: '60', variableKnownDays: ['monday'] })],
      [],
      sleepRecovery,
    );

    expect(recalculated.calculatedWeeklyMinutes).toBe(10080 - 60);
    expect(recalculated.confirmedWeeklyMinutes).toBe(123);
    expect(recalculated.isUserAdjusted).toBe(true);
    expect(recalculated.notes).toBe('keep my note');
  });

  it('refreshes confirmation after an explicit upstream edit and preserves notes', () => {
    const sleepRecovery = makeSleepRecovery();
    const base = calculateAvailability([], [], sleepRecovery);
    const loaded: AvailabilityAssessment = {
      ...base,
      confirmedWeeklyMinutes: 123,
      isUserAdjusted: true,
      notes: 'keep my note',
    };

    const recalculated = recalculateAvailabilityAfterUpstreamEdit(
      loaded,
      [makeCommitment({ variableMinutesPerOccurrence: '60', variableKnownDays: ['monday'] })],
      [],
      sleepRecovery,
    );

    expect(recalculated.calculatedWeeklyMinutes).toBe(10080 - 60);
    expect(recalculated.confirmedWeeklyMinutes).toBe(10080 - 60);
    expect(recalculated.isUserAdjusted).toBe(false);
    expect(recalculated.notes).toBe('keep my note');
  });

  it('preserves legacy payloads without adding the per-occurrence field', () => {
    const legacy = makeCommitment({
      variableWeeklyHours: '10',
      variableKnownDays: ['monday', 'tuesday', 'wednesday'],
    });
    const sleepRecovery = makeSleepRecovery();
    const payload = buildCapacityAssessmentInput({
      timezone: null,
      workStudy: [legacy],
      responsibilities: [],
      sleepRecovery,
      availability: calculateAvailability([legacy], [], sleepRecovery),
      sustainable: { additionalWeeklyHours: '', sustainabilityRating: '' },
      multitasking: null,
    });

    expect(payload.work_study_commitments[0]).toEqual(legacy);
    expect('variableMinutesPerOccurrence' in payload.work_study_commitments[0]).toBe(false);
    expect(payload.availability.breakdown?.workStudyMinutes).toBe(600);
  });

  it('persists per-occurrence minutes and recalculates sustainability with the 14-hour reserve', () => {
    const commitment = makeCommitment({
      variableMinutesPerOccurrence: '180',
      variableKnownDays: ['monday', 'wednesday', 'friday'],
      variableWeeklyHours: '99',
    });
    const sleepRecovery = makeSleepRecovery();
    const availability = calculateAvailability([commitment], [], sleepRecovery);
    const payload = buildCapacityAssessmentInput({
      timezone: 'Asia/Kolkata',
      workStudy: [commitment],
      responsibilities: [],
      sleepRecovery,
      availability,
      sustainable: { additionalWeeklyHours: '', sustainabilityRating: 'sustainable' },
      multitasking: null,
    });
    const withAutomaticSustainability = applyAutomaticSustainability(payload);

    expect(payload.timezone).toBe('Asia/Kolkata');
    expect(payload.work_study_commitments[0].variableMinutesPerOccurrence).toBe('180');
    expect(payload.work_study_commitments[0].variableWeeklyHours).toBe('99');
    expect(payload.availability.breakdown?.workStudyMinutes).toBe(540);
    expect(payload.availability.confirmedWeeklyMinutes).toBe(10080 - 540);
    expect(withAutomaticSustainability.sustainable_workload.additionalWeeklyHours).toBe(
      String((10080 - 540 - 840) / 60),
    );
  });
});
