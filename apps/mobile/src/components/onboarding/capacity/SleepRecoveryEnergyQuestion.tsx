import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { DurationWheelPicker, TimeWheelPicker } from '@/components/ui/WheelPicker';
import { useTheme } from '@/theme/ThemeProvider';
import type {
  DayOfWeek,
  EnergyLevel,
  SleepDaySchedule,
  SleepRecoveryEnergy,
} from '@/services/capacity/capacity.types';
import { DAYS_OF_WEEK, DAY_LABELS, ENERGY_OPTIONS } from '@/services/capacity/capacity.types';
import { isValidTime } from '@/services/capacity/capacity.time';
import {
  copySleepScheduleToAllDays,
  sleepTimeToPickerParts,
} from '@/services/capacity/capacity.scheduleEditing';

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

function formatSleepTime(value: string): string | null {
  if (!isValidTime(value)) return null;
  const parts = sleepTimeToPickerParts(value);
  return `${parts.hour}:${String(parts.minute).padStart(2, '0')} ${parts.meridiem}`;
}

export function SleepRecoveryEnergyQuestion({ value, onChange }: Props) {
  const { colors, spacing, radius, typography } = useTheme();
  const [editingDay, setEditingDay] = useState<DayOfWeek | null>(null);
  const [copiedFrom, setCopiedFrom] = useState<DayOfWeek | null>(null);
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

  const setSleep = (day: DayOfWeek, patch: Partial<SleepDaySchedule>) => {
    onChange({
      ...value,
      sleepByDay: { ...value.sleepByDay, [day]: { ...value.sleepByDay[day], ...patch } },
    });
  };

  const editSleep = (day: DayOfWeek, patch: Partial<SleepDaySchedule>) => {
    setCopiedFrom(null);
    setSleep(day, patch);
  };

  const applyToAllDays = (day: DayOfWeek) => {
    onChange({
      ...value,
      sleepByDay: copySleepScheduleToAllDays(value.sleepByDay, day),
    });
    setCopiedFrom(day);
    setEditingDay(day);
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
          const bedtime = formatSleepTime(s.bedtime);
          const wakeTime = formatSleepTime(s.wakeTime);
          const summary =
            bedtime && wakeTime ? `${bedtime} – ${wakeTime}` : 'Set bedtime and wake-up time';
          const isEditing = editingDay === day;

          return (
            <View key={day} style={{ borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: spacing.sm, backgroundColor: colors.surface, gap: spacing.sm }}>
              <View style={styles.rowBetween}>
                <Text style={{ color: colors.text, fontWeight: '600' }}>{DAY_LABELS[day]}</Text>
                <Pressable
                  onPress={() => setEditingDay(isEditing ? null : day)}
                  style={[styles.smallButton, { borderColor: colors.primary, borderRadius: radius.md }]}
                >
                  <Text style={{ color: colors.primary, fontSize: typography.fontSize.xs, fontWeight: '600' }}>
                    {isEditing ? 'Done' : 'Edit times'}
                  </Text>
                </Pressable>
              </View>

              <Text style={{ color: colors.textSecondary, fontSize: typography.fontSize.sm }}>
                {summary}
              </Text>

              <Pressable
                onPress={() => applyToAllDays(day)}
                style={[styles.smallButton, { borderColor: colors.border, borderRadius: radius.md }]}
              >
                <Text style={{ color: colors.text, fontSize: typography.fontSize.xs, fontWeight: '600' }}>
                  Apply same schedule to all days
                </Text>
              </Pressable>

              {isEditing ? (
                <View style={{ gap: spacing.sm }}>
                  <Text style={{ color: colors.text, fontWeight: '600', fontSize: typography.fontSize.sm }}>
                    Bedtime
                  </Text>
                  <TimeWheelPicker
                    value={s.bedtime}
                    onChange={(bedtime) => editSleep(day, { bedtime })}
                  />
                  <Text style={{ color: colors.text, fontWeight: '600', fontSize: typography.fontSize.sm }}>
                    Wake-up
                  </Text>
                  <TimeWheelPicker
                    value={s.wakeTime}
                    onChange={(wakeTime) => editSleep(day, { wakeTime })}
                  />
                </View>
              ) : null}

              {copiedFrom === day ? (
                <Text style={{ color: colors.success, fontSize: typography.fontSize.xs }}>
                  Copied {DAY_LABELS[day]}’s schedule to all days. You can still edit any day.
                </Text>
              ) : null}
            </View>
          );
        })}
      </View>

      <View style={{ gap: spacing.sm }}>
        <Text style={{ color: colors.text, fontWeight: '700', fontSize: typography.fontSize.md }}>Recovery</Text>
        <Text style={{ color: colors.textSecondary, fontSize: typography.fontSize.sm }}>
          Recovery/downtime is protected. It is not counted as available personal-development time.
        </Text>
        <Text style={{ color: colors.text, fontWeight: '600', fontSize: typography.fontSize.sm }}>
          Recovery/downtime per day
        </Text>
        <DurationWheelPicker
          value={value.recoveryMinutesPerDay}
          onChange={(recoveryMinutesPerDay) => onChange({ ...value, recoveryMinutesPerDay })}
          minMinutes={0}
        />
        <Text style={{ color: colors.textMuted, fontSize: typography.fontSize.xs }}>
          This is applied to every day of the week.
        </Text>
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
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  smallButton: { borderWidth: 1, paddingHorizontal: 10, paddingVertical: 6 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 10, paddingVertical: 8, borderWidth: 1 },
});
