import { StyleSheet, View } from 'react-native';

import { GradientView } from '@/components/ui/GradientView';
import {
  DashboardBorders,
  DashboardGradients,
  DashboardOpacity,
  DashboardRadii,
  DashboardVisuals,
} from '@/theme/dashboard.design';
import { useTheme } from '@/theme/ThemeProvider';

type DashboardSignalProps = {
  size?: number;
  accentColor?: string;
  muted?: boolean;
};

/**
 * A reusable orbital signal used by intentional empty states. It is decorative
 * only and never encodes a value; surrounding text carries the real state.
 */
export function DashboardSignal({
  size = DashboardVisuals.emptySignal,
  accentColor,
  muted = false,
}: DashboardSignalProps) {
  const { dashboard } = useTheme();
  const color = accentColor ?? dashboard.primaryAccent;
  const ringSize = size * 0.68;
  const coreSize = size * 0.28;
  const innerSize = coreSize * 0.4;

  return (
    <View
      accessible={false}
      pointerEvents="none"
      style={[styles.root, { width: size, height: size }]}
    >
      <View
        style={[
          styles.orbit,
          {
            width: size,
            height: size,
            borderColor: color,
            borderRadius: DashboardRadii.badge,
            opacity: muted
              ? DashboardOpacity.decorativeMuted
              : 1,
          },
        ]}
      />

      <View
        style={[
          styles.ring,
          {
            width: ringSize,
            height: ringSize,
            borderColor: dashboard.divider,
            borderRadius: DashboardRadii.badge,
          },
        ]}
      />

      <GradientView
        colors={DashboardGradients.brand}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[
          styles.core,
          {
            width: coreSize,
            height: coreSize,
            borderRadius: DashboardRadii.badge,
          },
        ]}
      >
        <View
          style={{
            width: innerSize,
            height: innerSize,
            backgroundColor: dashboard.background,
            borderRadius: DashboardRadii.badge,
          }}
        />
      </GradientView>

      <View
        style={[
          styles.satellite,
          {
            backgroundColor: color,
            borderRadius: DashboardRadii.badge,
          },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  orbit: {
    position: 'absolute',
    borderWidth: DashboardBorders.hairline,
    borderStyle: 'dashed',
  },
  ring: {
    position: 'absolute',
    borderWidth: DashboardBorders.hairline,
  },
  core: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  satellite: {
    position: 'absolute',
    top: 0,
    right: DashboardBorders.node,
    width: DashboardVisuals.categoryOrbitDot,
    height: DashboardVisuals.categoryOrbitDot,
  },
});
