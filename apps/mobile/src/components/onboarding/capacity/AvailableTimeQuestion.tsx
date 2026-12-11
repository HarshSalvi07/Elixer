import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';
import type { AvailabilityAssessment } from '@/services/capacity/capacity.types';
import { minutesToHoursLabel } from '@/services/capacity/capacity.time';

type Props = {
  value: AvailabilityAssessment;
  onRecalculate: () => void;
  onChange: (next: AvailabilityAssessment) => void;
};

export function AvailableTimeQuestion({ value, onRecalculate, onChange }: Props) {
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
  const b = value.breakdown;

  return (
    <View style={{ gap: spacing.lg }}>
      <View style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border, borderWidth: 1, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.sm }}>
        <Text style={{ color: colors.text, fontWeight: '700', fontSize: typography.fontSize.md }}>Elixer estimate</Text>
        <Text style={{ color: colors.textSecondary, fontSize: typography.fontSize.sm }}>
          Calculated from your weekly inputs. This is an estimate, not a capacity verdict.
        </Text>
        {b ? (
          <View style={{ gap: 4 }}>
            <Text style={{ color: colors.textSecondary }}>Work/study: {minutesToHoursLabel(b.workStudyMinutes)}</Text>
            <Text style={{ color: colors.textSecondary }}>Essential responsibilities: {minutesToHoursLabel(b.essentialResponsibilityMinutes)}</Text>
            <Text style={{ color: colors.textSecondary }}>Sleep: {minutesToHoursLabel(b.sleepMinutes)}</Text>
            <Text style={{ color: colors.textSecondary }}>Recovery: {minutesToHoursLabel(b.recoveryMinutes)}</Text>
            <Text style={{ color: colors.textSecondary }}>Overlap adjustment (sleep/work fixed blocks): {minutesToHoursLabel(b.overlapAdjustmentMinutes)}</Text>
            <Text style={{ color: colors.text, fontWeight: '700', marginTop: spacing.xs }}>
              Estimated available: {minutesToHoursLabel(b.calculatedWeeklyMinutes)} / week
            </Text>
          </View>
        ) : (
          <Text style={{ color: colors.textMuted }}>Add sleep/work details, then calculate an estimate.</Text>
        )}
        <Pressable onPress={onRecalculate} style={[styles.button, { borderColor: colors.primary, borderRadius: radius.md, padding: spacing.sm }]}>
          <Text style={{ color: colors.primary, fontWeight: '700', textAlign: 'center' }}>Recalculate estimate</Text>
        </Pressable>
      </View>

      <View style={{ gap: spacing.xs }}>
        <Text style={{ color: colors.text, fontWeight: '600' }}>Your confirmed available time (hours per week)</Text>
        <Text style={{ color: colors.textSecondary, fontSize: typography.fontSize.sm }}>
          Review and adjust if the estimate does not match your real life. The calculated and confirmed values are saved separately.
        </Text>
        <TextInput
          value={value.confirmedWeeklyMinutes === null ? '' : String(Math.round((value.confirmedWeeklyMinutes / 60) * 10) / 10)}
          onChangeText={(text) => {
            const trimmed = text.trim();
            if (!trimmed) {
              onChange({ ...value, confirmedWeeklyMinutes: null, isUserAdjusted: true });
              return;
            }
            const hours = Number(trimmed);
            if (!Number.isFinite(hours) || hours < 0) {
              onChange({ ...value, confirmedWeeklyMinutes: null, isUserAdjusted: true });
              return;
            }
            onChange({
              ...value,
              confirmedWeeklyMinutes: Math.round(hours * 60),
              isUserAdjusted: true,
            });
          }}
          placeholder="e.g. 12"
          placeholderTextColor={colors.textMuted}
          keyboardType="numeric"
          style={inputStyle}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  button: { borderWidth: 1 },
});
