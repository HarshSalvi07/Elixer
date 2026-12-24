/// <reference types="jest" />

import { fireEvent, render, screen } from '@testing-library/react-native';

import { TasksScreenContent } from '@/components/tasks/TasksScreenContent';
import type { CoinsData } from '@/hooks/use-coins-data';
import type {
  CoinsOverview,
  DailyTask,
  TodayStatus,
} from '@/services/coins/coins.types';
import { ThemeProvider } from '@/theme/ThemeProvider';

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

const mandatoryTask: DailyTask = {
  id: 'task-m',
  task_definition_id: 'def-m',
  task_date: '2026-12-17',
  title: 'Morning walk',
  is_mandatory: true,
  reward_coins: 7,
  completed_at: null,
  created_at: '2026-12-17T00:00:00.000Z',
};

const optionalTask: DailyTask = {
  id: 'task-o',
  task_definition_id: 'def-o',
  task_date: '2026-12-17',
  title: 'Read 10 pages',
  is_mandatory: false,
  reward_coins: 3,
  completed_at: '2026-12-17T05:00:00.000Z',
  created_at: '2026-12-17T00:00:00.000Z',
};

function buildOverview(options?: {
  todayStatus?: TodayStatus;
  tasks?: DailyTask[];
}): CoinsOverview {
  const tasks = options?.tasks ?? [mandatoryTask, optionalTask];

  return {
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
    tasks,
    streak: {
      current_streak: 3,
      best_streak: 5,
      today_status: options?.todayStatus ?? 'pending',
      today_date: '2026-12-17',
      last_qualifying_date: '2026-12-16',
      mandatory_total: tasks.filter((task) => task.is_mandatory).length,
      mandatory_completed: tasks.filter(
        (task) => task.is_mandatory && task.completed_at,
      ).length,
      optional_total: tasks.filter((task) => !task.is_mandatory).length,
      optional_completed: tasks.filter(
        (task) => !task.is_mandatory && task.completed_at,
      ).length,
    },
    weekly: {
      week_start_date: '2026-12-14',
      limit: 2,
      consumed: 0,
      remaining: 2,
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

function renderTasks(
  coins: CoinsData,
  onOpenCoins = jest.fn(),
) {
  return render(
    <ThemeProvider>
      <TasksScreenContent coins={coins} onOpenCoins={onOpenCoins} />
    </ThemeProvider>,
  );
}

describe('TasksScreenContent', () => {
  it('renders mandatory and optional tasks with server-provided rewards', async () => {
    const coins = buildCoinsData(buildOverview());

    await renderTasks(coins);

    expect(screen.getByText("Today's Tasks")).toBeTruthy();
    expect(screen.getByText('Thu, Dec 17, 2026')).toBeTruthy();
    expect(screen.getByText('Mandatory tasks')).toBeTruthy();
    expect(screen.getByText('Optional tasks')).toBeTruthy();
    expect(screen.getByText('Morning walk')).toBeTruthy();
    expect(screen.getByText('Read 10 pages')).toBeTruthy();
    expect(screen.getByText('+7 coins')).toBeTruthy();
    expect(screen.getByText('+3 coins')).toBeTruthy();
    expect(screen.getByText('650 coins available')).toBeTruthy();
  });

  it('shows unconfigured rewards without inventing a coin amount', async () => {
    const unconfiguredTask: DailyTask = {
      ...optionalTask,
      id: 'task-unconfigured',
      title: 'Unconfigured task',
      completed_at: null,
      reward_coins: null,
    };
    const coins = buildCoinsData(
      buildOverview({ tasks: [mandatoryTask, unconfiguredTask] }),
    );

    await renderTasks(coins);

    expect(screen.getByText('Reward not configured')).toBeTruthy();
    expect(screen.queryByText('+0 coins')).toBeNull();
  });

  it('completes a pending task and opens the coins screen', async () => {
    const coins = buildCoinsData(buildOverview());
    const onOpenCoins = jest.fn();

    await renderTasks(coins, onOpenCoins);

    await fireEvent.press(screen.getByLabelText('Complete task'));
    expect(coins.completeTask).toHaveBeenCalledWith('task-m');

    await fireEvent.press(screen.getByLabelText('Coins & Breaks'));
    expect(onOpenCoins).toHaveBeenCalledTimes(1);

    const completedButton = screen
      .getAllByLabelText('Completed')
      .find((element) => element.props.accessibilityRole === 'button');
    expect(completedButton?.props.accessibilityState.disabled).toBe(true);
  });

  it('disables task completion on a protected break day', async () => {
    const coins = buildCoinsData(
      buildOverview({ todayStatus: 'protected' }),
    );

    await renderTasks(coins);

    expect(
      screen.getByText(/Today is a protected break day/),
    ).toBeTruthy();

    const completeButton = screen.getByLabelText('Complete task');
    expect(completeButton.props.accessibilityState.disabled).toBe(true);

    await fireEvent.press(completeButton);
    expect(coins.completeTask).not.toHaveBeenCalled();
  });

  it('shows action feedback and retries failed initial loads', async () => {
    const coins = buildCoinsData(buildOverview(), {
      actionError:
        'Today is a protected break day. Tasks do not award coins today.',
      actionMessage: 'Task completed. +7 coins earned.',
    });

    await renderTasks(coins);

    expect(
      screen.getByText(
        'Today is a protected break day. Tasks do not award coins today.',
      ),
    ).toBeTruthy();
    expect(screen.getByText('Task completed. +7 coins earned.')).toBeTruthy();

    const failedCoins = buildCoinsData(null, {
      error: 'Unable to load your coins and streaks.',
      hasLoaded: true,
    });

    await render(
      <ThemeProvider>
        <TasksScreenContent coins={failedCoins} onOpenCoins={jest.fn()} />
      </ThemeProvider>,
    );

    expect(
      screen.getByText('Unable to load your coins and streaks.'),
    ).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('Try again'));
    expect(failedCoins.reload).toHaveBeenCalledTimes(1);
  });
});
