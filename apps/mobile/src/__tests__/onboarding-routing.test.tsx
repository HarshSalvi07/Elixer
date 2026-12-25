/// <reference types="jest" />

import type { ReactNode } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

jest.mock('expo-router', () => {
  const React = require('react');
  const { Text } = require('react-native');
  const replace = jest.fn();
  const push = jest.fn();

  (
    globalThis as typeof globalThis & {
      __routerMocks: { replace: jest.Mock; push: jest.Mock };
    }
  ).__routerMocks = { replace, push };

  function Tabs({ children }: { children?: ReactNode }) {
    return React.createElement(Text, { testID: 'tabs' }, children ?? 'tabs');
  }
  Tabs.Screen = function TabsScreen() {
    return null;
  };

  return {
    Redirect: ({ href }: { href: string }) =>
      React.createElement(Text, { testID: 'redirect' }, href),
    Stack: ({ children }: { children?: ReactNode }) =>
      React.createElement(Text, { testID: 'stack' }, children ?? 'stack'),
    Tabs,
    useRouter: () => ({ replace, push }),
  };
});

jest.mock('@/hooks/use-onboarding-status', () => ({
  useOnboardingStatus: jest.fn(),
}));

jest.mock('@/theme/ThemeProvider', () => ({
  useTheme: jest.fn(),
}));

jest.mock('@/services/auth/auth.service', () => ({
  signInWithEmail: jest.fn(),
}));

import Index from '@/app/index';
import AuthLayout from '@/app/(auth)/_layout';
import OnboardingLayout from '@/app/(onboarding)/_layout';
import TabsLayout from '@/app/(tabs)/_layout';
import LoginScreen from '@/app/(auth)/login';
import { useOnboardingStatus } from '@/hooks/use-onboarding-status';
import { useTheme } from '@/theme/ThemeProvider';
import { signInWithEmail } from '@/services/auth/auth.service';
import { Colors, DashboardColors } from '@/theme/colors';
import { Spacing } from '@/theme/spacing';
import { Radius } from '@/theme/radius';
import { Typography } from '@/theme/typography';

const mockUseOnboardingStatus = useOnboardingStatus as jest.MockedFunction<
  typeof useOnboardingStatus
>;
const mockUseTheme = useTheme as jest.MockedFunction<typeof useTheme>;
const mockSignInWithEmail = signInWithEmail as jest.MockedFunction<
  typeof signInWithEmail
>;

const routerMocks = (
  globalThis as typeof globalThis & {
    __routerMocks: { replace: jest.Mock; push: jest.Mock };
  }
).__routerMocks;

const theme = {
  mode: 'light',
  colors: Colors.light,
  dashboard: DashboardColors,
  spacing: Spacing,
  radius: Radius,
  typography: Typography,
} as ReturnType<typeof useTheme>;

function status(
  overrides: Partial<ReturnType<typeof useOnboardingStatus>> = {},
): ReturnType<typeof useOnboardingStatus> {
  return {
    status: 'ready',
    profile: null,
    stage: 'personal-foundation',
    error: null,
    refresh: jest.fn(),
    ...overrides,
  };
}

