/// <reference types="jest" />

import { act, renderHook, waitFor } from '@testing-library/react-native';

import { useDashboardData } from '@/hooks/use-dashboard-data';
import { useAuth } from '@/providers/AuthProvider';
import { getUserProfile } from '@/services/profile/profile.service';
import { getUserPOISelections } from '@/services/poi/poi.service';
import type {
  UserPoiSelectionWithCatalogue,
} from '@/services/poi/poi.types';
import type { UserProfile } from '@/services/profile/profile.service';

jest.mock('expo-router', () => ({
  useFocusEffect: () => {},
}));

jest.mock('@/providers/AuthProvider', () => ({
  useAuth: jest.fn(),
}));

jest.mock('@/services/profile/profile.service', () => ({
  getUserProfile: jest.fn(),
}));

jest.mock('@/services/poi/poi.service', () => ({
  getUserPOISelections: jest.fn(),
}));

const mockUseAuth = useAuth as jest.MockedFunction<typeof useAuth>;
const mockGetUserProfile = getUserProfile as jest.MockedFunction<
  typeof getUserProfile
>;
const mockGetUserPOISelections = getUserPOISelections as jest.MockedFunction<
  typeof getUserPOISelections
>;

const profile: UserProfile = {
  user_id: 'user-1',
  preferred_name: 'Alex',
  age: 30,
  gender: null,
  height_cm: null,
  weight_kg: 70,
<<<<<<< HEAD
  completed_stage: 2,
=======
  completed_stage: 4,
>>>>>>> a045035ccf25de994f00d76bb4cee53460d0ab14
  created_at: '2026-12-13T00:00:00.000Z',
  updated_at: '2026-12-13T00:00:00.000Z',
};

const selection: UserPoiSelectionWithCatalogue = {
  id: 'selection-1',
  user_id: 'user-1',
  poi_id: 'poi-1',
  baseline: 'Beginner',
  target: 'Advanced',
  priority: 'high',
  status: 'selected',
  created_at: '2026-12-13T00:00:00.000Z',
  updated_at: '2026-12-13T00:00:00.000Z',
  poi_catalogue: {
    id: 'poi-1',
    name: 'Diet',
    description: 'Explore nutrition.',
    category: 'Health & Wellness',
    is_active: true,
    created_at: '2026-12-13T00:00:00.000Z',
    updated_at: '2026-12-13T00:00:00.000Z',
  },
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });

  return { promise, resolve, reject };
}

function authenticatedUser() {
  return {
    user: { id: 'user-1' },
    session: null,
    loading: false,
  } as ReturnType<typeof useAuth>;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockUseAuth.mockReturnValue(authenticatedUser());
  mockGetUserProfile.mockResolvedValue(profile);
  mockGetUserPOISelections.mockResolvedValue([selection]);
});

describe('useDashboardData', () => {
  it('reports loading until the first snapshot resolves', async () => {
    const profileRequest = deferred<UserProfile | null>();
    const poiRequest = deferred<UserPoiSelectionWithCatalogue[]>();

    mockGetUserProfile.mockReturnValueOnce(profileRequest.promise);
    mockGetUserPOISelections.mockReturnValueOnce(poiRequest.promise);

    const { result } = await renderHook(() => useDashboardData());

    expect(result.current.loading).toBe(true);
    expect(result.current.hasLoaded).toBe(false);

    await act(async () => {
      profileRequest.resolve(profile);
      poiRequest.resolve([selection]);
    });

    await waitFor(() => expect(result.current.hasLoaded).toBe(true));

    expect(result.current.loading).toBe(false);
    expect(result.current.profile).toEqual(profile);
    expect(result.current.selections).toEqual([selection]);
  });

  it('loads profile and POI selections for the authenticated user', async () => {
    const { result } = await renderHook(() => useDashboardData());

    await waitFor(() => expect(result.current.hasLoaded).toBe(true));

    expect(mockGetUserProfile).toHaveBeenCalledWith('user-1');
    expect(mockGetUserPOISelections).toHaveBeenCalledWith('user-1');
    expect(result.current.profileError).toBeNull();
    expect(result.current.poiError).toBeNull();
    expect(result.current.selections).toHaveLength(1);
  });

  it('keeps POI selections when the profile request fails', async () => {
    const consoleError = jest
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    mockGetUserProfile.mockRejectedValue(new Error('profile failed'));

    const { result } = await renderHook(() => useDashboardData());

    await waitFor(() => expect(result.current.hasLoaded).toBe(true));

    expect(result.current.profileError).toBe(
      'We could not load your profile. Pull to refresh or try again.',
    );
    expect(result.current.profile).toBeNull();
    expect(result.current.selections).toEqual([selection]);
    expect(result.current.poiError).toBeNull();

    consoleError.mockRestore();
  });

  it('keeps the profile when the POI request fails', async () => {
    const consoleError = jest
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    mockGetUserPOISelections.mockRejectedValue(new Error('poi failed'));

    const { result } = await renderHook(() => useDashboardData());

    await waitFor(() => expect(result.current.hasLoaded).toBe(true));

    expect(result.current.poiError).toBe(
      'We could not load your areas of interest. Please try again.',
    );
    expect(result.current.profile).toEqual(profile);
    expect(result.current.profileError).toBeNull();

    consoleError.mockRestore();
  });

  it('clears stale selections when a POI reload fails', async () => {
    const consoleError = jest
      .spyOn(console, 'error')
      .mockImplementation(() => {});

    const { result } = await renderHook(() => useDashboardData());

    await waitFor(() => expect(result.current.hasLoaded).toBe(true));
    expect(result.current.selections).toEqual([selection]);

    mockGetUserPOISelections.mockRejectedValue(new Error('poi failed'));

    await act(async () => {
      result.current.reload();
    });

    await waitFor(() => expect(result.current.poiError).not.toBeNull());

    expect(result.current.selections).toEqual([]);
    expect(result.current.poiLoaded).toBe(false);

    consoleError.mockRestore();
  });

  it('supports an empty POI selection', async () => {
    mockGetUserPOISelections.mockResolvedValue([]);

    const { result } = await renderHook(() => useDashboardData());

    await waitFor(() => expect(result.current.hasLoaded).toBe(true));

    expect(result.current.selections).toEqual([]);
    expect(result.current.poiLoaded).toBe(true);
    expect(result.current.poiError).toBeNull();
  });

  it('reloads data on demand', async () => {
    const { result } = await renderHook(() => useDashboardData());

    await waitFor(() => expect(result.current.hasLoaded).toBe(true));

    mockGetUserProfile.mockResolvedValue({ ...profile, preferred_name: 'Sam' });

    await act(async () => {
      result.current.reload();
    });

    await waitFor(() =>
      expect(result.current.profile?.preferred_name).toBe('Sam'),
    );

    expect(mockGetUserProfile).toHaveBeenCalledTimes(2);
  });

  it('clears user data when there is no authenticated user', async () => {
    mockUseAuth.mockReturnValue({
      user: null,
      session: null,
      loading: false,
    });

    const { result } = await renderHook(() => useDashboardData());

    expect(result.current.loading).toBe(false);
    expect(result.current.hasLoaded).toBe(true);
    expect(result.current.profile).toBeNull();
    expect(result.current.selections).toEqual([]);
    expect(mockGetUserProfile).not.toHaveBeenCalled();
    expect(mockGetUserPOISelections).not.toHaveBeenCalled();
  });
});
