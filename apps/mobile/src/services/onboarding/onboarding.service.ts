import type { UserProfile } from '@/services/profile/profile.service';

export const ONBOARDING_STAGE = {
  PERSONAL_FOUNDATION: 1,
  POI_SELECTION: 2,
  CAPACITY_ASSESSMENT: 3,
  COMPLETE: 4,
} as const;

export type OnboardingStage =
  | 'personal-foundation'
  | 'poi-selection'
  | 'capacity-assessment'
  | 'capacity-review'
  | 'complete';

export function getOnboardingStage(
  profile: UserProfile | null,
): OnboardingStage {
  if (!profile) {
    return 'personal-foundation';
  }

  if (profile.completed_stage >= ONBOARDING_STAGE.COMPLETE) {
    return 'complete';
  }

  if (profile.completed_stage >= ONBOARDING_STAGE.CAPACITY_ASSESSMENT) {
    return 'capacity-review';
  }

  if (profile.completed_stage >= ONBOARDING_STAGE.POI_SELECTION) {
    return 'capacity-assessment';
  }

  if (profile.completed_stage >= ONBOARDING_STAGE.PERSONAL_FOUNDATION) {
    return 'poi-selection';
  }

  return 'personal-foundation';
}
