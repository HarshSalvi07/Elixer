import type { DayOfWeek } from '@/services/capacity/capacity.types';
import { DAYS_OF_WEEK } from '@/services/capacity/capacity.types';
import type {
  WorkloadInputEntry,
  WorkloadInputRecord,
} from './workloadEstimationPersistence.types';
import type { WorkloadInputSpec } from './workloadEstimation.types';

export const WORKLOAD_SCHEDULE_KEY_PREFIX = '__schedule.';
export const WORKLOAD_SCHEDULE_MINUTES_KEY = '__schedule.minutes_per_occurrence';
export const MAX_WORKLOAD_SCHEDULE_MINUTES_PER_OCCURRENCE = 24 * 60;

export const WORKLOAD_SCHEDULE_DAY_KEYS: Record<DayOfWeek, string> = {
  monday: '__schedule.day_monday',
  tuesday: '__schedule.day_tuesday',
  wednesday: '__schedule.day_wednesday',
  thursday: '__schedule.day_thursday',
  friday: '__schedule.day_friday',
  saturday: '__schedule.day_saturday',
  sunday: '__schedule.day_sunday',
};

export const WORKLOAD_SCHEDULE_KEYS = [
  WORKLOAD_SCHEDULE_MINUTES_KEY,
  ...DAYS_OF_WEEK.map((day) => WORKLOAD_SCHEDULE_DAY_KEYS[day]),
] as const;

const DAY_SHORT_LABELS: Record<DayOfWeek, string> = {
  monday: 'Mon',
  tuesday: 'Tue',
  wednesday: 'Wed',
  thursday: 'Thu',
  friday: 'Fri',
  saturday: 'Sat',
  sunday: 'Sun',
};

export type WorkloadScheduleDraft = {
  minutesPerOccurrence: number | null;
  days: DayOfWeek[];
  touched: boolean;
};

export type WorkloadScheduleDrafts = Record<string, WorkloadScheduleDraft>;

export type WorkloadScheduleValidation =
  | {
      ok: true;
      minutesPerOccurrence: number;
      days: DayOfWeek[];
      weeklyMinutes: number;
    }
  | { ok: false; error: string };

export function isReservedWorkloadScheduleInputKey(inputKey: string): boolean {
  return inputKey.startsWith(WORKLOAD_SCHEDULE_KEY_PREFIX);
}

export function validateWorkloadScheduleDraft(
  draft: WorkloadScheduleDraft,
  subject = 'this area',
): WorkloadScheduleValidation {
  const minutes = draft.minutesPerOccurrence;
  if (
    minutes === null ||
    typeof minutes !== 'number' ||
    !Number.isInteger(minutes) ||
    minutes < 0 ||
    minutes > MAX_WORKLOAD_SCHEDULE_MINUTES_PER_OCCURRENCE
  ) {
    return {
      ok: false,
      error: `Choose how long ${subject} takes each time.`,
    };
  }

  const selected = new Set(draft.days);
  const days = DAYS_OF_WEEK.filter((day) => selected.has(day));
  if (days.length === 0) {
    return {
      ok: false,
      error: `Choose at least one day each week for ${subject}.`,
    };
  }

  return {
    ok: true,
    minutesPerOccurrence: minutes,
    days,
    weeklyMinutes: minutes * days.length,
  };
}

export function formatScheduleDuration(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  const hours = Math.floor(safe / 60);
  const remainingMinutes = safe % 60;
  if (hours === 0) return `${remainingMinutes} min`;
  if (remainingMinutes === 0) return `${hours} hr`;
  return `${hours} hr ${remainingMinutes} min`;
}

export function formatWorkloadScheduleSummary(draft: WorkloadScheduleDraft): string | null {
  const validation = validateWorkloadScheduleDraft(draft);
  if (!validation.ok) return null;
  const days = validation.days.map((day) => DAY_SHORT_LABELS[day]).join(', ');
  return `${formatScheduleDuration(validation.minutesPerOccurrence)} × ${days} = ${formatScheduleDuration(validation.weeklyMinutes)} per week`;
}

