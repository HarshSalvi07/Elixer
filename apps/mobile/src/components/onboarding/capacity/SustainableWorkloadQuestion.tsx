import { StyleSheet, Text, Pressable, View } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';
import type { SustainableWorkload } from '@/services/capacity/capacity.types';
import { SUSTAINABILITY_OPTIONS } from '@/services/capacity/capacity.types';
import { PROTECTED_DISCRETIONARY_RESERVE_MINUTES } from '@/services/capacity/capacity.sustainability';
import { minutesToHoursLabel } from '@/services/capacity/capacity.time';

type Props = {
  value: SustainableWorkload;
  sustainableMinutes: number | null;
  onChange: (next: SustainableWorkload) => void;
};

export function SustainableWorkloadQuestion({ value, sustainableMinutes, onChange }: Props) {
  const { colors, spacing, radius, typography } = useTheme();

  return (
    <View style={{ gap: spacing.lg }}>
      <View
        style={{
          backgroundColor: colors.surfaceSecondary,
          borderColor: colors.border,
          borderRadius: radius.md,
          borderWidth: 1,
          padding: spacing.lg,
          gap: spacing.xs,
        }}
      >
        <Text style={{ color: colors.text, fontWeight: '700' }}>Additional hours per week for personal development</Text>
        {sustainableMinutes === null ? (
          <Text style={{ color: colors.textSecondary, fontSize: typography.fontSize.sm }}>
            Confirm your available time to calculate your sustainable workload.
          </Text>
        ) : (
          <Text style={{ color: colors.text, fontWeight: '700', fontSize: typography.fontSize['2xl'] }}>
            {minutesToHoursLabel(sustainableMinutes)} / week
          </Text>
        )}
        <Text style={{ color: colors.textSecondary, fontSize: typography.fontSize.sm, lineHeight: typography.lineHeight.sm }}>
          Calculated automatically from your confirmed available time after protecting {minutesToHoursLabel(PROTECTED_DISCRETIONARY_RESERVE_MINUTES)} per week for discretionary time.
        </Text>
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
