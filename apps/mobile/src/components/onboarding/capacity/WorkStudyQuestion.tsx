import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { DurationWheelPicker, TimeWheelPicker } from '@/components/ui/WheelPicker';
import { useTheme } from '@/theme/ThemeProvider';
import type { DayOfWeek, WorkStudyCommitment } from '@/services/capacity/capacity.types';
import { DAYS_OF_WEEK } from '@/services/capacity/capacity.types';
import { minutesToHoursLabel, parseNonNegativeNumber } from '@/services/capacity/capacity.time';
import {
  formatClockTime,
  variableCommitmentWeeklyMinutes,
} from '@/services/capacity/capacity.scheduleEditing';
import { DAY_SHORT_LABELS, emptyCommitment } from './constants';

type Props = {
  value: WorkStudyCommitment[];
  onChange: (next: WorkStudyCommitment[]) => void;
};

function formatFixedDaySummary(
  startTime: string,
  endTime: string,
  isOvernight: boolean,
): string {
  const start = formatClockTime(startTime);
  const end = formatClockTime(endTime);
  if (!start || !end) return 'Set start and end times';
  return `${start} – ${end}${isOvernight ? ' (next day)' : ''}`;
}

export function WorkStudyQuestion({ value, onChange }: Props) {
  const { colors, spacing, radius, typography } = useTheme();
  const [editingKey, setEditingKey] = useState<string | null>(null);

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

  const toggleEditing = (key: string) => {
    setEditingKey((current) => (current === key ? null : key));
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

      {value.map((commitment, index) => {
        const perOccurrenceValue = commitment.variableMinutesPerOccurrence;
        const usesPerOccurrence = perOccurrenceValue !== undefined;
        const perOccurrenceMinutes = usesPerOccurrence
          ? parseNonNegativeNumber(perOccurrenceValue)
          : null;
        const selectedDayCount = new Set(commitment.variableKnownDays).size;
        const weeklyMinutes = variableCommitmentWeeklyMinutes(commitment);
        const weeklySummary = usesPerOccurrence
          ? perOccurrenceMinutes === null
            ? 'Choose time per occurrence and days'
            : selectedDayCount === 0
              ? `${minutesToHoursLabel(perOccurrenceMinutes)} per occurrence · select days`
              : `${minutesToHoursLabel(perOccurrenceMinutes)} × ${selectedDayCount} ${selectedDayCount === 1 ? 'day' : 'days'} = ${minutesToHoursLabel(weeklyMinutes ?? 0)} per week`
          : weeklyMinutes === null
            ? 'No saved weekly hours'
            : `${minutesToHoursLabel(weeklyMinutes)} per week (saved)`;

        return (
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
                    onPress={() =>
                      update(commitment.id, {
                        mode,
                        ...(mode === 'variable' &&
                        commitment.variableMinutesPerOccurrence === undefined
                          ? { variableMinutesPerOccurrence: '' }
                          : {}),
                      })
                    }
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
                  Choose the days this applies to, then set start and end times for each day.
                </Text>
                {DAYS_OF_WEEK.map((day) => {
                  const ds = commitment.daySchedules.find((d) => d.day === day);
                  if (!ds) return null;
                  const dayEditingKey = `${commitment.id}:${day}`;
                  const isEditingDay = editingKey === dayEditingKey;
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
                          <View style={styles.summaryRow}>
                            <Text style={{ color: colors.textSecondary, fontSize: typography.fontSize.sm, flex: 1 }}>
                              {formatFixedDaySummary(ds.startTime, ds.endTime, ds.isOvernight)}
                            </Text>
                            <Pressable
                              onPress={() => toggleEditing(dayEditingKey)}
                              accessibilityRole="button"
                              style={[
                                styles.smallButton,
                                { borderColor: colors.primary, borderRadius: radius.md },
                              ]}
                            >
                              <Text style={{ color: colors.primary, fontSize: typography.fontSize.xs, fontWeight: '600' }}>
                                {isEditingDay ? 'Done' : 'Edit times'}
                              </Text>
                            </Pressable>
                          </View>

                          {isEditingDay ? (
                            <View style={{ gap: spacing.sm }}>
                              <Text style={{ color: colors.text, fontWeight: '600', fontSize: typography.fontSize.sm }}>
                                Start
                              </Text>
                              <TimeWheelPicker
                                value={ds.startTime}
                                onChange={(startTime) => updateDay(commitment.id, day, { startTime })}
                              />
                              <Text style={{ color: colors.text, fontWeight: '600', fontSize: typography.fontSize.sm }}>
                                End
                              </Text>
                              <TimeWheelPicker
                                value={ds.endTime}
                                onChange={(endTime) => updateDay(commitment.id, day, { endTime })}
                              />
                            </View>
                          ) : null}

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
                {!usesPerOccurrence && weeklyMinutes !== null ? (
                  <Text style={{ color: colors.textSecondary, fontSize: typography.fontSize.xs }}>
                    Saved with weekly hours. Choose time per occurrence and days to update it.
                  </Text>
                ) : null}

                <View style={{ gap: spacing.xs }}>
                  <Text style={{ color: colors.text, fontWeight: '600', fontSize: typography.fontSize.sm }}>
                    Time per occurrence
                  </Text>
                  <DurationWheelPicker
                    value={perOccurrenceValue ?? ''}
                    onChange={(nextMinutes) => {
                      const parsed = parseNonNegativeNumber(nextMinutes);
                      if (parsed === null) return;
                      update(commitment.id, { variableMinutesPerOccurrence: String(parsed) });
                    }}
                  />
                  {perOccurrenceValue !== undefined && perOccurrenceValue.trim() === '' ? (
                    <Text style={{ color: colors.textMuted, fontSize: typography.fontSize.xs }}>
                      Choose how long each occurrence usually takes.
                    </Text>
                  ) : null}
                </View>

                <View style={{ gap: spacing.xs }}>
                  <Text style={{ color: colors.text, fontWeight: '600', fontSize: typography.fontSize.sm }}>
                    Days it usually applies to
                  </Text>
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
                </View>

                <Text style={{ color: colors.text, fontSize: typography.fontSize.sm, fontWeight: '600' }}>
                  Weekly total: {weeklySummary}
                </Text>

                <TextInput
                  value={commitment.variableKnownTimesNote}
                  onChangeText={(variableKnownTimesNote) => update(commitment.id, { variableKnownTimesNote })}
                  placeholder="Known times note (optional)"
                  placeholderTextColor={colors.textMuted}
                  style={inputStyle}
                />
              </View>
            )}
          </View>
        );
      })}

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
  summaryRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  smallButton: { borderWidth: 1, paddingHorizontal: 10, paddingVertical: 6 },
});
