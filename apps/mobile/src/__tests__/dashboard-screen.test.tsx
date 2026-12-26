/// <reference types="jest" />

import { fireEvent, render, screen } from '@testing-library/react-native';

import HomeScreen from '@/app/(tabs)/index';
import { useDashboardData } from '@/hooks/use-dashboard-data';
import { useAuth } from '@/providers/AuthProvider';
import { getDeviceLayout } from '@/theme/breakpoints';
import { useTheme } from '@/theme/ThemeProvider';
import { Colors, DashboardColors } from '@/theme/colors';
import { Radius } from '@/theme/radius';
import { Spacing } from '@/theme/spacing';
import { Typography } from '@/theme/typography';
import type { UserPoiSelectionWithCatalogue } from '@/services/poi/poi.types';
import type { UserProfile } from '@/services/profile/profile.service';

const mockReload = jest.fn();

jest.mock('expo-router', () => {
  const push = jest.fn();

  (
    globalThis as typeof globalThis & {
      __dashboardRouterMocks: { push: jest.Mock };
    }
  ).__dashboardRouterMocks = { push };

  return {
    useRouter: () => ({ push, replace: jest.fn() }),
  };
});

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

jest.mock('@/providers/AuthProvider', () => ({
  useAuth: jest.fn(),
}));

jest.mock('@/theme/ThemeProvider', () => ({
  useTheme: jest.fn(),
}));

jest.mock('@/theme/breakpoints', () => ({
  Breakpoints: { phone: 0, tablet: 768, desktop: 1100 },
  getDeviceLayout: jest.fn(() => 'phone'),
}));

jest.mock('@/hooks/use-dashboard-data', () => ({
  useDashboardData: jest.fn(),
}));

const mockUseAuth = useAuth as jest.MockedFunction<typeof useAuth>;
const mockUseTheme = useTheme as jest.MockedFunction<typeof useTheme>;
const mockGetDeviceLayout = getDeviceLayout as jest.MockedFunction<
  typeof getDeviceLayout
>;
const mockUseDashboardData = useDashboardData as jest.MockedFunction<
  typeof useDashboardData
>;
const mockPush = (
  globalThis as typeof globalThis & {
    __dashboardRouterMocks: { push: jest.Mock };
  }
).__dashboardRouterMocks.push;

const theme = {
  mode: 'light',
  colors: Colors.light,
  dashboard: DashboardColors,
  spacing: Spacing,
  radius: Radius,
  typography: Typography,
} as ReturnType<typeof useTheme>;

const profile: UserProfile = {
  user_id: 'user-1',
  preferred_name: 'Alex',
  age: 30,
  gender: null,
  height_cm: null,
  weight_kg: 70,
<<<<<<< HEAD
  completed_stage: 2,
=======
  completed_stage: 4,
>>>>>>> a045035ccf25de994f00d76bb4cee53460d0ab14
  created_at: '2026-12-13T00:00:00.000Z',
  updated_at: '2026-12-13T00:00:00.000Z',
};

function buildSelection(overrides: {
  id: string;
  name: string;
  priority?: 'low' | 'medium' | 'high';
  status?:
    | 'selected'
    | 'active'
    | 'paused'
    | 'completed'
    | 'archived';
  baseline?: string | null;
  target?: string | null;
}): UserPoiSelectionWithCatalogue {
  return {
    id: overrides.id,
    user_id: 'user-1',
    poi_id: `poi-${overrides.id}`,
    baseline: overrides.baseline ?? null,
    target: overrides.target ?? null,
    priority: overrides.priority ?? 'medium',
    status: overrides.status ?? 'selected',
    created_at: '2026-12-13T00:00:00.000Z',
    updated_at: '2026-12-13T00:00:00.000Z',
    poi_catalogue: {
      id: `poi-${overrides.id}`,
      name: overrides.name,
      description: `${overrides.name} description.`,
      category: 'Health & Wellness',
      is_active: true,
      created_at: '2026-12-13T00:00:00.000Z',
      updated_at: '2026-12-13T00:00:00.000Z',
    },
  };
}

const dietSelection = buildSelection({
  id: 'diet',
  name: 'Diet',
  priority: 'high',
  baseline: 'Beginner',
  target: 'Advanced',
});

const sleepSelection = buildSelection({
  id: 'sleep',
  name: 'Sleep',
  priority: 'medium',
});

