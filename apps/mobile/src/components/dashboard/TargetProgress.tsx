import { StyleSheet, Text, View } from 'react-native';

import {
  DashboardBorders,
  DashboardIconSize,
  DashboardRadii,
  DashboardTypography,
  DashboardVisuals,
} from '@/theme/dashboard.design';
import { useTheme } from '@/theme/ThemeProvider';

type TargetProgressProps = {
  baseline?: string | null;
  target?: string | null;
  accentColor?: string;
};

function displayValue(value?: string | null): string {
  const trimmed = value?.trim();

  return trimmed ? trimmed : 'Not set';
}

export function TargetProgress({
  baseline,
  target,
  accentColor,
}: TargetProgressProps) {
  const { dashboard, spacing } = useTheme();

  const baselineLabel = displayValue(baseline);
  const targetLabel = displayValue(target);
  const pathColor = accentColor ?? dashboard.primaryAccent;

  return (
    <View>
      <View style={[styles.row, { gap: spacing.sm }]}>
        <View style={styles.endpoint}>
          <Text
            style={[
              DashboardTypography.endpointLabel,
              { color: dashboard.textMuted },
            ]}
          >
            Baseline
          </Text>

          <Text
            numberOfLines={1}
            style={[
              DashboardTypography.endpointValue,
              {
                color: dashboard.textSecondary,
                marginTop: spacing.xs,
              },
            ]}
          >
            {baselineLabel}
          </Text>
        </View>

        <View style={[styles.endpoint, styles.endpointRight]}>
          <Text
            style={[
              DashboardTypography.endpointLabel,
              { color: dashboard.textMuted },
            ]}
          >
            Ideal
          </Text>

          <Text
            numberOfLines={1}
            style={[
              DashboardTypography.endpointValue,
              {
                color: dashboard.textSecondary,
                marginTop: spacing.xs,
                textAlign: 'right',
              },
            ]}
          >
            {targetLabel}
          </Text>
        </View>
      </View>

      <View
        accessible={false}
        pointerEvents="none"
        style={[styles.path, { marginTop: spacing.sm }]}
      >
        <View
          style={[
            styles.pathNode,
            {
              borderColor: dashboard.textMuted,
              backgroundColor: dashboard.elevated,
              borderRadius: DashboardRadii.badge,
            },
          ]}
        />

        <View
          style={[
            styles.pathLine,
            {
              backgroundColor: dashboard.track,
              borderRadius: DashboardRadii.badge,
            },
          ]}
        />

        <View
          style={[
            styles.pathSignalRing,
            {
              borderColor: pathColor,
              backgroundColor: dashboard.elevated,
              borderRadius: DashboardRadii.badge,
            },
          ]}
        >
          <View
            style={[
              styles.pathSignal,
              {
                backgroundColor: pathColor,
                borderRadius: DashboardRadii.badge,
              },
            ]}
          />
        </View>

        <View
          style={[
            styles.pathLine,
            {
              backgroundColor: dashboard.track,
              borderRadius: DashboardRadii.badge,
            },
          ]}
        />

        <View
          style={[
            styles.pathTarget,
            {
              borderColor: pathColor,
              backgroundColor: pathColor,
              borderRadius: DashboardBorders.hairline,
            },
          ]}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  endpoint: {
    flex: 1,
    minWidth: 0,
  },
  endpointRight: {
    alignItems: 'flex-end',
  },
  path: {
    flexDirection: 'row',
    alignItems: 'center',
    height: DashboardVisuals.trajectoryTarget + DashboardVisuals.trajectoryNode,
  },
  pathNode: {
    width: DashboardVisuals.trajectoryNode,
    height: DashboardVisuals.trajectoryNode,
    borderWidth: DashboardBorders.hairline,
  },
  pathLine: {
    flex: 1,
    height: DashboardBorders.hairline,
  },
  pathSignalRing: {
    width: DashboardVisuals.trajectoryNode + DashboardIconSize.connectorGap * 2,
    height: DashboardVisuals.trajectoryNode + DashboardIconSize.connectorGap * 2,
    borderWidth: DashboardBorders.hairline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pathSignal: {
    width: DashboardVisuals.trajectorySignal,
    height: DashboardVisuals.trajectorySignal,
  },
  pathTarget: {
    width: DashboardVisuals.trajectoryTarget,
    height: DashboardVisuals.trajectoryTarget,
    borderWidth: DashboardBorders.hairline,
    transform: [{ rotate: '45deg' }],
  },
});
