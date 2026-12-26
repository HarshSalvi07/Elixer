import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { DashboardButton } from '@/components/dashboard/DashboardButton';
import {
  DashboardBorders,
  DashboardIconSize,
  DashboardRadii,
  DashboardTypography,
} from '@/theme/dashboard.design';
import { SectionCard } from '@/components/dashboard/DashboardSection';
import { GradientView } from '@/components/ui/GradientView';
import { Spacing } from '@/theme/spacing';
import { useTheme } from '@/theme/ThemeProvider';

export function DashboardLoadingState() {
  const { dashboard } = useTheme();

  return (
    <View style={[styles.centered, { backgroundColor: dashboard.background }]}>
      <GradientView
        colors={[dashboard.primaryAccent, dashboard.secondaryAccent]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.loadingRing, { borderRadius: DashboardRadii.badge }]}
      >
        <View
          style={[
            styles.loadingCore,
            { backgroundColor: dashboard.background, borderRadius: DashboardRadii.badge },
          ]}
        >
          <ActivityIndicator color={dashboard.primaryAccent} />
        </View>
      </GradientView>

      <Text
        style={[
          DashboardTypography.supporting,
          {
            color: dashboard.textSecondary,
            marginTop: Spacing.lg,
          },
        ]}
      >
        Preparing your dashboard...
      </Text>
    </View>
  );
}

type DashboardErrorStateProps = {
  message: string;
  onRetry: () => void;
};

export function DashboardErrorState({
  message,
  onRetry,
}: DashboardErrorStateProps) {
  const { dashboard, spacing } = useTheme();

  return (
    <SectionCard>
      <View style={[styles.errorMark, { backgroundColor: dashboard.error }]} />

      <Text style={[DashboardTypography.bodyStrong, { color: dashboard.error }]}>
        {message}
      </Text>

      <View style={{ marginTop: spacing.md }}>
        <DashboardButton title="Try again" onPress={onRetry} />
      </View>
    </SectionCard>
  );
}

type DashboardEmptyStateProps = {
  title: string;
  description: string;
};

export function DashboardEmptyState({
  title,
  description,
}: DashboardEmptyStateProps) {
  const { dashboard } = useTheme();

  return (
    <View style={{ gap: Spacing.xs }}>
      <Text style={[DashboardTypography.emptyTitle, { color: dashboard.text }]}>
        {title}
      </Text>

      <Text
        style={[
          DashboardTypography.emptyBody,
          { color: dashboard.textSecondary },
        ]}
      >
        {description}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing['2xl'],
  },
  loadingRing: {
    width: DashboardIconSize.loadingRing,
    height: DashboardIconSize.loadingRing,
    padding: DashboardBorders.node,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingCore: {
    width: DashboardIconSize.loadingCore,
    height: DashboardIconSize.loadingCore,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorMark: {
    width: DashboardIconSize.errorMark,
    height: DashboardIconSize.spine,
    borderRadius: DashboardRadii.badge,
    marginBottom: Spacing.md,
  },
});

