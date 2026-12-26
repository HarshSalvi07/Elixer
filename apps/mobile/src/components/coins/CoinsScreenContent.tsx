import { useState } from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BreakPurchaseCard } from '@/components/coins/BreakPurchaseCard';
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
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import type { CoinsData } from '@/hooks/use-coins-data';
import {
  formatCoins,
  formatIsoDateLabel,
  formatNumber,
  formatSignedCoins,
  formatTimestampDateLabel,
  getBreakStatusLabel,
  getIsoDateInTimeZone,
  getRelativeExpiryLabel,
  getTodayStatusLabel,
  getTodayStatusTone,
  getTransactionTypeLabel,
} from '@/services/coins/coins.domain';
import type { ProtectedBreak } from '@/services/coins/coins.types';
import {
  DashboardBorders,
  DashboardRadii,
  DashboardTypography,
} from '@/theme/dashboard.design';
import { useTheme } from '@/theme/ThemeProvider';

type CoinsScreenContentProps = {
  coins: CoinsData;
  onBack: () => void;
};

type StatRowProps = {
  label: string;
  value: string;
  valueColor?: string;
};

function StatRow({ label, value, valueColor }: StatRowProps) {
  const { dashboard, spacing } = useTheme();

  return (
    <View
      style={[
        styles.statRow,
        { gap: spacing.md, paddingVertical: spacing.xs },
      ]}
    >
      <Text
        style={[
          DashboardTypography.caption,
          styles.statLabel,
          { color: dashboard.textMuted },
        ]}
      >
        {label}
      </Text>

      <Text
        style={[
          DashboardTypography.metricValue,
          styles.statValue,
          { color: valueColor ?? dashboard.text },
        ]}
      >
        {value}
      </Text>
    </View>
  );
}

