import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
}));

vi.mock('@/lib/supabase/client', () => ({
  supabase: { from: mocks.from },
}));

import { updateOnboardingStage } from '@/services/profile/profile.service';

const USER_ID = '11111111-1111-4111-8111-111111111111';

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
