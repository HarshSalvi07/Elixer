import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DashboardButton } from '@/components/dashboard/DashboardButton';
import {
  SectionCard,
  SectionHeading,
} from '@/components/dashboard/DashboardSection';
import {
  DashboardEmptyState,
  DashboardErrorState,
  DashboardLoadingState,
} from '@/components/dashboard/DashboardStates';
import { StatusPill } from '@/components/dashboard/StatusPill';
import type { CoinsData } from '@/hooks/use-coins-data';
import {
  formatCoins,
  formatIsoDateLabel,
  formatNumber,
  getTodayStatusLabel,
  getTodayStatusTone,
} from '@/services/coins/coins.domain';
import type { DailyTask } from '@/services/coins/coins.types';
import {
  DashboardBorders,
  DashboardRadii,
  DashboardTypography,
} from '@/theme/dashboard.design';
import { useTheme } from '@/theme/ThemeProvider';

type TasksScreenContentProps = {
  coins: CoinsData;
  onOpenCoins: () => void;
};

type TaskRowProps = {
  task: DailyTask;
  protectedDay: boolean;
  disabled: boolean;
  onComplete: () => void;
};

function TaskRow({
  task,
  protectedDay,
  disabled,
  onComplete,
}: TaskRowProps) {
  const { dashboard, spacing } = useTheme();
  const completed = Boolean(task.completed_at);

  const statusLabel = completed
    ? 'Completed'
    : protectedDay
      ? 'Protected day'
      : 'Pending';
  const statusTone = completed
    ? 'success'
    : protectedDay
      ? 'accent'
      : 'neutral';

  return (
    <View
      style={[
        styles.taskRow,
        {
          backgroundColor: dashboard.secondaryBackground,
          borderColor: dashboard.divider,
          borderRadius: DashboardRadii.tile,
          padding: spacing.lg,
          gap: spacing.md,
        },
      ]}
    >
      <View style={{ gap: spacing.xs }}>
        <Text
          style={[
            DashboardTypography.bodyStrong,
            { color: dashboard.text },
          ]}
        >
          {task.title}
        </Text>

        <View
          style={[
            styles.metaRow,
            { gap: spacing.sm },
          ]}
        >
          <StatusPill
            label={task.is_mandatory ? 'Mandatory' : 'Optional'}
            tone={task.is_mandatory ? 'high' : 'neutral'}
          />

          <Text
            style={[
              DashboardTypography.caption,
              {
                color:
                  task.reward_coins === null
                    ? dashboard.textMuted
                    : dashboard.primaryAccent,
              },
            ]}
          >
            {task.reward_coins === null
              ? 'Reward not configured'
              : `+${formatNumber(task.reward_coins)} coins`}
          </Text>

          <StatusPill label={statusLabel} tone={statusTone} />
        </View>
      </View>

      <DashboardButton
        title={completed ? 'Completed' : 'Complete task'}
        variant={completed ? 'tertiary' : 'secondary'}
        onPress={onComplete}
        disabled={completed || protectedDay || disabled}
      />
    </View>
  );
}