export function CoinsScreenContent({
  coins,
  onBack,
}: CoinsScreenContentProps) {
  const { dashboard, spacing } = useTheme();
  const insets = useSafeAreaInsets();
  const [cancelTarget, setCancelTarget] = useState<ProtectedBreak | null>(
    null,
  );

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
    purchaseBreak,
    cancelBreak,
    markNotificationRead,
  } = coins;

  if (loading && !hasLoaded) {
    return <DashboardLoadingState />;
  }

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
          <View style={{ gap: spacing.sm }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Go back"
              onPress={onBack}
              style={styles.backButton}
            >
              <Text
                style={[
                  DashboardTypography.action,
                  { color: dashboard.primaryAccent },
                ]}
              >
                {'\u2039'} Back
              </Text>
            </Pressable>

            <Text
              style={[
                DashboardTypography.eyebrow,
                { color: dashboard.primaryAccent },
              ]}
            >
              REWARDS
            </Text>

            <Text
              style={[DashboardTypography.section, { color: dashboard.text }]}
            >
              Coins &amp; Breaks
            </Text>

            {overview ? (
              <Text
                style={[
                  DashboardTypography.supporting,
                  { color: dashboard.textMuted },
                ]}
              >
                {formatIsoDateLabel(overview.local_date)} {'\u00b7'}{' '}
                {overview.timezone}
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
                  eyebrow="WALLET"
                  title={`${formatCoins(
                    overview.wallet.available_balance,
                  )} available`}
                  subtitle={`Protected break day price: ${formatNumber(
                    overview.price_coins,
                  )} coins`}
                />

                <View style={{ marginTop: spacing.lg }}>
                  <StatRow
                    label="Available balance"
                    value={formatCoins(
                      overview.wallet.available_balance,
                    )}
                  />
                  <StatRow
                    label="Coins earned"
                    value={formatCoins(overview.wallet.total_earned)}
                  />
                  <StatRow
                    label="Coins spent"
                    value={formatCoins(overview.wallet.total_spent)}
                  />
                  <StatRow
                    label="Coins expired"
                    value={formatCoins(overview.wallet.total_expired)}
                  />
                  <StatRow
                    label="Coins refunded"
                    value={formatCoins(overview.wallet.total_refunded)}
                  />
                </View>
              </SectionCard>

              <SectionCard>
                <SectionHeading
                  eyebrow="STREAK"
                  title={`${overview.streak.current_streak} day streak`}
                  subtitle={`Best streak: ${overview.streak.best_streak} days`}
                />

                <View
                  style={[
                    styles.pillRow,
                    { marginTop: spacing.md, gap: spacing.sm },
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
                </View>

                <View
                  style={[
                    styles.weeklyBox,
                    {
                      marginTop: spacing.lg,
                      borderColor: dashboard.divider,
                      borderRadius: DashboardRadii.tile,
                      padding: spacing.md,
                      gap: spacing.xs,
                    },
                  ]}
                >
                  <Text
                    style={[
                      DashboardTypography.bodyStrong,
                      { color: dashboard.text },
                    ]}
                  >
                    Weekly protected break allowance
                  </Text>

                  <Text
                    style={[
                      DashboardTypography.supporting,
                      { color: dashboard.textSecondary },
                    ]}
                  >
                    {overview.weekly.consumed} of {overview.weekly.limit}{' '}
                    protected days used {'\u00b7'} {overview.weekly.remaining}{' '}
                    remaining
                  </Text>

                  <Text
                    style={[
                      DashboardTypography.caption,
                      { color: dashboard.textMuted },
                    ]}
                  >
                    Week of{' '}
                    {formatIsoDateLabel(overview.weekly.week_start_date)} (Monday
                    to Sunday, local time)
                  </Text>
                </View>
              </SectionCard>

              <BreakPurchaseCard
                priceCoins={overview.price_coins}
                balance={overview.wallet.available_balance}
                weekly={overview.weekly}
                breaks={overview.breaks}
                localDate={overview.local_date}
                actionLoading={actionLoading}
                onPurchase={purchaseBreak}
              />

              <SectionCard>
                <SectionHeading
                  eyebrow="BREAKS"
                  title="Protected break days"
                  subtitle="Future reservations can be cancelled before their local calendar date begins."
                />

                <View
                  style={{ gap: spacing.md, marginTop: spacing.lg }}
                >
                  {overview.breaks.length === 0 ? (
                    <DashboardEmptyState
                      title="No protected breaks yet"
                      description="Purchase a break for today or schedule one in advance."
                    />
                  ) : (
                    overview.breaks.map((item) => (
                      <View
                        key={item.id}
                        style={[
                          styles.rowCard,
                          {
                            borderColor: dashboard.divider,
                            borderRadius: DashboardRadii.tile,
                            padding: spacing.lg,
                            gap: spacing.sm,
                            backgroundColor: dashboard.secondaryBackground,
                          },
                        ]}
                      >
                        <View style={styles.rowHeader}>
                          <Text
                            style={[
                              DashboardTypography.bodyStrong,
                              { color: dashboard.text },
                            ]}
                          >
                            {formatIsoDateLabel(item.break_date)}
                          </Text>

                          <StatusPill
                            label={getBreakStatusLabel(item.status)}
                            tone={
                              item.status === 'used'
                                ? 'success'
                                : item.status === 'scheduled'
                                  ? 'accent'
                                  : 'muted'
                            }
                          />
                        </View>

                        <Text
                          style={[
                            DashboardTypography.caption,
                            { color: dashboard.textMuted },
                          ]}
                        >
                          {formatCoins(item.price_coins)} {'\u00b7'} Week of{' '}
                          {formatIsoDateLabel(item.week_start_date)}
                        </Text>

                        {item.cancellable ? (
                          <View style={{ marginTop: spacing.xs }}>
                            <DashboardButton
                              title="Cancel break"
                              variant="tertiary"
                              disabled={actionLoading}
                              onPress={() => setCancelTarget(item)}
                            />
                          </View>
                        ) : null}
                      </View>
                    ))
                  )}
                </View>
              </SectionCard>

              <SectionCard>
                <SectionHeading
                  eyebrow="COIN EXPIRY"
                  title="Coin batches"
                  subtitle={`Every earned batch expires ${overview.coin_expiry_days} days after it is earned. Earliest-expiring coins are spent first.`}
                />

                <View
                  style={{ gap: spacing.md, marginTop: spacing.lg }}
                >
                  {overview.batches.length === 0 ? (
                    <DashboardEmptyState
                      title="No active coin batches"
                      description="Coins appear here as soon as you complete tasks."
                    />
                  ) : (
                    overview.batches.map((batch) => {
                      const expiryDate = getIsoDateInTimeZone(
                        batch.expires_at,
                        overview.timezone,
                      );

                      return (
                        <View
                          key={batch.id}
                          style={[
                            styles.rowCard,
                            {
                              borderColor: dashboard.divider,
                              borderRadius: DashboardRadii.tile,
                              padding: spacing.lg,
                              gap: spacing.xs,
                              backgroundColor:
                                dashboard.secondaryBackground,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              DashboardTypography.bodyStrong,
                              { color: dashboard.text },
                            ]}
                          >
                            {formatNumber(batch.remaining_amount)} of{' '}
                            {formatNumber(batch.earned_amount)} coins remaining
                          </Text>

                          <Text
                            style={[
                              DashboardTypography.caption,
                              { color: dashboard.textSecondary },
                            ]}
                          >
                            Expires{' '}
                            {formatIsoDateLabel(expiryDate)} {'\u00b7'}{' '}
                            {getRelativeExpiryLabel(
                              batch.expires_at,
                              overview.local_date,
                              overview.timezone,
                            )}
                          </Text>
                        </View>
                      );
                    })
                  )}
                </View>
              </SectionCard>

              <SectionCard>
                <SectionHeading
                  eyebrow="REMINDERS"
                  title="Expiry notifications"
                  subtitle="Reminders are sent 3, 2, and 1 day before expiry, and on the expiry date."
                />

                <View
                  style={{ gap: spacing.md, marginTop: spacing.lg }}
                >
                  {overview.notifications.length === 0 ? (
                    <DashboardEmptyState
                      title="No expiry reminders yet"
                      description="You will be notified before any earned coin batch expires."
                    />
                  ) : (
                    overview.notifications.map((notification) => (
                      <View
                        key={notification.id}
                        style={[
                          styles.rowCard,
                          {
                            borderColor: dashboard.divider,
                            borderRadius: DashboardRadii.tile,
                            padding: spacing.lg,
                            gap: spacing.xs,
                            backgroundColor:
                              dashboard.secondaryBackground,
                          },
                        ]}
                      >
                        <View style={styles.rowHeader}>
                          <Text
                            style={[
                              DashboardTypography.bodyStrong,
                              { color: dashboard.text, flex: 1 },
                            ]}
                          >
                            {notification.title}
                          </Text>

                          <StatusPill
                            label={
                              notification.read_at ? 'Read' : 'New'
                            }
                            tone={notification.read_at ? 'muted' : 'accent'}
                          />
                        </View>

                        <Text
                          style={[
                            DashboardTypography.supporting,
                            { color: dashboard.textSecondary },
                          ]}
                        >
                          {notification.body}
                        </Text>

                        <Text
                          style={[
                            DashboardTypography.caption,
                            { color: dashboard.textMuted },
                          ]}
                        >
                          {formatTimestampDateLabel(
                            notification.scheduled_for,
                            overview.timezone,
                          )}
                        </Text>

                        {!notification.read_at ? (
                          <DashboardButton
                            title="Mark as read"
                            variant="tertiary"
                            disabled={actionLoading}
                            onPress={() => {
                              void markNotificationRead(notification.id);
                            }}
                          />
                        ) : null}
                      </View>
                    ))
                  )}
                </View>
              </SectionCard>

              <SectionCard>
                <SectionHeading
                  eyebrow="LEDGER"
                  title="Transaction history"
                  subtitle="Every coin change is attributable to its source."
                />

                <View
                  style={{ gap: spacing.md, marginTop: spacing.lg }}
                >
                  {overview.transactions.length === 0 ? (
                    <DashboardEmptyState
                      title="No transactions yet"
                      description="Complete a task to earn your first coins."
                    />
                  ) : (
                    overview.transactions.map((transaction) => (
                      <View
                        key={transaction.id}
                        style={[
                          styles.rowCard,
                          {
                            borderColor: dashboard.divider,
                            borderRadius: DashboardRadii.tile,
                            padding: spacing.lg,
                            gap: spacing.xs,
                            backgroundColor:
                              dashboard.secondaryBackground,
                          },
                        ]}
                      >
                        <View style={styles.rowHeader}>
                          <Text
                            style={[
                              DashboardTypography.bodyStrong,
                              { color: dashboard.text, flex: 1 },
                            ]}
                          >
                            {transaction.description}
                          </Text>

                          <Text
                            style={[
                              DashboardTypography.metricValue,
                              {
                                color:
                                  transaction.amount >= 0
                                    ? dashboard.success
                                    : dashboard.error,
                              },
                            ]}
                          >
                            {formatSignedCoins(transaction.amount)} coins
                          </Text>
                        </View>

                        <Text
                          style={[
                            DashboardTypography.caption,
                            { color: dashboard.textSecondary },
                          ]}
                        >
                          {getTransactionTypeLabel(
                            transaction.transaction_type,
                          )}{' '}
                          {'\u00b7'} Balance after:{' '}
                          {formatCoins(transaction.balance_after)}
                        </Text>

                        <Text
                          style={[
                            DashboardTypography.caption,
                            { color: dashboard.textMuted },
                          ]}
                        >
                          {formatTimestampDateLabel(
                            transaction.created_at,
                            overview.timezone,
                          )}
                        </Text>
                      </View>
                    ))
                  )}
                </View>
              </SectionCard>
            </>
          ) : null}
        </View>
      </ScrollView>

      <ConfirmDialog
        visible={Boolean(cancelTarget)}
        title="Cancel protected break?"
        message={
          cancelTarget
            ? `Cancel the protected break for ${formatIsoDateLabel(
                cancelTarget.break_date,
              )} and refund ${formatNumber(
                cancelTarget.price_coins,
              )} coins? Coins are restored to their original expiry batches. Any portion from a batch that already expired remains non-spendable.`
            : ''
        }
        confirmLabel="Cancel & refund"
        cancelLabel="Keep break"
        loading={actionLoading}
        onConfirm={() => {
          if (cancelTarget) {
            const breakId = cancelTarget.id;
            setCancelTarget(null);
            void cancelBreak(breakId);
          }
        }}
        onCancel={() => setCancelTarget(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  backButton: {
    alignSelf: 'flex-start',
    paddingVertical: 4,
    paddingRight: 10,
  },
  pillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
  },
  statRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  statLabel: {
    flex: 1,
  },
  statValue: {
    flex: 1,
    textAlign: 'right',
  },
  weeklyBox: {
    borderWidth: DashboardBorders.hairline,
  },
  rowCard: {
    borderWidth: DashboardBorders.hairline,
  },
  rowHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 12,
  },
});