function profile(completedStage: number) {
  return {
    user_id: 'user-1',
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

beforeEach(() => {
  jest.clearAllMocks();
  routerMocks.replace.mockClear();
  routerMocks.push.mockClear();
  mockUseTheme.mockReturnValue(theme);
  mockUseOnboardingStatus.mockReturnValue(status());
});

describe('root index routing', () => {
  it('sends unauthenticated users to login', async () => {
    mockUseOnboardingStatus.mockReturnValue(
      status({ status: 'unauthenticated', stage: null }),
    );

    await render(<Index />);

    expect(screen.getByTestId('redirect')).toHaveTextContent('/(auth)/login');
  });

  it('does not redirect while onboarding status is loading', async () => {
    mockUseOnboardingStatus.mockReturnValue(
      status({ status: 'loading', stage: null }),
    );

    await render(<Index />);

    expect(screen.queryByTestId('redirect')).toBeNull();
  });

  it('shows a recoverable error when the profile cannot load', async () => {
    const refresh = jest.fn();
    mockUseOnboardingStatus.mockReturnValue(
      status({
        status: 'error',
        stage: null,
        error: 'could not load',
        refresh,
      }),
    );

    await render(<Index />);

    expect(screen.getByText('could not load')).toBeTruthy();

    await fireEvent.press(screen.getByText('Try again'));

    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['personal-foundation', '/(onboarding)/personal-foundation'],
    ['poi-selection', '/(onboarding)/poi-selection'],
    ['complete', '/(tabs)'],
  ] as const)('routes %s users to %s', async (stage, href) => {
    mockUseOnboardingStatus.mockReturnValue(status({ stage }));

    await render(<Index />);

    expect(screen.getByTestId('redirect')).toHaveTextContent(href);
  });
});

describe('auth layout routing', () => {
  it('renders the auth stack for unauthenticated users', async () => {
    mockUseOnboardingStatus.mockReturnValue(
      status({ status: 'unauthenticated', stage: null }),
    );

    await render(<AuthLayout />);

    expect(screen.getByTestId('stack')).toBeTruthy();
    expect(screen.queryByTestId('redirect')).toBeNull();
  });

  it('routes completed users straight to the tabs', async () => {
    mockUseOnboardingStatus.mockReturnValue(status({ stage: 'complete' }));

    await render(<AuthLayout />);

    expect(screen.getByTestId('redirect')).toHaveTextContent('/(tabs)');
  });

  it('routes partially onboarded users to POI selection', async () => {
    mockUseOnboardingStatus.mockReturnValue(status({ stage: 'poi-selection' }));

    await render(<AuthLayout />);

    expect(screen.getByTestId('redirect')).toHaveTextContent(
      '/(onboarding)/poi-selection',
    );
  });

  it('does not redirect while status is loading', async () => {
    mockUseOnboardingStatus.mockReturnValue(
      status({ status: 'loading', stage: null }),
    );

    await render(<AuthLayout />);

    expect(screen.queryByTestId('redirect')).toBeNull();
    expect(screen.queryByTestId('stack')).toBeNull();
  });
});

describe('onboarding layout guard', () => {
  it('sends unauthenticated users to login', async () => {
    mockUseOnboardingStatus.mockReturnValue(
      status({ status: 'unauthenticated', stage: null }),
    );

    await render(<OnboardingLayout />);

    expect(screen.getByTestId('redirect')).toHaveTextContent('/(auth)/login');
  });

  it('redirects completed users to the tabs', async () => {
    mockUseOnboardingStatus.mockReturnValue(status({ stage: 'complete' }));

    await render(<OnboardingLayout />);

    expect(screen.getByTestId('redirect')).toHaveTextContent('/(tabs)');
  });

  it('allows incomplete users to remain in onboarding', async () => {
    mockUseOnboardingStatus.mockReturnValue(status({ stage: 'poi-selection' }));

    await render(<OnboardingLayout />);

    expect(screen.getByTestId('stack')).toBeTruthy();
    expect(screen.queryByTestId('redirect')).toBeNull();
  });
});

describe('tabs layout guard', () => {
  it('sends unauthenticated direct visitors to login', async () => {
    mockUseOnboardingStatus.mockReturnValue(
      status({ status: 'unauthenticated', stage: null }),
    );

    await render(<TabsLayout />);

    expect(screen.getByTestId('redirect')).toHaveTextContent('/(auth)/login');
    expect(screen.queryByTestId('tabs')).toBeNull();
  });

  it('sends missing-profile visitors to personal foundation', async () => {
    mockUseOnboardingStatus.mockReturnValue(
      status({ profile: null, stage: 'personal-foundation' }),
    );

    await render(<TabsLayout />);

    expect(screen.getByTestId('redirect')).toHaveTextContent(
      '/(onboarding)/personal-foundation',
    );
    expect(screen.queryByTestId('tabs')).toBeNull();
  });

  it('sends stage 0 visitors to personal foundation', async () => {
    mockUseOnboardingStatus.mockReturnValue(
      status({ profile: profile(0), stage: 'personal-foundation' }),
    );

    await render(<TabsLayout />);

    expect(screen.getByTestId('redirect')).toHaveTextContent(
      '/(onboarding)/personal-foundation',
    );
    expect(screen.queryByTestId('tabs')).toBeNull();
  });

  it('sends stage 1 visitors to POI selection', async () => {
    mockUseOnboardingStatus.mockReturnValue(
      status({ profile: profile(1), stage: 'poi-selection' }),
    );

    await render(<TabsLayout />);

    expect(screen.getByTestId('redirect')).toHaveTextContent(
      '/(onboarding)/poi-selection',
    );
    expect(screen.queryByTestId('tabs')).toBeNull();
  });

  it('allows completed stage 2 visitors to access the dashboard', async () => {
    mockUseOnboardingStatus.mockReturnValue(
      status({ profile: profile(2), stage: 'complete' }),
    );

    await render(<TabsLayout />);

    expect(screen.getByTestId('tabs')).toBeTruthy();
    expect(screen.queryByTestId('redirect')).toBeNull();
  });

  it('does not redirect while onboarding status is loading', async () => {
    mockUseOnboardingStatus.mockReturnValue(
      status({ status: 'loading', stage: null }),
    );

    await render(<TabsLayout />);

    expect(screen.queryByTestId('redirect')).toBeNull();
    expect(screen.queryByTestId('tabs')).toBeNull();
  });

  it('shows a recoverable error and retries', async () => {
    const refresh = jest.fn();
    mockUseOnboardingStatus.mockReturnValue(
      status({
        status: 'error',
        stage: null,
        error: 'could not load',
        refresh,
      }),
    );

    await render(<TabsLayout />);

    expect(screen.getByText('could not load')).toBeTruthy();
    expect(screen.queryByTestId('tabs')).toBeNull();

    await fireEvent.press(screen.getByText('Try again'));

    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('removes tabs access immediately on logout', async () => {
    mockUseOnboardingStatus.mockReturnValue(
      status({ profile: profile(2), stage: 'complete' }),
    );

    const { rerender } = await render(<TabsLayout />);

    expect(screen.getByTestId('tabs')).toBeTruthy();

    mockUseOnboardingStatus.mockReturnValue(
      status({ status: 'unauthenticated', stage: null }),
    );

    await rerender(<TabsLayout />);

    expect(screen.getByTestId('redirect')).toHaveTextContent('/(auth)/login');
    expect(screen.queryByTestId('tabs')).toBeNull();
  });

  it('redirects to onboarding when switching to an incomplete account', async () => {
    mockUseOnboardingStatus.mockReturnValue(
      status({ profile: profile(2), stage: 'complete' }),
    );

    const { rerender } = await render(<TabsLayout />);

    expect(screen.getByTestId('tabs')).toBeTruthy();

    mockUseOnboardingStatus.mockReturnValue(
      status({ profile: profile(1), stage: 'poi-selection' }),
    );

    await rerender(<TabsLayout />);

    expect(screen.getByTestId('redirect')).toHaveTextContent(
      '/(onboarding)/poi-selection',
    );
    expect(screen.queryByTestId('tabs')).toBeNull();
  });

  it('does not redirect completed users between tabs and onboarding', async () => {
    mockUseOnboardingStatus.mockReturnValue(
      status({ profile: profile(2), stage: 'complete' }),
    );

    const { rerender } = await render(<TabsLayout />);

    expect(screen.getByTestId('tabs')).toBeTruthy();
    expect(screen.queryByTestId('redirect')).toBeNull();

    await rerender(<TabsLayout />);

    expect(screen.getByTestId('tabs')).toBeTruthy();
    expect(screen.queryByTestId('redirect')).toBeNull();
  });
});

describe('login navigation', () => {
  it('does not compete with the auth layout redirect after sign in', async () => {
    mockSignInWithEmail.mockResolvedValue({ error: null } as Awaited<
      ReturnType<typeof signInWithEmail>
    >);

    await render(<LoginScreen />);

    await fireEvent.changeText(
      screen.getByPlaceholderText('Enter your email'),
      'alex@example.com',
    );
    await fireEvent.changeText(
      screen.getByPlaceholderText('Enter your password'),
      'secret123',
    );
    await fireEvent.press(screen.getByText('Sign In'));

    await waitFor(() =>
      expect(mockSignInWithEmail).toHaveBeenCalledWith(
        'alex@example.com',
        'secret123',
      ),
    );

    expect(routerMocks.replace).not.toHaveBeenCalled();
  });
});
