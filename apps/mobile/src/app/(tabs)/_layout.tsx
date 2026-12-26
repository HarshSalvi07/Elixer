import { Redirect, Tabs } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import type { ColorValue } from 'react-native';

import { useAuth } from '@/providers/AuthProvider';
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
  const { session, loading } = useAuth();
  const { colors } = useTheme();

  if (loading) {
    return null;
  }

  if (!session) {
    return <Redirect href="/(auth)/login" />;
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
