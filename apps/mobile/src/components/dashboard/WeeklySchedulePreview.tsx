import {
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import {
  formatShortDate,
  getCurrentWeek,
  isSameDay,
} from '@/components/dashboard/format';
import {
  SectionCard,
  SectionHeading,
} from '@/components/dashboard/DashboardSection';
import { DashboardSignal } from '@/components/dashboard/DashboardSignal';
import { DashboardEmptyState } from '@/components/dashboard/DashboardStates';
import { GradientView } from '@/components/ui/GradientView';
import {
  DashboardBorders,
  DashboardGradients,
  DashboardRadii,
  DashboardTypography,
  DashboardVisuals,
} from '@/theme/dashboard.design';
import { Spacing } from '@/theme/spacing';
import { useTheme } from '@/theme/ThemeProvider';

type WeeklySchedulePreviewProps = {
  style?: StyleProp<ViewStyle>;
};

export function WeeklySchedulePreview({ style }: WeeklySchedulePreviewProps) {
  const { dashboard, spacing } = useTheme();
  const today = new Date();
  const week = getCurrentWeek(today);
  const weekLabel = `${formatShortDate(week[0])} - ${formatShortDate(week[6])}`;

  return (
    <SectionCard style={style}>
      <SectionHeading
        eyebrow="THIS WEEK"
        title="This Week"
        subtitle={weekLabel}
      />

      <View style={[styles.dayRow, { gap: spacing.xs, marginTop: spacing.lg }]}>
        {week.map((day) => {
          const isToday = isSameDay(day, today);
          const weekdayLabel = day
            .toLocaleDateString(undefined, { weekday: 'short' })
            .slice(0, 3);

          if (isToday) {
            return (
              <GradientView
                key={day.toISOString()}
                colors={DashboardGradients.brand}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={[
                  styles.day,
                  { borderRadius: DashboardRadii.input, paddingVertical: spacing.sm },
                ]}
              >
                <Text
                  style={[
                    DashboardTypography.chip,
                    { color: dashboard.onAccent },
                  ]}
                >
                  {weekdayLabel}
                </Text>

                <Text
                  style={[
                    DashboardTypography.numeric,
                    { color: dashboard.onAccent, marginTop: spacing.xs },
                  ]}
                >
                  {day.getDate()}
                </Text>
              </GradientView>
            );
          }

          return (
            <View
              key={day.toISOString()}
              style={[
                styles.day,
                {
                  backgroundColor: dashboard.secondaryBackground,
                  borderColor: dashboard.divider,
                  borderRadius: DashboardRadii.input,
                  paddingVertical: spacing.sm,
                },
              ]}
            >
              <Text
                style={[
                  DashboardTypography.chip,
                  { color: dashboard.textMuted },
                ]}
              >
                {weekdayLabel}
              </Text>

              <Text
                style={[
                  DashboardTypography.numeric,
                  { color: dashboard.textSecondary, marginTop: spacing.xs },
                ]}
              >
                {day.getDate()}
              </Text>
            </View>
          );
        })}
      </View>

      <View
        style={[
          styles.openState,
          {
            backgroundColor: dashboard.secondaryBackground,
            borderColor: dashboard.divider,
            borderRadius: DashboardRadii.control,
            marginTop: spacing.lg,
            padding: spacing.md,
          },
        ]}
      >
        <DashboardSignal size={DashboardVisuals.emptySignal} />

        <View style={styles.openText}>
          <DashboardEmptyState
<<<<<<< HEAD
            title="Your weekly schedule isn't available yet"
            description="Weekly schedule assessment is part of an upcoming onboarding phase. Once it is set up, your commitments and available time will appear here."
=======
            title="Weekly schedule summary isn't shown here yet"
            description="Your availability and commitments are captured during Capacity Assessment. This dashboard does not display the saved schedule summary yet."
>>>>>>> a045035ccf25de994f00d76bb4cee53460d0ab14
          />
        </View>
      </View>
    </SectionCard>
  );
}

const styles = StyleSheet.create({
  dayRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  day: {
    flex: 1,
    minHeight: Spacing['5xl'],
    borderWidth: DashboardBorders.hairline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  openState: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: DashboardBorders.hairline,
    gap: Spacing.md,
  },
  openText: {
    flex: 1,
    minWidth: 0,
  },
});

