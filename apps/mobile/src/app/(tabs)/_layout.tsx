import { Redirect, Tabs, type Href } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ColorValue,
} from 'react-native';

import { useOnboardingStatus } from '@/hooks/use-onboarding-status';
import { getOnboardingRoute } from '@/services/onboarding/onboarding.service';
import { useTheme } from '@/theme/ThemeProvider';

const TAB_ICONS = {
  home: { ios: 'house.fill', android: 'home', web: 'home' },
  pois: { ios: 'target', android: 'track_changes', web: 'track_changes' },
  tasks: { ios: 'checklist', android: 'checklist', web: 'checklist' },
  progress: {
    ios: 'chart.line.uptrend.xyaxis',
    android: 'trending_up',
    web: 'trending_up',
  },
  profile: {
    ios: 'person.crop.circle.fill',
    android: 'account_circle',
    web: 'account_circle',
  },
} as const;

type TabIconName = (typeof TAB_ICONS)[keyof typeof TAB_ICONS];

function TabIcon({ name, color }: { name: TabIconName; color: ColorValue }) {
  return <SymbolView name={name} tintColor={color} size={24} />;
}

export default function TabsLayout() {
  const { colors, spacing } = useTheme();
  const { status, stage, error, refresh } = useOnboardingStatus();

  if (status === 'loading') {
    return (
      <View style={[styles.centered, { backgroundColor: colors.background }]}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  if (status === 'unauthenticated') {
    return <Redirect href="/(auth)/login" />;
  }

  if (status === 'error' || (status === 'ready' && !stage)) {
    return (
      <View
        style={[
          styles.centered,
          { backgroundColor: colors.background, padding: spacing.xl },
        ]}
      >
        <Text style={[styles.message, { color: colors.error }]}>
          {error ?? 'We could not load your onboarding progress.'}
        </Text>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Try again"
          onPress={refresh}
          style={[
            styles.retry,
            {
              backgroundColor: colors.primary,
              borderRadius: 12,
              marginTop: spacing.lg,
              paddingHorizontal: spacing.xl,
              paddingVertical: spacing.md,
            },
          ]}
        >
          <Text style={{ color: colors.textOnPrimary, fontWeight: '600' }}>
            Try again
          </Text>
        </Pressable>
      </View>
    );
  }

  const targetStage = stage ?? 'personal-foundation';

  if (targetStage !== 'complete') {
    return <Redirect href={getOnboardingRoute(targetStage) as Href} />;
  }

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
        },
        tabBarLabelStyle: {
          fontSize: 12,
          fontWeight: '500',
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          tabBarLabel: 'Home',
          tabBarIcon: ({ color }) => (
            <TabIcon name={TAB_ICONS.home} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="pois"
        options={{
          title: 'My POIs',
          tabBarLabel: 'My POIs',
          tabBarIcon: ({ color }) => (
            <TabIcon name={TAB_ICONS.pois} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="tasks"
        options={{
          title: 'Tasks',
          tabBarLabel: 'Tasks',
          tabBarIcon: ({ color }) => (
            <TabIcon name={TAB_ICONS.tasks} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="progress"
        options={{
          title: 'Progress',
          tabBarLabel: 'Progress',
          tabBarIcon: ({ color }) => (
            <TabIcon name={TAB_ICONS.progress} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: 'Profile',
          tabBarLabel: 'Profile',
          tabBarIcon: ({ color }) => (
            <TabIcon name={TAB_ICONS.profile} color={color} />
          ),
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  message: {
    textAlign: 'center',
    fontSize: 14,
    lineHeight: 20,
  },
  retry: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
