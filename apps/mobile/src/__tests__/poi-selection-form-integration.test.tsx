/// <reference types="jest" />

import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { PoiSelectionForm } from '@/components/onboarding/PoiSelectionForm';
import { useAuth } from '@/providers/AuthProvider';
import { useTheme } from '@/theme/ThemeProvider';
import { Colors } from '@/theme/colors';
import { Radius } from '@/theme/radius';
import { Spacing } from '@/theme/spacing';
import { Typography } from '@/theme/typography';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { updateOnboardingStage } from '@/services/profile/profile.service';
import {
  getActivePOICatalogue,
  getUserPOISelections,
  updateUserPOISelection,
} from '@/services/poi/poi.service';

jest.mock('@/providers/AuthProvider', () => ({
  useAuth: jest.fn(),
}));

jest.mock('@/theme/ThemeProvider', () => ({
  useTheme: jest.fn(),
}));

jest.mock('expo-router', () => ({
  useRouter: jest.fn(),
  useLocalSearchParams: jest.fn(),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: jest.fn(() => ({ bottom: 0 })),
}));

jest.mock('react-native-keyboard-aware-scroll-view', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    KeyboardAwareScrollView: ({ children, ...props }: { children: React.ReactNode }) =>
      React.createElement(View, props, children),
  };
});

jest.mock('@/components/onboarding/PoiOptionCard', () => {
  const React = require('react');
  const { Pressable, Text } = require('react-native');
  return {
    PoiOptionCard: ({
      poi,
      selected,
      onToggle,
    }: {
      poi: { id: string; name: string };
      selected: boolean;
      onToggle: (poiId: string) => void;
    }) =>
      React.createElement(
        Pressable,
        { onPress: () => onToggle(poi.id), testID: `poi-${poi.id}` },
        React.createElement(Text, null, `${poi.name}:${selected ? 'selected' : 'unselected'}`),
      ),
  };
});

jest.mock('@/components/onboarding/PoiGoalInputs', () => {
  const React = require('react');
  const { TextInput } = require('react-native');
  return {
    PoiGoalInputs: ({
      baseline,
      target,
      onBaselineChange,
      onTargetChange,
    }: {
      baseline: string;
      target: string;
      onBaselineChange: (value: string) => void;
      onTargetChange: (value: string) => void;
    }) =>
      React.createElement(React.Fragment, null, [
        React.createElement(TextInput, {
          key: 'baseline',
          testID: 'baseline-input',
          value: baseline,
          onChangeText: onBaselineChange,
        }),
        React.createElement(TextInput, {
          key: 'target',
          testID: 'target-input',
          value: target,
          onChangeText: onTargetChange,
        }),
      ]),
  };
});

jest.mock('@/components/onboarding/PoiPrioritySelector', () => ({
  PoiPrioritySelector: () => null,
}));

jest.mock('@/components/ui/GradientButton', () => {
  const React = require('react');
  const { Pressable, Text } = require('react-native');
  return {
    GradientButton: ({
      title,
      onPress,
      disabled,
    }: {
      title: string;
      onPress: () => void;
      disabled?: boolean;
    }) =>
      React.createElement(
        Pressable,
        { onPress, disabled, testID: 'continue-button' },
        React.createElement(Text, null, title),
      ),
  };
});

jest.mock('@/services/poi/poi.service', () => ({
  getActivePOICatalogue: jest.fn(),
  getUserPOISelections: jest.fn(),
  addUserPOISelection: jest.fn(),
  removeUserPOISelection: jest.fn(),
  updateUserPOISelection: jest.fn(),
}));

jest.mock('@/services/profile/profile.service', () => ({
  updateOnboardingStage: jest.fn(),
}));

const mockUseAuth = useAuth as jest.MockedFunction<typeof useAuth>;
const mockUseTheme = useTheme as jest.MockedFunction<typeof useTheme>;
const mockUseRouter = useRouter as jest.MockedFunction<typeof useRouter>;
const mockUseLocalSearchParams = useLocalSearchParams as jest.MockedFunction<
  typeof useLocalSearchParams
