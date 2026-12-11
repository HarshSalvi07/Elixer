export const ONBOARDING_PREVIEW_BANNER = 'Dev preview — changes are not saved.';

export function isOnboardingPreview(
  preview: string | string[] | undefined,
): boolean {
  return __DEV__ === true && preview === '1';
}
