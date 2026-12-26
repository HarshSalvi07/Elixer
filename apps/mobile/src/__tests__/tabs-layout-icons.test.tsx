/// <reference types="jest" />

import type { ReactNode } from 'react';
import { render } from '@testing-library/react-native';

import TabsLayout from '@/app/(tabs)/_layout';
import { useAuth } from '@/providers/AuthProvider';
import { useTheme } from '@/theme/ThemeProvider';
import { Colors, DashboardColors } from '@/theme/colors';
import { Radius } from '@/theme/radius';
import { Spacing } from '@/theme/spacing';
import { Typography } from '@/theme/typography';

jest.mock('expo-router', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { View } =
    jest.requireActual<typeof import('react-native')>('react-native');
  const screens: { name: string; options: Record<string, unknown> }[] = [];
  const redirects: { href: string }[] = [];

  (
    globalThis as typeof globalThis & {
      __tabsScreens: { name: string; options: Record<string, unknown> }[];
      __tabsRedirects: { href: string }[];
    }
  ).__tabsScreens = screens;
  (
    globalThis as typeof globalThis & {
      __tabsRedirects: { href: string }[];
    }
  ).__tabsRedirects = redirects;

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
    Redirect: (props: { href: string }) => {
      redirects.push(props);
      return null;
    },
    Tabs,
  };
});

jest.mock('expo-symbols', () => ({
  SymbolView: () => null,
}));

jest.mock('@/providers/AuthProvider', () => ({
  useAuth: jest.fn(),
}));

jest.mock('@/theme/ThemeProvider', () => ({
  useTheme: jest.fn(),
}));

const mockUseAuth = useAuth as jest.MockedFunction<typeof useAuth>;
const mockUseTheme = useTheme as jest.MockedFunction<typeof useTheme>;
const tabsScreens = (
  globalThis as typeof globalThis & {
    __tabsScreens: { name: string; options: Record<string, unknown> }[];
  }
).__tabsScreens;
const tabsRedirects = (
  globalThis as typeof globalThis & {
    __tabsRedirects: { href: string }[];
  }
).__tabsRedirects;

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
  tabsRedirects.length = 0;
  mockUseTheme.mockReturnValue(theme);
  mockUseAuth.mockReturnValue({
    session: { user: { id: 'user-1' } },
    user: null,
    loading: false,
  } as ReturnType<typeof useAuth>);
});

describe('tabs layout navbar icons', () => {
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

  it('redirects unauthenticated users to login without rendering tabs', async () => {
    mockUseAuth.mockReturnValue({
      session: null,
      user: null,
      loading: false,
    } as ReturnType<typeof useAuth>);

    await render(<TabsLayout />);

    expect(tabsScreens).toHaveLength(0);
    expect(tabsRedirects).toEqual([{ href: '/(auth)/login' }]);
  });
});
