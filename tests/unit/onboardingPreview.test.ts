import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  getOnboardingPreviewAccess,
  isOnboardingPreview,
} from '@/lib/onboarding-preview';

describe('onboarding preview access', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('production', () => {
    beforeEach(() => {
      vi.stubGlobal('__DEV__', false);
    });

    it('redirects preview=1 routes instead of enabling preview or opening a writable form', () => {
      expect(getOnboardingPreviewAccess('1')).toBe('redirect');
      expect(isOnboardingPreview('1')).toBe(false);
    });

    it('redirects repeated preview=1 query parameters', () => {
      expect(getOnboardingPreviewAccess(['1', '1'])).toBe('redirect');
    });

    it('leaves routes without preview=1 on normal onboarding navigation', () => {
      expect(getOnboardingPreviewAccess(undefined)).toBe('normal');
      expect(getOnboardingPreviewAccess('0')).toBe('normal');
    });
  });

  describe('development', () => {
    beforeEach(() => {
      vi.stubGlobal('__DEV__', true);
    });

    it('enables preview only when preview=1 is supplied', () => {
      expect(getOnboardingPreviewAccess('1')).toBe('preview');
      expect(isOnboardingPreview('1')).toBe(true);
    });

    it('keeps preview disabled for missing or other preview values', () => {
      for (const value of [undefined, '', '0', 'true', ['0']] as Array<string | string[] | undefined>) {
        expect(getOnboardingPreviewAccess(value)).toBe('normal');
        expect(isOnboardingPreview(value)).toBe(false);
      }
    });
  });
});
