import { Redirect, type Href } from 'expo-router';
<<<<<<< HEAD
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { useOnboardingStatus } from '@/hooks/use-onboarding-status';
import { getOnboardingRoute } from '@/services/onboarding/onboarding.service';
import { useTheme } from '@/theme/ThemeProvider';

export default function Index() {
  const { colors, spacing } = useTheme();
  const { status, stage, error, refresh } = useOnboardingStatus();

  if (status === 'loading') {
    return (
      <View style={[styles.centered, { backgroundColor: colors.background }]}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  if (status === 'unauthenticated') {
    return <Redirect href="/(auth)/login" />;
  }

  if (status === 'error' || !stage) {
    return (
      <View
        style={[
          styles.centered,
          { backgroundColor: colors.background, padding: spacing.xl },
        ]}
      >
        <Text style={[styles.message, { color: colors.error }]}>
          {error ?? 'We could not load your onboarding progress.'}
        </Text>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Try again"
          onPress={refresh}
          style={[
            styles.retry,
            {
              backgroundColor: colors.primary,
              borderRadius: 12,
              marginTop: spacing.lg,
              paddingHorizontal: spacing.xl,
              paddingVertical: spacing.md,
            },
          ]}
        >
          <Text style={{ color: colors.textOnPrimary, fontWeight: '600' }}>
            Try again
          </Text>
        </Pressable>
      </View>
    );
  }

  return <Redirect href={getOnboardingRoute(stage) as Href} />;
}

const styles = StyleSheet.create({
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  message: {
    textAlign: 'center',
    fontSize: 14,
    lineHeight: 20,
  },
  retry: {
    alignItems: 'center',
    justifyContent: 'center',
  },
=======
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/providers/AuthProvider';
import { getUserProfile } from '@/services/profile/profile.service';
import { getCapacityAssessment } from '@/services/capacity/capacity.service';
import { getUserPOISelections } from '@/services/poi/poi.service';
import { getActiveCapacityEvaluationApproval } from '@/services/capacity-evaluation/capacityEvaluationApproval.service';
import { buildPoiSelectionFingerprint } from '@/services/capacity-evaluation/poiSelectionFingerprint';
import { resolveOnboardingRootRoute } from '@/services/capacity-evaluation/phase5Welcome';
import { useTheme } from '@/theme/ThemeProvider';

export default function Index() {
  const { session, loading } = useAuth();
  const userId = session?.user?.id;
  const { colors, spacing, radius, typography } = useTheme();
  const [route, setRoute] = useState<Href | null>(null);
  const [routeError, setRouteError] = useState('');
  const [retryCount, setRetryCount] = useState(0);

  const resolveRoute = useCallback(async (active: () => boolean) => {
    if (loading) return;

    if (!userId) {
      if (active()) {
        setRouteError('');
        setRoute('/(auth)/login' as Href);
      }
      return;
    }

    if (active()) {
      setRoute(null);
      setRouteError('');
    }

    try {
      const [profile, assessment, poiSelections] = await Promise.all([
        getUserProfile(userId),
        getCapacityAssessment(userId),
        getUserPOISelections(userId),
      ]);

      if (!active()) return;

      const stage = profile?.completed_stage ?? 0;
      const hasPoiSelections = poiSelections.length > 0;

      let hasCurrentApproval = false;
      if (assessment?.status === 'completed') {
        const activeApproval = await getActiveCapacityEvaluationApproval(userId);
        const currentFingerprint = buildPoiSelectionFingerprint(poiSelections).fingerprint;
        hasCurrentApproval =
          !!activeApproval &&
          activeApproval.is_active &&
          activeApproval.capacity_assessment_updated_at === assessment.updated_at &&
          activeApproval.poi_selection_fingerprint === currentFingerprint;
      }

      setRoute(
        resolveOnboardingRootRoute({
          assessmentStatus:
            assessment?.status === 'completed' ? 'completed' : assessment ? 'draft' : null,
          completedStage: stage,
          hasCurrentApproval,
          hasPoiSelections,
        }) as Href,
      );
      return;
    } catch (error) {
      console.error('Onboarding resume route error:', error);
      if (active()) {
        setRoute(null);
        setRouteError('We could not load your onboarding progress. Please check your connection and try again.');
      }
    }
  }, [loading, userId]);

  useEffect(() => {
    let mounted = true;
    const active = () => mounted;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void resolveRoute(active);
    return () => {
      mounted = false;
    };
  }, [resolveRoute, retryCount]);

  if (loading || (!route && !routeError)) {
    return (
      <SafeAreaView
        edges={['top', 'bottom', 'left', 'right']}
        style={[styles.center, { backgroundColor: colors.background }]}
      >
        <ActivityIndicator color={colors.primary} />
      </SafeAreaView>
    );
  }

  if (routeError) {
    return (
      <SafeAreaView
        edges={['top', 'bottom', 'left', 'right']}
        style={[styles.center, { backgroundColor: colors.background, padding: spacing['2xl'] }]}
      >
        <Text style={{ color: colors.text, fontSize: typography.fontSize.lg, fontWeight: '700', textAlign: 'center' }}>
          Could not continue
        </Text>
        <Text style={{ color: colors.textSecondary, fontSize: typography.fontSize.sm, lineHeight: typography.lineHeight.sm, marginTop: spacing.sm, textAlign: 'center' }}>
          {routeError}
        </Text>
        <Pressable
          onPress={() => setRetryCount((c) => c + 1)}
          style={{ marginTop: spacing.lg, borderWidth: 1, borderColor: colors.primary, borderRadius: radius.md, paddingHorizontal: spacing.xl, paddingVertical: spacing.md }}
        >
          <Text style={{ color: colors.primary, fontWeight: '700' }}>Retry</Text>
        </Pressable>
      </SafeAreaView>
    );
  }

  return <Redirect href={route as Href} />;
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
>>>>>>> a045035ccf25de994f00d76bb4cee53460d0ab14
});
