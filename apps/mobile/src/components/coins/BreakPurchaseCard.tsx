import { useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { DashboardButton } from '@/components/dashboard/DashboardButton';
import {
  SectionCard,
  SectionHeading,
} from '@/components/dashboard/DashboardSection';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import {
  formatIsoDateLabel,
  getFutureDateOptions,
  getPurchaseBlockReason,
  getRemainingBalanceAfterPurchase,
  getScheduleDateError,
  getWeekStartIsoDate,
  isValidIsoDate,
} from '@/services/coins/coins.domain';
import type {
  ProtectedBreak,
  WeeklyBreakOverview,
} from '@/services/coins/coins.types';
import {
  DashboardBorders,
  DashboardRadii,
  DashboardTypography,
} from '@/theme/dashboard.design';
import { useTheme } from '@/theme/ThemeProvider';

type PurchaseMode = 'immediate' | 'scheduled';

type BreakPurchaseCardProps = {
  priceCoins: number;
  balance: number;
  weekly: WeeklyBreakOverview;
  breaks: ProtectedBreak[];
  localDate: string;
  actionLoading: boolean;
  onPurchase: (breakDate: string | null) => void | Promise<boolean>;
};

type SummaryRowProps = {
  label: string;
  value: string;
};

function SummaryRow({ label, value }: SummaryRowProps) {
  const { dashboard, spacing } = useTheme();

  return (
    <View
      style={[
        styles.summaryRow,
        {
          gap: spacing.md,
          paddingVertical: spacing.xs,
        },
      ]}
    >
      <Text
        style={[
          DashboardTypography.caption,
          styles.summaryLabel,
          { color: dashboard.textMuted },
        ]}
      >
        {label}
      </Text>

      <Text
        style={[
          DashboardTypography.metricValue,
          styles.summaryValue,
          { color: dashboard.text },
        ]}
      >
        {value}
      </Text>
    </View>
  );
}

export function BreakPurchaseCard({
  priceCoins,
  balance,
  weekly,
  breaks,
  localDate,
  actionLoading,
  onPurchase,
}: BreakPurchaseCardProps) {
  const { dashboard, spacing } = useTheme();
  const [mode, setMode] = useState<PurchaseMode>('immediate');
  const [scheduledDate, setScheduledDate] = useState(
    getFutureDateOptions(localDate, 1)[0] ?? localDate,
  );
  const [confirmVisible, setConfirmVisible] = useState(false);

  const futureDates = getFutureDateOptions(localDate, 7);
  const scheduleError =
    mode === 'scheduled'
      ? getScheduleDateError(scheduledDate, localDate)
      : null;
  const targetDateIso = mode === 'immediate' ? localDate : scheduledDate;
  const hasValidTargetDate = isValidIsoDate(targetDateIso);
  const targetWeekStart = hasValidTargetDate
    ? getWeekStartIsoDate(targetDateIso)
    : weekly.week_start_date;
  const isCurrentWeek = targetWeekStart === weekly.week_start_date;
  const targetWeekConsumed = hasValidTargetDate && !isCurrentWeek
    ? breaks.filter(
        (item) =>
          item.week_start_date === targetWeekStart &&
          item.status !== 'cancelled',
      ).length
    : weekly.consumed;
  const targetWeeklyRemaining = hasValidTargetDate && !isCurrentWeek
    ? Math.max(weekly.limit - targetWeekConsumed, 0)
    : weekly.remaining;
  const blockReason = getPurchaseBlockReason({
    balance,
    priceCoins,
    weeklyRemaining: targetWeeklyRemaining,
  });
  const remainingBalance = getRemainingBalanceAfterPurchase(
    balance,
    priceCoins,
  );
  const canProceed = !blockReason && !scheduleError && !actionLoading;

  const protectedDateLabel =
    mode === 'immediate'
      ? `Today (${formatIsoDateLabel(localDate)})`
      : scheduleError
        ? 'Choose a valid future date'
        : formatIsoDateLabel(scheduledDate);

  function handleConfirm() {
    setConfirmVisible(false);
    void onPurchase(mode === 'immediate' ? null : scheduledDate);
  }

  const confirmMessage =
    mode === 'immediate'
      ? `Spend ${priceCoins} coins to activate a protected break for today (${formatIsoDateLabel(
          localDate,
        )})? Your remaining balance after purchase will be ${remainingBalance} coins. A protected break preserves your streak and does not complete tasks or award task coins.`
      : `Spend ${priceCoins} coins to reserve a protected break for ${formatIsoDateLabel(
          scheduledDate,
        )}? Your remaining balance after purchase will be ${remainingBalance} coins. A protected break preserves your streak and does not complete tasks or award task coins.`;

  return (
    <>
      <SectionCard>
        <SectionHeading
          eyebrow="PROTECTION"
          title="Purchase a protected break"
          subtitle="Rest without losing your streak. A protected break never counts as task completion."
        />

        <View
          style={[
            styles.modeRow,
            {
              gap: spacing.sm,
              marginTop: spacing.lg,
            },
          ]}
        >
          {(['immediate', 'scheduled'] as const).map((option) => {
            const active = mode === option;
            const label =
              option === 'immediate' ? 'Today (immediate)' : 'Schedule future';

            return (
              <Pressable
                key={option}
                accessibilityRole="button"
                accessibilityLabel={label}
                accessibilityState={{ selected: active }}
                onPress={() => setMode(option)}
                style={[
                  styles.modeButton,
                  {
                    backgroundColor: active
                      ? dashboard.elevated
                      : dashboard.secondaryBackground,
                    borderColor: active
                      ? dashboard.primaryAccent
                      : dashboard.divider,
                    borderRadius: DashboardRadii.badge,
                    paddingHorizontal: spacing.md,
                    paddingVertical: spacing.sm,
                  },
                ]}
              >
                <Text
                  style={[
                    DashboardTypography.action,
                    {
                      color: active
                        ? dashboard.primaryAccent
                        : dashboard.textSecondary,
                    },
                  ]}
                >
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {mode === 'scheduled' ? (
          <View style={{ marginTop: spacing.lg, gap: spacing.sm }}>
            <Text
              style={[
                DashboardTypography.caption,
                { color: dashboard.textMuted },
              ]}
            >
              Future calendar date (YYYY-MM-DD)
            </Text>

            <TextInput
              accessibilityLabel="Scheduled break date"
              value={scheduledDate}
              onChangeText={setScheduledDate}
              placeholder="YYYY-MM-DD"
              placeholderTextColor={dashboard.textMuted}
              autoCapitalize="none"
              autoCorrect={false}
              style={[
                styles.input,
                {
                  backgroundColor: dashboard.secondaryBackground,
                  borderColor: scheduleError
                    ? dashboard.error
                    : dashboard.divider,
                  borderRadius: DashboardRadii.input,
                  color: dashboard.text,
                  paddingHorizontal: spacing.md,
                  paddingVertical: spacing.md,
                },
              ]}
            />

            {scheduleError ? (
              <Text
                style={[
                  DashboardTypography.caption,
                  { color: dashboard.error },
                ]}
              >
                {scheduleError}
              </Text>
            ) : null}

            <View
              style={[
                styles.chipRow,
                { gap: spacing.sm },
              ]}
            >
              {futureDates.map((date) => {
                const selected = date === scheduledDate;

                return (
                  <Pressable
                    key={date}
                    accessibilityRole="button"
                    accessibilityLabel={`Choose ${date}`}
                    onPress={() => setScheduledDate(date)}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: selected
                          ? dashboard.elevated
                          : dashboard.secondaryBackground,
                        borderColor: selected
                          ? dashboard.primaryAccent
                          : dashboard.divider,
                        borderRadius: DashboardRadii.badge,
                        paddingHorizontal: spacing.sm,
                        paddingVertical: spacing.xs,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        DashboardTypography.chip,
                        {
                          color: selected
                            ? dashboard.primaryAccent
                            : dashboard.textSecondary,
                        },
                      ]}
                    >
                      {date}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null}

        <View
          style={[
            styles.summary,
            {
              marginTop: spacing.lg,
              borderColor: dashboard.divider,
              borderRadius: DashboardRadii.tile,
              padding: spacing.md,
            },
          ]}
        >
          <SummaryRow label="Cost" value={`${priceCoins} coins`} />
          <SummaryRow label="Date protected" value={protectedDateLabel} />
          <SummaryRow
            label="Target week"
            value={`Week of ${formatIsoDateLabel(targetWeekStart)}`}
          />
          <SummaryRow
            label="Available weekly allowance"
            value={`${targetWeeklyRemaining} of ${weekly.limit} remaining`}
          />
          <SummaryRow
            label="Remaining balance after purchase"
            value={`${remainingBalance} coins`}
          />
          <SummaryRow
            label="Purchase type"
            value={
              mode === 'immediate' ? 'Immediate break' : 'Scheduled break'
            }
          />
        </View>

        {blockReason ? (
          <Text
            style={[
              DashboardTypography.caption,
              { color: dashboard.warning, marginTop: spacing.md },
            ]}
          >
            {blockReason}
          </Text>
        ) : null}

        <View style={{ marginTop: spacing.lg }}>
          <DashboardButton
            title={
              mode === 'immediate'
                ? 'Buy break for today'
                : 'Reserve break day'
            }
            onPress={() => setConfirmVisible(true)}
            disabled={!canProceed}
          />
        </View>
      </SectionCard>

      <ConfirmDialog
        visible={confirmVisible}
        title="Confirm protected break purchase"
        message={confirmMessage}
        confirmLabel={`Spend ${priceCoins} coins`}
        cancelLabel="Not now"
        loading={actionLoading}
        onConfirm={handleConfirm}
        onCancel={() => setConfirmVisible(false)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  modeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  modeButton: {
    borderWidth: DashboardBorders.hairline,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    borderWidth: DashboardBorders.hairline,
    fontSize: 14,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  chip: {
    borderWidth: DashboardBorders.hairline,
  },
  summary: {
    borderWidth: DashboardBorders.hairline,
    backgroundColor: 'rgba(11, 28, 48, 0.55)',
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  summaryLabel: {
    flex: 1,
  },
  summaryValue: {
    flex: 1,
    textAlign: 'right',
  },
});
