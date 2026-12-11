import { Redirect, type Href } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/providers/AuthProvider';
import { getUserProfile } from '@/services/profile/profile.service';
import { getCapacityAssessment } from '@/services/capacity/capacity.service';
import { getUserPOISelections } from '@/services/poi/poi.service';
import { useTheme } from '@/theme/ThemeProvider';

export default function Index() {
  const { session, loading } = useAuth();
  const { colors, spacing, radius, typography } = useTheme();
  const [route, setRoute] = useState<Href | null>(null);
  const [routeError, setRouteError] = useState('');
  const [retryCount, setRetryCount] = useState(0);

  const resolveRoute = useCallback(async (active: () => boolean) => {
    if (loading) return;

    if (!session?.user?.id) {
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
        getUserProfile(session.user.id),
        getCapacityAssessment(session.user.id),
        getUserPOISelections(session.user.id),
      ]);

      if (!active()) return;

      const stage = profile?.completed_stage ?? 0;
      const hasPoiSelections = poiSelections.length > 0;

      // 1) Completed assessment -> dashboard.
      if (assessment?.status === 'completed') {
        setRoute('/(tabs)' as Href);
        return;
      }

      // 2) Any existing non-completed assessment (draft) -> Phase 3, regardless of stage.
      if (assessment) {
        setRoute('/(onboarding)/capacity-assessment' as Href);
        return;
      }

      // 3) No assessment exists -> preserve intended onboarding progression (no backward moves).
      if (stage >= 2) {
        setRoute('/(onboarding)/capacity-assessment' as Href);
        return;
      }
      if (stage >= 1) {
        // Existing users may have completed POI selection before stage 2 was tracked.
        setRoute(hasPoiSelections ? '/(onboarding)/capacity-assessment' as Href : '/(onboarding)/poi-selection' as Href);
        return;
      }
      setRoute('/(onboarding)/personal-foundation' as Href);
    } catch (error) {
      console.error('Onboarding resume route error:', error);
      if (active()) {
        setRoute(null);
        setRouteError('We could not load your onboarding progress. Please check your connection and try again.');
      }
    }
  }, [loading, session?.user?.id]);

  useEffect(() => {
    let mounted = true;
    const active = () => mounted;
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
});
