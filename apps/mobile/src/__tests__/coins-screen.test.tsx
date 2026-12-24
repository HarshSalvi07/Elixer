/// <reference types="jest" />

import { fireEvent, render, screen } from '@testing-library/react-native';

import { CoinsScreenContent } from '@/components/coins/CoinsScreenContent';
import type { CoinsData } from '@/hooks/use-coins-data';
import type {
  CoinsNotification,
  CoinsOverview,
  ProtectedBreak,
} from '@/services/coins/coins.types';
import { ThemeProvider } from '@/theme/ThemeProvider';

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

const scheduledBreak: ProtectedBreak = {
  id: 'break-scheduled',
  break_date: '2026-12-19',
  week_start_date: '2026-12-14',
  status: 'scheduled',
  price_coins: 350,
  purchased_at: '2026-12-17T04:00:00.000Z',
  used_at: null,
  cancelled_at: null,
  refunded_at: null,
  cancellable: true,
};

const usedBreak: ProtectedBreak = {
  id: 'break-used',
  break_date: '2026-12-16',
  week_start_date: '2026-12-14',
  status: 'used',
  price_coins: 350,
  purchased_at: '2026-12-15T04:00:00.000Z',
  used_at: '2026-12-16T00:00:00.000Z',
  cancelled_at: null,
  refunded_at: null,
  cancellable: false,
};

const unreadNotification: CoinsNotification = {
  id: 'notification-1',
  title: 'Coins expiring soon',
  body: '250 coins expire tomorrow.',
  data: {},
  scheduled_for: '2026-12-17T02:30:00.000Z',
  delivered_at: '2026-12-17T02:30:00.000Z',
  read_at: null,
  created_at: '2026-12-17T02:30:00.000Z',
};

function buildOverview(options?: {
  priceCoins?: number;
  balance?: number;
  weeklyConsumed?: number;
  weeklyRemaining?: number;
  breaks?: ProtectedBreak[];
}): CoinsOverview {
  const priceCoins = options?.priceCoins ?? 350;
  const balance = options?.balance ?? 900;
  const weeklyConsumed = options?.weeklyConsumed ?? 1;
  const weeklyRemaining = options?.weeklyRemaining ?? 1;

  return {
    local_date: '2026-12-17',
    timezone: 'Asia/Kolkata',
    price_coins: priceCoins,
    coin_expiry_days: 14,
    wallet: {
      available_balance: balance,
      total_earned: balance,
      total_spent: 0,
      total_expired: 0,
      total_refunded: 0,
    },
    batches: [
      {
        id: 'batch-1',
        earned_amount: 400,
        remaining_amount: 250,
        earned_at: '2026-12-04T18:30:00.000Z',
        expires_at: '2026-12-18T18:29:59.000Z',
        status: 'active',
      },
    ],
    transactions: [
      {
        id: 'transaction-1',
        transaction_type: 'mandatory_task_reward',
        amount: 50,
        balance_after: balance,
        source_type: 'task_completion',
        source_id: 'completion-1',
        description: 'Morning walk reward',
        metadata: {},
        created_at: '2026-12-17T05:00:00.000Z',
      },
    ],
    breaks: options?.breaks ?? [scheduledBreak, usedBreak],
    notifications: [unreadNotification],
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
      consumed: weeklyConsumed,
      remaining: weeklyRemaining,
    },
  };
}

function buildCoinsData(
  overview: CoinsOverview | null,
  overrides?: Partial<CoinsData>,
): CoinsData {
  return {
    overview,
    loading: false,
    refreshing: false,
    hasLoaded: true,
    error: null,
    actionLoading: false,
    actionError: null,
    actionMessage: null,
    reload: jest.fn(),
    completeTask: jest.fn().mockResolvedValue(true),
    purchaseBreak: jest.fn().mockResolvedValue(true),
    cancelBreak: jest.fn().mockResolvedValue(true),
    markNotificationRead: jest.fn().mockResolvedValue(true),
    clearActionFeedback: jest.fn(),
    ...overrides,
  };
}

function renderCoins(coins: CoinsData, onBack = jest.fn()) {
  return render(
    <ThemeProvider>
      <CoinsScreenContent coins={coins} onBack={onBack} />
    </ThemeProvider>,
  );
}

