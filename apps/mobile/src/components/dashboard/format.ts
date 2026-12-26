import { getOnboardingStage } from '@/services/onboarding/onboarding.service';
import type { UserProfile } from '@/services/profile/profile.service';

export type JourneyStageStatus =
  | 'complete'
  | 'current'
  | 'upcoming'
  | 'unknown';

export type JourneyStage = {
  key: string;
  label: string;
  status: JourneyStageStatus;
};

const JOURNEY_STAGES: ReadonlyArray<Pick<JourneyStage, 'key' | 'label'>> = [
  { key: 'foundation', label: 'Personal Foundation' },
  { key: 'poi-selection', label: 'POI Selection' },
<<<<<<< HEAD
  { key: 'schedule', label: 'Weekly Schedule' },
  { key: 'capacity', label: 'Workload Calibration' },
  { key: 'finalize', label: 'Finalize Areas of Growth' },
=======
  { key: 'capacity-assessment', label: 'Capacity Assessment' },
  { key: 'plan-review', label: 'Review & Confirm Plan' },
>>>>>>> a045035ccf25de994f00d76bb4cee53460d0ab14
];

/**
 * Builds the roadmap stages from persisted onboarding state only.
 *
<<<<<<< HEAD
 * Only Personal Foundation and POI Selection can become complete, and only
 * through `completed_stage`. When the profile could not be loaded, every
 * stage is reported as unknown instead of being guessed.
=======
 * Completion is derived from `completed_stage`, which is advanced after each
 * onboarding milestone. When the profile could not be loaded, every stage is
 * reported as unknown instead of being guessed.
>>>>>>> a045035ccf25de994f00d76bb4cee53460d0ab14
 */
export function buildJourneyStages(
  profile: UserProfile | null,
  dataReady: boolean,
): JourneyStage[] {
  if (!dataReady) {
    return JOURNEY_STAGES.map((stage) => ({ ...stage, status: 'unknown' }));
  }

  const stage = getOnboardingStage(profile);

  const statuses: JourneyStageStatus[] =
    stage === 'complete'
<<<<<<< HEAD
      ? ['complete', 'complete', 'upcoming', 'upcoming', 'upcoming']
      : stage === 'poi-selection'
        ? ['complete', 'current', 'upcoming', 'upcoming', 'upcoming']
        : ['current', 'upcoming', 'upcoming', 'upcoming', 'upcoming'];
=======
      ? ['complete', 'complete', 'complete', 'complete']
      : stage === 'capacity-review'
        ? ['complete', 'complete', 'complete', 'current']
        : stage === 'capacity-assessment'
          ? ['complete', 'complete', 'current', 'upcoming']
          : stage === 'poi-selection'
            ? ['complete', 'current', 'upcoming', 'upcoming']
            : ['current', 'upcoming', 'upcoming', 'upcoming'];
>>>>>>> a045035ccf25de994f00d76bb4cee53460d0ab14

  return JOURNEY_STAGES.map((stageItem, index) => ({
    ...stageItem,
    status: statuses[index],
  }));
}

export function getGreeting(date: Date = new Date()): string {
  const hour = date.getHours();

  if (hour < 12) {
    return 'Good morning';
  }

  if (hour < 18) {
    return 'Good afternoon';
  }

  return 'Good evening';
}

export function getDisplayName(
  preferredName?: string | null,
  email?: string | null,
): string {
  const trimmedName = preferredName?.trim();

  if (trimmedName) {
    return trimmedName;
  }

  const localPart = email?.split('@')[0]?.trim();

  if (localPart) {
    return localPart.charAt(0).toUpperCase() + localPart.slice(1);
  }

  return 'there';
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);

  if (parts.length === 0) {
    return '?';
  }

  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }

  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function formatHeaderDate(date: Date = new Date()): string {
  return date.toLocaleDateString(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
}

/**
 * Returns the seven dates of the current week, starting Monday.
 */
export function getCurrentWeek(date: Date = new Date()): Date[] {
  const start = new Date(date);
  const day = start.getDay();
  const diff = day === 0 ? -6 : 1 - day;

  start.setDate(start.getDate() + diff);
  start.setHours(0, 0, 0, 0);

  return Array.from({ length: 7 }, (_, index) => {
    const current = new Date(start);
    current.setDate(start.getDate() + index);
    return current;
  });
}

export function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export function formatShortDate(date: Date): string {
  return date.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
  });
}
