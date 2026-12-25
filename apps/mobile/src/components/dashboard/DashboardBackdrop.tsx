import { StyleSheet, View } from 'react-native';

import { GradientView } from '@/components/ui/GradientView';
import {
  DashboardGradients,
  DashboardOrnaments,
  DashboardRadii,
} from '@/theme/dashboard.design';
import { useTheme } from '@/theme/ThemeProvider';

/**
 * Ambient lighting behind the dashboard. Purely decorative: it never encodes
 * data, it only builds depth beneath the content surfaces.
 */
export function DashboardBackdrop() {
  const { dashboard } = useTheme();

  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.root]}>
      <GradientView
        colors={DashboardGradients.backdrop}
        start={{ x: 0.1, y: 0 }}
        end={{ x: 0.9, y: 1 }}
        style={StyleSheet.absoluteFill}
      />

      <View
        style={[
          styles.glow,
          {
            backgroundColor: dashboard.accentGlowSoft,
            width: DashboardOrnaments.backdropTop.size,
            height: DashboardOrnaments.backdropTop.size,
            top: DashboardOrnaments.backdropTop.top,
            right: DashboardOrnaments.backdropTop.right,
          },
        ]}
      />

      <View
        style={[
          styles.glow,
          {
            backgroundColor: dashboard.violetGlowSoft,
            width: DashboardOrnaments.backdropMiddle.size,
            height: DashboardOrnaments.backdropMiddle.size,
            top: DashboardOrnaments.backdropMiddle.top,
            left: DashboardOrnaments.backdropMiddle.left,
          },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    overflow: 'hidden',
  },
  glow: {
    position: 'absolute',
    borderRadius: DashboardRadii.badge,
  },
});
