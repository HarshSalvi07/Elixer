/// <reference types="jest" />

import { act, renderHook, waitFor } from '@testing-library/react-native';

import { useCoinsData } from '@/hooks/use-coins-data';
import { useAuth } from '@/providers/AuthProvider';
import {
  cancelProtectedBreak,
  completeTask,
  getCoinsOverview,
  markNotificationRead,
  purchaseProtectedBreak,
} from '@/services/coins/coins.service';
import type { CoinsOverview } from '@/services/coins/coins.types';

jest.mock('expo-router', () => ({
  useFocusEffect: (callback: () => void) => {
    (
      globalThis as typeof globalThis & {
        __coinsFocusCallbacks: (() => void)[];
      }
    ).__coinsFocusCallbacks.push(callback);
  },
}));

jest.mock('@/providers/AuthProvider', () => ({
  useAuth: jest.fn(),
}));

jest.mock('@/services/coins/coins.service', () => ({
  getCoinsOverview: jest.fn(),
  completeTask: jest.fn(),
  purchaseProtectedBreak: jest.fn(),
  cancelProtectedBreak: jest.fn(),
  markNotificationRead: jest.fn(),
}));

const mockUseAuth = useAuth as jest.MockedFunction<typeof useAuth>;
const mockGetCoinsOverview = getCoinsOverview as jest.MockedFunction<
  typeof getCoinsOverview
>;
const mockCompleteTask = completeTask as jest.MockedFunction<
  typeof completeTask
>;
const mockPurchaseProtectedBreak = purchaseProtectedBreak as jest.MockedFunction<
  typeof purchaseProtectedBreak
>;
const mockCancelProtectedBreak = cancelProtectedBreak as jest.MockedFunction<
  typeof cancelProtectedBreak
>;
const mockMarkNotificationRead = markNotificationRead as jest.MockedFunction<
  typeof markNotificationRead
>;

function focusCallbacks(): (() => void)[] {
  const store = globalThis as typeof globalThis & {
    __coinsFocusCallbacks?: (() => void)[];
  };

  if (!store.__coinsFocusCallbacks) {
    store.__coinsFocusCallbacks = [];
  }

  return store.__coinsFocusCallbacks;
}

const overview: CoinsOverview = {
  local_date: '2026-12-17',
  timezone: 'Asia/Kolkata',
  price_coins: 300,
  coin_expiry_days: 14,
  wallet: {
    available_balance: 650,
    total_earned: 650,
    total_spent: 0,
    total_expired: 0,
    total_refunded: 0,
  },
  batches: [],
  transactions: [],
  breaks: [],
  notifications: [],
  tasks: [],
  streak: {
    current_streak: 3,
    best_streak: 5,
    today_status: 'pending',
    today_date: '2026-12-17',
    last_qualifying_date: '2026-12-16',
    mandatory_total: 0,
    mandatory_completed: 0,
    optional_total: 0,
    optional_completed: 0,
  },
  weekly: {
    week_start_date: '2026-12-14',
    limit: 2,
    consumed: 0,
    remaining: 2,
  },
};

beforeEach(() => {
  jest.clearAllMocks();
  focusCallbacks().length = 0;

  mockUseAuth.mockReturnValue({
    user: { id: 'user-1' },
    session: null,
    loading: false,
  } as ReturnType<typeof useAuth>);
  mockGetCoinsOverview.mockResolvedValue(overview);
  mockCompleteTask.mockResolvedValue({
    completed: true,
    already_completed: false,
    completion_id: 'completion-1',
    task_id: 'task-1',
    reward_coins: 7,
    batch_id: 'batch-1',
    wallet_balance: 700,
    local_date: '2026-12-17',
  });
  mockPurchaseProtectedBreak.mockResolvedValue({
    break_id: 'break-1',
    break_date: '2026-12-17',
    status: 'used',
    immediate: true,
    price_coins: 300,
    wallet_balance: 350,
    week_start_date: '2026-12-14',
    weekly_consumed: 1,
    weekly_limit: 2,
    weekly_remaining: 1,
  });
  mockCancelProtectedBreak.mockResolvedValue({
    break_id: 'break-1',
    cancelled: true,
    already_cancelled: false,
    refunded_coins: 300,
    spendable_refund_coins: 300,
    expired_refund_coins: 0,
    wallet_balance: 650,
    week_start_date: '2026-12-14',
    weekly_consumed: 0,
    weekly_limit: 2,
    weekly_remaining: 2,
  });
  mockMarkNotificationRead.mockResolvedValue(undefined);
});

