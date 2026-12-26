import { describe, expect, it } from 'vitest';

import {
  calculateAvailability,
  recalculateAvailabilityKeepingConfirmation,
} from '@/services/capacity/capacity.availability';
import { buildCapacityAssessmentInput } from '@/services/capacity/capacity.sustainability';
import type {
  AvailabilityAssessment,
  DayOfWeek,
  SleepDaySchedule,
  SleepRecoveryEnergy,
  WorkStudyCommitment,
} from '@/services/capacity/capacity.types';
import { DAYS_OF_WEEK } from '@/services/capacity/capacity.types';
import {
  MAX_WEEKLY_MINUTES,
  copySleepScheduleToAllDays,
  durationPartsToMinutes,
  formatClockTime,
  hoursStringToMinutes,
  minutesToDurationParts,
  minutesToHoursString,
  pickerPartsToSleepTime,
  sleepTimeToPickerParts,
} from '@/services/capacity/capacity.scheduleEditing';

function makeSleepByDay(): Record<DayOfWeek, SleepDaySchedule> {
  return DAYS_OF_WEEK.reduce<Record<DayOfWeek, SleepDaySchedule>>((acc, day, index) => {
    acc[day] = {
      day,
      bedtime: `${String((20 + index) % 24).padStart(2, '0')}:00`,
      wakeTime: `${String(5 + index).padStart(2, '0')}:00`,
    };
    return acc;
  }, {} as Record<DayOfWeek, SleepDaySchedule>);
}

function makeSleepRecovery(overrides: Partial<SleepRecoveryEnergy> = {}): SleepRecoveryEnergy {
  return {
    sleepByDay: makeSleepByDay(),
    recoveryMinutesPerDay: '60',
    recoveryActivities: '',
    energy: { morning: 'high', afternoon: 'medium', evening: 'variable', night: 'low' },
    ...overrides,
  };
}

