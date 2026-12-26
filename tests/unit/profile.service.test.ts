import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
}));

vi.mock('@/lib/supabase/client', () => ({
  supabase: { from: mocks.from },
}));

import {
  updateOnboardingStage,
  updateProfileDetails,
  type ProfileDetailsInput,
  type UserProfile,
} from '@/services/profile/profile.service';

const USER_ID = '11111111-1111-4111-8111-111111111111';

const PROFILE_DETAILS: ProfileDetailsInput = {
  preferred_name: 'Asha',
  age: 29,
  gender: 'Female',
  height_cm: 165,
  weight_kg: 62.5,
};

function makeStoredProfile(overrides: Partial<UserProfile> = {}): UserProfile {
  return {
    user_id: USER_ID,
    ...PROFILE_DETAILS,
    completed_stage: 4,
    created_at: '2026-12-01T10:00:00.000Z',
    updated_at: '2026-12-24T10:00:00.000Z',
    ...overrides,
  };
}

type QueryResult = { data: unknown; error: unknown };

function makeQuery(result: QueryResult) {
  const chain: Record<string, any> = {};
  chain.select = vi.fn(() => chain);
  chain.eq = vi.fn(() => chain);
  chain.update = vi.fn(() => chain);
  chain.maybeSingle = vi.fn(() => Promise.resolve(result));
  chain.single = vi.fn(() => Promise.resolve(result));
  chain.then = (
    onFulfilled?: (value: unknown) => unknown,
    onRejected?: (reason: unknown) => unknown,
  ) => Promise.resolve(result).then(onFulfilled, onRejected);
  return chain;
}

function makeProfile(completedStage: number) {
  return { completed_stage: completedStage };
}

describe('updateOnboardingStage persistence', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('updates an existing profile to the requested completed stage', async () => {
    const profileQuery = makeQuery({ data: makeProfile(3), error: null });
    const updateQuery = makeQuery({ data: makeProfile(4), error: null });
    mocks.from.mockReturnValueOnce(profileQuery).mockReturnValueOnce(updateQuery);

    await updateOnboardingStage(USER_ID, 4);

    expect(updateQuery.update).toHaveBeenCalledWith(
      expect.objectContaining({ completed_stage: 4 }),
    );
    expect(updateQuery.eq).toHaveBeenCalledWith('user_id', USER_ID);
  });

  it('rejects with a clear error when the profile row is missing', async () => {
    const profileQuery = makeQuery({ data: null, error: null });
    mocks.from.mockReturnValueOnce(profileQuery);

    await expect(updateOnboardingStage(USER_ID, 4)).rejects.toThrow(/profile/i);
    expect(mocks.from).toHaveBeenCalledTimes(1);
  });

  it('rejects when the database update fails', async () => {
    const profileQuery = makeQuery({ data: makeProfile(3), error: null });
    const updateQuery = makeQuery({ data: null, error: new Error('offline') });
    mocks.from.mockReturnValueOnce(profileQuery).mockReturnValueOnce(updateQuery);

    await expect(updateOnboardingStage(USER_ID, 4)).rejects.toThrow('offline');
  });

  it('rejects when the update does not confirm the persisted stage', async () => {
    const profileQuery = makeQuery({ data: makeProfile(3), error: null });
    const updateQuery = makeQuery({ data: null, error: null });
    mocks.from.mockReturnValueOnce(profileQuery).mockReturnValueOnce(updateQuery);

    await expect(updateOnboardingStage(USER_ID, 4)).rejects.toThrow(/confirm|saved|persist/i);
  });

  it('allows a retry after a failed update write', async () => {
    const firstRead = makeQuery({ data: makeProfile(3), error: null });
    const failedUpdate = makeQuery({ data: null, error: new Error('offline') });
    const secondRead = makeQuery({ data: makeProfile(3), error: null });
    const successfulUpdate = makeQuery({ data: makeProfile(4), error: null });
    mocks.from
      .mockReturnValueOnce(firstRead)
      .mockReturnValueOnce(failedUpdate)
      .mockReturnValueOnce(secondRead)
      .mockReturnValueOnce(successfulUpdate);

    await expect(updateOnboardingStage(USER_ID, 4)).rejects.toThrow('offline');
    await expect(updateOnboardingStage(USER_ID, 4)).resolves.toBeUndefined();
    expect(successfulUpdate.update).toHaveBeenCalledTimes(1);
  });

  it('treats an already persisted stage as complete without rewriting it', async () => {
    mocks.from.mockReturnValueOnce(makeQuery({ data: makeProfile(4), error: null }));

    await expect(updateOnboardingStage(USER_ID, 4)).resolves.toBeUndefined();
    expect(mocks.from).toHaveBeenCalledTimes(1);
  });
});

