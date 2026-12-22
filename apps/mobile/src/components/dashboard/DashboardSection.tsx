import type { ReactNode } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { useDashboardTransitions } from '@/components/dashboard/useDashboardTransitions';
import { useInteractiveState } from '@/components/dashboard/useInteractiveState';
import { Spacing } from '@/theme/spacing';
import {
  DashboardBorders,
  DashboardLayout,
  DashboardOpacity,
  DashboardRadii,
  DashboardShadows,
  DashboardTypography,
  DashboardVisuals,
} from '@/theme/dashboard.design';
import { useTheme } from '@/theme/ThemeProvider';

type SectionCardProps = {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
};

export function SectionCard({ children, style }: SectionCardProps) {
  const { dashboard, spacing } = useTheme();

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: dashboard.card,
          borderColor: dashboard.divider,
          borderRadius: DashboardRadii.card,
          padding: spacing['2xl'],
        },
        DashboardShadows.card,
        style,
      ]}
    >
      <View
        pointerEvents="none"
        style={[styles.highlight, { backgroundColor: dashboard.highlight }]}
      />

      {children}
    </View>
  );
}

type SectionHeadingProps = {
  title: string;
  eyebrow?: string;
  subtitle?: string;
  actionLabel?: string;
  onAction?: () => void;
};

export function SectionHeading({
  title,
  eyebrow,
  subtitle,
  actionLabel,
  onAction,
}: SectionHeadingProps) {
  const { dashboard, spacing } = useTheme();
  const { active, handlers } = useInteractiveState();
  const transition = useDashboardTransitions([
    'background-color',
    'border-color',
    'box-shadow',
    'opacity',
    'transform',
  ]);

  return (
    <View>
      {eyebrow ? (
        <View style={[styles.eyebrowRow, { gap: spacing.sm }]}>
          <View
            accessible={false}
            pointerEvents="none"
            style={[
              styles.eyebrowNode,
              {
                borderColor: dashboard.primaryAccent,
                backgroundColor: dashboard.secondaryBackground,
                borderRadius: DashboardRadii.badge,
              },
            ]}
          >
            <View
              style={[
                styles.eyebrowNodeCore,
                {
                  backgroundColor: dashboard.primaryAccent,
                  borderRadius: DashboardRadii.badge,
                },
              ]}
            />
          </View>

          <Text
            style={[
              DashboardTypography.eyebrow,
              { color: dashboard.textMuted },
            ]}
          >
            {eyebrow}
          </Text>
        </View>
      ) : null}

      <View
        style={[
          styles.headingRow,
          { marginTop: eyebrow ? spacing.xs : 0 },
        ]}
      >
        <View style={styles.headingText}>
          <Text style={[DashboardTypography.section, { color: dashboard.text }]}>
            {title}
          </Text>

          {subtitle ? (
            <Text
              style={[
                DashboardTypography.supporting,
                { color: dashboard.textMuted, marginTop: spacing.xs },
              ]}
            >
              {subtitle}
            </Text>
          ) : null}
        </View>

        {actionLabel && onAction ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={actionLabel}
            hitSlop={12}
            onPress={onAction}
            {...handlers}
            style={({ pressed }) => [
              transition,
              styles.action,
              {
                backgroundColor: active
                  ? dashboard.elevated
                  : dashboard.secondaryBackground,
                borderColor: active
                  ? dashboard.primaryAccent
                  : dashboard.divider,
                borderRadius: DashboardRadii.badge,
                paddingHorizontal: spacing.md,
                paddingVertical: spacing.xs,
                opacity: pressed ? DashboardOpacity.pressed : 1,
                transform: [
                  { translateY: active ? -1 : 0 },
                ],
              },
              active ? DashboardShadows.focus : null,
            ]}
          >
            <Text style={[DashboardTypography.action, { color: dashboard.primaryAccent }]}>
              {actionLabel}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: DashboardBorders.hairline,
    overflow: 'hidden',
  },
  highlight: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: DashboardBorders.hairline,
  },
  eyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  eyebrowNode: {
    width: DashboardVisuals.sectionNode,
    height: DashboardVisuals.sectionNode,
    borderWidth: DashboardBorders.hairline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  eyebrowNodeCore: {
    width: DashboardVisuals.sectionNodeCore,
    height: DashboardVisuals.sectionNodeCore,
  },
  headingRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.md,
  },
  headingText: {
    flex: 1,
    minWidth: 0,
  },
  action: {
    minHeight: DashboardLayout.minTouchTarget,
    borderWidth: DashboardBorders.hairline,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
