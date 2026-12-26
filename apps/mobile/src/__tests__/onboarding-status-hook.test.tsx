/// <reference types="jest" />

import { act, renderHook, waitFor } from '@testing-library/react-native';

import { useOnboardingStatus } from '@/hooks/use-onboarding-status';
import { useAuth } from '@/providers/AuthProvider';
import { getUserProfile } from '@/services/profile/profile.service';
import type { UserProfile } from '@/services/profile/profile.service';

jest.mock('@/providers/AuthProvider', () => ({
  useAuth: jest.fn(),
}));

jest.mock('@/services/profile/profile.service', () => ({
  getUserProfile: jest.fn(),
}));

const mockUseAuth = useAuth as jest.MockedFunction<typeof useAuth>;
const mockGetUserProfile = getUserProfile as jest.MockedFunction<
  typeof getUserProfile
>;

function buildProfile(
  completedStage: number,
  userId = 'user-1',
): UserProfile {
  return {
    user_id: userId,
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

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });

  return { promise, resolve, reject };
}

function authenticatedUser(userId = 'user-1') {
  return {
    user: { id: userId },
    session: null,
    loading: false,
  } as ReturnType<typeof useAuth>;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockUseAuth.mockReturnValue(authenticatedUser());
  mockGetUserProfile.mockResolvedValue(null);
});

describe('useOnboardingStatus', () => {
  it('reports loading while authentication is resolving', async () => {
    mockUseAuth.mockReturnValue({
      user: null,
      session: null,
      loading: true,
    });

    const { result } = await renderHook(() => useOnboardingStatus());

    expect(result.current.status).toBe('loading');
    expect(mockGetUserProfile).not.toHaveBeenCalled();
  });

  it('reports unauthenticated when there is no session', async () => {
    mockUseAuth.mockReturnValue({
      user: null,
      session: null,
      loading: false,
    });

    const { result } = await renderHook(() => useOnboardingStatus());

    expect(result.current.status).toBe('unauthenticated');
    expect(result.current.stage).toBeNull();
    expect(mockGetUserProfile).not.toHaveBeenCalled();
  });

  it('routes a missing profile to personal foundation', async () => {
    const { result } = await renderHook(() => useOnboardingStatus());

    await waitFor(() => expect(result.current.status).toBe('ready'));

    expect(result.current.stage).toBe('personal-foundation');
  });

  it('routes a completed foundation to POI selection', async () => {
    mockGetUserProfile.mockResolvedValue(buildProfile(1));

    const { result } = await renderHook(() => useOnboardingStatus());

    await waitFor(() => expect(result.current.status).toBe('ready'));

    expect(result.current.stage).toBe('poi-selection');
  });

  it('routes completed onboarding to the completed stage', async () => {
    mockGetUserProfile.mockResolvedValue(buildProfile(2));

    const { result } = await renderHook(() => useOnboardingStatus());

    await waitFor(() => expect(result.current.status).toBe('ready'));

    expect(result.current.stage).toBe('complete');
  });

  it('reports a profile retrieval failure', async () => {
    const consoleError = jest
      .spyOn(console, 'error')
      .mockImplementation(() => {});

    mockGetUserProfile.mockRejectedValue(new Error('network error'));

    const { result } = await renderHook(() => useOnboardingStatus());

    await waitFor(() => expect(result.current.status).toBe('error'));

    expect(result.current.error).toBe(
      'We could not load your onboarding progress. Please try again.',
    );
    expect(result.current.stage).toBeNull();

    consoleError.mockRestore();
  });

  it('refreshes to newly persisted progress', async () => {
    mockGetUserProfile.mockResolvedValueOnce(buildProfile(1));

    const { result } = await renderHook(() => useOnboardingStatus());

    await waitFor(() => expect(result.current.stage).toBe('poi-selection'));

    mockGetUserProfile.mockResolvedValueOnce(buildProfile(2));

    await act(async () => {
      result.current.refresh();
    });

    await waitFor(() => expect(result.current.stage).toBe('complete'));
  });

  it('does not expose a previous account profile while switching users', async () => {
    mockUseAuth.mockReturnValue(authenticatedUser('user-a'));
    mockGetUserProfile.mockResolvedValueOnce(buildProfile(2, 'user-a'));

    const { result, rerender } = await renderHook(() =>
      useOnboardingStatus(),
    );

    await waitFor(() => expect(result.current.stage).toBe('complete'));

    const nextProfile = deferred<UserProfile | null>();
    mockGetUserProfile.mockReturnValueOnce(nextProfile.promise);
    mockUseAuth.mockReturnValue(authenticatedUser('user-b'));

    await rerender(undefined);

    expect(result.current.status).toBe('loading');
    expect(result.current.stage).toBeNull();
    expect(result.current.profile).toBeNull();

    await act(async () => {
      nextProfile.resolve(buildProfile(0, 'user-b'));
    });

    await waitFor(() => expect(result.current.status).toBe('ready'));

    expect(result.current.stage).toBe('personal-foundation');
    expect(result.current.profile?.user_id).toBe('user-b');
  });

  it('clears the previous profile when the user signs out', async () => {
    mockUseAuth.mockReturnValue(authenticatedUser('user-a'));
    mockGetUserProfile.mockResolvedValueOnce(buildProfile(2, 'user-a'));

    const { result, rerender } = await renderHook(() =>
      useOnboardingStatus(),
    );

    await waitFor(() => expect(result.current.stage).toBe('complete'));

    mockUseAuth.mockReturnValue({
      user: null,
      session: null,
      loading: false,
    });

    await rerender(undefined);

    expect(result.current.status).toBe('unauthenticated');
    expect(result.current.stage).toBeNull();
    expect(result.current.profile).toBeNull();
  });
});
