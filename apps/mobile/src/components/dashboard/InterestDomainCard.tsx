import { Pressable, StyleSheet, Text, View } from 'react-native';

import { getInitials } from '@/components/dashboard/format';
import {
  PriorityPill,
  StatusPill,
  getStatusTone,
} from '@/components/dashboard/StatusPill';
import { TargetProgress } from '@/components/dashboard/TargetProgress';
import { useDashboardTransitions } from '@/components/dashboard/useDashboardTransitions';
import { useInteractiveState } from '@/components/dashboard/useInteractiveState';
import type {
  UserPoiPriority,
  UserPoiSelectionWithCatalogue,
  UserPoiStatus,
} from '@/services/poi/poi.types';
import {
  DashboardBorders,
  DashboardIconSize,
  DashboardMotion,
  DashboardOpacity,
  DashboardPriorityColors,
  DashboardRadii,
  DashboardShadows,
  DashboardTypography,
  DashboardVisuals,
  getCategoryColor,
} from '@/theme/dashboard.design';
import { useTheme } from '@/theme/ThemeProvider';

type InterestDomainCardProps = {
  selection: UserPoiSelectionWithCatalogue;
  onPress: () => void;
  variant?: 'standard' | 'anchor';
};

const STATUS_LABEL: Record<UserPoiStatus, string> = {
  selected: 'Selected',
  active: 'Active',
  paused: 'Paused',
  completed: 'Completed',
  archived: 'Archived',
};

const PRIORITY_LEVEL: Record<UserPoiPriority, number> = {
  low: 1,
  medium: 2,
  high: 3,
};

function CategoryNode({
  color,
  monogram,
  large = false,
}: {
  color: string;
  monogram: string;
  large?: boolean;
}) {
  const { dashboard } = useTheme();
  const nodeSize = large
    ? DashboardVisuals.categoryNodeLarge
    : DashboardVisuals.categoryNode;
  const orbitSize = large
    ? DashboardVisuals.categoryOrbitLarge
    : DashboardVisuals.categoryOrbit;

  return (
    <View
      accessible={false}
      pointerEvents="none"
      style={{ width: orbitSize, height: orbitSize }}
    >
      <View
        style={[
          styles.categoryOrbit,
          {
            width: orbitSize,
            height: orbitSize,
            borderColor: color,
            borderRadius: DashboardRadii.badge,
          },
        ]}
      />

      <View
        style={[
          styles.categoryNode,
          {
            width: nodeSize,
            height: nodeSize,
            borderColor: color,
            backgroundColor: dashboard.elevated,
            borderRadius: DashboardRadii.badge,
          },
        ]}
      >
        <Text
          style={[
            DashboardTypography.monogram,
            { color, fontSize: large ? DashboardTypography.bodyStrong.fontSize : undefined },
          ]}
        >
          {monogram}
        </Text>
      </View>

      <View
        style={[
          styles.categorySatellite,
          {
            backgroundColor: color,
            borderRadius: DashboardRadii.badge,
          },
        ]}
      />
    </View>
  );
}

function PriorityMeter({
  priority,
  color,
}: {
  priority: UserPoiPriority;
  color: string;
}) {
  const { dashboard } = useTheme();
  const level = PRIORITY_LEVEL[priority];

  return (
    <View
      accessible={false}
      pointerEvents="none"
      style={[
        styles.priorityMeter,
        { gap: DashboardVisuals.priorityBarGap },
      ]}
    >
      {DashboardVisuals.priorityBarHeights.map((height, index) => (
        <View
          key={height}
          style={{
            width: DashboardVisuals.priorityBarWidth,
            height,
            borderRadius: DashboardRadii.badge,
            backgroundColor: index < level ? color : dashboard.track,
          }}
        />
      ))}
    </View>
  );
}

