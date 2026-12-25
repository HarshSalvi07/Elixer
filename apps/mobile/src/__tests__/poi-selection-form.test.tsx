/// <reference types="jest" />

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';

jest.mock('expo-router', () => {
  const replace = jest.fn();

  (
    globalThis as typeof globalThis & {
      __poiRouterMocks: { replace: jest.Mock };
    }
  ).__poiRouterMocks = { replace };

  return {
    useRouter: () => ({ replace, push: jest.fn() }),
  };
});

jest.mock('@/providers/AuthProvider', () => ({
  useAuth: jest.fn(),
}));

jest.mock('@/theme/ThemeProvider', () => ({
  useTheme: jest.fn(),
}));

jest.mock('@/services/poi/poi.service', () => ({
  getActivePOICatalogue: jest.fn(),
  getUserPOISelections: jest.fn(),
  addUserPOISelection: jest.fn(),
  updateUserPOISelection: jest.fn(),
  removeUserPOISelection: jest.fn(),
}));

jest.mock('@/services/profile/profile.service', () => ({
  updateOnboardingStage: jest.fn(),
}));

import { PoiSelectionForm } from '@/components/onboarding/PoiSelectionForm';
import { useAuth } from '@/providers/AuthProvider';
import { useTheme } from '@/theme/ThemeProvider';
import {
  addUserPOISelection,
  getActivePOICatalogue,
  getUserPOISelections,
  removeUserPOISelection,
  updateUserPOISelection,
} from '@/services/poi/poi.service';
import { updateOnboardingStage } from '@/services/profile/profile.service';
import { Colors, DashboardColors } from '@/theme/colors';
import { Spacing } from '@/theme/spacing';
import { Radius } from '@/theme/radius';
import { Typography } from '@/theme/typography';

const mockUseAuth = useAuth as jest.MockedFunction<typeof useAuth>;
const mockUseTheme = useTheme as jest.MockedFunction<typeof useTheme>;
const mockGetActivePOICatalogue = getActivePOICatalogue as jest.MockedFunction<
  typeof getActivePOICatalogue
>;
const mockGetUserPOISelections = getUserPOISelections as jest.MockedFunction<
  typeof getUserPOISelections
>;
const mockAddUserPOISelection = addUserPOISelection as jest.MockedFunction<
  typeof addUserPOISelection
>;
const mockUpdateUserPOISelection = updateUserPOISelection as jest.MockedFunction<
  typeof updateUserPOISelection
>;
const mockRemoveUserPOISelection = removeUserPOISelection as jest.MockedFunction<
  typeof removeUserPOISelection
>;
const mockUpdateOnboardingStage = updateOnboardingStage as jest.MockedFunction<
  typeof updateOnboardingStage
>;

const poiRouterMocks = (
  globalThis as typeof globalThis & {
    __poiRouterMocks: { replace: jest.Mock };
  }
).__poiRouterMocks;

const theme = {
  mode: 'light',
  colors: Colors.light,
  dashboard: DashboardColors,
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
  baseline: 'Start',
  target: 'Finish',
  priority: 'medium' as const,
  status: 'selected' as const,
  created_at: '2026-12-13T00:00:00.000Z',
  updated_at: '2026-12-13T00:00:00.000Z',
  poi_catalogue: catalogueItem,
};

function buildUserSelection(poiId: string) {
  return {
    id: `selection-${poiId}`,
    user_id: 'user-1',
    poi_id: poiId,
    baseline: null,
    target: null,
    priority: 'medium' as const,
    status: 'selected' as const,
    created_at: '2026-12-13T00:00:00.000Z',
    updated_at: '2026-12-13T00:00:00.000Z',
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });

  return { promise, resolve, reject };
}

async function selectFirstPoiAndContinue() {
  await screen.findByLabelText('Diet');
  await fireEvent.press(screen.getByLabelText('Diet'));
  await screen.findByText('Current Me');
  await fireEvent.changeText(
    screen.getByPlaceholderText('Where are you now? (optional)'),
    'Beginner',
  );
  await fireEvent.changeText(
    screen.getByPlaceholderText('Where do you want to be? (optional)'),
    'Advanced',
  );
  await fireEvent.press(screen.getByLabelText('High priority'));
  await fireEvent.press(screen.getByLabelText('Continue'));
}

beforeEach(() => {
  jest.clearAllMocks();
  poiRouterMocks.replace.mockClear();

  mockUseTheme.mockReturnValue(theme);
  mockUseAuth.mockReturnValue({
    user: { id: 'user-1' },
    session: null,
    loading: false,
  } as ReturnType<typeof useAuth>);

  mockGetActivePOICatalogue.mockResolvedValue([catalogueItem]);
  mockGetUserPOISelections.mockResolvedValue([]);
  mockAddUserPOISelection.mockResolvedValue(buildUserSelection('poi-1'));
  mockUpdateUserPOISelection.mockResolvedValue(buildUserSelection('poi-1'));
  mockRemoveUserPOISelection.mockResolvedValue(undefined);
  mockUpdateOnboardingStage.mockResolvedValue({
    user_id: 'user-1',
    preferred_name: 'Alex',
    age: 30,
    gender: null,
    height_cm: null,
    weight_kg: 70,
    completed_stage: 2,
    created_at: '2026-12-13T00:00:00.000Z',
    updated_at: '2026-12-13T00:00:00.000Z',
  });

  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});

