import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';

import { useAuth } from '@/providers/AuthProvider';
import { getUserPOISelections } from '@/services/poi/poi.service';
import type { UserPoiSelectionWithCatalogue } from '@/services/poi/poi.types';
import {
  getUserProfile,
  type UserProfile,
} from '@/services/profile/profile.service';

type SnapshotResults = [
  PromiseSettledResult<UserProfile | null>,
  PromiseSettledResult<UserPoiSelectionWithCatalogue[]>,
];

export type DashboardData = {
  profile: UserProfile | null;
  selections: UserPoiSelectionWithCatalogue[];
  loading: boolean;
  hasLoaded: boolean;
  profileError: string | null;
  poiError: string | null;
  poiLoaded: boolean;
  reload: () => void;
};

export function useDashboardData(): DashboardData {
  const { user } = useAuth();
  const userId = user?.id;

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [selections, setSelections] = useState<UserPoiSelectionWithCatalogue[]>(
    [],
  );
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [poiError, setPoiError] = useState<string | null>(null);
  const [poiLoaded, setPoiLoaded] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  const requestIdRef = useRef(0);
  const mountedRef = useRef(true);
  const didInitialFocusRef = useRef(false);
  const lastUserIdRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
    };
  }, []);

  const applySnapshot = useCallback((results: SnapshotResults) => {
    const [profileResult, selectionsResult] = results;

    setProfileError(null);
    setPoiError(null);

    if (profileResult.status === 'fulfilled') {
      setProfile(profileResult.value);
    } else {
      console.error('Dashboard profile load error:', profileResult.reason);
      setProfile(null);
      setProfileError(
        'We could not load your profile. Pull to refresh or try again.',
      );
    }

    if (selectionsResult.status === 'fulfilled') {
      setSelections(selectionsResult.value);
      setPoiLoaded(true);
    } else {
      console.error('Dashboard POI load error:', selectionsResult.reason);
      setSelections([]);
      setPoiLoaded(false);
      setPoiError(
        'We could not load your areas of interest. Please try again.',
      );
    }
  }, []);

  const run = useCallback(async () => {
    if (!userId) {
      return;
    }

    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;

    const results: SnapshotResults = await Promise.allSettled([
      getUserProfile(userId),
      getUserPOISelections(userId),
    ]);

    if (requestId !== requestIdRef.current || !mountedRef.current) {
      return;
    }

    applySnapshot(results);
    setLoading(false);
    setHasLoaded(true);
  }, [userId, applySnapshot]);

  useEffect(() => {
    if (lastUserIdRef.current !== userId) {
      lastUserIdRef.current = userId;
      setProfile(null);
      setSelections([]);
      setPoiLoaded(false);
      setProfileError(null);
      setPoiError(null);
      setHasLoaded(false);
      setLoading(true);
    }

    if (!userId) {
      requestIdRef.current += 1;
      return;
    }

    void run();
  }, [run, refreshKey, userId]);

  useFocusEffect(
    useCallback(() => {
      if (!didInitialFocusRef.current) {
        didInitialFocusRef.current = true;
        return;
      }

      void run();
    }, [run]),
  );

  const reload = useCallback(() => {
    setLoading(true);
    setProfileError(null);
    setPoiError(null);
    setRefreshKey((current) => current + 1);
  }, []);

  return {
    profile,
    selections,
    loading: userId ? loading : false,
    hasLoaded: userId ? hasLoaded : true,
    profileError,
    poiError,
    poiLoaded,
    reload,
  };
}
