/// <reference types="jest" />

import type { ReactElement } from 'react';
import { StyleSheet, processColor } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';

import { DashboardButton } from '@/components/dashboard/DashboardButton';
import {
  SectionHeading,
} from '@/components/dashboard/DashboardSection';
import {
  DashboardEmptyState,
  DashboardErrorState,
  DashboardLoadingState,
} from '@/components/dashboard/DashboardStates';
import { InterestDomainCard } from '@/components/dashboard/InterestDomainCard';
import {
  PriorityPill,
  StatusPill,
  getStatusTone,
} from '@/components/dashboard/StatusPill';
import type { UserPoiSelectionWithCatalogue } from '@/services/poi/poi.types';
import { DashboardColors } from '@/theme/colors';
import {
  DashboardPriorityColors,
  DashboardStatusColors,
} from '@/theme/dashboard.design';
import { ThemeProvider } from '@/theme/ThemeProvider';

function renderWithTheme(node: ReactElement) {
  return render(<ThemeProvider>{node}</ThemeProvider>);
}

const selection: UserPoiSelectionWithCatalogue = {
  id: 'selection-1',
  user_id: 'user-1',
  poi_id: 'poi-1',
  baseline: '2 sessions / week',
  target: '4 sessions / week',
  priority: 'high',
  status: 'active',
  created_at: '2026-12-13T00:00:00.000Z',
  updated_at: '2026-12-13T00:00:00.000Z',
  poi_catalogue: {
    id: 'poi-1',
    name: 'Strength Training',
    description: 'Build and maintain strength.',
    category: 'Physical Development',
    is_active: true,
    created_at: '2026-12-13T00:00:00.000Z',
    updated_at: '2026-12-13T00:00:00.000Z',
  },
};

