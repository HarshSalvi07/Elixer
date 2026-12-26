import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';

type Props = {
  value: number | null;
  onChange: (next: number) => void;
};

const SCORES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

export function MultitaskingQuestion({ value, onChange }: Props) {
  const { colors, spacing, radius, typography } = useTheme();

  return (
    <View style={{ gap: spacing.lg }}>
      <Text style={{ color: colors.textSecondary, fontSize: typography.fontSize.sm, lineHeight: typography.lineHeight.sm }}>
        1 = I struggle when handling more than one responsibility at a time. 10 = I handle multiple responsibilities very well in real life.
      </Text>
      <View style={styles.row}>
        {SCORES.map((score) => {
          const selected = value === score;
          return (
            <Pressable
              key={score}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              onPress={() => onChange(score)}
              style={{
                width: 44,
                height: 44,
                borderRadius: radius.md,
                borderWidth: 1,
                borderColor: selected ? colors.primary : colors.border,
                backgroundColor: selected ? colors.primary : colors.surface,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text style={{ color: selected ? colors.textOnPrimary : colors.text, fontWeight: '700' }}>{score}</Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={{ color: colors.textMuted, fontSize: typography.fontSize.xs }}>
        Self-reported assessment only.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
