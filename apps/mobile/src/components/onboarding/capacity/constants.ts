import type {
  DayOfWeek,
  DayCommitmentSchedule,
  EnergyPatterns,
  EssentialResponsibility,
  SleepDaySchedule,
  SleepRecoveryEnergy,
  WorkStudyCommitment,
} from '@/services/capacity/capacity.types';
import { DAYS_OF_WEEK } from '@/services/capacity/capacity.types';

export const DAY_SHORT_LABELS: Record<DayOfWeek, string> = {
  monday: 'Mon',
  tuesday: 'Tue',
  wednesday: 'Wed',
  thursday: 'Thu',
  friday: 'Fri',
  saturday: 'Sat',
  sunday: 'Sun',
};

export function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function emptyDaySchedules(): DayCommitmentSchedule[] {
  return DAYS_OF_WEEK.map((day) => ({
    day,
    enabled: false,
    startTime: '09:00',
    endTime: '17:00',
    isOvernight: false,
  }));
}

export function emptyCommitment(type: WorkStudyCommitment['type'] = 'work'): WorkStudyCommitment {
  return {
    id: makeId('commitment'),
    type,
    label: '',
    mode: 'fixed',
    daySchedules: emptyDaySchedules(),
    variableWeeklyHours: '',
    variableMinutesPerOccurrence: '',
    variableKnownDays: [],
    variableKnownTimesNote: '',
    notes: '',
  };
}

export function emptyResponsibility(): EssentialResponsibility {
  return {
    id: makeId('responsibility'),
    type: 'household',
    label: '',
    frequency: 'daily',
    days: [],
    approximateMinutesPerOccurrence: '',
    notes: '',
  };
}

export function emptySleepByDay(): Record<DayOfWeek, SleepDaySchedule> {
  return DAYS_OF_WEEK.reduce<Record<DayOfWeek, SleepDaySchedule>>((acc, day) => {
    acc[day] = { day, bedtime: '23:00', wakeTime: '07:00' };
    return acc;
  }, {} as Record<DayOfWeek, SleepDaySchedule>);
}

export function emptyEnergy(): EnergyPatterns {
  return { morning: '', afternoon: '', evening: '', night: '' };
}

export function emptySleepRecoveryEnergy(): SleepRecoveryEnergy {
  return {
    sleepByDay: emptySleepByDay(),
    recoveryMinutesPerDay: '',
    recoveryActivities: '',
    energy: emptyEnergy(),
  };
}
