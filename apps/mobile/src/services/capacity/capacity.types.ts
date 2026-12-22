export const DAYS_OF_WEEK = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
] as const;

export type DayOfWeek = (typeof DAYS_OF_WEEK)[number];

export const DAY_LABELS: Record<DayOfWeek, string> = {
  monday: 'Monday',
  tuesday: 'Tuesday',
  wednesday: 'Wednesday',
  thursday: 'Thursday',
  friday: 'Friday',
  saturday: 'Saturday',
  sunday: 'Sunday',
};

export type CommitmentType = 'work' | 'study';
export type ScheduleMode = 'fixed' | 'variable';

export type DayCommitmentSchedule = {
  day: DayOfWeek;
  enabled: boolean;
  startTime: string; // HH:mm, 24h
  endTime: string; // HH:mm, 24h
  isOvernight: boolean; // true when block ends the next day; associated with starting day
};

export type WorkStudyCommitment = {
  id: string;
  type: CommitmentType;
  label: string;
  mode: ScheduleMode;
  daySchedules: DayCommitmentSchedule[];
  variableWeeklyHours: string; // legacy user-entered weekly hours; stored as string for draft friendliness
  variableMinutesPerOccurrence?: string; // per-occurrence minutes; present switches variable mode to day-based calculation
  variableKnownDays: DayOfWeek[];
  variableKnownTimesNote: string;
  notes: string;
};

export type ResponsibilityType =
  | 'household'
  | 'family'
  | 'caregiving'
  | 'commuting'
  | 'other';

export type ResponsibilityFrequency =
  | 'daily'
  | 'weekdays'
  | 'weekends'
  | 'weekly'
  | 'custom';

export type EssentialResponsibility = {
  id: string;
  type: ResponsibilityType;
  label: string;
  frequency: ResponsibilityFrequency;
  days: DayOfWeek[];
  approximateMinutesPerOccurrence: string;
  notes: string;
};

export type SleepDaySchedule = {
  day: DayOfWeek;
  bedtime: string; // HH:mm
  wakeTime: string; // HH:mm
};

export type EnergyLevel = 'high' | 'medium' | 'low' | 'fatigued' | 'variable';

export type EnergyPeriod = 'morning' | 'afternoon' | 'evening' | 'night';

export type EnergyPatterns = Record<EnergyPeriod, EnergyLevel | ''>;

export type SleepRecoveryEnergy = {
  sleepByDay: Record<DayOfWeek, SleepDaySchedule>;
  recoveryMinutesPerDay: string;
  recoveryActivities: string;
  energy: EnergyPatterns;
};

export type AvailabilityBreakdown = {
  workStudyMinutes: number;
  essentialResponsibilityMinutes: number;
  sleepMinutes: number;
  recoveryMinutes: number;
  overlapAdjustmentMinutes: number;
  grossWeeklyMinutes: number;
  calculatedWeeklyMinutes: number;
};

export type AvailabilityAssessment = {
  calculatedWeeklyMinutes: number | null;
  confirmedWeeklyMinutes: number | null;
  isUserAdjusted: boolean;
  breakdown: AvailabilityBreakdown | null;
  notes: string;
};

export type SustainabilityRating =
  | 'very_sustainable'
  | 'sustainable'
  | 'moderately_sustainable'
  | 'difficult_to_sustain'
  | 'not_sustainable';

export type SustainableWorkload = {
  additionalWeeklyHours: string;
  sustainabilityRating: SustainabilityRating | '';
};

export type CapacityAssessmentStatus = 'draft' | 'completed';

export type CapacityAssessment = {
  user_id: string;
  status: CapacityAssessmentStatus;
  timezone: string | null;
  work_study_commitments: WorkStudyCommitment[];
  essential_responsibilities: EssentialResponsibility[];
  sleep_recovery_energy: SleepRecoveryEnergy;
  availability: AvailabilityAssessment;
  sustainable_workload: SustainableWorkload;
  multitasking_rating: number | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
};

export type CapacityAssessmentInput = {
  status: CapacityAssessmentStatus;
  timezone: string | null;
  work_study_commitments: WorkStudyCommitment[];
  essential_responsibilities: EssentialResponsibility[];
  sleep_recovery_energy: SleepRecoveryEnergy;
  availability: AvailabilityAssessment;
  sustainable_workload: SustainableWorkload;
  multitasking_rating: number | null;
  completed_at: string | null;
};

export const SUSTAINABILITY_OPTIONS: {
  value: SustainabilityRating;
  label: string;
}[] = [
  { value: 'very_sustainable', label: 'Very sustainable' },
  { value: 'sustainable', label: 'Sustainable' },
  { value: 'moderately_sustainable', label: 'Moderately sustainable' },
  { value: 'difficult_to_sustain', label: 'Difficult to sustain' },
  { value: 'not_sustainable', label: 'Not sustainable' },
];

export const ENERGY_OPTIONS: { value: EnergyLevel; label: string }[] = [
  { value: 'high', label: 'High' },
  { value: 'medium', label: 'Medium' },
  { value: 'low', label: 'Low' },
  { value: 'fatigued', label: 'Fatigued' },
  { value: 'variable', label: 'Variable' },
];
