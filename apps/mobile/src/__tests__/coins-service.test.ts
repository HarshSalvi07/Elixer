/// <reference types="jest" />

import { supabase } from '@/lib/supabase/client';
import { getClientTimeZone } from '@/services/coins/coins.domain';
import {
  cancelProtectedBreak,
  completeTask,
  getCoinsOverview,
  markNotificationRead,
  purchaseProtectedBreak,
  syncCoinsState,
} from '@/services/coins/coins.service';

jest.mock('@/lib/supabase/client', () => ({
  supabase: {
    auth: { getSession: jest.fn() },
    rpc: jest.fn(),
  },
}));

jest.mock('@/services/coins/coins.domain', () => ({
  getClientTimeZone: jest.fn(),
}));

const mockGetSession = supabase.auth.getSession as jest.Mock;
const mockRpc = supabase.rpc as jest.Mock;
const mockGetClientTimeZone = getClientTimeZone as jest.MockedFunction<
  typeof getClientTimeZone
>;

const userId = 'user-1';

function mockAuthenticatedUser(id = userId) {
  mockGetSession.mockResolvedValue({
    data: { session: { user: { id } } },
    error: null,
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockGetClientTimeZone.mockReturnValue('Asia/Kolkata');
  mockAuthenticatedUser();
});

describe('coins service authentication scope', () => {
  it('rejects requests without an authenticated session', async () => {
    mockGetSession.mockResolvedValue({ data: { session: null }, error: null });

    await expect(getCoinsOverview(userId)).rejects.toThrow(
      'You must be signed in to manage coins and streaks.',
    );
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it('rejects requests for another user id', async () => {
    mockAuthenticatedUser('someone-else');

    await expect(syncCoinsState(userId)).rejects.toThrow(
      'You can only manage your own coins and streaks.',
    );
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it('propagates session errors', async () => {
    const error = new Error('session failed');
    mockGetSession.mockResolvedValue({ data: { session: null }, error });

    await expect(completeTask(userId, 'task-1')).rejects.toThrow(
      'session failed',
    );
  });
});

describe('coins RPC calls', () => {
  it('syncs state with a timezone override or the device timezone', async () => {
    const result = {
      local_date: '2026-12-17',
      timezone: 'Asia/Kolkata',
      balance: 0,
      price_coins: 300,
    };
    mockRpc.mockResolvedValue({ data: result, error: null });

    await expect(syncCoinsState(userId)).resolves.toEqual(result);
    expect(mockRpc).toHaveBeenLastCalledWith('elixer_sync_state', {
      p_timezone: 'Asia/Kolkata',
    });

    await syncCoinsState(userId, 'UTC');
    expect(mockRpc).toHaveBeenLastCalledWith('elixer_sync_state', {
      p_timezone: 'UTC',
    });
  });

  it('loads the overview with the device timezone', async () => {
    const overview = { local_date: '2026-12-17' };
    mockRpc.mockResolvedValue({ data: overview, error: null });

    await expect(getCoinsOverview(userId)).resolves.toEqual(overview);
    expect(mockRpc).toHaveBeenCalledWith('elixer_get_overview', {
      p_timezone: 'Asia/Kolkata',
    });
  });

  it('completes a task with the exact task parameter', async () => {
    const result = { task_id: 'task-1', reward_coins: 7 };
    mockRpc.mockResolvedValue({ data: result, error: null });

    await expect(completeTask(userId, 'task-1')).resolves.toEqual(result);
    expect(mockRpc).toHaveBeenCalledWith('elixer_complete_task', {
      p_task_id: 'task-1',
    });
  });

  it('purchases an immediate break with null and a scheduled break with a date', async () => {
    const result = { break_id: 'break-1', immediate: true };
    mockRpc.mockResolvedValue({ data: result, error: null });

    await expect(purchaseProtectedBreak(userId, null)).resolves.toEqual(result);
    expect(mockRpc).toHaveBeenLastCalledWith(
      'elixer_purchase_protected_break',
      { p_break_date: null },
    );

    await purchaseProtectedBreak(userId, '2026-12-19');
    expect(mockRpc).toHaveBeenLastCalledWith(
      'elixer_purchase_protected_break',
      { p_break_date: '2026-12-19' },
    );
  });

  it('cancels a break with the exact break id', async () => {
    const result = { break_id: 'break-1', cancelled: true };
    mockRpc.mockResolvedValue({ data: result, error: null });

    await expect(cancelProtectedBreak(userId, 'break-1')).resolves.toEqual(
      result,
    );
    expect(mockRpc).toHaveBeenCalledWith('elixer_cancel_protected_break', {
      p_break_id: 'break-1',
    });
  });

  it('marks a notification read with the exact notification id', async () => {
    mockRpc.mockResolvedValue({ data: null, error: null });

    await expect(
      markNotificationRead(userId, 'notification-1'),
    ).resolves.toBeUndefined();
    expect(mockRpc).toHaveBeenCalledWith('elixer_mark_notification_read', {
      p_notification_id: 'notification-1',
    });
  });

  it('throws RPC errors and missing results', async () => {
    const error = new Error('weekly protected break limit reached');
    mockRpc.mockResolvedValueOnce({ data: null, error });

    await expect(purchaseProtectedBreak(userId, null)).rejects.toThrow(
      'weekly protected break limit reached',
    );

    mockRpc.mockResolvedValueOnce({ data: null, error: null });

    await expect(getCoinsOverview(userId)).rejects.toThrow(
      'Unable to load your coins and streaks.',
    );
  });
});
