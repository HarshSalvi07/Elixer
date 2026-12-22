import type {
  AvailabilityAssessment,
  AvailabilityBreakdown,
  EssentialResponsibility,
  SleepRecoveryEnergy,
  WorkStudyCommitment,
} from './capacity.types';
import { DAYS_OF_WEEK } from './capacity.types';
import {
  dayStartMinute,
  durationMinutes,
  mergeIntervals,
  parseNonNegativeNumber,
  parseTimeToMinutes,
  sleepDurationMinutes,
  sumIntervals,
} from './capacity.time';
import { variableCommitmentWeeklyMinutes } from './capacity.scheduleEditing';

const WEEK_MINUTES = 7 * 24 * 60;

type Interval = { start: number; end: number };

function pushWeeklyInterval(intervals: Interval[], start: number, duration: number) {
  if (duration <= 0) return;
  const normalizedStart = ((start % WEEK_MINUTES) + WEEK_MINUTES) % WEEK_MINUTES;
  const end = normalizedStart + duration;

  // Weekly pattern: a Sunday overnight block can wrap into Monday.
  if (end <= WEEK_MINUTES) {
    intervals.push({ start: normalizedStart, end });
    return;
  }

  intervals.push({ start: normalizedStart, end: WEEK_MINUTES });
  const wrappedEnd = end - WEEK_MINUTES;
  if (wrappedEnd > 0) {
    intervals.push({ start: 0, end: Math.min(wrappedEnd, WEEK_MINUTES) });
  }
}

function workStudyIntervals(commitments: WorkStudyCommitment[]): Interval[] {
  const intervals: Interval[] = [];

  for (const commitment of commitments) {
    if (commitment.mode === 'fixed') {
      for (const daySchedule of commitment.daySchedules) {
        if (!daySchedule.enabled) continue;
        const start = parseTimeToMinutes(daySchedule.startTime);
        const minutes = durationMinutes(
          daySchedule.startTime,
          daySchedule.endTime,
          daySchedule.isOvernight,
        );
        if (start === null || minutes === null) continue;
        const absStart = dayStartMinute(daySchedule.day) + start;
        pushWeeklyInterval(intervals, absStart, minutes);
      }
      continue;
    }

    // Variable: no fixed block times; counted via weekly total (not intervals) to avoid guessing.
  }

  return mergeIntervals(intervals);
}

function variableWorkStudyMinutes(commitments: WorkStudyCommitment[]): number {
  let total = 0;
  for (const commitment of commitments) {
    if (commitment.mode !== 'variable') continue;
    const weeklyMinutes = variableCommitmentWeeklyMinutes(commitment);
    if (weeklyMinutes !== null) total += weeklyMinutes;
  }
  return total;
}

function responsibilityMinutesTotal(responsibilities: EssentialResponsibility[]): number {
  let total = 0;
  for (const item of responsibilities) {
    const minutes = parseNonNegativeNumber(item.approximateMinutesPerOccurrence);
    if (minutes === null) continue;

    switch (item.frequency) {
      case 'daily':
        total += minutes * 7;
        break;
      case 'weekdays':
        total += minutes * 5;
        break;
      case 'weekends':
        total += minutes * 2;
        break;
      case 'weekly':
        total += minutes;
        break;
      case 'custom':
        total += minutes * Math.max(0, item.days.length);
        break;
      default:
        break;
    }
  }
  return total;
}

function sleepIntervals(sleep: SleepRecoveryEnergy['sleepByDay']): Interval[] {
  const intervals: Interval[] = [];
  for (const day of DAYS_OF_WEEK) {
    const entry = sleep[day];
    if (!entry) continue;
    const start = parseTimeToMinutes(entry.bedtime);
    const mins = sleepDurationMinutes(entry.bedtime, entry.wakeTime);
    if (start === null || mins === null) continue;
    const absStart = dayStartMinute(day) + start;
    pushWeeklyInterval(intervals, absStart, mins);
  }
  return mergeIntervals(intervals);
}

