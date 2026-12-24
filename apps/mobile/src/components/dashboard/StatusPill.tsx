import { StyleSheet, Text, View } from 'react-native';

import type {
  UserPoiPriority,
  UserPoiStatus,
} from '@/services/poi/poi.types';
import {
  DashboardBorders,
  DashboardControl,
  DashboardIconSize,
  DashboardPriorityColors,
  DashboardRadii,
  DashboardStatusColors,
  DashboardTypography,
} from '@/theme/dashboard.design';
import { useTheme } from '@/theme/ThemeProvider';

export type PillTone =
  | 'neutral'
  | 'muted'
  | 'low'
  | 'medium'
  | 'high'
  | 'success'
  | 'warning'
  | 'accent';

type StatusPillProps = {
  label: string;
  tone?: PillTone;
};

export function StatusPill({ label, tone = 'neutral' }: StatusPillProps) {
  const { dashboard, spacing } = useTheme();

  const color =
    tone === 'muted'
      ? DashboardStatusColors.archived
      : tone === 'low'
        ? DashboardPriorityColors.low
        : tone === 'medium'
          ? DashboardPriorityColors.medium
          : tone === 'high'
            ? DashboardPriorityColors.high
            : tone === 'warning'
              ? dashboard.warning
              : tone === 'success'
                ? dashboard.success
                : tone === 'accent'
                  ? dashboard.primaryAccent
                  : dashboard.textSecondary;

  return (
    <View
      accessible
      accessibilityLabel={label}
      style={[
        styles.pill,
        {
          backgroundColor: dashboard.elevated,
          borderColor: color,
          borderRadius: DashboardRadii.badge,
          paddingHorizontal: spacing.sm,
          paddingVertical: DashboardControl.badgePaddingVertical,
          gap: spacing.xs,
        },
      ]}
    >
      <View style={[styles.dot, { backgroundColor: color }]} />

      <Text style={[DashboardTypography.status, { color }]}>{label}</Text>
    </View>
  );
}

const PRIORITY_LABEL: Record<UserPoiPriority, string> = {
  low: 'Low priority',
  medium: 'Medium priority',
  high: 'High priority',
};

export function PriorityPill({ priority }: { priority: UserPoiPriority }) {
  return <StatusPill label={PRIORITY_LABEL[priority]} tone={priority} />;
}

const STATUS_TONE: Record<UserPoiStatus, PillTone> = {
  selected: 'neutral',
  active: 'accent',
  paused: 'warning',
  completed: 'success',
  archived: 'muted',
};

export function getStatusTone(status: UserPoiStatus): PillTone {
  return STATUS_TONE[status];
}

const styles = StyleSheet.create({
  pill: {
    borderWidth: DashboardBorders.hairline,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
  },
  dot: {
    width: DashboardIconSize.statusDot,
    height: DashboardIconSize.statusDot,
    borderRadius: DashboardIconSize.statusDot / 2,
  },
});
