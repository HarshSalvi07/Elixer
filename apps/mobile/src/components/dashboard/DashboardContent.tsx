import {
  RefreshControl,
  ScrollView,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DashboardBackdrop } from '@/components/dashboard/DashboardBackdrop';
import { DashboardHeader } from '@/components/dashboard/DashboardHeader';
import {
  DashboardErrorState,
} from '@/components/dashboard/DashboardStates';
import { InterestDomainSection } from '@/components/dashboard/InterestDomainSection';
import type {
  JourneyStage,
} from '@/components/dashboard/format';
import { PersonalInsightsSection } from '@/components/dashboard/PersonalInsightsSection';
import {
  PersonalOverviewCard,
  type OverviewStatus,
} from '@/components/dashboard/PersonalOverviewCard';
import { RoadmapPreview } from '@/components/dashboard/RoadmapPreview';
import { WeeklySchedulePreview } from '@/components/dashboard/WeeklySchedulePreview';
import { WorkloadCapacityCard } from '@/components/dashboard/WorkloadCapacityCard';
import type { UserPoiSelectionWithCatalogue } from '@/services/poi/poi.types';
import { DashboardLayout } from '@/theme/dashboard.design';
import { getDeviceLayout } from '@/theme/breakpoints';
import { useTheme } from '@/theme/ThemeProvider';

export type DashboardViewModel = {
  displayName: string;
  dateLabel: string;
  email?: string | null;
  overviewStatus: OverviewStatus;
  selectedCount: number;
  highPriorityCount: number;
  selectionsKnown: boolean;
  actionLabel?: string;
  onAction?: () => void;
  profileError: string | null;
  selections: UserPoiSelectionWithCatalogue[];
  poiError: string | null;
  stages: JourneyStage[];
  roadmapNote: string;
  onRetry: () => void;
  onManage: () => void;
  onExplore: () => void;
  onOpenSelection?: (selection: UserPoiSelectionWithCatalogue) => void;
  onProfilePress: () => void;
};

type DashboardContentProps = {
  model: DashboardViewModel;
  refreshing: boolean;
  onRefresh: () => void;
};

export function DashboardContent({
  model,
  refreshing,
  onRefresh,
}: DashboardContentProps) {
  const { dashboard, spacing } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const layout = getDeviceLayout(width);
  const contentMaxWidth =
    layout === 'phone'
      ? undefined
      : layout === 'desktop'
        ? DashboardLayout.desktopMaxWidth
        : DashboardLayout.tabletMaxWidth;

  const supportingDirection = layout === 'phone' ? 'column' : 'row';
  const supportingWidth =
    layout === 'desktop'
      ? DashboardLayout.supportingThreeColumnWidth
      : layout === 'tablet'
        ? DashboardLayout.supportingTwoColumnWidth
        : DashboardLayout.oneColumnWidth;
  const insightsWidth =
    layout === 'tablet'
      ? DashboardLayout.oneColumnWidth
      : supportingWidth;

  return (
    <View style={{ flex: 1, backgroundColor: dashboard.background }}>
      <DashboardBackdrop />

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingTop: insets.top + spacing.lg,
          paddingBottom: spacing['4xl'],
        }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={dashboard.primaryAccent}
            colors={[dashboard.primaryAccent]}
            progressBackgroundColor={dashboard.card}
          />
        }
      >
        <View
          style={{
            width: '100%',
            maxWidth: contentMaxWidth,
            alignSelf: 'center',
            paddingHorizontal: spacing.lg,
            gap: spacing['2xl'],
          }}
        >
          <DashboardHeader
            displayName={model.displayName}
            dateLabel={model.dateLabel}
            email={model.email}
            onProfilePress={model.onProfilePress}
          />

          {model.profileError ? (
            <DashboardErrorState
              message={model.profileError}
              onRetry={model.onRetry}
            />
          ) : (
            <PersonalOverviewCard
              status={model.overviewStatus}
              selectedCount={model.selectedCount}
              highPriorityCount={model.highPriorityCount}
              selectionsKnown={model.selectionsKnown}
              actionLabel={model.actionLabel}
              onAction={model.onAction}
              stages={model.stages}
            />
          )}

          <InterestDomainSection
            selections={model.selections}
            error={model.poiError}
            onRetry={model.onRetry}
            onManage={model.onManage}
            onExplore={model.onExplore}
            onOpenSelection={model.onOpenSelection}
          />

          <RoadmapPreview stages={model.stages} note={model.roadmapNote} />

          <View
            style={{
              flexDirection: supportingDirection,
              flexWrap: layout === 'tablet' ? 'wrap' : 'nowrap',
              justifyContent: 'space-between',
              gap: spacing.lg,
            }}
          >
            <View style={{ width: supportingWidth }}>
              <WeeklySchedulePreview
                style={layout === 'phone' ? undefined : { flex: 1 }}
              />
            </View>

            <View style={{ width: supportingWidth }}>
              <WorkloadCapacityCard
                style={layout === 'phone' ? undefined : { flex: 1 }}
              />
            </View>

            <View style={{ width: insightsWidth }}>
              <PersonalInsightsSection
                style={layout === 'phone' ? undefined : { flex: 1 }}
              />
            </View>
          </View>
        </View>
      </ScrollView>
    </View>
  );
}
