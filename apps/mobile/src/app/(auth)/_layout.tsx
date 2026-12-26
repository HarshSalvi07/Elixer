<<<<<<< HEAD
import { Redirect, Stack, type Href } from 'expo-router';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { useOnboardingStatus } from '@/hooks/use-onboarding-status';
import { getOnboardingRoute } from '@/services/onboarding/onboarding.service';
import { useTheme } from '@/theme/ThemeProvider';

export default function AuthLayout() {
  const { colors, spacing } = useTheme();
  const { status, stage, error, refresh } = useOnboardingStatus();
=======
import { Redirect, Stack } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/providers/AuthProvider';
import { useTheme } from '@/theme/ThemeProvider';

export default function AuthLayout() {
  const { session, loading } = useAuth();
  const { colors } = useTheme();
>>>>>>> a045035ccf25de994f00d76bb4cee53460d0ab14

  if (status === 'loading') {
    return (
      <View style={[styles.centered, { backgroundColor: colors.background }]}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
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

  if (status === 'ready' && stage) {
    return <Redirect href={getOnboardingRoute(stage) as Href} />;
  }

  return (
    <SafeAreaView
      edges={['top', 'left', 'right']}
      style={{ flex: 1, backgroundColor: colors.background }}
    >
      <Stack screenOptions={{ headerShown: false }} />
    </SafeAreaView>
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