>;
const mockUpdateOnboardingStage = updateOnboardingStage as jest.MockedFunction<
  typeof updateOnboardingStage
>;
const mockGetActivePOICatalogue = getActivePOICatalogue as jest.MockedFunction<
  typeof getActivePOICatalogue
>;
const mockGetUserPOISelections = getUserPOISelections as jest.MockedFunction<
  typeof getUserPOISelections
>;
const mockUpdateUserPOISelection = updateUserPOISelection as jest.MockedFunction<
  typeof updateUserPOISelection
>;

const theme = {
  mode: 'light',
  colors: Colors.light,
  spacing: Spacing,
  radius: Radius,
  typography: Typography,
} as ReturnType<typeof useTheme>;

const catalogueItem = {
  id: 'poi-1',
  name: 'Diet',
  description: 'Explore nutrition.',
  category: 'Health & Wellness',
  is_active: true,
  created_at: '2026-12-13T00:00:00.000Z',
  updated_at: '2026-12-13T00:00:00.000Z',
};

const savedSelection = {
  id: 'selection-1',
  user_id: 'user-1',
  poi_id: 'poi-1',
  baseline: null,
  target: null,
  priority: 'medium' as const,
  status: 'active' as const,
  created_at: '2026-12-13T00:00:00.000Z',
  updated_at: '2026-12-13T00:00:00.000Z',
  poi_catalogue: catalogueItem,
};

const replace = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();

  mockUseTheme.mockReturnValue(theme);
  mockUseAuth.mockReturnValue({
    user: { id: 'user-1' },
    loading: false,
  } as ReturnType<typeof useAuth>);
  mockUseRouter.mockReturnValue({ replace } as unknown as ReturnType<typeof useRouter>);
  mockUseLocalSearchParams.mockReturnValue({});
  mockGetActivePOICatalogue.mockResolvedValue([catalogueItem]);
  mockGetUserPOISelections.mockResolvedValue([savedSelection]);
  mockUpdateUserPOISelection.mockResolvedValue({
    id: 'selection-1',
    user_id: 'user-1',
    poi_id: 'poi-1',
    baseline: 'Run 5k',
    target: null,
    priority: 'medium',
    status: 'active',
    created_at: '2026-12-13T00:00:00.000Z',
    updated_at: '2026-12-14T00:00:00.000Z',
  });
  mockUpdateOnboardingStage.mockResolvedValue(undefined);
});

describe('PoiSelectionForm integrated onboarding flow', () => {
  it('saves normalized partial POI updates and advances the onboarding stage', async () => {
    await render(<PoiSelectionForm />);

    await waitFor(() => {
      expect(screen.getByTestId('baseline-input')).toBeTruthy();
    });

    await fireEvent.changeText(screen.getByTestId('baseline-input'), '  Run 5k  ');
    await fireEvent.press(screen.getByTestId('continue-button'));

    await waitFor(() => {
      expect(mockUpdateUserPOISelection).toHaveBeenCalledWith('user-1', 'poi-1', {
        baseline: 'Run 5k',
        target: null,
        priority: 'medium',
      });
    });
    expect(mockUpdateOnboardingStage).toHaveBeenCalledWith('user-1', 2);
    expect(replace).toHaveBeenCalledWith('/(onboarding)/capacity-assessment');
  });

  it('blocks saves in dev preview mode while still showing the banner', async () => {
    mockUseLocalSearchParams.mockReturnValue({ preview: '1' });

    await render(<PoiSelectionForm />);

    await waitFor(() => {
      expect(screen.getByText(/Dev preview/)).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId('continue-button'));

    await waitFor(() => {
      expect(screen.getByText('Dev preview is read-only. Changes are not saved.')).toBeTruthy();
    });
    expect(mockUpdateUserPOISelection).not.toHaveBeenCalled();
    expect(mockUpdateOnboardingStage).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });
});
