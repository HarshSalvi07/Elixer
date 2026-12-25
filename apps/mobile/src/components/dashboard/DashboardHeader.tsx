import { Pressable, StyleSheet, Text, View } from 'react-native';

import { getGreeting, getInitials } from '@/components/dashboard/format';
import { useDashboardTransitions } from '@/components/dashboard/useDashboardTransitions';
import { useInteractiveState } from '@/components/dashboard/useInteractiveState';
import { GradientView } from '@/components/ui/GradientView';
import {
  DashboardGradients,
  DashboardIconSize,
  DashboardMotion,
  DashboardOpacity,
  DashboardRadii,
  DashboardShadows,
  DashboardTypography,
} from '@/theme/dashboard.design';
import { Radius } from '@/theme/radius';
import { useTheme } from '@/theme/ThemeProvider';

type DashboardHeaderProps = {
  displayName: string;
  dateLabel: string;
  email?: string | null;
  onProfilePress: () => void;
};

export function DashboardHeader({
  displayName,
  dateLabel,
  email,
  onProfilePress,
}: DashboardHeaderProps) {
  const { dashboard, spacing } = useTheme();
  const initials = getInitials(displayName);
  const { active, handlers } = useInteractiveState();
  const transition = useDashboardTransitions();

  return (
    <View style={styles.row}>
      <View style={styles.identity}>
        <View style={[styles.brandRow, { gap: spacing.sm }]}>
          <GradientView
            colors={DashboardGradients.brand}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.mark}
          />

          <Text style={[DashboardTypography.brand, { color: dashboard.text }]}>
            ELIXER
          </Text>
        </View>

        <Text
          numberOfLines={1}
          style={[
            DashboardTypography.greeting,
            { color: dashboard.text, marginTop: spacing.sm },
          ]}
        >
          {getGreeting()}, {displayName}
        </Text>

        <View style={[styles.dateRow, { gap: spacing.xs, marginTop: spacing.xs }]}>
          <View
            style={[styles.dateDot, { backgroundColor: dashboard.primaryAccent }]}
          />

          <Text
            numberOfLines={1}
            style={[DashboardTypography.metadata, { color: dashboard.textMuted }]}
          >
            {dateLabel}
          </Text>
        </View>
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          email ? `Open profile, signed in as ${email}` : 'Open profile'
        }
        hitSlop={8}
        onPress={onProfilePress}
        {...handlers}
        style={({ pressed }) => [
          transition,
          {
            marginLeft: spacing.md,
            opacity: pressed ? DashboardOpacity.pressed : 1,
            transform: [
              {
                scale: pressed
                  ? DashboardMotion.pressedScale
                  : active
                    ? DashboardMotion.focusScale
                    : 1,
              },
            ],
          },
        ]}
      >
        <GradientView
          colors={DashboardGradients.brand}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[
            transition,
            styles.avatarRing,
            { borderRadius: DashboardRadii.badge },
            active ? DashboardShadows.focus : null,
          ]}
        >
          <View
            style={[
              styles.avatar,
              {
                backgroundColor: dashboard.elevated,
                borderRadius: DashboardRadii.badge,
              },
            ]}
          >
            <Text
              style={[
                DashboardTypography.avatarInitials,
                { color: dashboard.text },
              ]}
            >
              {initials}
            </Text>
          </View>
        </GradientView>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  identity: {
    flex: 1,
    minWidth: 0,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  mark: {
    width: DashboardIconSize.mark,
    height: DashboardIconSize.mark,
    borderRadius: Radius.xs,
    transform: [{ rotate: '45deg' }],
  },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  dateDot: {
    width: DashboardIconSize.connectorDot,
    height: DashboardIconSize.connectorDot,
    borderRadius: DashboardIconSize.connectorDot / 2,
  },
  avatarRing: {
    padding: DashboardIconSize.avatarRing,
  },
  avatar: {
    width: DashboardIconSize.avatar,
    height: DashboardIconSize.avatar,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
