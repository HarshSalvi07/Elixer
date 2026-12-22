import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { DurationWheelPicker } from '@/components/ui/WheelPicker';
import { useTheme } from '@/theme/ThemeProvider';
import type { DayOfWeek, EssentialResponsibility, ResponsibilityFrequency, ResponsibilityType } from '@/services/capacity/capacity.types';
import { DAYS_OF_WEEK } from '@/services/capacity/capacity.types';
import { DAY_SHORT_LABELS, emptyResponsibility } from './constants';

type Props = {
  value: EssentialResponsibility[];
  hasNone: boolean;
  onChange: (next: EssentialResponsibility[]) => void;
  onHasNoneChange: (next: boolean) => void;
};

const TYPE_OPTIONS: { value: ResponsibilityType; label: string }[] = [
  { value: 'household', label: 'Household' },
  { value: 'family', label: 'Family' },
  { value: 'caregiving', label: 'Caregiving' },
  { value: 'commuting', label: 'Commuting' },
  { value: 'other', label: 'Other' },
];

const FREQ_OPTIONS: { value: ResponsibilityFrequency; label: string }[] = [
  { value: 'daily', label: 'Daily' },
  { value: 'weekdays', label: 'Weekdays' },
  { value: 'weekends', label: 'Weekends' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'custom', label: 'Custom days' },
];

export function ResponsibilitiesQuestion({ value, hasNone, onChange, onHasNoneChange }: Props) {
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

  const update = (id: string, patch: Partial<EssentialResponsibility>) => {
    onChange(value.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const toggleDay = (id: string, day: DayOfWeek) => {
    onChange(
      value.map((r) => {
        if (r.id !== id) return r;
        const days = r.days.includes(day) ? r.days.filter((d) => d !== day) : [...r.days, day];
        return { ...r, days };
      }),
    );
  };

  return (
    <View style={{ gap: spacing.lg }}>
      <Pressable
        onPress={() => {
          const next = !hasNone;
          onHasNoneChange(next);
          if (next) onChange([]);
        }}
        style={styles.rowBetween}
      >
        <Text style={{ color: colors.text, fontSize: typography.fontSize.sm, flex: 1, paddingRight: spacing.md }}>
          I do not have recurring responsibilities outside work/study
        </Text>
        <Text style={{ color: hasNone ? colors.primary : colors.textMuted, fontWeight: '700' }}>
          {hasNone ? 'Yes' : 'No'}
        </Text>
      </Pressable>

      {!hasNone ? (
        <>
          {value.map((item, index) => (
            <View
              key={item.id}
              style={{
                backgroundColor: colors.surface,
                borderColor: colors.border,
                borderWidth: 1,
                borderRadius: radius.lg,
                padding: spacing.lg,
                gap: spacing.md,
              }}
            >
              <View style={styles.rowBetween}>
                <Text style={{ color: colors.text, fontWeight: '700' }}>Responsibility {index + 1}</Text>
                <Pressable onPress={() => onChange(value.filter((r) => r.id !== item.id))}>
                  <Text style={{ color: colors.error, fontWeight: '600' }}>Remove</Text>
                </Pressable>
              </View>

              <View style={styles.chipRow}>
                {TYPE_OPTIONS.map((opt) => {
                  const selected = item.type === opt.value;
                  return (
                    <Pressable
                      key={opt.value}
                      onPress={() => update(item.id, { type: opt.value })}
                      style={[styles.chip, { backgroundColor: selected ? colors.primary : colors.surfaceSecondary, borderColor: selected ? colors.primary : colors.border, borderRadius: radius.full }]}
                    >
                      <Text style={{ color: selected ? colors.textOnPrimary : colors.text, fontSize: typography.fontSize.xs, fontWeight: '600' }}>{opt.label}</Text>
                    </Pressable>
                  );
                })}
              </View>

              <TextInput
                value={item.label}
                onChangeText={(label) => update(item.id, { label })}
                placeholder="Label (optional)"
                placeholderTextColor={colors.textMuted}
                style={inputStyle}
              />

              <View style={styles.chipRow}>
                {FREQ_OPTIONS.map((opt) => {
                  const selected = item.frequency === opt.value;
                  return (
                    <Pressable
                      key={opt.value}
                      onPress={() => update(item.id, { frequency: opt.value })}
                      style={[styles.chip, { backgroundColor: selected ? colors.primary : colors.surfaceSecondary, borderColor: selected ? colors.primary : colors.border, borderRadius: radius.full }]}
                    >
                      <Text style={{ color: selected ? colors.textOnPrimary : colors.text, fontSize: typography.fontSize.xs, fontWeight: '600' }}>{opt.label}</Text>
                    </Pressable>
                  );
                })}
              </View>

              {item.frequency === 'custom' ? (
                <View style={styles.chipRow}>
                  {DAYS_OF_WEEK.map((day) => {
                    const selected = item.days.includes(day);
                    return (
                      <Pressable key={day} onPress={() => toggleDay(item.id, day)} style={[styles.dayChip, { backgroundColor: selected ? colors.primary : colors.surfaceSecondary, borderColor: selected ? colors.primary : colors.border, borderRadius: radius.full }]}>
                        <Text style={{ color: selected ? colors.textOnPrimary : colors.text, fontSize: typography.fontSize.xs }}>{DAY_SHORT_LABELS[day]}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              ) : null}

              <View style={{ gap: spacing.xs }}>
                <Text style={{ color: colors.text, fontWeight: '600', fontSize: typography.fontSize.sm }}>
                  Time per occurrence
                </Text>
                <DurationWheelPicker
                  value={item.approximateMinutesPerOccurrence}
                  onChange={(approximateMinutesPerOccurrence) =>
                    update(item.id, { approximateMinutesPerOccurrence })
                  }
                  minMinutes={1}
                />
                {item.approximateMinutesPerOccurrence.trim() === '' ? (
                  <Text style={{ color: colors.textMuted, fontSize: typography.fontSize.xs }}>
                    Choose how long this usually takes.
                  </Text>
                ) : null}
              </View>
            </View>
          ))}

          <Pressable
            onPress={() => onChange([...value, emptyResponsibility()])}
            style={[styles.addButton, { borderColor: colors.primary, borderRadius: radius.md, padding: spacing.md }]}
          >
            <Text style={{ color: colors.primary, fontWeight: '700', textAlign: 'center' }}>+ Add responsibility</Text>
          </Pressable>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1 },
  dayChip: { paddingHorizontal: 10, paddingVertical: 6, borderWidth: 1 },
  addButton: { borderWidth: 1 },
});