function buildDashboardState(
  overrides: Partial<ReturnType<typeof useDashboardData>> = {},
): ReturnType<typeof useDashboardData> {
  return {
    profile: null,
    selections: [],
    loading: false,
    hasLoaded: true,
    poiLoaded: true,
    profileError: null,
    poiError: null,
    reload: mockReload,
    ...overrides,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockPush.mockClear();
  mockReload.mockClear();
  mockGetDeviceLayout.mockReturnValue('phone');
  mockUseTheme.mockReturnValue(theme);
  mockUseAuth.mockReturnValue({
    user: { id: 'user-1', email: 'alex@example.com' },
    session: null,
    loading: false,
  } as ReturnType<typeof useAuth>);
  mockUseDashboardData.mockReturnValue(buildDashboardState());
});

describe('Home dashboard screen', () => {
  it('shows the loading state before the first snapshot arrives', async () => {
    mockUseDashboardData.mockReturnValue(
      buildDashboardState({ loading: true, hasLoaded: false }),
    );

    await render(<HomeScreen />);

    expect(screen.getByText('Preparing your dashboard...')).toBeTruthy();
  });

  it('shows the profile error and retries on demand', async () => {
    const message =
      'We could not load your profile. Pull to refresh or try again.';
    mockUseDashboardData.mockReturnValue(
      buildDashboardState({ profileError: message }),
    );

    await render(<HomeScreen />);

    expect(screen.getByText(message)).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('Try again'));

    expect(mockReload).toHaveBeenCalledTimes(1);
  });

  it('shows the POI error without dropping the dashboard', async () => {
    const message =
      'We could not load your areas of interest. Please try again.';
    mockUseDashboardData.mockReturnValue(
      buildDashboardState({
        profile,
        poiError: message,
        poiLoaded: false,
      }),
    );

    await render(<HomeScreen />);

    expect(screen.getByText('Your foundation is set.')).toBeTruthy();
    expect(screen.getByText(message)).toBeTruthy();
    expect(screen.getByText('Areas unavailable')).toBeTruthy();
    expect(screen.getByText('Priorities unavailable')).toBeTruthy();
    expect(screen.queryByText('0 areas selected')).toBeNull();
    expect(screen.queryByText('0 high priority')).toBeNull();

    await fireEvent.press(screen.getByLabelText('Try again'));

    expect(mockReload).toHaveBeenCalledTimes(1);
  });

  it('guides an onboarded user with no interests to explore', async () => {
    mockUseDashboardData.mockReturnValue(
      buildDashboardState({ profile, selections: [] }),
    );

    await render(<HomeScreen />);

    expect(screen.getByText('No areas selected yet')).toBeTruthy();
    expect(
      screen.getByText('Explore the areas that matter to you'),
    ).toBeTruthy();
    expect(screen.getAllByLabelText('Explore areas of growth')).toHaveLength(1);
    expect(screen.getByText('0 areas selected')).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('Explore areas of growth'));

    expect(mockPush).toHaveBeenCalledWith('/(tabs)/pois');
  });

