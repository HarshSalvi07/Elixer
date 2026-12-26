import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GradientButton } from '@/components/ui/GradientButton';
import { GradientView } from '@/components/ui/GradientView';
import { useAuth } from '@/providers/AuthProvider';
import {
  type Phase5WelcomeSummary,
  type RemainingCapacityCategoryKey,
  runPhase5CompletionTransition,
} from '@/services/capacity-evaluation/phase5Welcome';
import {
  completePhase5Welcome,
  loadPhase5Welcome,
} from '@/services/capacity-evaluation/phase5Welcome.service';
import { useTheme } from '@/theme/ThemeProvider';

function categoryAccentColor(
  key: RemainingCapacityCategoryKey,
  colors: { success: string; primary: string; warning: string; error: string },
): string {
  switch (key) {
    case 'room_to_explore':
      return colors.success;
    case 'good_position_to_grow':
      return colors.primary;
    case 'grow_thoughtfully':
      return colors.warning;
    case 'protect_current_balance':
      return colors.error;
  }
}

export function OnboardingWelcomeScreen() {
  const { colors, spacing, radius, typography } = useTheme();
  const { user } = useAuth();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const userId = user?.id;

  const [summary, setSummary] = useState<Phase5WelcomeSummary | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [isCompleting, setIsCompleting] = useState(false);
  const [completionError, setCompletionError] = useState('');

  const mountedRef = useRef(true);
  const workingRef = useRef(false);

  const loadWelcome = useCallback(async () => {
    if (!userId) {
      setSummary(null);
      setLoadError('Your session has expired. Please sign in again.');
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setLoadError('');
    setCompletionError('');

    try {
      const result = await loadPhase5Welcome(userId);
      if (!mountedRef.current) return;

      if (result.kind === 'redirect') {
        router.replace(result.href);
        return;
      }

      if (result.kind === 'error') {
        setSummary(null);
        setLoadError(result.message);
        return;
      }

      setSummary(result.summary);
    } catch {
      if (mountedRef.current) {
        setSummary(null);
        setLoadError('We could not load your starting position. Please check your connection and try again.');
      }
    } finally {
      if (mountedRef.current) setIsLoading(false);
    }
  }, [router, userId]);

  useEffect(() => {
    mountedRef.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadWelcome();
    return () => {
      mountedRef.current = false;
    };
  }, [loadWelcome]);

  const handleGoToDashboard = async () => {
    if (!userId || workingRef.current) return;

    workingRef.current = true;
    setIsCompleting(true);
    setCompletionError('');

    try {
      await runPhase5CompletionTransition({
        completion: () => completePhase5Welcome(userId),
        navigate: (href) => {
          if (mountedRef.current) {
            router.replace(href);
          }
        },
      });
    } catch {
      if (mountedRef.current) {
        setCompletionError('We could not save your completion. Please try again.');
      }
    } finally {
      workingRef.current = false;
      if (mountedRef.current) setIsCompleting(false);
    }
  };

  if (isLoading || (!summary && !loadError)) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background, padding: spacing['2xl'] }]}>
        <ActivityIndicator color={colors.primary} />
        <Text
          style={{
            color: colors.textSecondary,
            fontSize: typography.fontSize.sm,
            marginTop: spacing.md,
            textAlign: 'center',
          }}
        >
          Preparing your starting position...
        </Text>
      </View>
    );
  }

  if (loadError || !summary) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background, padding: spacing['2xl'] }]}>
        <Text
          accessibilityRole="header"
          style={{
            color: colors.text,
            fontSize: typography.fontSize['2xl'],
            lineHeight: typography.lineHeight['2xl'],
            fontWeight: typography.fontWeight.bold,
            textAlign: 'center',
          }}
        >
          We could not load your starting position
        </Text>
        <Text
          style={{
            color: colors.textSecondary,
            fontSize: typography.fontSize.sm,
            lineHeight: typography.lineHeight.sm,
            marginTop: spacing.sm,
            textAlign: 'center',
          }}
        >
          {loadError || 'Please try again.'}
        </Text>
        <View style={{ width: '100%', maxWidth: 360, marginTop: spacing.xl }}>
          <GradientButton title="Try again" onPress={() => void loadWelcome()} />
        </View>
      </View>
    );
  }

  const metrics = [
    { label: 'Weekly Available Time', value: summary.weeklyAvailableText },
    { label: 'Sustainable Weekly Capacity', value: summary.sustainableWeeklyText },
    { label: 'Current Approved POI Workload', value: summary.approvedPoiWorkloadText },
  ];

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{
        paddingHorizontal: spacing['2xl'],
        paddingTop: spacing['2xl'],
        paddingBottom: Math.max(insets.bottom, spacing['2xl']) + spacing['2xl'],
      }}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.hero}>
        <View
          pointerEvents="none"
          style={[
            styles.decorLarge,
            { backgroundColor: colors.primary, opacity: 0.07 },
          ]}
        />
        <View
          pointerEvents="none"
          style={[
            styles.decorSmall,
            { backgroundColor: colors.secondary, opacity: 0.1 },
          ]}
        />

        <GradientView
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={[styles.accent, { borderRadius: radius.full }]}
        />
        <Text
          accessibilityRole="header"
          style={{
            color: colors.text,
            fontSize: typography.fontSize['4xl'],
            lineHeight: typography.lineHeight['4xl'],
            fontWeight: typography.fontWeight.bold,
          }}
        >
          Welcome to Elixer
        </Text>
        <Text
          style={{
            color: colors.textSecondary,
            fontSize: typography.fontSize.md,
            lineHeight: typography.lineHeight.md,
            marginTop: spacing.md,
          }}
        >
          You&apos;ve taken the first step toward building a life that works for you. Your commitments,
          available time, and growth priorities have helped establish your starting point. Elixer is
          ready to help you move forward at a sustainable pace.
        </Text>
      </View>

      <View style={{ marginTop: spacing['2xl'] }}>
        <Text
          style={{
            color: colors.text,
            fontSize: typography.fontSize.lg,
            lineHeight: typography.lineHeight.lg,
            fontWeight: typography.fontWeight.bold,
            marginBottom: spacing.md,
          }}
        >
          Your starting position
        </Text>
        <View
          style={{
            backgroundColor: colors.surface,
            borderColor: colors.border,
            borderWidth: 1,
            borderRadius: radius.lg,
            paddingHorizontal: spacing.lg,
          }}
        >
          {metrics.map((metric, index) => (
            <View
              key={metric.label}
              style={[
                styles.metricRow,
                index < metrics.length - 1
                  ? { borderBottomColor: colors.border, borderBottomWidth: 1 }
                  : null,
              ]}
            >
              <Text
                style={{
                  color: colors.textSecondary,
                  fontSize: typography.fontSize.sm,
                  lineHeight: typography.lineHeight.sm,
                  flex: 1,
                  paddingRight: spacing.md,
                }}
              >
                {metric.label}
              </Text>
              <Text
                style={{
                  color: colors.text,
                  fontSize: typography.fontSize.md,
                  fontWeight: typography.fontWeight.semibold,
                }}
              >
                {metric.value}
              </Text>
            </View>
          ))}
        </View>
      </View>

      <View style={{ marginTop: spacing.xl }}>
        {summary.remaining.state === 'within' ? (
          <View
            style={{
              backgroundColor: colors.surface,
              borderColor: colors.border,
              borderWidth: 1,
              borderRadius: radius.lg,
              padding: spacing.xl,
            }}
          >
            <Text
              style={{
                color: colors.textSecondary,
                fontSize: typography.fontSize.sm,
                lineHeight: typography.lineHeight.sm,
                fontWeight: typography.fontWeight.semibold,
              }}
            >
              Remaining Sustainable Capacity
            </Text>
            <View style={[styles.remainingValueRow, { marginTop: spacing.sm }]}>
              <Text
                style={{
                  color: colors.text,
                  fontSize: typography.fontSize['4xl'],
                  lineHeight: typography.lineHeight['4xl'],
                  fontWeight: typography.fontWeight.bold,
                  flex: 1,
                }}
              >
                {summary.remaining.remainingText}
              </Text>
              <View
                style={{
                  backgroundColor: colors.surfaceSecondary,
                  borderRadius: radius.full,
                  paddingHorizontal: spacing.md,
                  paddingVertical: spacing.xs,
                }}
              >
                <Text
                  style={{
                    color: colors.text,
                    fontSize: typography.fontSize.sm,
                    fontWeight: typography.fontWeight.bold,
                  }}
                >
                  {summary.remaining.percentageText} remaining
                </Text>
              </View>
            </View>

            <View
              style={{
                borderTopColor: colors.border,
                borderTopWidth: 1,
                marginTop: spacing.lg,
                paddingTop: spacing.lg,
              }}
            >
              <Text
                style={{
                  color: categoryAccentColor(summary.remaining.category.key, colors),
                  fontSize: typography.fontSize.xl,
                  lineHeight: typography.lineHeight.xl,
                  fontWeight: typography.fontWeight.bold,
                }}
              >
                {summary.remaining.category.label}
              </Text>
              <Text
                style={{
                  color: colors.textSecondary,
                  fontSize: typography.fontSize.sm,
                  lineHeight: typography.lineHeight.sm,
                  marginTop: spacing.sm,
                }}
              >
                {summary.remaining.category.message}
              </Text>
            </View>
          </View>
        ) : summary.remaining.state === 'over_capacity' ? (
          <View
            style={{
              backgroundColor: colors.surface,
              borderColor: colors.warning,
              borderWidth: 1,
              borderRadius: radius.lg,
              padding: spacing.xl,
            }}
          >
            <Text
              style={{
                color: colors.warning,
                fontSize: typography.fontSize.sm,
                fontWeight: typography.fontWeight.bold,
              }}
            >
              Remaining Sustainable Capacity
            </Text>
            <Text
              style={{
                color: colors.warning,
                fontSize: typography.fontSize['3xl'],
                lineHeight: typography.lineHeight['3xl'],
                fontWeight: typography.fontWeight.bold,
                marginTop: spacing.sm,
              }}
            >
              {summary.remaining.overageText} over
            </Text>
            <Text
              style={{
                color: colors.text,
                fontSize: typography.fontSize.xl,
                lineHeight: typography.lineHeight.xl,
                fontWeight: typography.fontWeight.bold,
                marginTop: spacing.lg,
              }}
            >
              {summary.remaining.title}
            </Text>
            <Text
              style={{
                color: colors.textSecondary,
                fontSize: typography.fontSize.sm,
                lineHeight: typography.lineHeight.sm,
                marginTop: spacing.sm,
              }}
            >
              {summary.remaining.message}
            </Text>
          </View>
        ) : (
          <View
            style={{
              backgroundColor: colors.surface,
              borderColor: summary.remaining.warningText ? colors.warning : colors.border,
              borderWidth: 1,
              borderRadius: radius.lg,
              padding: spacing.xl,
            }}
          >
            <Text
              style={{
                color: colors.textSecondary,
                fontSize: typography.fontSize.sm,
                fontWeight: typography.fontWeight.semibold,
              }}
            >
              Remaining Sustainable Capacity
            </Text>
            <Text
              style={{
                color: summary.remaining.warningText ? colors.warning : colors.text,
                fontSize: typography.fontSize['3xl'],
                lineHeight: typography.lineHeight['3xl'],
                fontWeight: typography.fontWeight.bold,
                marginTop: spacing.sm,
              }}
            >
              {summary.remaining.title}
            </Text>
            <Text
              style={{
                color: colors.textSecondary,
                fontSize: typography.fontSize.sm,
                lineHeight: typography.lineHeight.sm,
                marginTop: spacing.sm,
              }}
            >
              {summary.remaining.message}
            </Text>
            {summary.remaining.warningText ? (
              <Text
                style={{
                  color: colors.warning,
                  fontSize: typography.fontSize.sm,
                  lineHeight: typography.lineHeight.sm,
                  fontWeight: typography.fontWeight.semibold,
                  marginTop: spacing.md,
                }}
              >
                {summary.remaining.warningText}
              </Text>
            ) : null}
          </View>
        )}
      </View>

      <View
        style={{
          backgroundColor: colors.surfaceSecondary,
          borderColor: colors.border,
          borderWidth: 1,
          borderRadius: radius.lg,
          padding: spacing.lg,
          marginTop: spacing.xl,
        }}
      >
        <Text
          style={{
            color: colors.textSecondary,
            fontSize: typography.fontSize.sm,
            lineHeight: typography.lineHeight.sm,
            textAlign: 'center',
          }}
        >
          Your plan can change as life changes. Elixer will help you revisit your commitments and keep
          moving at a pace that works for you.
        </Text>
      </View>

      {completionError ? (
        <View
          style={{
            backgroundColor: colors.surface,
            borderColor: colors.error,
            borderWidth: 1,
            borderRadius: radius.md,
            padding: spacing.md,
            marginTop: spacing.lg,
          }}
        >
          <Text
            style={{
              color: colors.error,
              fontSize: typography.fontSize.sm,
              lineHeight: typography.lineHeight.sm,
              textAlign: 'center',
            }}
          >
            {completionError}
          </Text>
        </View>
      ) : null}

      <View style={{ marginTop: spacing.xl }}>
        <GradientButton
          title="Go to my Dashboard"
          onPress={() => void handleGoToDashboard()}
          loading={isCompleting}
          disabled={isCompleting}
        />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hero: {
    position: 'relative',
  },
  accent: {
    width: 56,
    height: 5,
    marginBottom: 16,
  },
  decorLarge: {
    position: 'absolute',
    width: 180,
    height: 180,
    borderRadius: 90,
    right: -64,
    top: -48,
  },
  decorSmall: {
    position: 'absolute',
    width: 78,
    height: 78,
    borderRadius: 39,
    right: 32,
    top: 32,
  },
  metricRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
  },
  remainingValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
});
