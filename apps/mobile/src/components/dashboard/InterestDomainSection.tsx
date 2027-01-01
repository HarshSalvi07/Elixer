import {
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';

import { DashboardButton } from '@/components/dashboard/DashboardButton';
import {
  SectionCard,
  SectionHeading,
} from '@/components/dashboard/DashboardSection';
import { DashboardSignal } from '@/components/dashboard/DashboardSignal';
import { DashboardEmptyState } from '@/components/dashboard/DashboardStates';
import { InterestDomainCard } from '@/components/dashboard/InterestDomainCard';
import type {
  UserPoiPriority,
  UserPoiSelectionWithCatalogue,
} from '@/services/poi/poi.types';
import {
  DashboardBorders,
  DashboardIconSize,
  DashboardLayout,
  DashboardPriorityColors,
  DashboardRadii,
  DashboardTypography,
} from '@/theme/dashboard.design';
import { getDeviceLayout } from '@/theme/breakpoints';
import { useTheme } from '@/theme/ThemeProvider';

type InterestDomainSectionProps = {
  selections: UserPoiSelectionWithCatalogue[];
  error: string | null;
  onRetry: () => void;
  onManage: () => void;
  onExplore: () => void;
  onOpenSelection?: (selection: UserPoiSelectionWithCatalogue) => void;
};

const PRIORITY_ORDER: UserPoiPriority[] = ['high', 'medium', 'low'];

const PRIORITY_COLOR: Record<UserPoiPriority, string> = DashboardPriorityColors;

function PriorityMix({
  counts,
}: {
  counts: Record<UserPoiPriority, number>;
}) {
  const { dashboard, radius, spacing } = useTheme();

  const total = counts.high + counts.medium + counts.low;

  if (total === 0) {
    return null;
  }

  return (
    <View style={{ marginTop: spacing.lg }}>
      <View
        style={[
          styles.mixTrack,
          {
            backgroundColor: dashboard.secondaryBackground,
            borderRadius: radius.full,
            gap: DashboardIconSize.connectorGap,
          },
        ]}
      >
        {PRIORITY_ORDER.filter((priority) => counts[priority] > 0).map(
          (priority) => (
            <View
              key={priority}
              style={{
                flex: counts[priority],
                backgroundColor: PRIORITY_COLOR[priority],
                borderRadius: radius.full,
              }}
            />
          ),
        )}
      </View>

      <View
        style={[
          styles.legendRow,
          { gap: spacing.md, marginTop: spacing.sm },
        ]}
      >
        {PRIORITY_ORDER.map((priority) => (
          <View
            key={priority}
            style={[styles.legendItem, { gap: spacing.xs }]}
          >
            <View
              style={[
                styles.legendDot,
                { backgroundColor: PRIORITY_COLOR[priority] },
              ]}
            />

            <Text
              style={[
                DashboardTypography.legend,
                { color: dashboard.textSecondary },
              ]}
            >
              {`${priority} · ${counts[priority]}`}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

export function getColumnCount(
  layout: ReturnType<typeof getDeviceLayout>,
): number {
  if (layout === 'phone') {
    return DashboardLayout.phoneColumns;
  }

  if (layout === 'tablet') {
    return DashboardLayout.tabletColumns;
  }

  return DashboardLayout.desktopColumns;
}

/**
 * The final desktop row uses one full-width anchor card when it would
 * otherwise contain a single orphan. The three-column grid is preserved; the
 * final card deliberately spans the grid instead of sitting in one corner.
 */
export function isAnchorTail(
  count: number,
  index: number,
  columns: number,
): boolean {
  return (
    columns === DashboardLayout.desktopColumns &&
    count > columns &&
    count % columns === 1 &&
    index === count - 1
  );
}

export function InterestDomainSection({
  selections,
  error,
  onRetry,
  onManage,
  onExplore,
  onOpenSelection,
}: InterestDomainSectionProps) {
  const { dashboard, spacing } = useTheme();
  const { width } = useWindowDimensions();
  const layout = getDeviceLayout(width);
  const isWide = layout !== 'phone';

  const counts: Record<UserPoiPriority, number> = {
    high: selections.filter((selection) => selection.priority === 'high').length,
    medium: selections.filter(
      (selection) => selection.priority === 'medium',
    ).length,
    low: selections.filter((selection) => selection.priority === 'low').length,
  };

  const subtitle =
    selections.length > 0
      ? `${selections.length} selected · ${counts.high} high priority`
      : 'Explore the areas that matter to you';

  const columns = getColumnCount(layout);
  const cardWidth =
    columns === 1
      ? DashboardLayout.oneColumnWidth
      : columns === 2
        ? DashboardLayout.twoColumnWidth
        : DashboardLayout.threeColumnWidth;
  const rows = Array.from(
    { length: Math.ceil(selections.length / columns) },
    (_, rowIndex) =>
      selections.slice(rowIndex * columns, (rowIndex + 1) * columns),
  );

  return (
    <SectionCard>
      <SectionHeading
        eyebrow="YOUR DOMAINS"
        title="Areas of Interest"
        subtitle={subtitle}
        actionLabel={selections.length > 0 ? 'Manage' : undefined}
        onAction={selections.length > 0 ? onManage : undefined}
      />

      {selections.length > 0 && !error ? (
        <PriorityMix counts={counts} />
      ) : null}

      <View style={{ marginTop: spacing.lg, gap: spacing.md }}>
        {error ? (
          <View style={{ gap: spacing.sm }}>
            <Text style={[DashboardTypography.body, { color: dashboard.error }]}>
              {error}
            </Text>

            <DashboardButton title="Try again" onPress={onRetry} />
          </View>
        ) : null}

        {selections.length > 0 ? (
          <View
            testID={isWide ? 'interest-grid-wide' : 'interest-grid-narrow'}
            style={[styles.grid, { gap: DashboardLayout.gridGap }]}
          >
            {rows.map((row, rowIndex) => {
              const rowStart = rowIndex * columns;
              const isSingleTail =
                columns > 1 &&
                row.length === 1 &&
                selections.length > columns;

              return (
                <View
                  key={`row-${rowIndex}`}
                  style={[
                    styles.gridRow,
                    {
                      gap: DashboardLayout.gridGap,
                      justifyContent: isSingleTail
                        ? 'center'
                        : 'space-between',
                    },
                  ]}
                >
                  {row.map((selection, itemIndex) => {
                    const index = rowStart + itemIndex;
                    const anchor = isAnchorTail(
                      selections.length,
                      index,
                      columns,
                    );

                    return (
                      <View
                        key={selection.id}
                        style={{
                          width: anchor ? '100%' : cardWidth,
                        }}
                      >
                        <InterestDomainCard
                          selection={selection}
                          onPress={
                            onOpenSelection
                              ? () => onOpenSelection(selection)
                              : onManage
                          }
                          variant={anchor ? 'anchor' : 'standard'}
                        />
                      </View>
                    );
                  })}
                </View>
              );
            })}
          </View>
        ) : error ? null : (
          <View style={{ gap: spacing.lg }}>
            <View
              style={[
                styles.emptyPanel,
                {
                  backgroundColor: dashboard.secondaryBackground,
                  borderColor: dashboard.divider,
                  borderRadius: DashboardRadii.control,
                  gap: spacing.md,
                  padding: spacing.lg,
                },
              ]}
            >
              <DashboardSignal muted />

              <DashboardEmptyState
                title="No areas selected yet"
                description="Explore the areas that matter to you and set how important each one is. These remain preferences until your capacity is calibrated."
              />
            </View>

            <DashboardButton
              title="Explore areas of growth"
              onPress={onExplore}
            />
          </View>
        )}

        {selections.length > 0 && !error ? (
          <Text style={[DashboardTypography.note, { color: dashboard.textMuted }]}>
            Baselines and ideal targets are your own words. Finalization waits
            until your capacity is calibrated.
          </Text>
        ) : null}
      </View>
    </SectionCard>
  );
}

const styles = StyleSheet.create({
  grid: {
    flexDirection: 'column',
  },
  gridRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  emptyPanel: {
    borderWidth: DashboardBorders.hairline,
    alignItems: 'flex-start',
  },
  mixTrack: {
    flexDirection: 'row',
    height: DashboardIconSize.statusDot,
    overflow: 'hidden',
  },
  legendRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  legendDot: {
    width: DashboardIconSize.statusDot,
    height: DashboardIconSize.statusDot,
    borderRadius: DashboardIconSize.statusDot / 2,
  },
});
