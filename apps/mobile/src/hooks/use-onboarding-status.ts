import { useCallback, useEffect, useRef, useState } from 'react';

import { useAuth } from '@/providers/AuthProvider';
import {
  getOnboardingStage,
  type OnboardingStage,
} from '@/services/onboarding/onboarding.service';
import {
  getUserProfile,
  type UserProfile,
} from '@/services/profile/profile.service';

export type OnboardingStatusState =
  | 'loading'
  | 'unauthenticated'
  | 'error'
  | 'ready';

export type OnboardingStatus = {
  status: OnboardingStatusState;
  profile: UserProfile | null;
  stage: OnboardingStage | null;
  error: string | null;
  refresh: () => void;
};

export function useOnboardingStatus(): OnboardingStatus {
  const { user, loading: authLoading } = useAuth();
  const userId = user?.id;

  const [loaded, setLoaded] = useState<{
    user: NonNullable<typeof user>;
    profile: UserProfile | null;
    error: string | null;
  } | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const requestIdRef = useRef(0);

  useEffect(() => {
    if (authLoading || !user || !userId) {
      requestIdRef.current += 1;
      return;
    }

    let active = true;
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;

    getUserProfile(userId)
      .then((result) => {
        if (!active || requestId !== requestIdRef.current) {
          return;
        }

        setLoaded({ user, profile: result, error: null });
      })
      .catch((loadError) => {
        if (!active || requestId !== requestIdRef.current) {
          return;
        }

        console.error('Onboarding status load error:', loadError);
        setLoaded({
          user,
          profile: null,
          error: 'We could not load your onboarding progress. Please try again.',
        });
      });

    return () => {
      active = false;
    };
  }, [authLoading, user, userId, refreshKey]);

  const refresh = useCallback(() => {
    setLoaded(null);
    setRefreshKey((current) => current + 1);
  }, []);

  const currentLoaded =
    user && loaded?.user === user ? loaded : null;
  const isStatusLoading = authLoading || (Boolean(userId) && !currentLoaded);
  const currentError = currentLoaded?.error ?? null;

  let status: OnboardingStatusState;

  if (isStatusLoading) {
    status = 'loading';
  } else if (!userId) {
    status = 'unauthenticated';
  } else if (currentError) {
    status = 'error';
  } else {
    status = 'ready';
  }

  const resolvedProfile = currentLoaded?.profile ?? null;

  return {
    status,
    profile: resolvedProfile,
    stage: status === 'ready' ? getOnboardingStage(resolvedProfile) : null,
    error: currentError,
    refresh,
  };
}