function makeCommitment(overrides: Partial<WorkStudyCommitment> = {}): WorkStudyCommitment {
  return {
    id: 'commitment-1',
    type: 'work',
    label: 'Job',
    mode: 'fixed',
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

function withSingleEnabledDay(
  day: DayOfWeek,
  patch: Partial<WorkStudyCommitment['daySchedules'][number]>,
): WorkStudyCommitment {
  return makeCommitment({
    daySchedules: DAYS_OF_WEEK.map((d) => ({
      day: d,
      enabled: d === day,
      startTime: '09:00',
      endTime: '17:00',
      isOvernight: false,
      ...(d === day ? patch : {}),
    })),
  });
}

describe('Phase 3 schedule editing helpers', () => {
  it('converts 24-hour sleep times into 12-hour wheel parts', () => {
    expect(sleepTimeToPickerParts('23:00')).toEqual({ hour: 11, minute: 0, meridiem: 'PM' });
    expect(sleepTimeToPickerParts('00:00')).toEqual({ hour: 12, minute: 0, meridiem: 'AM' });
    expect(sleepTimeToPickerParts('12:00')).toEqual({ hour: 12, minute: 0, meridiem: 'PM' });
    expect(sleepTimeToPickerParts('07:05')).toEqual({ hour: 7, minute: 5, meridiem: 'AM' });
  });

  it('keeps invalid or empty legacy sleep values safe until the user interacts', () => {
    expect(sleepTimeToPickerParts('')).toEqual({ hour: 12, minute: 0, meridiem: 'AM' });
    expect(sleepTimeToPickerParts('25:00')).toEqual({ hour: 12, minute: 0, meridiem: 'AM' });
  });

  it('converts wheel parts back to zero-padded 24-hour times', () => {
    expect(pickerPartsToSleepTime({ hour: 12, minute: 0, meridiem: 'AM' })).toBe('00:00');
    expect(pickerPartsToSleepTime({ hour: 12, minute: 0, meridiem: 'PM' })).toBe('12:00');
    expect(pickerPartsToSleepTime({ hour: 11, minute: 0, meridiem: 'PM' })).toBe('23:00');
    expect(pickerPartsToSleepTime({ hour: 1, minute: 5, meridiem: 'AM' })).toBe('01:05');
  });

  it('clamps out-of-range wheel parts instead of emitting invalid times', () => {
    expect(pickerPartsToSleepTime({ hour: 0, minute: 0, meridiem: 'AM' })).toBe('01:00');
    expect(pickerPartsToSleepTime({ hour: 15, minute: 75, meridiem: 'PM' })).toBe('12:59');
  });

  it.each(['00:00', '07:05', '12:00', '23:59'])('round-trips sleep time %s', (value) => {
    expect(pickerPartsToSleepTime(sleepTimeToPickerParts(value))).toBe(value);
  });

  it('converts minutes into duration wheel parts with one-minute precision', () => {
    expect(minutesToDurationParts(0)).toEqual({ hours: 0, minutes: 0 });
    expect(minutesToDurationParts(45)).toEqual({ hours: 0, minutes: 45 });
    expect(minutesToDurationParts(60)).toEqual({ hours: 1, minutes: 0 });
    expect(minutesToDurationParts(90)).toEqual({ hours: 1, minutes: 30 });
    expect(minutesToDurationParts(1440)).toEqual({ hours: 24, minutes: 0 });
  });

  it('clamps duration parts to the valid day range', () => {
    expect(minutesToDurationParts(2000)).toEqual({ hours: 24, minutes: 0 });
    expect(minutesToDurationParts(-10)).toEqual({ hours: 0, minutes: 0 });
    expect(minutesToDurationParts(Number.NaN)).toEqual({ hours: 0, minutes: 0 });
  });

  it('converts duration parts back to minutes and enforces the minimum', () => {
    expect(durationPartsToMinutes({ hours: 0, minutes: 45 })).toBe(45);
    expect(durationPartsToMinutes({ hours: 1, minutes: 30 })).toBe(90);
    expect(durationPartsToMinutes({ hours: 24, minutes: 0 })).toBe(1440);
    expect(durationPartsToMinutes({ hours: 24, minutes: 30 })).toBe(1440);
    expect(durationPartsToMinutes({ hours: 0, minutes: 0 }, 1)).toBe(1);
    expect(durationPartsToMinutes({ hours: 0, minutes: 99 })).toBe(59);
  });

  it.each([0, 1, 45, 60, 90, 1439, 1440])('round-trips duration %i minutes', (minutes) => {
    expect(durationPartsToMinutes(minutesToDurationParts(minutes))).toBe(minutes);
  });

  it('copies the selected day to all seven days without mutating or linking days', () => {
    const original = makeSleepByDay();
    const copied = copySleepScheduleToAllDays(original, 'monday');

    for (const day of DAYS_OF_WEEK) {
      expect(copied[day]).toEqual({ day, bedtime: original.monday.bedtime, wakeTime: original.monday.wakeTime });
    }
    expect(copied.monday).not.toBe(original.monday);
    expect(copied.tuesday).not.toBe(copied.monday);
    expect(original.tuesday.bedtime).toBe('21:00');

    copied.tuesday.bedtime = '01:00';
    expect(copied.monday.bedtime).toBe(original.monday.bedtime);
    expect(copied.wednesday.bedtime).toBe(original.monday.bedtime);
    expect(original.monday.bedtime).toBe('20:00');
  });

  it('can copy any source day to all days', () => {
    const copied = copySleepScheduleToAllDays(makeSleepByDay(), 'sunday');

    expect(copied.monday).toEqual({ day: 'monday', bedtime: '02:00', wakeTime: '11:00' });
    expect(copied.sunday).toEqual({ day: 'sunday', bedtime: '02:00', wakeTime: '11:00' });
  });

  it('keeps copied schedules compatible with the existing availability calculation', () => {
    const copied = copySleepScheduleToAllDays(makeSleepByDay(), 'monday');
    const availability = calculateAvailability(
      [],
      [],
      makeSleepRecovery({ sleepByDay: copied, recoveryMinutesPerDay: '60' }),
    );

    expect(availability.breakdown?.sleepMinutes).toBe(7 * 9 * 60);
    expect(availability.breakdown?.recoveryMinutes).toBe(7 * 60);
    expect(availability.calculatedWeeklyMinutes).toBe(10080 - 7 * 9 * 60 - 7 * 60);
  });

  it('keeps wheel-derived responsibility minutes compatible with the existing calculation', () => {
    const minutes = String(durationPartsToMinutes({ hours: 0, minutes: 45 }, 1));
    const availability = calculateAvailability(
      [],
      [{
        id: 'responsibility-1',
        type: 'household',
        label: 'Cleaning',
        frequency: 'daily',
        days: [],
        approximateMinutesPerOccurrence: minutes,
        notes: '',
      }],
      makeSleepRecovery({ sleepByDay: copySleepScheduleToAllDays(makeSleepByDay(), 'monday') }),
    );

    expect(availability.breakdown?.essentialResponsibilityMinutes).toBe(45 * 7);
  });

  it('formats clock times for readable AM/PM summaries', () => {
    expect(formatClockTime('00:00')).toBe('12:00 AM');
    expect(formatClockTime('09:05')).toBe('9:05 AM');
    expect(formatClockTime('12:00')).toBe('12:00 PM');
    expect(formatClockTime('23:30')).toBe('11:30 PM');
    expect(formatClockTime('')).toBeNull();
    expect(formatClockTime('25:00')).toBeNull();
    expect(formatClockTime('9:00')).toBeNull();
  });

  it('supports weekly durations up to 168 hours while keeping 24-hour clamping as the default', () => {
    expect(MAX_WEEKLY_MINUTES).toBe(168 * 60);
    expect(minutesToDurationParts(1500)).toEqual({ hours: 24, minutes: 0 });
    expect(minutesToDurationParts(1500, MAX_WEEKLY_MINUTES)).toEqual({ hours: 25, minutes: 0 });
    expect(minutesToDurationParts(10080, MAX_WEEKLY_MINUTES)).toEqual({ hours: 168, minutes: 0 });
    expect(minutesToDurationParts(12000, MAX_WEEKLY_MINUTES)).toEqual({ hours: 168, minutes: 0 });
    expect(minutesToDurationParts(Number.NaN, MAX_WEEKLY_MINUTES)).toEqual({ hours: 0, minutes: 0 });

    expect(durationPartsToMinutes({ hours: 25, minutes: 0 })).toBe(1440);
    expect(durationPartsToMinutes({ hours: 25, minutes: 15 }, 0, MAX_WEEKLY_MINUTES)).toBe(1515);
    expect(durationPartsToMinutes({ hours: 168, minutes: 30 }, 0, MAX_WEEKLY_MINUTES)).toBe(10080);
    expect(durationPartsToMinutes({ hours: 200, minutes: 0 }, 0, MAX_WEEKLY_MINUTES)).toBe(10080);

    expect(minutesToDurationParts(200, 150)).toEqual({ hours: 2, minutes: 30 });
    expect(durationPartsToMinutes({ hours: 2, minutes: 45 }, 0, 150)).toBe(150);
  });

  it.each([0, 1, 45, 59, 60, 1440, 1500, 10080])(
    'round-trips weekly duration %i minutes',
    (minutes) => {
      const parts = minutesToDurationParts(minutes, MAX_WEEKLY_MINUTES);
      expect(durationPartsToMinutes(parts, 0, MAX_WEEKLY_MINUTES)).toBe(minutes);
    },
  );

  it('converts legacy decimal weekly-hours strings to and from wheel minutes', () => {
    expect(hoursStringToMinutes('')).toBeNull();
    expect(hoursStringToMinutes('   ')).toBeNull();
    expect(hoursStringToMinutes('abc')).toBeNull();
    expect(hoursStringToMinutes('-1')).toBeNull();
    expect(hoursStringToMinutes('0')).toBe(0);
    expect(hoursStringToMinutes('1.5')).toBe(90);
    expect(hoursStringToMinutes('20')).toBe(1200);
    expect(hoursStringToMinutes('168')).toBe(10080);

    expect(minutesToHoursString(0)).toBe('0');
    expect(minutesToHoursString(60)).toBe('1');
    expect(minutesToHoursString(90)).toBe('1.5');
    expect(minutesToHoursString(1200)).toBe('20');
    expect(minutesToHoursString(10080)).toBe('168');
    expect(minutesToHoursString(Number.NaN)).toBe('');

    for (const minutes of [0, 1, 30, 59, 60, 75, 90, 1200, 10080]) {
      expect(hoursStringToMinutes(minutesToHoursString(minutes))).toBe(minutes);
    }
  });

  it('keeps wheel-derived fixed and variable commitments compatible with availability', () => {
    const startTime = pickerPartsToSleepTime({ hour: 9, minute: 0, meridiem: 'AM' });
    const endTime = pickerPartsToSleepTime({ hour: 5, minute: 30, meridiem: 'PM' });
    const fixed = withSingleEnabledDay('monday', { startTime, endTime });
    const variable = makeCommitment({
      id: 'commitment-2',
      mode: 'variable',
      variableWeeklyHours: minutesToHoursString(
        durationPartsToMinutes({ hours: 20, minutes: 0 }, 0, MAX_WEEKLY_MINUTES),
      ),
    });

    const sleepRecovery = makeSleepRecovery({
      sleepByDay: copySleepScheduleToAllDays(makeSleepByDay(), 'monday'),
    });
    const availability = calculateAvailability([fixed, variable], [], sleepRecovery);

    expect(startTime).toBe('09:00');
    expect(endTime).toBe('17:30');
    expect(variable.variableWeeklyHours).toBe('20');
    expect(availability.breakdown?.workStudyMinutes).toBe(510 + 1200);
    expect(availability.breakdown?.sleepMinutes).toBe(7 * 9 * 60);
    expect(availability.breakdown?.overlapAdjustmentMinutes).toBe(0);
    expect(availability.breakdown?.calculatedWeeklyMinutes).toBe(
      10080 - 510 - 1200 - 7 * 9 * 60 - 7 * 60,
    );
  });

  it('keeps wheel-derived overnight fixed commitments on the existing duration and overlap path', () => {
    const startTime = pickerPartsToSleepTime({ hour: 10, minute: 0, meridiem: 'PM' });
    const endTime = pickerPartsToSleepTime({ hour: 6, minute: 0, meridiem: 'AM' });
    const overnight = withSingleEnabledDay('monday', {
      startTime,
      endTime,
      isOvernight: true,
    });

    const sleepRecovery = makeSleepRecovery({
      sleepByDay: copySleepScheduleToAllDays(makeSleepByDay(), 'monday'),
    });
    const availability = calculateAvailability([overnight], [], sleepRecovery);

    expect(startTime).toBe('22:00');
    expect(endTime).toBe('06:00');
    expect(availability.breakdown?.workStudyMinutes).toBe(480);
    expect(availability.breakdown?.sleepMinutes).toBe(7 * 9 * 60);
    expect(availability.breakdown?.overlapAdjustmentMinutes).toBe(7 * 60);
    expect(availability.breakdown?.calculatedWeeklyMinutes).toBe(
      10080 - 480 - 7 * 9 * 60 - 7 * 60 + 7 * 60,
    );
  });

  it('preserves confirmed minutes and user adjustment across recalculation', () => {
    const base = calculateAvailability([], [], makeSleepRecovery());
    const wheelMinutes = durationPartsToMinutes({ hours: 25, minutes: 15 }, 0, MAX_WEEKLY_MINUTES);
    const adjusted: AvailabilityAssessment = {
      ...base,
      confirmedWeeklyMinutes: wheelMinutes,
      isUserAdjusted: true,
    };

    const recalculated = recalculateAvailabilityKeepingConfirmation(
      adjusted,
      [],
      [],
      makeSleepRecovery({ recoveryMinutesPerDay: '120' }),
    );

    expect(wheelMinutes).toBe(1515);
    expect(recalculated.calculatedWeeklyMinutes).not.toBe(base.calculatedWeeklyMinutes);
    expect(recalculated.confirmedWeeklyMinutes).toBe(1515);
    expect(recalculated.isUserAdjusted).toBe(true);
  });

  it('keeps an explicit zero confirmation distinct from an unconfirmed estimate', () => {
    const base = calculateAvailability([], [], makeSleepRecovery());
    const zero: AvailabilityAssessment = {
      ...base,
      confirmedWeeklyMinutes: 0,
      isUserAdjusted: true,
    };

    const recalculated = recalculateAvailabilityKeepingConfirmation(
      zero,
      [],
      [],
      makeSleepRecovery({ recoveryMinutesPerDay: '120' }),
    );

    expect(base.isUserAdjusted).toBe(false);
    expect(base.confirmedWeeklyMinutes).toBe(base.calculatedWeeklyMinutes);
    expect(recalculated.confirmedWeeklyMinutes).toBe(0);
    expect(recalculated.isUserAdjusted).toBe(true);
  });

  it('persists wheel-derived schedules and confirmation without changing stored shapes', () => {
    const fixed = withSingleEnabledDay('monday', {
      startTime: pickerPartsToSleepTime({ hour: 9, minute: 0, meridiem: 'AM' }),
      endTime: pickerPartsToSleepTime({ hour: 5, minute: 0, meridiem: 'PM' }),
    });
    const variable = makeCommitment({
      id: 'commitment-2',
      mode: 'variable',
      variableWeeklyHours: minutesToHoursString(1200),
    });
    const sleepRecovery = makeSleepRecovery();
    const calculated = calculateAvailability([fixed, variable], [], sleepRecovery);
    const availability: AvailabilityAssessment = {
      ...calculated,
      confirmedWeeklyMinutes: durationPartsToMinutes(
        { hours: 25, minutes: 30 },
        0,
        MAX_WEEKLY_MINUTES,
      ),
      isUserAdjusted: true,
    };

    const input = buildCapacityAssessmentInput({
      timezone: 'Asia/Kolkata',
      workStudy: [fixed, variable],
      responsibilities: [],
      sleepRecovery,
      availability,
      sustainable: { additionalWeeklyHours: '', sustainabilityRating: '' },
      multitasking: null,
    });

    expect(input.timezone).toBe('Asia/Kolkata');
    expect(input.work_study_commitments[0].daySchedules[0]).toEqual(fixed.daySchedules[0]);
    expect(input.work_study_commitments[0].daySchedules[0].startTime).toBe('09:00');
    expect(input.work_study_commitments[0].daySchedules[0].endTime).toBe('17:00');
    expect(input.work_study_commitments[1].variableWeeklyHours).toBe('20');
    expect(input.availability).toEqual(availability);
    expect(input.availability.confirmedWeeklyMinutes).toBe(1530);
    expect(input.availability.isUserAdjusted).toBe(true);
    expect(input.multitasking_rating).toBeNull();
  });

  it('preserves timezone and the existing assessment payload shape', () => {
    const sleepRecovery = makeSleepRecovery({
      sleepByDay: copySleepScheduleToAllDays(makeSleepByDay(), 'monday'),
    });
    const availability = calculateAvailability([], [], sleepRecovery);
    const input = buildCapacityAssessmentInput({
      timezone: 'Asia/Kolkata',
      workStudy: [],
      responsibilities: [],
      sleepRecovery,
      availability,
      sustainable: { additionalWeeklyHours: '10', sustainabilityRating: 'sustainable' },
      multitasking: 6,
    });

    expect(input.timezone).toBe('Asia/Kolkata');
    expect(input.sleep_recovery_energy.sleepByDay.monday).toEqual(sleepRecovery.sleepByDay.monday);
    expect(input.sleep_recovery_energy.recoveryMinutesPerDay).toBe('60');
    expect(input.availability).toEqual(availability);
    expect(input.multitasking_rating).toBe(6);
  });
});