export function InterestDomainCard({
  selection,
  onPress,
  variant = 'standard',
}: InterestDomainCardProps) {
  const { dashboard, spacing } = useTheme();
  const { active, handlers } = useInteractiveState();
  const transition = useDashboardTransitions();
  const poi = selection.poi_catalogue;
  const category = poi?.category?.trim();
  const name = poi?.name ?? 'Selected area';
  const monogram = getInitials(name);
  const isAnchor = variant === 'anchor';

  const categoryAccent = getCategoryColor(category);
  const priorityAccent = DashboardPriorityColors[selection.priority];

  const identity = (
    <View
      style={[
        styles.topRow,
        isAnchor ? styles.anchorIdentity : null,
        { gap: spacing.md },
      ]}
    >
      <View style={styles.titleBlock}>
        <View style={[styles.categoryRow, { gap: spacing.sm }]}>
          {category ? (
            <Text
              numberOfLines={1}
              style={[
                DashboardTypography.category,
                {
                  color: categoryAccent,
                  flexShrink: 1,
                  minWidth: 0,
                },
              ]}
            >
              {category}
            </Text>
          ) : null}

          <PriorityMeter
            priority={selection.priority}
            color={priorityAccent}
          />
        </View>

        <Text
          numberOfLines={isAnchor ? 1 : 2}
          style={[
            isAnchor
              ? DashboardTypography.section
              : DashboardTypography.cardTitle,
            {
              color: dashboard.text,
              marginTop: category ? spacing.xs : 0,
            },
          ]}
        >
          {name}
        </Text>
      </View>

      <CategoryNode
        color={categoryAccent}
        monogram={monogram}
        large={isAnchor}
      />
    </View>
  );

  const trajectory = (
    <TargetProgress
      baseline={selection.baseline}
      target={selection.target}
      accentColor={categoryAccent}
    />
  );

  const meta = (
    <View
      style={[
        styles.pillRow,
        isAnchor
          ? styles.anchorMeta
          : {
              marginTop: spacing.lg,
              paddingTop: spacing.md,
              borderTopColor: dashboard.divider,
            },
        { gap: spacing.sm },
      ]}
    >
      <PriorityPill priority={selection.priority} />
      <StatusPill
        label={STATUS_LABEL[selection.status]}
        tone={getStatusTone(selection.status)}
      />
    </View>
  );

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open ${name}`}
      testID={isAnchor ? 'interest-card-anchor' : undefined}
      onPress={onPress}
      {...handlers}
      style={({ pressed }) => [
        transition,
        styles.card,
        {
          backgroundColor: active
            ? dashboard.elevated
            : dashboard.secondaryBackground,
          borderColor: active ? categoryAccent : dashboard.divider,
          borderRadius: DashboardRadii.tile,
          padding: spacing.lg,
          opacity: pressed ? DashboardOpacity.pressed : 1,
          transform: [
            {
              translateY: active
                ? -DashboardMotion.hoverLift
                : 0,
            },
            {
              scale: pressed ? DashboardMotion.pressedScale : 1,
            },
          ],
        },
        active ? DashboardShadows.focus : null,
      ]}
    >
      <View
        pointerEvents="none"
        style={[styles.spine, { backgroundColor: priorityAccent }]}
      />

      {isAnchor ? (
        <>
          <View
            pointerEvents="none"
            style={[
              styles.anchorOrbit,
              {
                borderColor: dashboard.accentGlow,
                borderRadius: DashboardRadii.badge,
              },
            ]}
          />

          <View
            pointerEvents="none"
            style={[
              styles.anchorOrbitAlt,
              {
                borderColor: dashboard.violetGlow,
                borderRadius: DashboardRadii.badge,
              },
            ]}
          />

          <View style={[styles.anchorRow, { gap: spacing['2xl'] }]}>
            <View style={styles.anchorIdentityColumn}>{identity}</View>

            <View
              style={[
                styles.anchorTrajectoryColumn,
                {
                  borderLeftColor: dashboard.divider,
                  paddingLeft: spacing['2xl'],
                },
              ]}
            >
              {trajectory}
            </View>

            <View style={styles.anchorMetaColumn}>{meta}</View>
          </View>
        </>
      ) : (
        <>
          {identity}

          <View style={{ marginTop: spacing.lg }}>{trajectory}</View>

          {meta}
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: DashboardBorders.hairline,
    overflow: 'hidden',
  },
  spine: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: DashboardIconSize.spine,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  titleBlock: {
    flex: 1,
    minWidth: 0,
  },
  categoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  categoryOrbit: {
    position: 'absolute',
    borderWidth: DashboardBorders.hairline,
    borderStyle: 'dashed',
    opacity: DashboardOpacity.decorativeMuted,
  },
  categoryNode: {
    position: 'absolute',
    left: 0,
    bottom: 0,
    borderWidth: DashboardBorders.hairline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  categorySatellite: {
    position: 'absolute',
    right: DashboardBorders.node,
    top: DashboardBorders.node,
    width: DashboardVisuals.categoryOrbitDot,
    height: DashboardVisuals.categoryOrbitDot,
  },
  priorityMeter: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    height: DashboardVisuals.priorityBarHeights[2],
  },
  pillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    borderTopWidth: DashboardBorders.hairline,
  },
  anchorRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  anchorIdentity: {
    flex: 1.35,
    minWidth: 0,
  },
  anchorIdentityColumn: {
    flex: 1.35,
    minWidth: 0,
  },
  anchorTrajectoryColumn: {
    flex: 1,
    minWidth: 0,
    borderLeftWidth: DashboardBorders.hairline,
  },
  anchorMetaColumn: {
    width: DashboardVisuals.anchorMetaWidth,
    alignItems: 'flex-start',
  },
  anchorMeta: {
    borderTopWidth: 0,
    paddingTop: 0,
  },
  anchorOrbit: {
    position: 'absolute',
    width: DashboardVisuals.anchorOrbit,
    height: DashboardVisuals.anchorOrbit,
    borderWidth: DashboardBorders.hairline,
    right: -DashboardVisuals.anchorOrbit / 2,
    top: -DashboardVisuals.anchorOrbit / 2,
    opacity: DashboardOpacity.decorativeMuted,
  },
  anchorOrbitAlt: {
    position: 'absolute',
    width: DashboardVisuals.anchorOrbitAlt,
    height: DashboardVisuals.anchorOrbitAlt,
    borderWidth: DashboardBorders.hairline,
    right: -DashboardVisuals.anchorOrbitAlt / 2,
    bottom: -DashboardVisuals.anchorOrbitAlt / 2,
    opacity: DashboardOpacity.decorativeMuted,
  },
});
