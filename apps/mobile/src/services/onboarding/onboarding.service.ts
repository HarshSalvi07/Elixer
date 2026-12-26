import type { UserProfile } from '@/services/profile/profile.service';

export const ONBOARDING_STAGE = {
  PERSONAL_FOUNDATION: 1,
  POI_SELECTION: 2,
<<<<<<< HEAD
=======
  CAPACITY_ASSESSMENT: 3,
  COMPLETE: 4,
>>>>>>> a045035ccf25de994f00d76bb4cee53460d0ab14
} as const;

export type OnboardingStage =
  | 'personal-foundation'
  | 'poi-selection'
<<<<<<< HEAD
  | 'complete';

export type OnboardingRoute =
  | '/(onboarding)/personal-foundation'
  | '/(onboarding)/poi-selection'
  | '/(tabs)';

=======
  | 'capacity-assessment'
  | 'capacity-review'
  | 'complete';

>>>>>>> a045035ccf25de994f00d76bb4cee53460d0ab14
export function getOnboardingStage(
  profile: UserProfile | null,
): OnboardingStage {
  if (!profile) {
    return 'personal-foundation';
  }

<<<<<<< HEAD
  if (profile.completed_stage >= ONBOARDING_STAGE.POI_SELECTION) {
    return 'complete';
  }

=======
  if (profile.completed_stage >= ONBOARDING_STAGE.COMPLETE) {
    return 'complete';
  }

  if (profile.completed_stage >= ONBOARDING_STAGE.CAPACITY_ASSESSMENT) {
    return 'capacity-review';
  }

  if (profile.completed_stage >= ONBOARDING_STAGE.POI_SELECTION) {
    return 'capacity-assessment';
  }

>>>>>>> a045035ccf25de994f00d76bb4cee53460d0ab14
  if (profile.completed_stage >= ONBOARDING_STAGE.PERSONAL_FOUNDATION) {
    return 'poi-selection';
  }

  return 'personal-foundation';
}
<<<<<<< HEAD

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
=======
>>>>>>> a045035ccf25de994f00d76bb4cee53460d0ab14
