import type { UserProfile } from '@/services/profile/profile.service';

export const ONBOARDING_STAGE = {
  PERSONAL_FOUNDATION: 1,
  POI_SELECTION: 2,
} as const;

export type OnboardingStage =
  | 'personal-foundation'
  | 'poi-selection'
  | 'complete';

export type OnboardingRoute =
  | '/(onboarding)/personal-foundation'
  | '/(onboarding)/poi-selection'
  | '/(tabs)';

export function getOnboardingStage(
  profile: UserProfile | null,
): OnboardingStage {
  if (!profile) {
    return 'personal-foundation';
  }

  if (profile.completed_stage >= ONBOARDING_STAGE.POI_SELECTION) {
    return 'complete';
  }

  if (profile.completed_stage >= ONBOARDING_STAGE.PERSONAL_FOUNDATION) {
    return 'poi-selection';
  }

  return 'personal-foundation';
}

export function getOnboardingRoute(stage: OnboardingStage): OnboardingRoute {
  switch (stage) {
    case 'complete':
      return '/(tabs)';
    case 'poi-selection':
      return '/(onboarding)/poi-selection';
    case 'personal-foundation':
    default:
      return '/(onboarding)/personal-foundation';
  }
}