describe('CoinsScreenContent overview', () => {
  it('renders wallet, price, allowance, batches, breaks, and activity from the overview', async () => {
    const coins = buildCoinsData(buildOverview());

    await renderCoins(coins);

    expect(screen.getByText('Coins & Breaks')).toBeTruthy();
    expect(screen.getByText('900 coins available')).toBeTruthy();
    expect(screen.getByText('Protected break day price: 350 coins')).toBeTruthy();
    expect(
      screen.getByText(/1 of 2 protected days used/),
    ).toBeTruthy();
    expect(screen.getByText('250 of 400 coins remaining')).toBeTruthy();
    expect(
      screen.getByText(/Expires Fri, Dec 18, 2026/),
    ).toBeTruthy();
    expect(screen.getByText(/Expires tomorrow/)).toBeTruthy();
    expect(screen.getByText('Sat, Dec 19, 2026')).toBeTruthy();
    expect(screen.getByText('Coins expiring soon')).toBeTruthy();
    expect(screen.getByText('250 coins expire tomorrow.')).toBeTruthy();
    expect(screen.getByText('Morning walk reward')).toBeTruthy();
    expect(screen.getByText(/Mandatory task reward/)).toBeTruthy();
    expect(screen.queryByText(/300 coins/)).toBeNull();
  });

  it('marks an expiry notification as read and navigates back', async () => {
    const coins = buildCoinsData(buildOverview());
    const onBack = jest.fn();

    await renderCoins(coins, onBack);

    await fireEvent.press(screen.getByLabelText('Mark as read'));
    expect(coins.markNotificationRead).toHaveBeenCalledWith('notification-1');

    await fireEvent.press(screen.getByLabelText('Go back'));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('shows action feedback and retries a failed load', async () => {
    const coins = buildCoinsData(buildOverview(), {
      actionError: 'This protected break can no longer be cancelled.',
    });

    await renderCoins(coins);

    expect(
      screen.getByText(
        'This protected break can no longer be cancelled.',
      ),
    ).toBeTruthy();

    const failedCoins = buildCoinsData(null, {
      error: 'Unable to load your coins and streaks.',
    });

    await renderCoins(failedCoins);

    expect(
      screen.getByText('Unable to load your coins and streaks.'),
    ).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('Try again'));
    expect(failedCoins.reload).toHaveBeenCalledTimes(1);
  });
});

describe('CoinsScreenContent break purchase flow', () => {
  it('confirms an immediate break purchase with the server price', async () => {
    const coins = buildCoinsData(buildOverview());

    await renderCoins(coins);

    await fireEvent.press(screen.getByLabelText('Buy break for today'));

    expect(screen.getByTestId('confirm-dialog')).toBeTruthy();
    expect(
      screen.getByText(/Spend 350 coins to activate a protected break for today/),
    ).toBeTruthy();
    expect(coins.purchaseBreak).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByLabelText('Spend 350 coins'));

    expect(coins.purchaseBreak).toHaveBeenCalledWith(null);
  });

  it('validates a scheduled date and confirms a future break reservation', async () => {
    const coins = buildCoinsData(buildOverview());

    await renderCoins(coins);

    await fireEvent.press(screen.getByLabelText('Schedule future'));

    const dateInput = screen.getByLabelText('Scheduled break date');
    await fireEvent.changeText(dateInput, '2026-12-17');

    expect(
      screen.getByText('Choose a future date for a scheduled break.'),
    ).toBeTruthy();
    const disabledReserve = screen.getByLabelText('Reserve break day');
    expect(disabledReserve.props.accessibilityState.disabled).toBe(true);

    await fireEvent.press(disabledReserve);
    expect(screen.queryByTestId('confirm-dialog')).toBeNull();

    await fireEvent.changeText(dateInput, '2026-12-20');
    expect(
      screen.queryByText('Choose a future date for a scheduled break.'),
    ).toBeNull();

    await fireEvent.press(screen.getByLabelText('Reserve break day'));
    expect(
      screen.getByText(/reserve a protected break for Sun, Dec 20, 2026/),
    ).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('Spend 350 coins'));
    expect(coins.purchaseBreak).toHaveBeenCalledWith('2026-12-20');
  });

  it('offers quick future date choices and blocks unaffordable purchases', async () => {
    const affordable = buildCoinsData(buildOverview());

    await renderCoins(affordable);

    await fireEvent.press(screen.getByLabelText('Schedule future'));
    await fireEvent.press(screen.getByLabelText('Choose 2026-12-19'));
    await fireEvent.press(screen.getByLabelText('Reserve break day'));
    expect(
      screen.getByText(/reserve a protected break for Sat, Dec 19, 2026/),
    ).toBeTruthy();

    const unaffordable = buildCoinsData(
      buildOverview({ balance: 200, priceCoins: 350 }),
    );
    await renderCoins(unaffordable);

    expect(
      screen.getByText('You need 350 coins to purchase a protected break day.'),
    ).toBeTruthy();
    const buyButton = screen.getByLabelText('Buy break for today');
    expect(buyButton.props.accessibilityState.disabled).toBe(true);
  });

  it('blocks purchases once the weekly protected break limit is reached', async () => {
    const coins = buildCoinsData(
      buildOverview({ weeklyConsumed: 2, weeklyRemaining: 0 }),
    );

    await renderCoins(coins);

    expect(
      screen.getByText(
        'You have reached the weekly limit of protected break days.',
      ),
    ).toBeTruthy();
    expect(
      screen.getByLabelText('Buy break for today').props.accessibilityState
        .disabled,
    ).toBe(true);
  });

  it('uses the scheduled target week allowance when the current week is full', async () => {
    const coins = buildCoinsData(
      buildOverview({
        weeklyConsumed: 2,
        weeklyRemaining: 0,
        breaks: [scheduledBreak, usedBreak],
      }),
    );

    await renderCoins(coins);

    await fireEvent.press(screen.getByLabelText('Schedule future'));
    await fireEvent.changeText(
      screen.getByLabelText('Scheduled break date'),
      '2026-12-22',
    );
    await fireEvent.press(screen.getByLabelText('Reserve break day'));

    expect(screen.getByText('Week of Mon, Dec 21, 2026')).toBeTruthy();
    expect(screen.getByText('2 of 2 remaining')).toBeTruthy();
    expect(
      screen.queryByText(
        'You have reached the weekly limit of protected break days.',
      ),
    ).toBeNull();

    await fireEvent.press(screen.getByLabelText('Spend 350 coins'));
    expect(coins.purchaseBreak).toHaveBeenCalledWith('2026-12-22');
  });

  it('blocks a scheduled future purchase when the target week is full', async () => {
    const coins = buildCoinsData(
      buildOverview({
        weeklyConsumed: 0,
        weeklyRemaining: 2,
        breaks: [
          {
            ...scheduledBreak,
            id: 'next-week-1',
            break_date: '2026-12-22',
            week_start_date: '2026-12-21',
          },
          {
            ...scheduledBreak,
            id: 'next-week-2',
            break_date: '2026-12-23',
            week_start_date: '2026-12-21',
          },
        ],
      }),
    );

    await renderCoins(coins);

    await fireEvent.press(screen.getByLabelText('Schedule future'));
    await fireEvent.changeText(
      screen.getByLabelText('Scheduled break date'),
      '2026-12-24',
    );

    expect(
      screen.getByText(
        'You have reached the weekly limit of protected break days.',
      ),
    ).toBeTruthy();
    expect(
      screen.getByLabelText('Reserve break day').props.accessibilityState
        .disabled,
    ).toBe(true);
  });
});

describe('CoinsScreenContent break cancellation', () => {
  it('confirms cancellation before calling the server with the break id', async () => {
    const coins = buildCoinsData(buildOverview());

    await renderCoins(coins);

    expect(screen.getByLabelText('Cancel break')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Cancel break'));

    expect(screen.getByText('Cancel protected break?')).toBeTruthy();
    expect(
      screen.getByText(/refund 350 coins\? Coins are restored to their original expiry batches/),
    ).toBeTruthy();
    expect(coins.cancelBreak).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByLabelText('Cancel & refund'));
    expect(coins.cancelBreak).toHaveBeenCalledWith('break-scheduled');
  });
});
