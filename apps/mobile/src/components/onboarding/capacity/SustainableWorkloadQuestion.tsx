import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';
import type { SustainableWorkload } from '@/services/capacity/capacity.types';
import { SUSTAINABILITY_OPTIONS } from '@/services/capacity/capacity.types';

type Props = {
  value: SustainableWorkload;
  onChange: (next: SustainableWorkload) => void;
};

export function SustainableWorkloadQuestion({ value, onChange }: Props) {
  const { colors, spacing, radius, typography } = useTheme();
  const inputStyle = {
    backgroundColor: colors.surfaceSecondary,
    color: colors.text,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderWidth: 1,
    fontSize: typography.fontSize.sm,
  };

  return (
    <View style={{ gap: spacing.lg }}>
      <View style={{ gap: spacing.xs }}>
        <Text style={{ color: colors.text, fontWeight: '600' }}>Additional hours per week for personal development</Text>
        <TextInput
          value={value.additionalWeeklyHours}
          onChangeText={(additionalWeeklyHours) => onChange({ ...value, additionalWeeklyHours })}
          placeholder="e.g. 5"
          placeholderTextColor={colors.textMuted}
          keyboardType="numeric"
          style={inputStyle}
        />
      </View>

      <View style={{ gap: spacing.sm }}>
        <Text style={{ color: colors.text, fontWeight: '600' }}>How sustainable does this feel?</Text>
        {SUSTAINABILITY_OPTIONS.map((option) => {
          const selected = value.sustainabilityRating === option.value;
          return (
            <Pressable
              key={option.value}
              onPress={() => onChange({ ...value, sustainabilityRating: option.value })}
              style={{
                borderWidth: 1,
                borderColor: selected ? colors.primary : colors.border,
                backgroundColor: selected ? colors.surfaceSecondary : colors.surface,
                borderRadius: radius.md,
                padding: spacing.md,
              }}
            >
              <Text style={{ color: colors.text, fontWeight: selected ? '700' : '500' }}>{option.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({});
