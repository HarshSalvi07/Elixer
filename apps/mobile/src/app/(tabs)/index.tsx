import { type Href, useRouter } from 'expo-router';

import { DashboardContent } from '@/components/dashboard/DashboardContent';
import {
  buildJourneyStages,
  formatHeaderDate,
  getDisplayName,
} from '@/components/dashboard/format';
import { DashboardLoadingState } from '@/components/dashboard/DashboardStates';
import type { OverviewStatus } from '@/components/dashboard/PersonalOverviewCard';
import { useDashboardData } from '@/hooks/use-dashboard-data';
import { useAuth } from '@/providers/AuthProvider';
<<<<<<< HEAD
import {
  getOnboardingRoute,
  getOnboardingStage,
} from '@/services/onboarding/onboarding.service';
=======
import { getOnboardingStage } from '@/services/onboarding/onboarding.service';
>>>>>>> a045035ccf25de994f00d76bb4cee53460d0ab14

export default function HomeScreen() {
  const { user } = useAuth();
  const router = useRouter();

  const {
    profile,
    selections,
    loading,
    hasLoaded,
    profileError,
    poiError,
    poiLoaded,
    reload,
  } = useDashboardData();

  const displayName = getDisplayName(profile?.preferred_name, user?.email);
  const selectedCount = selections.length;
  const highPriorityCount = selections.filter(
    (selection) => selection.priority === 'high',
  ).length;
  const dataReady = hasLoaded && !profileError;
  const currentStage = dataReady ? getOnboardingStage(profile) : null;

  const overviewStatus: OverviewStatus = !dataReady
    ? 'unknown'
    : currentStage === 'complete'
      ? 'complete'
      : 'in-progress';

  let actionLabel: string | undefined;
  let onAction: (() => void) | undefined;

  if (dataReady && currentStage) {
    if (currentStage === 'complete') {
      actionLabel = 'Manage Areas of Interest';
      onAction = () => router.push('/(tabs)/pois' as Href);
    } else {
      actionLabel = 'Continue onboarding';
<<<<<<< HEAD
      onAction = () => router.push(getOnboardingRoute(currentStage) as Href);
=======
      onAction = () => router.push('/' as Href);
>>>>>>> a045035ccf25de994f00d76bb4cee53460d0ab14
    }
  }

  const stages = buildJourneyStages(profile, dataReady);
  const selectionsKnown = poiLoaded && !poiError;
  const exploreTarget: Href =
<<<<<<< HEAD
    currentStage === 'personal-foundation' || currentStage === 'poi-selection'
      ? (getOnboardingRoute(currentStage) as Href)
      : '/(tabs)/pois';

  const roadmapNote = dataReady
    ? currentStage === 'complete'
      ? 'Weekly schedule, workload calibration, and final goals unlock as those features become available.'
=======
    currentStage && currentStage !== 'complete' ? '/' : '/(tabs)/pois';

  const roadmapNote = dataReady
    ? currentStage === 'complete'
      ? 'Your onboarding is complete. Your weekly availability, capacity, and plan details were captured during Capacity Assessment and Evaluation.'
>>>>>>> a045035ccf25de994f00d76bb4cee53460d0ab14
      : 'Finish onboarding to reveal the rest of your journey.'
    : 'We could not load your progress, so stages are shown as unknown. Pull to refresh to try again.';

  if (loading && !hasLoaded) {
    return <DashboardLoadingState />;
  }

  return (
    <DashboardContent
      refreshing={loading && hasLoaded}
      onRefresh={reload}
      model={{
        displayName,
        dateLabel: formatHeaderDate(),
        email: user?.email,
        overviewStatus,
        selectedCount,
        highPriorityCount,
        selectionsKnown,
        actionLabel,
        onAction,
        profileError,
        selections,
        poiError,
        stages,
        roadmapNote,
        onRetry: reload,
        onManage: () => router.push('/(tabs)/pois' as Href),
        onExplore: () => router.push(exploreTarget),
        onProfilePress: () => router.push('/(tabs)/profile' as Href),
      }}
    />
  );
}