describe('useCoinsData loading and focus refresh', () => {
  it('loads the overview for the authenticated user', async () => {
    let resolveOverview!: (value: CoinsOverview) => void;
    const pendingOverview = new Promise<CoinsOverview>((resolve) => {
      resolveOverview = resolve;
    });
    mockGetCoinsOverview.mockReturnValueOnce(pendingOverview);

    const { result } = await renderHook(() => useCoinsData());

    expect(result.current.loading).toBe(true);

    await act(async () => {
      resolveOverview(overview);
    });

    await waitFor(() => expect(result.current.hasLoaded).toBe(true));

    expect(mockGetCoinsOverview).toHaveBeenCalledWith('user-1');
    expect(result.current.overview).toEqual(overview);
    expect(result.current.loading).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it('refreshes when the screen regains focus after the initial focus', async () => {
    const { result } = await renderHook(() => useCoinsData());

    await waitFor(() => expect(result.current.hasLoaded).toBe(true));

    const callback = focusCallbacks()[focusCallbacks().length - 1];

    await act(async () => {
      callback();
    });
    expect(mockGetCoinsOverview).toHaveBeenCalledTimes(1);

    await act(async () => {
      callback();
    });

    await waitFor(() => expect(mockGetCoinsOverview).toHaveBeenCalledTimes(2));
  });

  it('reports load errors without discarding prior data', async () => {
    const consoleError = jest
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    const { result } = await renderHook(() => useCoinsData());

    await waitFor(() => expect(result.current.hasLoaded).toBe(true));

    mockGetCoinsOverview.mockRejectedValueOnce(
      new Error('insufficient valid coins'),
    );

    await act(async () => {
      result.current.reload();
    });

    await waitFor(() => expect(result.current.error).not.toBeNull());
    expect(result.current.error).toBe(
      'You do not have enough valid coins for a protected break day.',
    );
    expect(result.current.overview).toEqual(overview);

    consoleError.mockRestore();
  });
});

describe('useCoinsData actions', () => {
  it('completes a task, reports the reward, and reloads the overview', async () => {
    const { result } = await renderHook(() => useCoinsData());
    await waitFor(() => expect(result.current.hasLoaded).toBe(true));

    await act(async () => {
      await result.current.completeTask('task-1');
    });

    expect(mockCompleteTask).toHaveBeenCalledWith('user-1', 'task-1');
    expect(result.current.actionMessage).toBe(
      'Task completed. +7 coins earned.',
    );
    expect(result.current.actionError).toBeNull();
    expect(mockGetCoinsOverview).toHaveBeenCalledTimes(2);
  });

  it('reports a completed task when no coin reward is configured', async () => {
    mockCompleteTask.mockResolvedValueOnce({
      completed: true,
      already_completed: false,
      completion_id: 'completion-1',
      task_id: 'task-1',
      reward_coins: null,
      batch_id: null,
      transaction_id: null,
      wallet_balance: 650,
      local_date: '2026-12-17',
    });
    const { result } = await renderHook(() => useCoinsData());
    await waitFor(() => expect(result.current.hasLoaded).toBe(true));

    await act(async () => {
      await result.current.completeTask('task-1');
    });

    expect(result.current.actionMessage).toBe(
      'Task completed. No coin reward is configured for this task.',
    );
    expect(result.current.actionError).toBeNull();
    expect(mockGetCoinsOverview).toHaveBeenCalledTimes(2);
  });

  it('maps action failures to user-facing errors', async () => {
    mockCompleteTask.mockRejectedValueOnce(
      new Error('tasks do not award coins on a protected break day'),
    );
    const { result } = await renderHook(() => useCoinsData());
    await waitFor(() => expect(result.current.hasLoaded).toBe(true));

    await act(async () => {
      await result.current.completeTask('task-1');
    });

    expect(result.current.actionError).toBe(
      'Today is a protected break day. Tasks do not award coins today.',
    );
    expect(result.current.actionMessage).toBeNull();
  });

  it('purchases immediate and scheduled breaks with the right date argument', async () => {
    const { result } = await renderHook(() => useCoinsData());
    await waitFor(() => expect(result.current.hasLoaded).toBe(true));

    await act(async () => {
      await result.current.purchaseBreak(null);
    });

    expect(mockPurchaseProtectedBreak).toHaveBeenLastCalledWith(
      'user-1',
      null,
    );
    expect(result.current.actionMessage).toBe(
      'Protected break activated for today. 300 coins spent.',
    );

    mockPurchaseProtectedBreak.mockResolvedValueOnce({
      break_id: 'break-2',
      break_date: '2026-12-19',
      status: 'scheduled',
      immediate: false,
      price_coins: 300,
      wallet_balance: 50,
      week_start_date: '2026-12-14',
      weekly_consumed: 2,
      weekly_limit: 2,
      weekly_remaining: 0,
    });

    await act(async () => {
      await result.current.purchaseBreak('2026-12-19');
    });

    expect(mockPurchaseProtectedBreak).toHaveBeenLastCalledWith(
      'user-1',
      '2026-12-19',
    );
    expect(result.current.actionMessage).toBe(
      'Protected break reserved for 2026-12-19. 300 coins spent.',
    );
  });

  it('ignores repeated purchase actions while one is in flight', async () => {
    let resolvePurchase!: (
      value: Awaited<ReturnType<typeof purchaseProtectedBreak>>,
    ) => void;
    const pendingPurchase = new Promise<
      Awaited<ReturnType<typeof purchaseProtectedBreak>>
    >((resolve) => {
      resolvePurchase = resolve;
    });
    mockPurchaseProtectedBreak.mockReturnValueOnce(pendingPurchase);
    const { result } = await renderHook(() => useCoinsData());
    await waitFor(() => expect(result.current.hasLoaded).toBe(true));

    let firstAction!: Promise<boolean>;
    let secondResult = true;

    await act(async () => {
      firstAction = result.current.purchaseBreak(null);
      secondResult = await result.current.purchaseBreak('2026-12-19');
    });

    expect(secondResult).toBe(false);
    expect(mockPurchaseProtectedBreak).toHaveBeenCalledTimes(1);
    expect(result.current.actionLoading).toBe(true);

    await act(async () => {
      resolvePurchase({
        break_id: 'break-1',
        break_date: '2026-12-17',
        status: 'used',
        immediate: true,
        price_coins: 300,
        wallet_balance: 350,
        week_start_date: '2026-12-14',
        weekly_consumed: 1,
        weekly_limit: 2,
        weekly_remaining: 1,
      });
      await firstAction;
    });

    expect(result.current.actionLoading).toBe(false);
  });

  it('reports partial refunds when expired coins cannot be restored', async () => {
    mockCancelProtectedBreak.mockResolvedValueOnce({
      break_id: 'break-1',
      cancelled: true,
      already_cancelled: false,
      refunded_coins: 300,
      spendable_refund_coins: 150,
      expired_refund_coins: 150,
      wallet_balance: 150,
      week_start_date: '2026-12-14',
      weekly_consumed: 0,
      weekly_limit: 2,
      weekly_remaining: 2,
    });
    const { result } = await renderHook(() => useCoinsData());
    await waitFor(() => expect(result.current.hasLoaded).toBe(true));

    await act(async () => {
      await result.current.cancelBreak('break-1');
    });

    expect(mockCancelProtectedBreak).toHaveBeenCalledWith(
      'user-1',
      'break-1',
    );
    expect(result.current.actionMessage).toBe(
      'Protected break cancelled. 150 coins restored and 150 expired coins remain non-spendable.',
    );
  });

  it('marks notifications read and reloads', async () => {
    const { result } = await renderHook(() => useCoinsData());
    await waitFor(() => expect(result.current.hasLoaded).toBe(true));

    await act(async () => {
      await result.current.markNotificationRead('notification-1');
    });

    expect(mockMarkNotificationRead).toHaveBeenCalledWith(
      'user-1',
      'notification-1',
    );
    expect(mockGetCoinsOverview).toHaveBeenCalledTimes(2);
  });
});