function minutesSpec(): WorkloadInputSpec {
  return {
    key: WORKLOAD_SCHEDULE_MINUTES_KEY,
    label: 'Minutes per occurrence',
    kind: 'non_negative_integer',
    min: 0,
    max: MAX_WORKLOAD_SCHEDULE_MINUTES_PER_OCCURRENCE,
  };
}

function daySpec(day: DayOfWeek): WorkloadInputSpec {
  return {
    key: WORKLOAD_SCHEDULE_DAY_KEYS[day],
    label: `${day} selected`,
    kind: 'boolean',
  };
}

export function buildWorkloadScheduleInputEntries(params: {
  poiId: string;
  schedule: WorkloadScheduleDraft;
}): WorkloadInputEntry[] {
  const validation = validateWorkloadScheduleDraft(params.schedule);
  if (!validation.ok) {
    throw new Error(validation.error);
  }

  const base = {
    poiId: params.poiId,
    ruleKey: null,
    ruleVersion: null,
    createdAt: null,
    updatedAt: null,
  };
  const entries: WorkloadInputEntry[] = [
    {
      ...base,
      inputKey: WORKLOAD_SCHEDULE_MINUTES_KEY,
      inputKind: 'non_negative_integer',
      value: validation.minutesPerOccurrence,
      spec: minutesSpec(),
    },
  ];
  for (const day of DAYS_OF_WEEK) {
    entries.push({
      ...base,
      inputKey: WORKLOAD_SCHEDULE_DAY_KEYS[day],
      inputKind: 'boolean',
      value: validation.days.includes(day),
      spec: daySpec(day),
    });
  }
  return entries;
}

export function parseStoredWorkloadSchedule(params: {
  records: readonly WorkloadInputRecord[];
  expectedWeeklyMinutes?: number;
}): WorkloadScheduleDraft | null {
  const reserved = params.records.filter(
    (record) =>
      typeof record.inputKey === 'string' &&
      isReservedWorkloadScheduleInputKey(record.inputKey),
  );
  if (reserved.length !== WORKLOAD_SCHEDULE_KEYS.length) {
    return null;
  }

  const knownKeys = new Set<string>(WORKLOAD_SCHEDULE_KEYS);
  const byKey = new Map<string, WorkloadInputRecord>();
  for (const record of reserved) {
    if (!knownKeys.has(record.inputKey) || byKey.has(record.inputKey)) {
      return null;
    }
    byKey.set(record.inputKey, record);
  }

  const minutesRecord = byKey.get(WORKLOAD_SCHEDULE_MINUTES_KEY);
  if (
    !minutesRecord ||
    minutesRecord.inputKind !== 'non_negative_integer' ||
    typeof minutesRecord.value !== 'number' ||
    !Number.isInteger(minutesRecord.value) ||
    minutesRecord.value < 0 ||
    minutesRecord.value > MAX_WORKLOAD_SCHEDULE_MINUTES_PER_OCCURRENCE
  ) {
    return null;
  }

  const days: DayOfWeek[] = [];
  for (const day of DAYS_OF_WEEK) {
    const record = byKey.get(WORKLOAD_SCHEDULE_DAY_KEYS[day]);
    if (
      !record ||
      record.inputKind !== 'boolean' ||
      typeof record.value !== 'boolean'
    ) {
      return null;
    }
    if (record.value) days.push(day);
  }
  if (days.length === 0) return null;

  const weeklyMinutes = minutesRecord.value * days.length;
  if (
    params.expectedWeeklyMinutes !== undefined &&
    weeklyMinutes !== params.expectedWeeklyMinutes
  ) {
    return null;
  }

  return {
    minutesPerOccurrence: minutesRecord.value,
    days,
    touched: false,
  };
}
