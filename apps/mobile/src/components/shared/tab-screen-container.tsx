import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/theme/ThemeProvider';

type TabScreenContainerProps = {
  children: ReactNode;
};

export function TabScreenContainer({ children }: TabScreenContainerProps) {
  const { colors, spacing } = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: colors.background,
          paddingTop: insets.top + spacing['2xl'],
          paddingBottom: spacing['2xl'],
          paddingLeft: insets.left + spacing['2xl'],
          paddingRight: insets.right + spacing['2xl'],
        },
      ]}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
});