export function TasksScreenContent({
  coins,
  onOpenCoins,
}: TasksScreenContentProps) {
  const { dashboard, spacing } = useTheme();
  const insets = useSafeAreaInsets();
  const {
    overview,
    loading,
    hasLoaded,
    error,
    refreshing,
    reload,
    actionLoading,
    actionError,
    actionMessage,
    completeTask,
  } = coins;

  if (loading && !hasLoaded) {
    return <DashboardLoadingState />;
  }

  const mandatoryTasks =
    overview?.tasks.filter((task) => task.is_mandatory) ?? [];
  const optionalTasks =
    overview?.tasks.filter((task) => !task.is_mandatory) ?? [];
  const protectedDay = overview?.streak.today_status === 'protected';

  return (
    <View style={[styles.container, { backgroundColor: dashboard.background }]}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingTop: insets.top + spacing.lg,
          paddingHorizontal: spacing.lg,
          paddingBottom: spacing['4xl'] + insets.bottom,
        }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={reload}
            tintColor={dashboard.primaryAccent}
            colors={[dashboard.primaryAccent]}
            progressBackgroundColor={dashboard.card}
          />
        }
      >
        <View style={{ gap: spacing.xl }}>
          <View style={{ gap: spacing.xs }}>
            <Text
              style={[
                DashboardTypography.eyebrow,
                { color: dashboard.primaryAccent },
              ]}
            >
              DAILY PLAN
            </Text>

            <Text
              style={[
                DashboardTypography.section,
                { color: dashboard.text },
              ]}
            >
              Today&apos;s Tasks
            </Text>

            {overview ? (
              <Text
                style={[
                  DashboardTypography.supporting,
                  { color: dashboard.textMuted },
                ]}
              >
                {formatIsoDateLabel(overview.local_date)}
              </Text>
            ) : null}
          </View>

          {error && overview ? (
            <Text
              style={[
                DashboardTypography.caption,
                { color: dashboard.warning },
              ]}
            >
              {error}
            </Text>
          ) : null}

          {actionError ? (
            <Text
              accessibilityRole="alert"
              style={[
                DashboardTypography.bodyStrong,
                { color: dashboard.error },
              ]}
            >
              {actionError}
            </Text>
          ) : null}

          {actionMessage ? (
            <Text
              style={[
                DashboardTypography.bodyStrong,
                { color: dashboard.success },
              ]}
            >
              {actionMessage}
            </Text>
          ) : null}

          {error && !overview ? (
            <DashboardErrorState message={error} onRetry={reload} />
          ) : null}

          {overview ? (
            <>
              <SectionCard>
                <SectionHeading
                  eyebrow="STREAK"
                  title={`${overview.streak.current_streak} day streak`}
                  subtitle={`Best streak: ${overview.streak.best_streak} days`}
                />

                <View
                  style={[
                    styles.pillRow,
                    {
                      marginTop: spacing.md,
                      gap: spacing.sm,
                    },
                  ]}
                >
                  <StatusPill
                    label={getTodayStatusLabel(
                      overview.streak.today_status,
                    )}
                    tone={getTodayStatusTone(
                      overview.streak.today_status,
                    )}
                  />

                  <StatusPill
                    label={`${formatCoins(
                      overview.wallet.available_balance,
                    )} available`}
                    tone="neutral"
                  />
                </View>

                {protectedDay ? (
                  <Text
                    style={[
                      DashboardTypography.supporting,
                      {
                        color: dashboard.textSecondary,
                        marginTop: spacing.md,
                      },
                    ]}
                  >
                    Today is a protected break day. Your streak is preserved
                    and tasks do not award coins today.
                  </Text>
                ) : null}

                <Text
                  style={[
                    DashboardTypography.supporting,
                    {
                      color: dashboard.textSecondary,
                      marginTop: spacing.md,
                    },
                  ]}
                >
                  Protected breaks this week:{' '}
                  {overview.weekly.consumed} of {overview.weekly.limit} used
                  {' \u00b7 '}
                  {overview.weekly.remaining} remaining
                </Text>

                <View style={{ marginTop: spacing.lg }}>
                  <DashboardButton
                    title="Coins & Breaks"
                    variant="secondary"
                    onPress={onOpenCoins}
                  />
                </View>
              </SectionCard>

              <SectionCard>
                <SectionHeading
                  eyebrow="REQUIRED"
                  title="Mandatory tasks"
                  subtitle="Complete every mandatory task to maintain your streak."
                />

                <View
                  style={{
                    gap: spacing.md,
                    marginTop: spacing.lg,
                  }}
                >
                  {mandatoryTasks.length === 0 ? (
                    <DashboardEmptyState
                      title="No mandatory tasks today"
                      description="Mandatory tasks appear here from your active areas of interest."
                    />
                  ) : (
                    mandatoryTasks.map((task) => (
                      <TaskRow
                        key={task.id}
                        task={task}
                        protectedDay={protectedDay}
                        disabled={actionLoading}
                        onComplete={() => {
                          void completeTask(task.id);
                        }}
                      />
                    ))
                  )}
                </View>
              </SectionCard>

              <SectionCard>
                <SectionHeading
                  eyebrow="OPTIONAL"
                  title="Optional tasks"
                  subtitle="Optional tasks never affect your streak; configured rewards earn coins."
                />

                <View
                  style={{
                    gap: spacing.md,
                    marginTop: spacing.lg,
                  }}
                >
                  {optionalTasks.length === 0 ? (
                    <DashboardEmptyState
                      title="No optional tasks today"
                      description="Optional growth activities appear here from your active areas of interest."
                    />
                  ) : (
                    optionalTasks.map((task) => (
                      <TaskRow
                        key={task.id}
                        task={task}
                        protectedDay={protectedDay}
                        disabled={actionLoading}
                        onComplete={() => {
                          void completeTask(task.id);
                        }}
                      />
                    ))
                  )}
                </View>
              </SectionCard>
            </>
          ) : null}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  taskRow: {
    borderWidth: DashboardBorders.hairline,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
  },
  pillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
  },
});
