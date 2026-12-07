import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { UserPoiPriority } from '@/services/poi/poi.types';
import { useTheme } from '@/theme/ThemeProvider';

type PoiPrioritySelectorProps = {
  value: UserPoiPriority;
  onChange: (value: UserPoiPriority) => void;
};

const OPTIONS: { label: string; value: UserPoiPriority }[] = [
  { label: 'Low', value: 'low' },
  { label: 'Medium', value: 'medium' },
  { label: 'High', value: 'high' },
];

export function PoiPrioritySelector({ value, onChange }: PoiPrioritySelectorProps) {
  const { colors, spacing, radius, typography } = useTheme();

  return (
    <View style={{ marginTop: spacing.md }}>
      <Text
        style={[
          styles.label,
          {
            color: colors.text,
            fontSize: typography.fontSize.sm,
            marginBottom: spacing.sm,
          },
        ]}
      >
        How important is this area to you?
      </Text>

      <View style={[styles.row, { gap: spacing.sm }]}>
        {OPTIONS.map((option) => {
          const selected = option.value === value;

          return (
            <Pressable
              key={option.value}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              accessibilityLabel={`${option.label} priority`}
              onPress={() => onChange(option.value)}
              style={[
                styles.option,
                {
                  backgroundColor: selected ? colors.primary : colors.surface,
                  borderColor: selected ? colors.primary : colors.border,
                  borderRadius: radius.md,
                  paddingHorizontal: spacing.lg,
                  paddingVertical: spacing.md,
                },
              ]}
            >
              <Text
                style={{
                  color: selected ? colors.textOnPrimary : colors.text,
                  fontSize: typography.fontSize.sm,
                  fontWeight: typography.fontWeight.semibold,
                }}
              >
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  label: {
    fontWeight: '600',
  },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  option: {
    borderWidth: 1,
    minWidth: 88,
    alignItems: 'center',
  },
});