describe('updateProfileDetails persistence', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('updates the existing profile and returns the persisted row', async () => {
    const storedProfile = makeStoredProfile();
    const updateQuery = makeQuery({ data: storedProfile, error: null });
    mocks.from.mockReturnValueOnce(updateQuery);

    const result = await updateProfileDetails(USER_ID, PROFILE_DETAILS);

    expect(result).toEqual(storedProfile);
    expect(mocks.from).toHaveBeenCalledWith('user_profiles');
    expect(updateQuery.eq).toHaveBeenCalledWith('user_id', USER_ID);
    expect(updateQuery.select).toHaveBeenCalledWith(
      'user_id, preferred_name, age, gender, height_cm, weight_kg, completed_stage, created_at, updated_at',
    );
    expect(updateQuery.single).toHaveBeenCalledTimes(1);
  });

  it('writes only allowlisted profile fields and strips protected fields', async () => {
    const updateQuery = makeQuery({
      data: makeStoredProfile(),
      error: null,
    });
    mocks.from.mockReturnValueOnce(updateQuery);

    const maliciousInput = {
      ...PROFILE_DETAILS,
      user_id: 'attacker',
      completed_stage: 99,
      timezone: 'Pacific/Auckland',
      created_at: '1999-01-01T00:00:00.000Z',
      updated_at: '1999-01-01T00:00:00.000Z',
    } as ProfileDetailsInput;

    await updateProfileDetails(USER_ID, maliciousInput);

    const payload = updateQuery.update.mock.calls[0][0];
    expect(payload).toEqual(PROFILE_DETAILS);
    expect(payload).not.toHaveProperty('user_id');
    expect(payload).not.toHaveProperty('completed_stage');
    expect(payload).not.toHaveProperty('timezone');
    expect(payload).not.toHaveProperty('created_at');
    expect(payload).not.toHaveProperty('updated_at');
    expect(updateQuery.upsert).toBeUndefined();
  });

  it('rejects when the database update fails', async () => {
    const updateQuery = makeQuery({ data: null, error: new Error('offline') });
    mocks.from.mockReturnValueOnce(updateQuery);

    await expect(updateProfileDetails(USER_ID, PROFILE_DETAILS)).rejects.toThrow(
      'offline',
    );
  });

  it('rejects when the update returns no persisted row', async () => {
    const updateQuery = makeQuery({ data: null, error: null });
    mocks.from.mockReturnValueOnce(updateQuery);

    await expect(updateProfileDetails(USER_ID, PROFILE_DETAILS)).rejects.toThrow(
      /confirm|saved|persist/i,
    );
  });

  it('rejects when the persisted row does not match the submitted details', async () => {
    const updateQuery = makeQuery({
      data: makeStoredProfile({ weight_kg: 70 }),
      error: null,
    });
    mocks.from.mockReturnValueOnce(updateQuery);

    await expect(updateProfileDetails(USER_ID, PROFILE_DETAILS)).rejects.toThrow(
      /confirm|saved|persist/i,
    );
  });
});
