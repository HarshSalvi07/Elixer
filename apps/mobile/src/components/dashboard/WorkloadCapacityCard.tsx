import {
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import {
  SectionCard,
  SectionHeading,
} from '@/components/dashboard/DashboardSection';
import { StatusPill } from '@/components/dashboard/StatusPill';
import {
  DashboardBorders,
  DashboardRadii,
  DashboardSemantics,
  DashboardTypography,
  DashboardVisuals,
} from '@/theme/dashboard.design';
import { Spacing } from '@/theme/spacing';
import { useTheme } from '@/theme/ThemeProvider';

const METRICS = [
  { key: 'scheduled', label: 'Scheduled commitments' },
  { key: 'available', label: 'Available time' },
  { key: 'capacity', label: 'Sustainable capacity' },
];

function CapacityGauge() {
  const { dashboard } = useTheme();

  return (
    <View
      accessible={false}
      pointerEvents="none"
      style={styles.gauge}
    >
      <View
        style={[
          styles.gaugeOrbit,
          {
            borderColor: dashboard.track,
            borderRadius: DashboardRadii.badge,
          },
        ]}
      />

      <View
        style={[
          styles.gaugeOrbitInner,
          {
            borderColor: dashboard.divider,
            borderRadius: DashboardRadii.badge,
          },
        ]}
      />

      <View
        style={[
          styles.gaugeCore,
          {
            borderColor: dashboard.warning,
            backgroundColor: dashboard.elevated,
            borderRadius: DashboardRadii.badge,
          },
        ]}
      >
        <View
          style={[
            styles.gaugeCoreDot,
            {
              backgroundColor: dashboard.warning,
              borderRadius: DashboardRadii.badge,
            },
          ]}
        />
      </View>

      <View
        style={[
          styles.gaugeTickTop,
          { backgroundColor: dashboard.warning },
        ]}
      />
      <View
        style={[
          styles.gaugeTickRight,
          { backgroundColor: dashboard.divider },
        ]}
      />
      <View
        style={[
          styles.gaugeTickBottom,
          { backgroundColor: dashboard.divider },
        ]}
      />
    </View>
  );
}

type WorkloadCapacityCardProps = {
  style?: StyleProp<ViewStyle>;
};

export function WorkloadCapacityCard({ style }: WorkloadCapacityCardProps) {
  const { dashboard, spacing } = useTheme();

  return (
    <SectionCard style={style}>
      <SectionHeading
        eyebrow="CAPACITY"
        title="Workload & Capacity"
<<<<<<< HEAD
        subtitle="Before calibration"
=======
        subtitle="Capacity summary"
>>>>>>> a045035ccf25de994f00d76bb4cee53460d0ab14
      />

      <View
        style={[
          styles.statusRow,
          {
            backgroundColor: dashboard.secondaryBackground,
            borderColor: dashboard.divider,
            borderRadius: DashboardRadii.control,
            gap: spacing.md,
            marginTop: spacing.lg,
            padding: spacing.md,
          },
        ]}
      >
        <CapacityGauge />

        <View style={[styles.statusCopy, { gap: spacing.xs }]}>
<<<<<<< HEAD
          <StatusPill label="Not calibrated" tone="warning" />
=======
          <StatusPill label="Summary not shown" tone="neutral" />
>>>>>>> a045035ccf25de994f00d76bb4cee53460d0ab14

          <Text
            style={[
              DashboardTypography.caption,
              { color: dashboard.textSecondary },
            ]}
          >
<<<<<<< HEAD
            Your sustainable workload capacity has not been established yet.
=======
            Your saved weekly availability and sustainable capacity are not
            displayed in this dashboard snapshot yet.
>>>>>>> a045035ccf25de994f00d76bb4cee53460d0ab14
          </Text>
        </View>
      </View>

      <View style={{ marginTop: spacing.lg, gap: spacing.md }}>
        {METRICS.map((metric) => (
          <View key={metric.key} style={[styles.metricRow, { gap: spacing.md }]}>
            <Text style={[DashboardTypography.metric, { color: dashboard.textSecondary }]}>
              {metric.label}
            </Text>

            <View
              style={[styles.leader, { backgroundColor: DashboardSemantics.track }]}
            />

            <View style={styles.metricValue}>
              <Text
                style={[
                  DashboardTypography.metricValue,
                  { color: dashboard.textSecondary },
                ]}
              >
<<<<<<< HEAD
                Not set
=======
                Not shown
>>>>>>> a045035ccf25de994f00d76bb4cee53460d0ab14
              </Text>
              <Text style={[DashboardTypography.note, { color: dashboard.textMuted }]}>
                hrs / week
              </Text>
            </View>
          </View>
        ))}
      </View>

      <View
        style={[
          styles.note,
          {
            borderColor: dashboard.divider,
            marginTop: spacing.lg,
            paddingTop: spacing.md,
          },
        ]}
      >
        <Text style={[DashboardTypography.note, { color: dashboard.textMuted }]}>
          Areas of interest and priorities are preferences, not workload
<<<<<<< HEAD
          commitments. Capacity figures appear only after schedule assessment
          and calibration.
=======
          commitments. Capacity figures are captured during Capacity
          Assessment and Evaluation and are not shown in this dashboard
          snapshot.
>>>>>>> a045035ccf25de994f00d76bb4cee53460d0ab14
        </Text>
      </View>
    </SectionCard>
  );
}

const styles = StyleSheet.create({
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: DashboardBorders.hairline,
  },
  statusCopy: {
    flex: 1,
    minWidth: 0,
  },
  gauge: {
    width: DashboardVisuals.capacityGauge,
    height: DashboardVisuals.capacityGauge,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gaugeOrbit: {
    position: 'absolute',
    width: DashboardVisuals.capacityGauge,
    height: DashboardVisuals.capacityGauge,
    borderWidth: DashboardBorders.hairline,
  },
  gaugeOrbitInner: {
    position: 'absolute',
    width: DashboardVisuals.capacityGaugeInner,
    height: DashboardVisuals.capacityGaugeInner,
    borderWidth: DashboardBorders.hairline,
    borderStyle: 'dashed',
  },
  gaugeCore: {
    width: DashboardVisuals.capacityGaugeCore,
    height: DashboardVisuals.capacityGaugeCore,
    borderWidth: DashboardBorders.node,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gaugeCoreDot: {
    width: DashboardVisuals.emptySignalCore,
    height: DashboardVisuals.emptySignalCore,
  },
  gaugeTickTop: {
    position: 'absolute',
    top: 0,
    left:
      (DashboardVisuals.capacityGauge - DashboardVisuals.capacityTick) / 2,
    width: DashboardVisuals.capacityTick,
    height: DashboardVisuals.capacityTickLength,
    borderRadius: DashboardRadii.badge,
  },
  gaugeTickRight: {
    position: 'absolute',
    right: 0,
    top:
      (DashboardVisuals.capacityGauge - DashboardVisuals.capacityTickLength) / 2,
    width: DashboardVisuals.capacityTickLength,
    height: DashboardVisuals.capacityTick,
    borderRadius: DashboardRadii.badge,
  },
  gaugeTickBottom: {
    position: 'absolute',
    bottom: 0,
    left:
      (DashboardVisuals.capacityGauge - DashboardVisuals.capacityTick) / 2,
    width: DashboardVisuals.capacityTick,
    height: DashboardVisuals.capacityTickLength,
    borderRadius: DashboardRadii.badge,
  },
  metricRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  leader: {
    flex: 1,
    height: DashboardBorders.hairline,
  },
  metricValue: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: Spacing.xs,
  },
  note: {
    borderTopWidth: DashboardBorders.hairline,
  },
});