function overlapMinutes(a: Interval[], b: Interval[]): number {
  // a,b are merged/non-overlapping internally
  let i = 0;
  let j = 0;
  let total = 0;
  while (i < a.length && j < b.length) {
    const start = Math.max(a[i].start, b[j].start);
    const end = Math.min(a[i].end, b[j].end);
    if (end > start) total += end - start;
    if (a[i].end < b[j].end) i += 1;
    else j += 1;
  }
  return total;
}

export function calculateAvailability(
  workStudy: WorkStudyCommitment[],
  responsibilities: EssentialResponsibility[],
  sleepRecovery: SleepRecoveryEnergy,
): AvailabilityAssessment {
  const fixedWork = workStudyIntervals(workStudy);
  const variableWorkMinutes = variableWorkStudyMinutes(workStudy);
  const sleep = sleepIntervals(sleepRecovery.sleepByDay);
  const recoveryPerDay = parseNonNegativeNumber(sleepRecovery.recoveryMinutesPerDay) ?? 0;
  const recoveryMinutes = recoveryPerDay * 7;

  const workStudyMinutes = sumIntervals(fixedWork) + variableWorkMinutes;
  const essentialResponsibilityMinutes = responsibilityMinutesTotal(responsibilities);
  const sleepMinutes = sumIntervals(sleep);

  // Overlap adjustment: only known time-based overlap (fixed work/study vs sleep) is provably double-counted.
  // Fixed commitments are merged across commitments; sleep is merged across days; Sunday overnight wraps into Monday.
  // Variable work, responsibilities, and recovery have no exact time slots, so overlap with them cannot be inferred.
  const overlapAdjustmentMinutes = overlapMinutes(fixedWork, sleep);

  const grossWeeklyMinutes = WEEK_MINUTES;
  const occupied =
    workStudyMinutes + essentialResponsibilityMinutes + sleepMinutes + recoveryMinutes;
  const calculatedWeeklyMinutes = Math.max(
    0,
    Math.round(grossWeeklyMinutes - occupied + overlapAdjustmentMinutes),
  );

  const breakdown: AvailabilityBreakdown = {
    workStudyMinutes: Math.round(workStudyMinutes),
    essentialResponsibilityMinutes: Math.round(essentialResponsibilityMinutes),
    sleepMinutes: Math.round(sleepMinutes),
    recoveryMinutes: Math.round(recoveryMinutes),
    overlapAdjustmentMinutes: Math.round(overlapAdjustmentMinutes),
    grossWeeklyMinutes,
    calculatedWeeklyMinutes,
  };

  return {
    calculatedWeeklyMinutes,
    confirmedWeeklyMinutes: calculatedWeeklyMinutes,
    isUserAdjusted: false,
    breakdown,
    notes: '',
  };
}

export function recalculateAvailabilityKeepingConfirmation(
  previous: AvailabilityAssessment,
  workStudy: WorkStudyCommitment[],
  responsibilities: EssentialResponsibility[],
  sleepRecovery: SleepRecoveryEnergy,
): AvailabilityAssessment {
  const next = calculateAvailability(workStudy, responsibilities, sleepRecovery);
  if (previous.isUserAdjusted) {
    return {
      ...next,
      confirmedWeeklyMinutes: previous.confirmedWeeklyMinutes,
      isUserAdjusted: true,
      notes: previous.notes,
    };
  }
  return { ...next, notes: previous.notes };
}

export function recalculateAvailabilityAfterUpstreamEdit(
  previous: AvailabilityAssessment,
  workStudy: WorkStudyCommitment[],
  responsibilities: EssentialResponsibility[],
  sleepRecovery: SleepRecoveryEnergy,
): AvailabilityAssessment {
  const next = calculateAvailability(workStudy, responsibilities, sleepRecovery);
  return { ...next, notes: previous.notes };
}

export function hasAvailabilityInputs(
  sleepByDay: SleepRecoveryEnergy['sleepByDay'],
): boolean {
  return DAYS_OF_WEEK.some((day) => {
    const s = sleepByDay[day];
    return Boolean(s?.bedtime?.trim() && s?.wakeTime?.trim());
  });
}
