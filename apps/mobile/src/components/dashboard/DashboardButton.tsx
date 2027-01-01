import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { useDashboardTransitions } from '@/components/dashboard/useDashboardTransitions';
import { useInteractiveState } from '@/components/dashboard/useInteractiveState';
import { GradientView } from '@/components/ui/GradientView';
import {
  DashboardBorders,
  DashboardGradients,
  DashboardLayout,
  DashboardMotion,
  DashboardOpacity,
  DashboardRadii,
  DashboardShadows,
  DashboardTypography,
  DashboardVisuals,
} from '@/theme/dashboard.design';
import { useTheme } from '@/theme/ThemeProvider';

export type DashboardButtonVariant = 'primary' | 'secondary' | 'tertiary';
export type DashboardButtonSize = 'default' | 'hero';

type DashboardButtonProps = {
  title: string;
  onPress: () => void;
  variant?: DashboardButtonVariant;
  size?: DashboardButtonSize;
  disabled?: boolean;
  loading?: boolean;
};

export function DashboardButton({
  title,
  onPress,
  variant = 'primary',
  size = 'default',
  disabled = false,
  loading = false,
}: DashboardButtonProps) {
  const { dashboard, spacing } = useTheme();
  const isDisabled = disabled || loading;
  const { active, handlers } = useInteractiveState();
  const transition = useDashboardTransitions([
    'background-color',
    'border-color',
    'opacity',
    'transform',
    'box-shadow',
  ]);
  const isPrimary = variant === 'primary';
  const isSecondary = variant === 'secondary';
  const isHero = size === 'hero';
  const isMutedPrimary = isPrimary && isDisabled;

  const textColor = isMutedPrimary
    ? dashboard.textMuted
    : isPrimary
      ? dashboard.onAccent
      : isSecondary
        ? dashboard.text
        : dashboard.primaryAccent;

  const surfaceStyle = [
    transition,
    styles.button,
    isHero ? styles.heroButton : null,
    {
      borderRadius: isHero ? DashboardRadii.tile : DashboardRadii.control,
      paddingVertical: spacing.md,
      paddingHorizontal: isHero ? spacing['2xl'] : spacing.lg,
      backgroundColor: isMutedPrimary
        ? dashboard.secondaryBackground
        : isPrimary
          ? undefined
          : isSecondary
            ? dashboard.elevated
            : dashboard.secondaryBackground,
      borderWidth:
        isPrimary || isSecondary ? DashboardBorders.hairline : 0,
      borderColor: isMutedPrimary
        ? dashboard.divider
        : isPrimary
          ? active
            ? dashboard.highlight
            : 'transparent'
          : isSecondary
            ? active
              ? dashboard.primaryAccent
              : dashboard.divider
            : 'transparent',
      gap: spacing.sm,
    },
    isPrimary ? DashboardShadows.button : null,
    active ? DashboardShadows.focus : null,
  ];

  const content = loading ? (
    <ActivityIndicator color={textColor} />
  ) : (
    <View style={[styles.labelRow, { gap: spacing.sm }]}>
      <Text
        style={[
          DashboardTypography.button,
          { color: textColor, textAlign: 'center' },
        ]}
      >
        {title}
      </Text>

      {isPrimary ? (
        <Text
          accessible={false}
          style={[
            DashboardTypography.button,
            styles.arrow,
            { color: textColor },
          ]}
        >
          {'\u203A'}
        </Text>
      ) : null}
    </View>
  );

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      disabled={isDisabled}
      onPress={onPress}
      {...handlers}
      style={({ pressed }) => [
        transition,
        {
          transform: [
            {
              scale: pressed
                ? DashboardMotion.pressedScale
                : active
                  ? DashboardMotion.focusScale
                  : 1,
            },
          ],
          opacity: isMutedPrimary
            ? 1
            : isDisabled
              ? DashboardOpacity.disabled
              : pressed
                ? DashboardOpacity.pressed
                : 1,
        },
      ]}
    >
      {isPrimary && !isMutedPrimary ? (
        <GradientView
          colors={DashboardGradients.accent}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={surfaceStyle}
          testID="dashboard-button-surface"
        >
          {content}
        </GradientView>
      ) : (
        <View style={surfaceStyle} testID="dashboard-button-surface">
          {content}
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: DashboardLayout.minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroButton: {
    minHeight: DashboardLayout.heroActionHeight,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  arrow: {
    width: DashboardVisuals.buttonArrow,
    textAlign: 'center',
  },
});