describe('POI onboarding submission', () => {
  it('saves a new selection, advances onboarding and opens the dashboard', async () => {
    await render(<PoiSelectionForm />);

    await selectFirstPoiAndContinue();

    await waitFor(() =>
      expect(mockUpdateOnboardingStage).toHaveBeenCalledWith('user-1', 2),
    );

    expect(mockAddUserPOISelection).toHaveBeenCalledWith('user-1', 'poi-1');
    expect(mockUpdateUserPOISelection).toHaveBeenCalledWith(
      'user-1',
      'poi-1',
      {
        baseline: 'Beginner',
        target: 'Advanced',
        priority: 'high',
      },
    );
    expect(poiRouterMocks.replace).toHaveBeenCalledWith('/(tabs)');
  });

  it('updates an existing selection and advances onboarding', async () => {
    mockGetUserPOISelections.mockResolvedValue([savedSelection]);

    await render(<PoiSelectionForm />);

    await screen.findByLabelText('Diet');
    await fireEvent.changeText(
      screen.getByPlaceholderText('Where are you now? (optional)'),
      'Improved',
    );
    await fireEvent.press(screen.getByLabelText('Continue'));

    await waitFor(() =>
      expect(mockUpdateOnboardingStage).toHaveBeenCalledWith('user-1', 2),
    );

    expect(mockAddUserPOISelection).not.toHaveBeenCalled();
    expect(mockUpdateUserPOISelection).toHaveBeenCalledWith(
      'user-1',
      'poi-1',
      {
        baseline: 'Improved',
        target: 'Finish',
        priority: 'medium',
      },
    );
    expect(poiRouterMocks.replace).toHaveBeenCalledWith('/(tabs)');
  });

  it('removes a deselected saved POI and advances onboarding', async () => {
    mockGetUserPOISelections.mockResolvedValue([savedSelection]);

    await render(<PoiSelectionForm />);

    await screen.findByLabelText('Diet');
    await fireEvent.press(screen.getByLabelText('Diet'));
    await fireEvent.press(screen.getByLabelText('Continue'));

    await waitFor(() =>
      expect(mockUpdateOnboardingStage).toHaveBeenCalledWith('user-1', 2),
    );

    expect(mockRemoveUserPOISelection).toHaveBeenCalledWith('user-1', 'poi-1');
    expect(poiRouterMocks.replace).toHaveBeenCalledWith('/(tabs)');
  });

  it('does not navigate when saving the selection fails', async () => {
    const consoleError = jest
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    mockAddUserPOISelection.mockRejectedValue(new Error('save failed'));

    await render(<PoiSelectionForm />);

    await selectFirstPoiAndContinue();

    expect(
      await screen.findByText(
        'We could not save your selections. Please try again.',
      ),
    ).toBeTruthy();

    expect(mockUpdateOnboardingStage).not.toHaveBeenCalled();
    expect(poiRouterMocks.replace).not.toHaveBeenCalled();

    consoleError.mockRestore();
  });

  it('does not navigate when only the progress update fails', async () => {
    const consoleError = jest
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    mockUpdateOnboardingStage.mockRejectedValue(new Error('stage failed'));

    await render(<PoiSelectionForm />);

    await selectFirstPoiAndContinue();

    expect(
      await screen.findByText(
        'Your selections were saved, but we could not finish onboarding. Please try again.',
      ),
    ).toBeTruthy();

    expect(mockUpdateOnboardingStage).toHaveBeenCalledTimes(1);
    expect(poiRouterMocks.replace).not.toHaveBeenCalled();

    consoleError.mockRestore();
  });

  it('prevents a duplicate submission while saving', async () => {
    const inFlightSelections = deferred<
      Awaited<ReturnType<typeof getUserPOISelections>>
    >();

    mockGetUserPOISelections
      .mockResolvedValueOnce([])
      .mockReturnValueOnce(inFlightSelections.promise);

    await render(<PoiSelectionForm />);

    await screen.findByLabelText('Diet');
    await fireEvent.press(screen.getByLabelText('Diet'));

    const firstPress = fireEvent.press(screen.getByLabelText('Continue'));

    await waitFor(() =>
      expect(
        screen.getByLabelText('Continue').props.accessibilityState,
      ).toMatchObject({ disabled: true }),
    );

    const secondPress = fireEvent.press(screen.getByLabelText('Continue'));

    await act(async () => {
      inFlightSelections.resolve([]);
    });

    await Promise.all([firstPress, secondPress]);

    expect(mockGetUserPOISelections).toHaveBeenCalledTimes(2);
    expect(mockAddUserPOISelection).toHaveBeenCalledTimes(1);
    expect(mockUpdateOnboardingStage).toHaveBeenCalledTimes(1);
  });
});
