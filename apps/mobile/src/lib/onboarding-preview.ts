export const ONBOARDING_PREVIEW_BANNER = 'Dev preview — changes are not saved.';

export type OnboardingPreviewAccess = 'normal' | 'preview' | 'redirect';

export function getOnboardingPreviewAccess(
  preview: string | string[] | undefined,
): OnboardingPreviewAccess {
  const requested =
    preview === '1' || (Array.isArray(preview) && preview.includes('1'));
  if (!requested) return 'normal';
  return __DEV__ === true ? 'preview' : 'redirect';
}

export function isOnboardingPreview(
  preview: string | string[] | undefined,
): boolean {
  return getOnboardingPreviewAccess(preview) === 'preview';
}
