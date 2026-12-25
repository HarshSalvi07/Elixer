import {
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';

import { DashboardButton } from '@/components/dashboard/DashboardButton';
import type { JourneyStage } from '@/components/dashboard/format';
import { StatusPill } from '@/components/dashboard/StatusPill';
import { GradientView } from '@/components/ui/GradientView';
import { getDeviceLayout } from '@/theme/breakpoints';
import { Spacing } from '@/theme/spacing';
import {
  DashboardBorders,
  DashboardGradients,
  DashboardIconSize,
  DashboardLayout,
  DashboardOrnaments,
  DashboardRadii,
  DashboardShadows,
  DashboardTypography,
  DashboardVisuals,
} from '@/theme/dashboard.design';
import { useTheme } from '@/theme/ThemeProvider';

export type OverviewStatus = 'complete' | 'in-progress' | 'unknown';

type PersonalOverviewCardProps = {
  status: OverviewStatus;
  selectedCount: number;
  highPriorityCount?: number;
  selectionsKnown?: boolean;
  actionLabel?: string;
  onAction?: () => void;
  note?: string;
  stages?: JourneyStage[];
};

const STATUS_PILL: Record<
  OverviewStatus,
  { label: string; tone: 'accent' | 'warning' | 'neutral' }
> = {
  complete: { label: 'Onboarding complete', tone: 'accent' },
  'in-progress': { label: 'In progress', tone: 'warning' },
  unknown: { label: 'Status unavailable', tone: 'neutral' },
};

const HEADLINE: Record<OverviewStatus, string> = {
  complete: 'Your foundation is set.',
  'in-progress': 'Your setup is in progress.',
  unknown: 'Your progress is unavailable right now.',
};

const SUBTITLE: Record<OverviewStatus, string> = {
  complete: 'Here is where you stand today.',
  'in-progress': 'Finish onboarding to unlock your full dashboard.',
  unknown:
    'We could not load your profile. Pull to refresh to try again.',
};

const SETUP_LABEL: Record<OverviewStatus, string> = {
  complete: 'Setup complete',
  'in-progress': 'Setup in progress',
  unknown: 'Setup unavailable',
};

type MetaChipProps = {
  dotColor: string;
  label: string;
};

function MetaChip({ dotColor, label }: MetaChipProps) {
  const { dashboard, spacing } = useTheme();

  return (
    <View
      style={[
        styles.chip,
        {
          backgroundColor: dashboard.secondaryBackground,
          borderColor: dashboard.divider,
          borderRadius: DashboardRadii.badge,
          paddingHorizontal: spacing.md,
          paddingVertical: spacing.xs,
          gap: spacing.sm,
        },
      ]}
    >
      <View
        style={[styles.chipDot, { backgroundColor: dotColor }]}
      />

      <Text style={[DashboardTypography.chip, { color: dashboard.textSecondary }]}>
        {label}
      </Text>
    </View>
  );
}

function SignalSigil() {
  const { dashboard } = useTheme();

  return (
    <View
      accessible={false}
      pointerEvents="none"
      style={styles.sigil}
    >
      <View
        style={[
          styles.sigilOrbit,
          {
            borderColor: dashboard.accentGlow,
            borderRadius: DashboardRadii.badge,
          },
        ]}
      />

      <View
        style={[
          styles.sigilRing,
          {
            borderColor: dashboard.primaryAccent,
            borderRadius: DashboardRadii.badge,
          },
        ]}
      >
        <View
          style={[
            styles.sigilCore,
            {
              backgroundColor: dashboard.primaryAccent,
              borderRadius: DashboardRadii.badge,
            },
          ]}
        />
      </View>
    </View>
  );
}

function JourneyTrack({ stages }: { stages: JourneyStage[] }) {
  const { dashboard } = useTheme();

  return (
    <View
      accessible={false}
      pointerEvents="none"
      style={styles.trackRoot}
    >
      <View
        style={[
          styles.trackLine,
          {
            backgroundColor: dashboard.track,
            borderRadius: DashboardRadii.badge,
          },
        ]}
      />

      {stages.map((stage) => {
        const isComplete = stage.status === 'complete';
        const isCurrent = stage.status === 'current';
        const isUnknown = stage.status === 'unknown';

        return (
          <View
            key={stage.key}
            style={[
              styles.trackNode,
              {
                backgroundColor: isComplete
                  ? dashboard.success
                  : isCurrent
                    ? dashboard.elevated
                    : dashboard.secondaryBackground,
                borderColor: isComplete
                  ? dashboard.success
                  : isCurrent
                    ? dashboard.primaryAccent
                    : dashboard.divider,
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
                  styles.trackCurrentCore,
                  {
                    backgroundColor: dashboard.primaryAccent,
                    borderRadius: DashboardRadii.badge,
                  },
                ]}
              />
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

function JourneyCommandPanel({ stages }: { stages: JourneyStage[] }) {
  const { dashboard, spacing } = useTheme();
  const completed = stages.filter(
    (stage) => stage.status === 'complete',
  ).length;
  const progressKnown =
    stages.length > 0 &&
    stages.every((stage) => stage.status !== 'unknown');
  const progressLabel = progressKnown
    ? `${completed} / ${stages.length} milestones`
    : 'Progress unavailable';

  return (
    <View
      style={[
        styles.commandPanel,
        {
          backgroundColor: dashboard.secondaryBackground,
          borderColor: dashboard.divider,
          borderRadius: DashboardRadii.control,
          padding: spacing.lg,
          gap: spacing.md,
        },
      ]}
    >
      <View style={styles.commandHeader}>
        <Text
          style={[
            DashboardTypography.eyebrow,
            { color: dashboard.textMuted },
          ]}
        >
          JOURNEY TRACK
        </Text>

        <View
          accessible={false}
          style={[
            styles.commandBeacon,
            {
              borderColor: dashboard.primaryAccent,
              backgroundColor: dashboard.elevated,
              borderRadius: DashboardRadii.badge,
            },
          ]}
        >
          <View
            style={[
              styles.commandBeaconCore,
              {
                backgroundColor: dashboard.primaryAccent,
                borderRadius: DashboardRadii.badge,
              },
            ]}
          />
        </View>
      </View>

      <View style={[styles.commandBody, { gap: spacing.md }]}>
        <View
          accessible={false}
          pointerEvents="none"
          style={styles.commandSigil}
        >
          <View
            style={[
              styles.commandOrbit,
              {
                borderColor: dashboard.accentGlow,
                borderRadius: DashboardRadii.badge,
              },
            ]}
          />

          <View
            style={[
              styles.commandOrbitAlt,
              {
                borderColor: dashboard.violetGlow,
                borderRadius: DashboardRadii.badge,
              },
            ]}
          />

          <GradientView
            colors={DashboardGradients.brand}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={[
              styles.commandCore,
              { borderRadius: DashboardRadii.badge },
            ]}
          >
            <View
              style={[
                styles.commandCoreInner,
                {
                  backgroundColor: dashboard.background,
                  borderRadius: DashboardRadii.badge,
                },
              ]}
            />
          </GradientView>
        </View>

        <View style={styles.commandCopy}>
          <Text
            style={[
              DashboardTypography.numeric,
              { color: dashboard.text },
            ]}
          >
            {progressLabel}
          </Text>

          <Text
            style={[
              DashboardTypography.note,
              { color: dashboard.textMuted, marginTop: spacing.xxs },
            ]}
          >
            Your current milestone track
          </Text>
        </View>
      </View>

      <JourneyTrack stages={stages} />
    </View>
  );
}

export function PersonalOverviewCard({
  status,
  selectedCount,
  highPriorityCount = 0,
  selectionsKnown = true,
  actionLabel,
  onAction,
  note,
  stages = [],
}: PersonalOverviewCardProps) {
  const { dashboard, spacing } = useTheme();
  const { width } = useWindowDimensions();
  const layout = getDeviceLayout(width);
  const isWide = layout !== 'phone';
  const isDesktop = layout === 'desktop';
  const pill = STATUS_PILL[status];
  const areaWord = selectedCount === 1 ? 'area' : 'areas';
  const setupDotColor =
    status === 'complete'
      ? dashboard.success
      : status === 'in-progress'
        ? dashboard.warning
        : dashboard.textMuted;

  return (
    <GradientView
      colors={DashboardGradients.hero}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[
        styles.card,
        {
          borderColor: dashboard.divider,
          borderRadius: DashboardRadii.hero,
          padding: spacing['2xl'],
        },
        DashboardShadows.hero,
      ]}
    >
      <View
        pointerEvents="none"
        style={[
          styles.ring,
          {
            borderColor: dashboard.accentGlow,
            width: DashboardOrnaments.heroRingLarge.size,
            height: DashboardOrnaments.heroRingLarge.size,
            top: DashboardOrnaments.heroRingLarge.top,
            right: DashboardOrnaments.heroRingLarge.right,
          },
        ]}
      />
      <View
        pointerEvents="none"
        style={[
          styles.ring,
          {
            borderColor: dashboard.violetGlow,
            width: DashboardOrnaments.heroRingSmall.size,
            height: DashboardOrnaments.heroRingSmall.size,
            top: DashboardOrnaments.heroRingSmall.top,
            right: DashboardOrnaments.heroRingSmall.right,
          },
        ]}
      />
      <View
        pointerEvents="none"
        style={[
          styles.glow,
          {
            backgroundColor: dashboard.accentGlowSoft,
            width: DashboardOrnaments.heroGlow.size,
            height: DashboardOrnaments.heroGlow.size,
            top: DashboardOrnaments.heroGlow.top,
            right: DashboardOrnaments.heroGlow.right,
          },
        ]}
      />

      <View
        style={[
          styles.heroLayout,
          isDesktop ? styles.heroLayoutDesktop : null,
          { gap: spacing['2xl'] },
        ]}
      >
        <View style={styles.heroMain}>
          <View style={styles.eyebrowRow}>
            <View style={[styles.eyebrowLabel, { gap: spacing.sm }]}>
              <SignalSigil />

              <Text
                style={[
                  DashboardTypography.eyebrow,
                  { color: dashboard.textSecondary },
                ]}
              >
                PERSONAL OVERVIEW
              </Text>
            </View>

            <StatusPill label={pill.label} tone={pill.tone} />
          </View>

          <Text
            style={[
              isWide
                ? DashboardTypography.hero
                : DashboardTypography.heroCompact,
              { color: dashboard.text, marginTop: spacing.lg },
            ]}
          >
            {HEADLINE[status]}
          </Text>

          <Text
            style={[
              DashboardTypography.supporting,
              {
                color: dashboard.textSecondary,
                marginTop: spacing.sm,
                maxWidth: 460,
              },
            ]}
          >
            {SUBTITLE[status]}
          </Text>

          <View
            style={[
              styles.chipRow,
              { gap: spacing.sm, marginTop: spacing['2xl'] },
            ]}
          >
            <MetaChip
              dotColor={
                selectionsKnown
                  ? dashboard.primaryAccent
                  : dashboard.textMuted
              }
              label={
                selectionsKnown
                  ? `${selectedCount} ${areaWord} selected`
                  : 'Areas unavailable'
              }
            />
            <MetaChip
              dotColor={
                selectionsKnown
                  ? dashboard.secondaryAccent
                  : dashboard.textMuted
              }
              label={
                selectionsKnown
                  ? `${highPriorityCount} high priority`
                  : 'Priorities unavailable'
              }
            />
            <MetaChip dotColor={setupDotColor} label={SETUP_LABEL[status]} />
          </View>

          {actionLabel && onAction ? (
            <View
              style={{
                marginTop: spacing['2xl'],
                alignItems: isWide ? 'flex-start' : 'stretch',
              }}
            >
              <DashboardButton
                title={actionLabel}
                onPress={onAction}
                size="hero"
              />
            </View>
          ) : null}

          {note ? (
            <Text
              style={[
                DashboardTypography.note,
                {
                  color: dashboard.textMuted,
                  marginTop: spacing.md,
                  textAlign: 'center',
                },
              ]}
            >
              {note}
            </Text>
          ) : null}
        </View>

        {stages.length > 0 ? (
          <View
            style={[
              styles.commandWrap,
              isDesktop ? { width: DashboardLayout.heroCommandWidth } : null,
            ]}
          >
            <JourneyCommandPanel stages={stages} />
          </View>
        ) : null}
      </View>
    </GradientView>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: DashboardBorders.hairline,
    overflow: 'hidden',
  },
  heroLayout: {
    width: '100%',
  },
  heroLayoutDesktop: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  heroMain: {
    flex: 1,
    minWidth: 0,
  },
  commandWrap: {
    minWidth: 0,
    justifyContent: 'center',
  },
  eyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
    flexWrap: 'wrap',
  },
  eyebrowLabel: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: DashboardBorders.hairline,
  },
  chipDot: {
    width: DashboardIconSize.statusDot,
    height: DashboardIconSize.statusDot,
    borderRadius: DashboardIconSize.statusDot / 2,
  },
  ring: {
    position: 'absolute',
    borderRadius: DashboardRadii.badge,
    borderWidth: DashboardBorders.hairline,
  },
  glow: {
    position: 'absolute',
    borderRadius: DashboardRadii.badge,
  },
  sigil: {
    width: DashboardVisuals.sigilOrbit,
    height: DashboardVisuals.sigilOrbit,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sigilOrbit: {
    position: 'absolute',
    width: DashboardVisuals.sigilOrbit,
    height: DashboardVisuals.sigilOrbit,
    borderWidth: DashboardBorders.hairline,
  },
  sigilRing: {
    width: DashboardVisuals.sigil,
    height: DashboardVisuals.sigil,
    borderWidth: DashboardBorders.hairline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sigilCore: {
    width: DashboardVisuals.sigilCore,
    height: DashboardVisuals.sigilCore,
  },
  commandPanel: {
    borderWidth: DashboardBorders.hairline,
    overflow: 'hidden',
  },
  commandHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  commandBeacon: {
    width: DashboardVisuals.sectionNode,
    height: DashboardVisuals.sectionNode,
    borderWidth: DashboardBorders.hairline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  commandBeaconCore: {
    width: DashboardVisuals.sectionNodeCore,
    height: DashboardVisuals.sectionNodeCore,
  },
  commandBody: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  commandSigil: {
    width: DashboardVisuals.commandOrbit,
    height: DashboardVisuals.commandOrbit,
    alignItems: 'center',
    justifyContent: 'center',
  },
  commandOrbit: {
    position: 'absolute',
    width: DashboardVisuals.commandOrbit,
    height: DashboardVisuals.commandOrbit,
    borderWidth: DashboardBorders.hairline,
  },
  commandOrbitAlt: {
    position: 'absolute',
    width: DashboardVisuals.commandSigil,
    height: DashboardVisuals.commandSigil,
    borderWidth: DashboardBorders.hairline,
    borderStyle: 'dashed',
  },
  commandCore: {
    width: DashboardVisuals.commandCore,
    height: DashboardVisuals.commandCore,
    alignItems: 'center',
    justifyContent: 'center',
  },
  commandCoreInner: {
    width: DashboardVisuals.commandCoreInner,
    height: DashboardVisuals.commandCoreInner,
  },
  commandCopy: {
    flex: 1,
    minWidth: 0,
  },
  trackRoot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: DashboardVisuals.heroTrackNode,
    position: 'relative',
  },
  trackLine: {
    position: 'absolute',
    left: DashboardVisuals.heroTrackNode / 2,
    right: DashboardVisuals.heroTrackNode / 2,
    height: DashboardVisuals.heroTrackLine,
    top: (DashboardVisuals.heroTrackNode - DashboardVisuals.heroTrackLine) / 2,
  },
  trackNode: {
    width: DashboardVisuals.heroTrackNode,
    height: DashboardVisuals.heroTrackNode,
    borderRadius: DashboardRadii.badge,
    borderWidth: DashboardBorders.hairline,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1,
  },
  trackCurrentCore: {
    width: DashboardVisuals.heroTrackCore,
    height: DashboardVisuals.heroTrackCore,
  },
});
