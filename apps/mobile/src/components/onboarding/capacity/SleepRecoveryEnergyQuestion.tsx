import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';
import type { EnergyLevel, SleepRecoveryEnergy } from '@/services/capacity/capacity.types';
import { DAYS_OF_WEEK, DAY_LABELS, ENERGY_OPTIONS } from '@/services/capacity/capacity.types';

type Props = {
  value: SleepRecoveryEnergy;
  onChange: (next: SleepRecoveryEnergy) => void;
};

const PERIODS: { key: keyof SleepRecoveryEnergy['energy']; label: string }[] = [
  { key: 'morning', label: 'Morning' },
  { key: 'afternoon', label: 'Afternoon' },
  { key: 'evening', label: 'Evening' },
  { key: 'night', label: 'Night' },
];

export function SleepRecoveryEnergyQuestion({ value, onChange }: Props) {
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

  const setSleep = (day: (typeof DAYS_OF_WEEK)[number], patch: Partial<SleepRecoveryEnergy['sleepByDay'][typeof day]>) => {
    onChange({
      ...value,
      sleepByDay: { ...value.sleepByDay, [day]: { ...value.sleepByDay[day], ...patch } },
    });
  };

  const setEnergy = (period: keyof SleepRecoveryEnergy['energy'], level: EnergyLevel) => {
    onChange({ ...value, energy: { ...value.energy, [period]: level } });
  };

  return (
    <View style={{ gap: spacing.lg }}>
      <View style={{ gap: spacing.sm }}>
        <Text style={{ color: colors.text, fontWeight: '700', fontSize: typography.fontSize.md }}>Sleep schedule (all 7 days)</Text>
        <Text style={{ color: colors.textSecondary, fontSize: typography.fontSize.sm }}>
          Set bedtime and wake-up time for each day. Sleep is protected time, not available productivity time.
        </Text>
        {DAYS_OF_WEEK.map((day) => {
          const s = value.sleepByDay[day];
          return (
            <View key={day} style={{ borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: spacing.sm, backgroundColor: colors.surface, gap: spacing.xs }}>
              <Text style={{ color: colors.text, fontWeight: '600' }}>{DAY_LABELS[day]}</Text>
              <View style={styles.timeRow}>
                <Text style={[styles.timeLabel, { color: colors.textSecondary }]}>Bedtime</Text>
                <TextInput value={s.bedtime} onChangeText={(bedtime) => setSleep(day, { bedtime })} placeholder="23:00" placeholderTextColor={colors.textMuted} style={[inputStyle, styles.timeInput]} autoCapitalize="none" />
                <Text style={[styles.timeLabel, { color: colors.textSecondary }]}>Wake</Text>
                <TextInput value={s.wakeTime} onChangeText={(wakeTime) => setSleep(day, { wakeTime })} placeholder="07:00" placeholderTextColor={colors.textMuted} style={[inputStyle, styles.timeInput]} autoCapitalize="none" />
              </View>
            </View>
          );
        })}
      </View>

      <View style={{ gap: spacing.sm }}>
        <Text style={{ color: colors.text, fontWeight: '700', fontSize: typography.fontSize.md }}>Recovery</Text>
        <Text style={{ color: colors.textSecondary, fontSize: typography.fontSize.sm }}>
          Recovery/downtime is protected. It is not counted as available personal-development time.
        </Text>
        <TextInput
          value={value.recoveryMinutesPerDay}
          onChangeText={(recoveryMinutesPerDay) => onChange({ ...value, recoveryMinutesPerDay })}
          placeholder="Recovery/downtime minutes per day (e.g. 60)"
          placeholderTextColor={colors.textMuted}
          keyboardType="numeric"
          style={inputStyle}
        />
        <TextInput
          value={value.recoveryActivities}
          onChangeText={(recoveryActivities) => onChange({ ...value, recoveryActivities })}
          placeholder="Recovery habits/activities (optional)"
          placeholderTextColor={colors.textMuted}
          style={[inputStyle, { minHeight: 72 }]}
          multiline
          textAlignVertical="top"
        />
      </View>

      <View style={{ gap: spacing.sm }}>
        <Text style={{ color: colors.text, fontWeight: '700', fontSize: typography.fontSize.md }}>Energy patterns</Text>
        <Text style={{ color: colors.textSecondary, fontSize: typography.fontSize.sm }}>
          How your energy usually feels across the day.
        </Text>
        {PERIODS.map((period) => (
          <View key={period.key} style={{ gap: spacing.xs }}>
            <Text style={{ color: colors.text, fontWeight: '600' }}>{period.label}</Text>
            <View style={styles.chipRow}>
              {ENERGY_OPTIONS.map((opt) => {
                const selected = value.energy[period.key] === opt.value;
                return (
                  <Pressable key={opt.value} onPress={() => setEnergy(period.key, opt.value)} style={[styles.chip, { backgroundColor: selected ? colors.primary : colors.surfaceSecondary, borderColor: selected ? colors.primary : colors.border, borderRadius: radius.full }]}>
                    <Text style={{ color: selected ? colors.textOnPrimary : colors.text, fontSize: typography.fontSize.xs, fontWeight: '600' }}>{opt.label}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  timeRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  timeLabel: { width: 52, fontSize: 12 },
  timeInput: { flex: 1, minWidth: 70 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 10, paddingVertical: 8, borderWidth: 1 },
});
