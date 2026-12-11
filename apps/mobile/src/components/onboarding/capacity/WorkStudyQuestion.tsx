import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';
import type { DayOfWeek, WorkStudyCommitment } from '@/services/capacity/capacity.types';
import { DAYS_OF_WEEK } from '@/services/capacity/capacity.types';
import { DAY_SHORT_LABELS, emptyCommitment } from './constants';

type Props = {
  value: WorkStudyCommitment[];
  onChange: (next: WorkStudyCommitment[]) => void;
};

export function WorkStudyQuestion({ value, onChange }: Props) {
  const { colors, spacing, radius, typography } = useTheme();

  const update = (id: string, patch: Partial<WorkStudyCommitment>) => {
    onChange(value.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  };

  const updateDay = (id: string, day: DayOfWeek, patch: Partial<WorkStudyCommitment['daySchedules'][number]>) => {
    onChange(
      value.map((c) => {
        if (c.id !== id) return c;
        return {
          ...c,
          daySchedules: c.daySchedules.map((d) => (d.day === day ? { ...d, ...patch } : d)),
        };
      }),
    );
  };

  const remove = (id: string) => onChange(value.filter((c) => c.id !== id));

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
      {value.length === 0 ? (
        <Text style={{ color: colors.textSecondary, fontSize: typography.fontSize.sm }}>
          No work/study commitments added yet. Add one if this applies to you.
        </Text>
      ) : null}

      {value.map((commitment, index) => (
        <View
          key={commitment.id}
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
            <Text style={{ color: colors.text, fontWeight: '700', fontSize: typography.fontSize.md }}>
              Commitment {index + 1}
            </Text>
            <Pressable onPress={() => remove(commitment.id)} accessibilityRole="button">
              <Text style={{ color: colors.error, fontWeight: '600' }}>Remove</Text>
            </Pressable>
          </View>

          <View style={styles.chipRow}>
            {(['work', 'study'] as const).map((type) => {
              const selected = commitment.type === type;
              return (
                <Pressable
                  key={type}
                  onPress={() => update(commitment.id, { type })}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: selected ? colors.primary : colors.surfaceSecondary,
                      borderColor: selected ? colors.primary : colors.border,
                      borderRadius: radius.full,
                    },
                  ]}
                >
                  <Text style={{ color: selected ? colors.textOnPrimary : colors.text, fontWeight: '600' }}>
                    {type === 'work' ? 'Work' : 'Study'}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <TextInput
            value={commitment.label}
            onChangeText={(label) => update(commitment.id, { label })}
            placeholder="Label (optional, e.g. Office job)"
            placeholderTextColor={colors.textMuted}
            style={inputStyle}
          />

          <View style={styles.chipRow}>
            {(['fixed', 'variable'] as const).map((mode) => {
              const selected = commitment.mode === mode;
              return (
                <Pressable
                  key={mode}
                  onPress={() => update(commitment.id, { mode })}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: selected ? colors.primary : colors.surfaceSecondary,
                      borderColor: selected ? colors.primary : colors.border,
                      borderRadius: radius.full,
                    },
                  ]}
                >
                  <Text style={{ color: selected ? colors.textOnPrimary : colors.text, fontWeight: '600' }}>
                    {mode === 'fixed' ? 'Fixed schedule' : 'Variable schedule'}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {commitment.mode === 'fixed' ? (
            <View style={{ gap: spacing.sm }}>
              <Text style={{ color: colors.textSecondary, fontSize: typography.fontSize.sm }}>
                Select days and set times. Enable overnight when a shift ends the next day (associated with the starting day).
              </Text>
              {DAYS_OF_WEEK.map((day) => {
                const ds = commitment.daySchedules.find((d) => d.day === day);
                if (!ds) return null;
                return (
                  <View
                    key={day}
                    style={{
                      borderWidth: 1,
                      borderColor: colors.border,
                      borderRadius: radius.md,
                      padding: spacing.sm,
                      gap: spacing.xs,
                      backgroundColor: ds.enabled ? colors.surfaceSecondary : colors.surface,
                    }}
                  >
                    <Pressable
                      onPress={() => updateDay(commitment.id, day, { enabled: !ds.enabled })}
                      style={styles.rowBetween}
                    >
                      <Text style={{ color: colors.text, fontWeight: '600' }}>{DAY_SHORT_LABELS[day]}</Text>
                      <Text style={{ color: ds.enabled ? colors.primary : colors.textMuted }}>
                        {ds.enabled ? 'Applied' : 'Not applied'}
                      </Text>
                    </Pressable>
                    {ds.enabled ? (
                      <View style={{ gap: spacing.xs }}>
                        <View style={styles.timeRow}>
                          <Text style={[styles.timeLabel, { color: colors.textSecondary }]}>Start</Text>
                          <TextInput
                            value={ds.startTime}
                            onChangeText={(startTime) => updateDay(commitment.id, day, { startTime })}
                            placeholder="09:00"
                            placeholderTextColor={colors.textMuted}
                            style={[inputStyle, styles.timeInput]}
                            autoCapitalize="none"
                          />
                          <Text style={[styles.timeLabel, { color: colors.textSecondary }]}>End</Text>
                          <TextInput
                            value={ds.endTime}
                            onChangeText={(endTime) => updateDay(commitment.id, day, { endTime })}
                            placeholder="17:00"
                            placeholderTextColor={colors.textMuted}
                            style={[inputStyle, styles.timeInput]}
                            autoCapitalize="none"
                          />
                        </View>
                        <Pressable
                          onPress={() => updateDay(commitment.id, day, { isOvernight: !ds.isOvernight })}
                          style={styles.rowBetween}
                        >
                          <Text style={{ color: colors.textSecondary, fontSize: typography.fontSize.xs }}>
                            Overnight (ends next day)
                          </Text>
                          <Text style={{ color: ds.isOvernight ? colors.primary : colors.textMuted, fontWeight: '600' }}>
                            {ds.isOvernight ? 'Yes' : 'No'}
                          </Text>
                        </Pressable>
                      </View>
                    ) : null}
                  </View>
                );
              })}
            </View>
          ) : (
            <View style={{ gap: spacing.sm }}>
              <Text style={{ color: colors.textSecondary, fontSize: typography.fontSize.sm }}>
                Approximate weekly hours and known days/times (if any).
              </Text>
              <TextInput
                value={commitment.variableWeeklyHours}
                onChangeText={(variableWeeklyHours) => update(commitment.id, { variableWeeklyHours })}
                placeholder="Approx weekly hours (e.g. 20)"
                placeholderTextColor={colors.textMuted}
                keyboardType="numeric"
                style={inputStyle}
              />
              <View style={styles.chipRow}>
                {DAYS_OF_WEEK.map((day) => {
                  const selected = commitment.variableKnownDays.includes(day);
                  return (
                    <Pressable
                      key={day}
                      onPress={() => {
                        const variableKnownDays = selected
                          ? commitment.variableKnownDays.filter((d) => d !== day)
                          : [...commitment.variableKnownDays, day];
                        update(commitment.id, { variableKnownDays });
                      }}
                      style={[
                        styles.dayChip,
                        {
                          backgroundColor: selected ? colors.primary : colors.surfaceSecondary,
                          borderColor: selected ? colors.primary : colors.border,
                          borderRadius: radius.full,
                        },
                      ]}
                    >
                      <Text style={{ color: selected ? colors.textOnPrimary : colors.text, fontSize: typography.fontSize.xs }}>
                        {DAY_SHORT_LABELS[day]}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <TextInput
                value={commitment.variableKnownTimesNote}
                onChangeText={(variableKnownTimesNote) => update(commitment.id, { variableKnownTimesNote })}
                placeholder="Known days/times note (optional)"
                placeholderTextColor={colors.textMuted}
                style={inputStyle}
              />
            </View>
          )}
        </View>
      ))}

      <Pressable
        onPress={() => onChange([...value, emptyCommitment('work')])}
        style={[
          styles.addButton,
          { borderColor: colors.primary, borderRadius: radius.md, padding: spacing.md },
        ]}
      >
        <Text style={{ color: colors.primary, fontWeight: '700', textAlign: 'center' }}>+ Add commitment</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderWidth: 1 },
  dayChip: { paddingHorizontal: 10, paddingVertical: 6, borderWidth: 1 },
  addButton: { borderWidth: 1 },
  timeRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  timeLabel: { width: 34, fontSize: 12 },
  timeInput: { flex: 1, minWidth: 72 },
});
