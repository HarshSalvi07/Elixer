import { POSTGRES_INTEGER_MAX } from './workloadEstimation.types';

const MINUTES_PER_HOUR = 60;
const HOURS_INPUT = /^(?:\d+(?:\.\d*)?|\.\d+)$/;

export function hoursToMinutes(hours: number): number {
  return Math.round(hours * MINUTES_PER_HOUR);
}

export function minutesToHours(minutes: number): number {
  return minutes / MINUTES_PER_HOUR;
}

export function parseHoursToMinutes(value: string): number | null {
  const trimmed = value.trim();
  if (!HOURS_INPUT.test(trimmed)) return null;

  const hours = Number(trimmed);
  if (!Number.isFinite(hours) || hours < 0) return null;

  const minutes = hoursToMinutes(hours);
  if (!Number.isSafeInteger(minutes) || minutes < 0 || minutes > POSTGRES_INTEGER_MAX) {
    return null;
  }
  return minutes;
}

function formatHours(minutes: number): string {
  const hours = minutesToHours(minutes);
  if (Number.isInteger(hours)) return String(hours);
  return hours.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
}

export function formatHoursInput(minutes: number): string {
  return formatHours(minutes);
}

export function formatWeeklyHours(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes)) return '—';
  return `${formatHours(minutes)} hr/wk`;
}

export function formatHoursDuration(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes)) return '—';
  return `${formatHours(minutes)} hr`;
}
