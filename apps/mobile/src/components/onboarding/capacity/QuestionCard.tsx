import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';

type QuestionCardProps = {
  title: string;
  description: string;
  children: ReactNode;
};

export function QuestionCard({ title, description, children }: QuestionCardProps) {
  const { colors, spacing, typography } = useTheme();
  return (
    <View style={{ marginBottom: spacing.xl }}>
      <Text
        style={[
          styles.title,
          {
            color: colors.text,
            fontSize: typography.fontSize.xl,
            lineHeight: typography.lineHeight.xl,
            marginBottom: spacing.xs,
          },
        ]}
      >
        {title}
      </Text>
      <Text
        style={{
          color: colors.textSecondary,
          fontSize: typography.fontSize.sm,
          lineHeight: typography.lineHeight.sm,
          marginBottom: spacing.lg,
        }}
      >
        {description}
      </Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  title: { fontWeight: '700' },
});
