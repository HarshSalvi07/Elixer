import {
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import {
  SectionCard,
  SectionHeading,
} from '@/components/dashboard/DashboardSection';
import { DashboardSignal } from '@/components/dashboard/DashboardSignal';
import { DashboardEmptyState } from '@/components/dashboard/DashboardStates';
import {
  DashboardBorders,
  DashboardIconSize,
  DashboardOpacity,
  DashboardOrnaments,
  DashboardRadii,
  DashboardVisuals,
} from '@/theme/dashboard.design';
import { useTheme } from '@/theme/ThemeProvider';

type PersonalInsightsSectionProps = {
  style?: StyleProp<ViewStyle>;
};

export function PersonalInsightsSection({
  style,
}: PersonalInsightsSectionProps) {
  const { dashboard, spacing } = useTheme();

  return (
    <SectionCard style={style}>
      <SectionHeading
        eyebrow="INSIGHTS"
        title="Personal Insights"
        subtitle="Based on your activity"
      />

      <View
        style={[
          styles.constellation,
          {
            borderColor: dashboard.divider,
            borderRadius: DashboardRadii.tile,
            marginTop: spacing.lg,
          },
        ]}
      >
        <View
          pointerEvents="none"
          style={[styles.glow, { backgroundColor: dashboard.violetGlowSoft }]}
        />

        <View
          pointerEvents="none"
          style={[
            styles.ring,
            {
              borderColor: dashboard.divider,
              borderRadius: DashboardRadii.badge,
            },
          ]}
        />

        <View
          pointerEvents="none"
          style={[
            styles.scanLine,
            {
              backgroundColor: dashboard.divider,
              borderRadius: DashboardRadii.badge,
            },
          ]}
        />

        <DashboardSignal
          size={DashboardVisuals.insightCore}
          muted
        />

        {DashboardOrnaments.insightDots.map((dot, index) => (
          <View
            key={`${dot.top}-${dot.left}`}
            pointerEvents="none"
            style={{
              position: 'absolute',
              top: dot.top,
              left: dot.left,
              width: dot.size,
              height: dot.size,
              borderRadius: dot.size / 2,
              backgroundColor:
                index === 1
                  ? dashboard.primaryAccent
                  : dashboard.textMuted,
              opacity:
                index === 1 ? 1 : DashboardOpacity.decorativeMuted,
            }}
          />
        ))}
      </View>

      <View style={{ marginTop: spacing.lg }}>
        <DashboardEmptyState
          title="No insights yet"
          description="Insights will appear as you record activities and calibrate your capacity. Elixer does not generate insights from missing data."
        />
      </View>
    </SectionCard>
  );
}

const styles = StyleSheet.create({
  constellation: {
    height: DashboardIconSize.insightPanel,
    borderWidth: DashboardBorders.hairline,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  glow: {
    position: 'absolute',
    width: DashboardIconSize.orb,
    height: DashboardIconSize.orb,
    borderRadius: DashboardRadii.badge,
  },
  ring: {
    position: 'absolute',
    width: DashboardIconSize.orbRing,
    height: DashboardIconSize.orbRing,
    borderWidth: DashboardBorders.hairline,
    borderStyle: 'dashed',
  },
  scanLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: '50%',
    height: DashboardVisuals.insightScan,
  },
});

