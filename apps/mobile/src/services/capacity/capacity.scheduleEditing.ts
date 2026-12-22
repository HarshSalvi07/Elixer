import type { DayOfWeek, SleepDaySchedule, WorkStudyCommitment } from './capacity.types';
import { DAYS_OF_WEEK } from './capacity.types';
import { clamp, parseNonNegativeNumber, parseTimeToMinutes } from './capacity.time';

export type SleepPickerParts = {
  hour: number;
  minute: number;
  meridiem: 'AM' | 'PM';
};

export type DurationParts = {
  hours: number;
  minutes: number;
};

const MINUTES_PER_DAY = 24 * 60;
export const MAX_WEEKLY_MINUTES = 168 * 60;
const FALLBACK_SLEEP_PARTS: SleepPickerParts = { hour: 12, minute: 0, meridiem: 'AM' };

function normalizeMaxMinutes(maxMinutes: number): number {
  if (!Number.isFinite(maxMinutes)) return MINUTES_PER_DAY;
  return Math.max(0, Math.round(maxMinutes));
}

export function formatClockTime(value: string): string | null {
  if (parseTimeToMinutes(value) === null) return null;
  const parts = sleepTimeToPickerParts(value);
  return `${parts.hour}:${String(parts.minute).padStart(2, '0')} ${parts.meridiem}`;
}

export function hoursStringToMinutes(value: string): number | null {
  const hours = parseNonNegativeNumber(value);
  if (hours === null) return null;
  return Math.round(hours * 60);
}

export function minutesToHoursString(minutes: number): string {
  if (!Number.isFinite(minutes)) return '';
  const safe = Math.max(0, Math.round(minutes));
  const hours = safe / 60;
  if (Number.isInteger(hours)) return String(hours);
  return String(Number(hours.toFixed(10)));
}

export function sleepTimeToPickerParts(value: string): SleepPickerParts {
  const minutes = parseTimeToMinutes(value);
  if (minutes === null) return { ...FALLBACK_SLEEP_PARTS };

  const hour12 = minutes % (12 * 60);
  const hour = Math.floor(hour12 / 60) || 12;
  return {
    hour,
    minute: minutes % 60,
    meridiem: minutes < 12 * 60 ? 'AM' : 'PM',
  };
}

export function pickerPartsToSleepTime(parts: SleepPickerParts): string {
  const hour = clamp(Math.round(parts.hour), 1, 12);
  const minute = clamp(Math.round(parts.minute), 0, 59);
  const hours24 =
    parts.meridiem === 'AM'
      ? hour === 12
        ? 0
        : hour
      : hour === 12
        ? 12
        : hour + 12;

  return `${String(hours24).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

export function variableCommitmentWeeklyMinutes(
  commitment: Pick<
    WorkStudyCommitment,
    'variableMinutesPerOccurrence' | 'variableWeeklyHours' | 'variableKnownDays'
  >,
): number | null {
  if (commitment.variableMinutesPerOccurrence !== undefined) {
    const minutes = parseNonNegativeNumber(commitment.variableMinutesPerOccurrence);
    if (minutes === null) return null;
    return minutes * new Set(commitment.variableKnownDays).size;
  }
  const hours = parseNonNegativeNumber(commitment.variableWeeklyHours);
  return hours === null ? null : hours * 60;
}

export function minutesToDurationParts(
  minutes: number,
  maxMinutes = MINUTES_PER_DAY,
): DurationParts {
  const max = normalizeMaxMinutes(maxMinutes);
  const safe = Number.isFinite(minutes) ? clamp(Math.round(minutes), 0, max) : 0;
  return { hours: Math.floor(safe / 60), minutes: safe % 60 };
}

export function durationPartsToMinutes(
  parts: DurationParts,
  minMinutes = 0,
  maxMinutes = MINUTES_PER_DAY,
): number {
  const max = normalizeMaxMinutes(maxMinutes);
  const hours = clamp(Math.round(parts.hours), 0, Math.floor(max / 60));
  const minutes = clamp(Math.round(parts.minutes), 0, 59);
  const total = Math.min(hours * 60 + minutes, max);
  const minimum = clamp(Number.isFinite(minMinutes) ? Math.round(minMinutes) : 0, 0, max);
  return Math.max(minimum, total);
}

export function copySleepScheduleToAllDays(
  sleepByDay: Record<DayOfWeek, SleepDaySchedule>,
  sourceDay: DayOfWeek,
): Record<DayOfWeek, SleepDaySchedule> {
  const source = sleepByDay[sourceDay];

  return DAYS_OF_WEEK.reduce<Record<DayOfWeek, SleepDaySchedule>>((acc, day) => {
    const current = sleepByDay[day];
    acc[day] = {
      day,
      bedtime: source?.bedtime ?? current?.bedtime ?? '23:00',
      wakeTime: source?.wakeTime ?? current?.wakeTime ?? '07:00',
    };
    return acc;
  }, {} as Record<DayOfWeek, SleepDaySchedule>);
}
