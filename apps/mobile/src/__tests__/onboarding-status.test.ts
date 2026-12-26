/// <reference types="jest" />

import {
  ONBOARDING_STAGE,
  getOnboardingRoute,
  getOnboardingStage,
} from '@/services/onboarding/onboarding.service';
import type { UserProfile } from '@/services/profile/profile.service';

function buildProfile(completedStage: number): UserProfile {
  return {
    user_id: 'user-1',
    preferred_name: 'Alex',
    age: 30,
    gender: null,
    height_cm: null,
    weight_kg: 70,
    completed_stage: completedStage,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  };
}

describe('onboarding status resolver', () => {
  it('treats a missing profile as personal foundation', () => {
    expect(getOnboardingStage(null)).toBe('personal-foundation');
  });

  it('treats completed_stage 0 as personal foundation', () => {
    expect(getOnboardingStage(buildProfile(0))).toBe('personal-foundation');
  });

  it('treats completed personal foundation as POI selection', () => {
    expect(
      getOnboardingStage(buildProfile(ONBOARDING_STAGE.PERSONAL_FOUNDATION)),
    ).toBe('poi-selection');
  });

  it('treats completed POI selection as complete', () => {
    expect(
      getOnboardingStage(buildProfile(ONBOARDING_STAGE.POI_SELECTION)),
    ).toBe('complete');
  });

  it('treats future stages as complete', () => {
    expect(getOnboardingStage(buildProfile(5))).toBe('complete');
  });

  it('maps every stage to its route', () => {
    expect(getOnboardingRoute('personal-foundation')).toBe(
      '/(onboarding)/personal-foundation',
    );
    expect(getOnboardingRoute('poi-selection')).toBe(
      '/(onboarding)/poi-selection',
    );
    expect(getOnboardingRoute('complete')).toBe('/(tabs)');
  });
});
