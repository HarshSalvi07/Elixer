import { Redirect, Stack, useGlobalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { getOnboardingPreviewAccess } from '@/lib/onboarding-preview';
import { useAuth } from '@/providers/AuthProvider';
import { useTheme } from '@/theme/ThemeProvider';

export default function OnboardingLayout() {
  const { session, loading } = useAuth();
  const { colors } = useTheme();
  const params = useGlobalSearchParams<{ preview?: string | string[] }>();

  if (loading) {
    return null;
  }

  if (!session) {
    return <Redirect href="/(auth)/login" />;
  }

  if (getOnboardingPreviewAccess(params.preview) === 'redirect') {
    return <Redirect href="/" />;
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