describe('DashboardButton', () => {
  it('exposes a labelled button and performs its action', async () => {
    const onPress = jest.fn();

    await renderWithTheme(
      <DashboardButton title="Manage Areas of Interest" onPress={onPress} />,
    );

    const button = screen.getByLabelText('Manage Areas of Interest');
    expect(button.props.accessibilityRole).toBe('button');
    expect(button.props.accessibilityState).toEqual({
      disabled: false,
      busy: false,
    });

    await fireEvent.press(button);

    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('does not fire while disabled and reports the disabled state', async () => {
    const onPress = jest.fn();

    await renderWithTheme(
      <DashboardButton title="Disabled action" onPress={onPress} disabled />,
    );

    const button = screen.getByLabelText('Disabled action');
    expect(button.props.accessibilityState.disabled).toBe(true);

    await fireEvent.press(button);

    expect(onPress).not.toHaveBeenCalled();
  });

  it('mutes a disabled primary surface and restores the gradient when enabled', async () => {
    const onPress = jest.fn();
    const { rerender } = await renderWithTheme(
      <DashboardButton title="Primary action" onPress={onPress} disabled />,
    );

    const disabledLabel = StyleSheet.flatten(
      screen.getByText('Primary action').props.style,
    );
    const disabledSurface = StyleSheet.flatten(
      screen.getByTestId('dashboard-button-surface').props.style,
    );

    expect(disabledLabel.color).toBe(DashboardColors.textMuted);
    expect(disabledSurface.backgroundColor).toBe(
      DashboardColors.secondaryBackground,
    );
    expect(disabledSurface.borderColor).toBe(DashboardColors.divider);
    expect(disabledSurface.borderWidth).toBeGreaterThan(0);

    await rerender(
      <ThemeProvider>
        <DashboardButton title="Primary action" onPress={onPress} />
      </ThemeProvider>,
    );

    const enabledLabel = StyleSheet.flatten(
      screen.getByText('Primary action').props.style,
    );
    const enabledSurface = StyleSheet.flatten(
      screen.getByTestId('dashboard-button-surface').props.style,
    );

    expect(enabledLabel.color).toBe(DashboardColors.onAccent);
    expect(enabledSurface.backgroundColor).toBeUndefined();
    expect(enabledSurface.borderColor).toBe('transparent');
    expect(
      screen.getByTestId('dashboard-button-surface').props.colors,
    ).toEqual([
      processColor(DashboardColors.primaryAccent),
      processColor(DashboardColors.primaryAccentSoft),
    ]);
  });

  it('reports a busy state while loading', async () => {
    await renderWithTheme(
      <DashboardButton title="Loading action" onPress={jest.fn()} loading />,
    );

    const button = screen.getByLabelText('Loading action');
    expect(button.props.accessibilityState.busy).toBe(true);
    expect(button.props.accessibilityState.disabled).toBe(true);
  });

  it('renders the secondary and tertiary variants with their labels', async () => {
    const { rerender } = await renderWithTheme(
      <DashboardButton
        title="Secondary action"
        variant="secondary"
        onPress={jest.fn()}
      />,
    );

    expect(screen.getByLabelText('Secondary action')).toBeTruthy();

    await rerender(
      <ThemeProvider>
        <DashboardButton
          title="Tertiary action"
          variant="tertiary"
          onPress={jest.fn()}
        />
      </ThemeProvider>,
    );

    expect(screen.getByLabelText('Tertiary action')).toBeTruthy();
  });
});

describe('StatusPill and priority treatment', () => {
  it('renders every priority and status label with accessible text', async () => {
    await renderWithTheme(
      <>
        <PriorityPill priority="high" />
        <PriorityPill priority="medium" />
        <PriorityPill priority="low" />
        <StatusPill label="Selected" tone="neutral" />
        <StatusPill label="Active" tone="accent" />
        <StatusPill label="Paused" tone="warning" />
        <StatusPill label="Completed" tone="success" />
        <StatusPill label="Archived" tone="muted" />
      </>,
    );

    expect(screen.getByLabelText('High priority')).toBeTruthy();
    expect(screen.getByLabelText('Medium priority')).toBeTruthy();
    expect(screen.getByLabelText('Low priority')).toBeTruthy();
    expect(screen.getByLabelText('Active')).toBeTruthy();
    expect(screen.getByLabelText('Paused')).toBeTruthy();
    expect(screen.getByLabelText('Completed')).toBeTruthy();
    expect(screen.getByLabelText('Archived')).toBeTruthy();
  });

  it('never uses a status colour to communicate priority', async () => {
    await renderWithTheme(
      <>
        <PriorityPill priority="high" />
        <PriorityPill priority="medium" />
        <PriorityPill priority="low" />
        <StatusPill label="Paused" tone="warning" />
        <StatusPill label="Archived" tone="muted" />
      </>,
    );

    const medium = StyleSheet.flatten(
      screen.getByLabelText('Medium priority').props.style,
    );
    const low = StyleSheet.flatten(
      screen.getByLabelText('Low priority').props.style,
    );
    const paused = StyleSheet.flatten(
      screen.getByLabelText('Paused').props.style,
    );
    const archived = StyleSheet.flatten(
      screen.getByLabelText('Archived').props.style,
    );

    expect(medium.borderColor).toBe(DashboardPriorityColors.medium);
    expect(low.borderColor).toBe(DashboardPriorityColors.low);
    expect(medium.borderColor).not.toBe(paused.borderColor);
    expect(low.borderColor).not.toBe(archived.borderColor);
    expect(archived.borderColor).toBe(DashboardStatusColors.archived);
  });

  it('maps each persisted POI status to a semantic tone', () => {
    expect(getStatusTone('selected')).toBe('neutral');
    expect(getStatusTone('active')).toBe('accent');
    expect(getStatusTone('paused')).toBe('warning');
    expect(getStatusTone('completed')).toBe('success');
    expect(getStatusTone('archived')).toBe('muted');
  });
});

describe('InterestDomainCard', () => {
  it('shows persisted category, name, endpoints, priority and status', async () => {
    const onPress = jest.fn();

    await renderWithTheme(
      <InterestDomainCard selection={selection} onPress={onPress} />,
    );

    expect(screen.getByText('Physical Development')).toBeTruthy();
    expect(screen.getByText('Strength Training')).toBeTruthy();
    expect(screen.getByText('2 sessions / week')).toBeTruthy();
    expect(screen.getByText('4 sessions / week')).toBeTruthy();
    expect(screen.getByText('High priority')).toBeTruthy();
    expect(screen.getByText('Active')).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('Open Strength Training'));

    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('uses the muted archived treatment for archived selections', async () => {
    await renderWithTheme(
      <InterestDomainCard
        selection={{ ...selection, status: 'archived' }}
        onPress={jest.fn()}
      />,
    );

    expect(screen.getByText('Archived')).toBeTruthy();
    expect(DashboardStatusColors.archived).toBe(
      DashboardColors.statusArchived,
    );
  });
});

describe('SectionHeading action', () => {
  it('exposes a labelled action and performs it', async () => {
    const onAction = jest.fn();

    await renderWithTheme(
      <SectionHeading
        title="Areas of Interest"
        actionLabel="Manage"
        onAction={onAction}
      />,
    );

    const action = screen.getByLabelText('Manage');
    expect(action.props.accessibilityRole).toBe('button');

    await fireEvent.press(action);

    expect(onAction).toHaveBeenCalledTimes(1);
  });
});

describe('dashboard states', () => {
  it('renders the loading state copy', async () => {
    await renderWithTheme(<DashboardLoadingState />);

    expect(screen.getByText('Preparing your dashboard...')).toBeTruthy();
  });

  it('renders an honest empty state', async () => {
    await renderWithTheme(
      <DashboardEmptyState
        title="No insights yet"
        description="Insights will appear when real data exists."
      />,
    );

    expect(screen.getByText('No insights yet')).toBeTruthy();
    expect(
      screen.getByText('Insights will appear when real data exists.'),
    ).toBeTruthy();
  });

  it('renders an error state and retries', async () => {
    const onRetry = jest.fn();

    await renderWithTheme(
      <DashboardErrorState message="Could not load." onRetry={onRetry} />,
    );

    expect(screen.getByText('Could not load.')).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('Try again'));

    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
