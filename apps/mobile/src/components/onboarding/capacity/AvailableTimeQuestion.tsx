import { Text, View } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';
import type { AvailabilityAssessment } from '@/services/capacity/capacity.types';
import { minutesToHoursLabel } from '@/services/capacity/capacity.time';

type Props = {
  value: AvailabilityAssessment;
};

export function AvailableTimeQuestion({ value }: Props) {
  const { colors, spacing, radius, typography } = useTheme();
  const b = value.breakdown;

  return (
    <View style={{ gap: spacing.lg }}>
      <View style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border, borderWidth: 1, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.sm }}>
        <Text style={{ color: colors.text, fontWeight: '700', fontSize: typography.fontSize.md }}>Elixer estimate</Text>
        <Text style={{ color: colors.textSecondary, fontSize: typography.fontSize.sm }}>
          Calculated automatically from your weekly answers. This is an estimate, not a capacity verdict.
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
          <Text style={{ color: colors.textMuted }}>Complete your earlier answers to calculate an estimate.</Text>
        )}
      </View>
    </View>
  );
}
