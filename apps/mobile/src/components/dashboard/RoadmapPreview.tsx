import {
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';

import {
  SectionCard,
  SectionHeading,
} from '@/components/dashboard/DashboardSection';
import type {
  JourneyStage,
  JourneyStageStatus,
} from '@/components/dashboard/format';
import {
  DashboardBorders,
  DashboardRadii,
  DashboardShadows,
  DashboardTypography,
  DashboardVisuals,
} from '@/theme/dashboard.design';
import { getDeviceLayout } from '@/theme/breakpoints';
import { useTheme } from '@/theme/ThemeProvider';

type RoadmapPreviewProps = {
  stages: JourneyStage[];
  note?: string;
};

const STATUS_LABEL: Record<JourneyStageStatus, string> = {
  complete: 'Complete',
  current: 'Up next',
  upcoming: 'Later',
  unknown: 'Unknown',
};

export function RoadmapPreview({ stages, note }: RoadmapPreviewProps) {
  const { dashboard, spacing } = useTheme();
  const { width } = useWindowDimensions();
  const isHorizontal = getDeviceLayout(width) !== 'phone';

  const completed = stages.filter(
    (stage) => stage.status === 'complete',
  ).length;
  const progressKnown =
    stages.length > 0 &&
    stages.every((stage) => stage.status !== 'unknown');
  const progressLabel = progressKnown
    ? `${completed} / ${stages.length} milestones`
    : 'Progress unavailable';

  const statusColor = (status: JourneyStageStatus) =>
    status === 'complete'
      ? dashboard.success
      : status === 'current'
        ? dashboard.primaryAccent
        : dashboard.textMuted;

  const panelSurface = (status: JourneyStageStatus) => ({
    backgroundColor:
      status === 'complete' || status === 'current'
        ? dashboard.elevated
        : dashboard.secondaryBackground,
    borderColor:
      status === 'complete'
        ? dashboard.success
        : status === 'current'
          ? dashboard.primaryAccent
          : dashboard.divider,
    borderStyle: status === 'unknown' ? ('dashed' as const) : ('solid' as const),
  });

  const renderNode = (stage: JourneyStage, index: number) => {
    const color = statusColor(stage.status);
    const isComplete = stage.status === 'complete';
    const isCurrent = stage.status === 'current';
    const isUnknown = stage.status === 'unknown';

    return (
      <View
        accessible={false}
        style={[
          styles.node,
          {
            backgroundColor: isComplete
              ? dashboard.success
              : isCurrent
                ? dashboard.elevated
                : dashboard.secondaryBackground,
            borderColor: color,
            borderStyle: isUnknown ? 'dashed' : 'solid',
          },
          isCurrent ? DashboardShadows.focus : null,
        ]}
      >
        {isComplete ? (
          <Text
            style={[
              DashboardTypography.node,
              { color: dashboard.onAccent },
            ]}
          >
            {'\u2713'}
          </Text>
        ) : isCurrent ? (
          <View
            style={[
              styles.nodeCore,
              {
                backgroundColor: dashboard.primaryAccent,
                borderRadius: DashboardRadii.badge,
              },
            ]}
          />
        ) : (
          <Text
            style={[
              DashboardTypography.node,
              { color },
            ]}
          >
            {index + 1}
          </Text>
        )}
      </View>
    );
  };

  const renderStatusText = (stage: JourneyStage) => {
    const color = statusColor(stage.status);

    return (
      <Text style={[DashboardTypography.status, { color }]}>
        {STATUS_LABEL[stage.status]}
      </Text>
    );
  };

  const progressSummary = (
    <View style={[styles.summaryRow, { gap: spacing.lg }]}>
      <View>
        <Text
          style={[
            DashboardTypography.eyebrow,
            { color: dashboard.textMuted },
          ]}
        >
          MILESTONE TRACK
        </Text>

        <Text
          style={[
            DashboardTypography.numeric,
            { color: dashboard.text, marginTop: spacing.xs },
          ]}
        >
          {progressLabel}
        </Text>
      </View>

      <View
        accessible={false}
        pointerEvents="none"
        style={[
          styles.segmentTrack,
          { gap: DashboardVisuals.journeySegmentGap },
        ]}
      >
        {stages.map((stage) => (
          <View
            key={stage.key}
            style={[
              styles.segment,
              {
                backgroundColor:
                  stage.status === 'complete'
                    ? dashboard.success
                    : stage.status === 'current'
                      ? dashboard.primaryAccent
                      : dashboard.track,
                borderRadius: DashboardRadii.badge,
              },
            ]}
          />
        ))}
      </View>
    </View>
  );

  if (isHorizontal) {
    return (
      <SectionCard>
        <SectionHeading
          eyebrow="YOUR PATH"
          title="Growth Journey"
          subtitle="Your journey through Elixer"
        />

        <View style={{ marginTop: spacing['2xl'] }}>
          {progressSummary}
        </View>

        <View
          accessible={false}
          pointerEvents="none"
          style={[styles.horizontalRail, { marginTop: spacing['2xl'] }]}
        >
          {stages.map((stage, index) => {
            const isFirst = index === 0;
            const isLast = index === stages.length - 1;
            const previous = stages[index - 1];
            const leftColor = previous
              ? statusColor(previous.status)
              : 'transparent';
            const rightColor = statusColor(stage.status);

            return (
              <View key={stage.key} style={styles.railSegment}>
                <View
                  style={[
                    styles.railLine,
                    { backgroundColor: isFirst ? 'transparent' : leftColor },
                  ]}
                />

                {renderNode(stage, index)}

                <View
                  style={[
                    styles.railLine,
                    { backgroundColor: isLast ? 'transparent' : rightColor },
                  ]}
                />
              </View>
            );
          })}
        </View>

        <View style={[styles.panelRow, { marginTop: spacing.md }]}>
          {stages.map((stage, index) => (
            <View
              key={stage.key}
              style={[
                styles.panel,
                panelSurface(stage.status),
                {
                  borderRadius: DashboardRadii.control,
                  padding: spacing.md,
                  gap: spacing.sm,
                },
                stage.status === 'current' ? DashboardShadows.focus : null,
              ]}
            >
              <View style={styles.panelHeader}>
                <Text
                  style={[
                    DashboardTypography.metadata,
                    { color: dashboard.textMuted },
                  ]}
                >
                  {String(index + 1).padStart(2, '0')}
                </Text>

                <View
                  style={[
                    styles.panelSignal,
                    {
                      backgroundColor: statusColor(stage.status),
                      borderRadius: DashboardRadii.badge,
                    },
                  ]}
                />
              </View>

              <Text
                numberOfLines={2}
                style={[
                  stage.status === 'current'
                    ? DashboardTypography.journeyLabelCurrent
                    : DashboardTypography.journeyLabel,
                  {
                    color:
                      stage.status === 'complete' || stage.status === 'current'
                        ? dashboard.text
                        : dashboard.textMuted,
                  },
                ]}
              >
                {stage.label}
              </Text>

              <View style={[styles.statusRow, { gap: spacing.xs }]}>
                <View
                  accessible={false}
                  style={[
                    styles.statusDot,
                    {
                      backgroundColor: statusColor(stage.status),
                      borderRadius: DashboardRadii.badge,
                    },
                  ]}
                />

                {renderStatusText(stage)}
              </View>
            </View>
          ))}
        </View>

        {note ? (
          <Text
            style={[
              DashboardTypography.note,
              { color: dashboard.textMuted, marginTop: spacing['2xl'] },
            ]}
          >
            {note}
          </Text>
        ) : null}
      </SectionCard>
    );
  }

  return (
    <SectionCard>
      <SectionHeading
        eyebrow="YOUR PATH"
        title="Growth Journey"
        subtitle="Your journey through Elixer"
      />

      <View style={{ marginTop: spacing['2xl'] }}>{progressSummary}</View>

      <View style={{ marginTop: spacing['2xl'] }}>
        {stages.map((stage, index) => {
          const isLast = index === stages.length - 1;

          return (
            <View key={stage.key} style={styles.verticalRow}>
              <View style={styles.verticalRail}>
                {renderNode(stage, index)}

                {isLast ? null : (
                  <View
                    style={[
                      styles.verticalLine,
                      {
                        backgroundColor: statusColor(stage.status),
                        marginTop: spacing.xs,
                      },
                    ]}
                  />
                )}
              </View>

              <View
                style={[
                  styles.verticalPanel,
                  panelSurface(stage.status),
                  {
                    borderRadius: DashboardRadii.control,
                    padding: spacing.md,
                    marginLeft: spacing.md,
                    marginBottom: isLast ? 0 : spacing.md,
                  },
                  stage.status === 'current' ? DashboardShadows.focus : null,
                ]}
              >
                <View style={styles.panelHeader}>
                  <Text
                    style={[
                      DashboardTypography.metadata,
                      { color: dashboard.textMuted },
                    ]}
                  >
                    {String(index + 1).padStart(2, '0')}
                  </Text>

                  <View
                    style={[
                      styles.panelSignal,
                      {
                        backgroundColor: statusColor(stage.status),
                        borderRadius: DashboardRadii.badge,
                      },
                    ]}
                  />
                </View>

                <Text
                  style={[
                    stage.status === 'current'
                      ? DashboardTypography.bodyStrong
                      : DashboardTypography.body,
                    {
                      color:
                        stage.status === 'complete' ||
                        stage.status === 'current'
                          ? dashboard.text
                          : dashboard.textMuted,
                      marginTop: spacing.xs,
                    },
                  ]}
                >
                  {stage.label}
                </Text>

                <View
                  style={[
                    styles.statusRow,
                    { gap: spacing.xs, marginTop: spacing.xs },
                  ]}
                >
                  <View
                    accessible={false}
                    style={[
                      styles.statusDot,
                      {
                        backgroundColor: statusColor(stage.status),
                        borderRadius: DashboardRadii.badge,
                      },
                    ]}
                  />

                  {renderStatusText(stage)}
                </View>
              </View>
            </View>
          );
        })}
      </View>

      {note ? (
        <Text
          style={[
            DashboardTypography.note,
            { color: dashboard.textMuted, marginTop: spacing['2xl'] },
          ]}
        >
          {note}
        </Text>
      ) : null}
    </SectionCard>
  );
}

const styles = StyleSheet.create({
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
  },
  segmentTrack: {
    flex: 1,
    minWidth: 140,
    flexDirection: 'row',
    alignItems: 'center',
  },
  segment: {
    flex: 1,
    height: DashboardVisuals.journeySegment,
  },
  horizontalRail: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  railSegment: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
  },
  railLine: {
    flex: 1,
    height: DashboardVisuals.journeyRail,
    borderRadius: DashboardRadii.badge,
  },
  node: {
    width: DashboardVisuals.journeyNode,
    height: DashboardVisuals.journeyNode,
    borderRadius: DashboardRadii.badge,
    borderWidth: DashboardBorders.node,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1,
  },
  nodeCore: {
    width: DashboardVisuals.journeyNodeCore,
    height: DashboardVisuals.journeyNodeCore,
  },
  panelRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: DashboardVisuals.journeySegmentGap * 2,
  },
  panel: {
    flex: 1,
    minWidth: 0,
    minHeight: DashboardVisuals.journeyPanelMinHeight,
    borderWidth: DashboardBorders.hairline,
    justifyContent: 'space-between',
  },
  panelHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: DashboardVisuals.journeySegmentGap,
  },
  panelSignal: {
    width: DashboardVisuals.trajectorySignal,
    height: DashboardVisuals.trajectorySignal,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  statusDot: {
    width: DashboardVisuals.trajectorySignal,
    height: DashboardVisuals.trajectorySignal,
  },
  verticalRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  verticalRail: {
    width: DashboardVisuals.journeyNode,
    alignItems: 'center',
  },
  verticalLine: {
    width: DashboardVisuals.journeyRail,
    flex: 1,
    borderRadius: DashboardRadii.badge,
  },
  verticalPanel: {
    flex: 1,
    minWidth: 0,
    borderWidth: DashboardBorders.hairline,
  },
});