<<<<<<< HEAD
  it('sends incomplete users from the empty state to POI onboarding', async () => {
=======
  it('sends incomplete users from the empty state to onboarding resume', async () => {
>>>>>>> a045035ccf25de994f00d76bb4cee53460d0ab14
    mockUseDashboardData.mockReturnValue(
      buildDashboardState({
        profile: { ...profile, completed_stage: 1 },
        selections: [],
      }),
    );

    await render(<HomeScreen />);

    await fireEvent.press(screen.getByLabelText('Explore areas of growth'));

<<<<<<< HEAD
    expect(mockPush).toHaveBeenCalledWith('/(onboarding)/poi-selection');
=======
    expect(mockPush).toHaveBeenCalledWith('/');
>>>>>>> a045035ccf25de994f00d76bb4cee53460d0ab14
  });

  it('renders saved interest values, priority and status', async () => {
    mockUseDashboardData.mockReturnValue(
      buildDashboardState({
        profile,
        selections: [dietSelection, sleepSelection],
      }),
    );

    await render(<HomeScreen />);

    expect(screen.getByText('Areas of Interest')).toBeTruthy();
    expect(screen.getByText('2 selected \u00b7 1 high priority')).toBeTruthy();
    expect(screen.getByText('Diet')).toBeTruthy();
    expect(screen.getByText('Sleep')).toBeTruthy();
    expect(screen.getByText('Beginner')).toBeTruthy();
    expect(screen.getByText('Advanced')).toBeTruthy();
    expect(screen.getByText('High priority')).toBeTruthy();
    expect(screen.getByText('Medium priority')).toBeTruthy();
    expect(screen.getAllByText('Selected')).toHaveLength(2);
    expect(screen.getByText('Onboarding complete')).toBeTruthy();
    expect(screen.getByText('2 areas selected')).toBeTruthy();
  });

  it('shows Not set for missing baseline and target values', async () => {
    mockUseDashboardData.mockReturnValue(
      buildDashboardState({ profile, selections: [sleepSelection] }),
    );

    await render(<HomeScreen />);

    const targetValues = screen
      .getAllByText('Not set')
      .filter((node) => node.props.numberOfLines === 1);

    expect(targetValues).toHaveLength(2);
  });

  it('renders every POI status with its own label', async () => {
    const statuses = [
      buildSelection({ id: 'a', name: 'Active area', status: 'active' }),
      buildSelection({ id: 'p', name: 'Paused area', status: 'paused' }),
      buildSelection({ id: 'c', name: 'Completed area', status: 'completed' }),
      buildSelection({ id: 'x', name: 'Archived area', status: 'archived' }),
    ];

    mockUseDashboardData.mockReturnValue(
      buildDashboardState({ profile, selections: statuses }),
    );

    await render(<HomeScreen />);

    expect(screen.getByText('Active')).toBeTruthy();
    expect(screen.getByText('Paused')).toBeTruthy();
    expect(screen.getByText('Completed')).toBeTruthy();
    expect(screen.getByText('Archived')).toBeTruthy();
  });

  it('handles multiple POIs with long names without breaking', async () => {
    const longName =
      'A very long area of interest name that must wrap and truncate safely across lines';
    const many = [
      buildSelection({ id: 'one', name: longName, priority: 'high' }),
      buildSelection({ id: 'two', name: 'Second area' }),
      buildSelection({ id: 'three', name: 'Third area' }),
    ];

    mockUseDashboardData.mockReturnValue(
      buildDashboardState({ profile, selections: many }),
    );

    await render(<HomeScreen />);

    const nameNode = screen.getByText(longName);
    expect(nameNode.props.numberOfLines).toBe(2);
    expect(screen.getByText('3 selected \u00b7 1 high priority')).toBeTruthy();
  });

  it('shows a two-column grid on tablets and a single column on phones', async () => {
    mockUseDashboardData.mockReturnValue(
      buildDashboardState({ profile, selections: [dietSelection] }),
    );

    mockGetDeviceLayout.mockReturnValue('phone');
    await render(<HomeScreen />);
    expect(screen.getByTestId('interest-grid-narrow')).toBeTruthy();

    mockGetDeviceLayout.mockReturnValue('tablet');
    await render(<HomeScreen />);
    expect(screen.getByTestId('interest-grid-wide')).toBeTruthy();
  });

  it('uses one full-width anchor card for a seven-item desktop tail', async () => {
    const seven = Array.from({ length: 7 }, (_, index) =>
      buildSelection({
        id: `area-${index}`,
        name: `Area ${index + 1}`,
      }),
    );

    mockUseDashboardData.mockReturnValue(
      buildDashboardState({ profile, selections: seven }),
    );
    mockGetDeviceLayout.mockReturnValue('desktop');

    await render(<HomeScreen />);

    expect(screen.getAllByLabelText(/^Open Area /)).toHaveLength(7);
    expect(screen.getAllByTestId('interest-card-anchor')).toHaveLength(1);
    expect(screen.getByText('Area 7')).toBeTruthy();
  });

  it('marks only persisted onboarding stages complete', async () => {
    mockUseDashboardData.mockReturnValue(
      buildDashboardState({ profile, selections: [dietSelection] }),
    );

    await render(<HomeScreen />);

    expect(screen.getByText('Personal Foundation')).toBeTruthy();
    expect(screen.getByText('POI Selection')).toBeTruthy();
<<<<<<< HEAD
    expect(screen.getByText('Weekly Schedule')).toBeTruthy();
    expect(screen.getByText('Workload Calibration')).toBeTruthy();
    expect(screen.getByText('Finalize Areas of Growth')).toBeTruthy();
    expect(screen.getAllByText('Complete')).toHaveLength(2);
    expect(screen.getAllByText('Later')).toHaveLength(3);
    expect(screen.getAllByText('2 / 5 milestones')).toHaveLength(2);
=======
    expect(screen.getByText('Capacity Assessment')).toBeTruthy();
    expect(screen.getByText('Review & Confirm Plan')).toBeTruthy();
    expect(screen.getAllByText('Complete')).toHaveLength(4);
    expect(screen.queryByText('Later')).toBeNull();
    expect(screen.getAllByText('4 / 4 milestones')).toHaveLength(2);
>>>>>>> a045035ccf25de994f00d76bb4cee53460d0ab14
  });

  it('shows POI selection as current when onboarding is not finished', async () => {
    mockUseDashboardData.mockReturnValue(
      buildDashboardState({
        profile: { ...profile, completed_stage: 1 },
        selections: [],
      }),
    );

    await render(<HomeScreen />);

    expect(screen.getByText('Your setup is in progress.')).toBeTruthy();
    expect(screen.getAllByText('Complete')).toHaveLength(1);
    expect(screen.getAllByText('Up next')).toHaveLength(1);
<<<<<<< HEAD
    expect(screen.getAllByText('Later')).toHaveLength(3);

    await fireEvent.press(screen.getByLabelText('Continue onboarding'));

    expect(mockPush).toHaveBeenCalledWith('/(onboarding)/poi-selection');
=======
    expect(screen.getAllByText('Later')).toHaveLength(2);

    await fireEvent.press(screen.getByLabelText('Continue onboarding'));

    expect(mockPush).toHaveBeenCalledWith('/');
>>>>>>> a045035ccf25de994f00d76bb4cee53460d0ab14
  });

  it('shows unknown roadmap stages when the profile fails to load', async () => {
    mockUseDashboardData.mockReturnValue(
      buildDashboardState({
        profileError:
          'We could not load your profile. Pull to refresh or try again.',
      }),
    );

    await render(<HomeScreen />);

<<<<<<< HEAD
    expect(screen.getAllByText('Unknown')).toHaveLength(5);
=======
    expect(screen.getAllByText('Unknown')).toHaveLength(4);
>>>>>>> a045035ccf25de994f00d76bb4cee53460d0ab14
    expect(screen.queryByText('Complete')).toBeNull();
  });

  it('keeps honest placeholders for schedule, capacity and insights', async () => {
    mockUseDashboardData.mockReturnValue(
      buildDashboardState({ profile, selections: [dietSelection] }),
    );

    await render(<HomeScreen />);

    expect(
<<<<<<< HEAD
      screen.getByText("Your weekly schedule isn't available yet"),
    ).toBeTruthy();
    expect(screen.getByText('Not calibrated')).toBeTruthy();
=======
      screen.getByText("Weekly schedule summary isn't shown here yet"),
    ).toBeTruthy();
    expect(screen.getByText('Summary not shown')).toBeTruthy();
>>>>>>> a045035ccf25de994f00d76bb4cee53460d0ab14
    expect(screen.getByText('No insights yet')).toBeTruthy();
    expect(screen.queryByText(/%/)).toBeNull();
  });

  it('opens interest management from a saved card', async () => {
    mockUseDashboardData.mockReturnValue(
      buildDashboardState({ profile, selections: [dietSelection] }),
    );

    await render(<HomeScreen />);

    await fireEvent.press(screen.getByLabelText('Open Diet'));

    expect(mockPush).toHaveBeenCalledWith('/(tabs)/pois');
  });

  it('opens interest management from the Manage action', async () => {
    mockUseDashboardData.mockReturnValue(
      buildDashboardState({ profile, selections: [dietSelection] }),
    );

    await render(<HomeScreen />);

    await fireEvent.press(screen.getByText('Manage'));

    expect(mockPush).toHaveBeenCalledWith('/(tabs)/pois');
  });

  it('opens interest management from the overview action when complete', async () => {
    mockUseDashboardData.mockReturnValue(
      buildDashboardState({ profile, selections: [dietSelection] }),
    );

    await render(<HomeScreen />);

    await fireEvent.press(screen.getByLabelText('Manage Areas of Interest'));

    expect(mockPush).toHaveBeenCalledWith('/(tabs)/pois');
  });

  it('opens the profile screen from the avatar', async () => {
    mockUseDashboardData.mockReturnValue(
      buildDashboardState({ profile, selections: [dietSelection] }),
    );

    await render(<HomeScreen />);

    await fireEvent.press(
      screen.getByLabelText('Open profile, signed in as alex@example.com'),
    );

    expect(mockPush).toHaveBeenCalledWith('/(tabs)/profile');
  });
});
