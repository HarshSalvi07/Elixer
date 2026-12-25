/// <reference types="jest" />

import type { ReactNode } from 'react';
import { render } from '@testing-library/react-native';

jest.mock('expo-router', () => {
  const React = require('react');
  const { View } = require('react-native');
  const screens: Array<{ name: string; options: Record<string, unknown> }> = [];

  (
    globalThis as typeof globalThis & {
      __tabsScreens: Array<{ name: string; options: Record<string, unknown> }>;
    }
  ).__tabsScreens = screens;

  function Tabs({ children }: { children?: ReactNode }) {
    return React.createElement(View, null, children);
  }
  Tabs.Screen = function TabsScreen(props: {
    name: string;
    options: Record<string, unknown>;
  }) {
    screens.push(props);
    return null;
  };

  return {
    Redirect: () => null,
    Tabs,
    useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
  };
});

jest.mock('expo-symbols', () => ({
  SymbolView: () => null,
}));

jest.mock('@/hooks/use-onboarding-status', () => ({
  useOnboardingStatus: jest.fn(),
}));

jest.mock('@/theme/ThemeProvider', () => ({
  useTheme: jest.fn(),
}));

import TabsLayout from '@/app/(tabs)/_layout';
import { useOnboardingStatus } from '@/hooks/use-onboarding-status';
import { useTheme } from '@/theme/ThemeProvider';
import { Colors, DashboardColors } from '@/theme/colors';
import { Radius } from '@/theme/radius';
import { Spacing } from '@/theme/spacing';
import { Typography } from '@/theme/typography';

const mockUseOnboardingStatus = useOnboardingStatus as jest.MockedFunction<
  typeof useOnboardingStatus
>;
const mockUseTheme = useTheme as jest.MockedFunction<typeof useTheme>;
const tabsScreens = (
  globalThis as typeof globalThis & {
    __tabsScreens: Array<{ name: string; options: Record<string, unknown> }>;
  }
).__tabsScreens;

const theme = {
  mode: 'light',
  colors: Colors.light,
  dashboard: DashboardColors,
  spacing: Spacing,
  radius: Radius,
  typography: Typography,
} as ReturnType<typeof useTheme>;

beforeEach(() => {
  jest.clearAllMocks();
  tabsScreens.length = 0;
  mockUseTheme.mockReturnValue(theme);
  mockUseOnboardingStatus.mockReturnValue({
    status: 'ready',
    profile: {
      user_id: 'user-1',
      preferred_name: 'Alex',
      age: 30,
      gender: null,
      height_cm: null,
      weight_kg: 70,
      completed_stage: 2,
      created_at: '2026-12-13T00:00:00.000Z',
      updated_at: '2026-12-13T00:00:00.000Z',
    },
    stage: 'complete',
    error: null,
    refresh: jest.fn(),
  });
});

describe('tabs layout icons', () => {
  it('keeps the five existing routes and labels', async () => {
    await render(<TabsLayout />);

    expect(tabsScreens.map((screen) => screen.name)).toEqual([
      'index',
      'pois',
      'tasks',
      'progress',
      'profile',
    ]);
    expect(tabsScreens.map((screen) => screen.options.tabBarLabel)).toEqual([
      'Home',
      'My POIs',
      'Tasks',
      'Progress',
      'Profile',
    ]);
  });

  it('declares a renderable icon for every tab', async () => {
    await render(<TabsLayout />);

    expect(tabsScreens).toHaveLength(5);

    for (const screen of tabsScreens) {
      const icon = screen.options.tabBarIcon as
        | ((props: { color: string; focused: boolean; size: number }) => unknown)
        | undefined;

      expect(typeof icon).toBe('function');
      expect(
        icon?.({ color: '#000000', focused: true, size: 24 }),
      ).toBeTruthy();
    }
  });
});
