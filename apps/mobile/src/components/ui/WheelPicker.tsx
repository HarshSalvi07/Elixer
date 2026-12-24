import { useEffect, useRef, type ComponentRef } from 'react';
import {
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';
import { clamp, parseNonNegativeNumber } from '@/services/capacity/capacity.time';
import {
  durationPartsToMinutes,
  minutesToDurationParts,
  pickerPartsToSleepTime,
  sleepTimeToPickerParts,
} from '@/services/capacity/capacity.scheduleEditing';

const ITEM_HEIGHT = 44;
const VISIBLE_ROWS = 3;
const WHEEL_HEIGHT = ITEM_HEIGHT * VISIBLE_ROWS;

export type WheelOption<T extends string | number> = {
  label: string;
  value: T;
};

type WheelColumnProps<T extends string | number> = {
  options: WheelOption<T>[];
  selectedValue: T;
  onChange: (value: T) => void;
  disabled?: boolean;
  accessibilityLabel?: string;
};

export function WheelColumn<T extends string | number>({
  options,
  selectedValue,
  onChange,
  disabled = false,
  accessibilityLabel,
}: WheelColumnProps<T>) {
  const { colors, radius, typography } = useTheme();
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const selectedIndex = Math.max(
    0,
    options.findIndex((option) => option.value === selectedValue),
  );
  const indexRef = useRef(selectedIndex);

  useEffect(() => {
    scrollRef.current?.scrollTo({ y: selectedIndex * ITEM_HEIGHT, animated: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (indexRef.current === selectedIndex) return;
    indexRef.current = selectedIndex;
    scrollRef.current?.scrollTo({ y: selectedIndex * ITEM_HEIGHT, animated: false });
  }, [selectedIndex]);

  const commitOffset = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (disabled || options.length === 0) return;
    const next = clamp(
      Math.round(event.nativeEvent.contentOffset.y / ITEM_HEIGHT),
      0,
      options.length - 1,
    );
    if (next === indexRef.current) return;
    indexRef.current = next;
    onChange(options[next].value);
  };

  const moveBy = (delta: number) => {
    if (disabled || options.length === 0) return;
    const next = clamp(indexRef.current + delta, 0, options.length - 1);
    if (next === indexRef.current) return;
    indexRef.current = next;
    onChange(options[next].value);
  };

  return (
    <View
      style={{ height: WHEEL_HEIGHT, flex: 1, minWidth: 0 }}
      accessibilityRole="adjustable"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{
        text: options[selectedIndex]?.label ?? '',
      }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      accessibilityState={{ disabled }}
      onAccessibilityAction={(event) => {
        if (event.nativeEvent.actionName === 'increment') moveBy(1);
        if (event.nativeEvent.actionName === 'decrement') moveBy(-1);
      }}
    >
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          top: ITEM_HEIGHT,
          left: 0,
          right: 0,
          height: ITEM_HEIGHT,
          borderTopWidth: 1,
          borderBottomWidth: 1,
          borderColor: colors.primary,
          backgroundColor: colors.primary + '14',
          borderRadius: radius.sm,
        }}
      />
      <ScrollView
        ref={scrollRef}
        style={{ height: WHEEL_HEIGHT }}
        contentContainerStyle={{ paddingVertical: ITEM_HEIGHT }}
        contentOffset={{ x: 0, y: selectedIndex * ITEM_HEIGHT }}
        snapToInterval={ITEM_HEIGHT}
        decelerationRate="fast"
        showsVerticalScrollIndicator={false}
        nestedScrollEnabled
        scrollEnabled={!disabled}
        bounces={false}
        onScroll={Platform.OS === 'web' ? commitOffset : undefined}
        scrollEventThrottle={Platform.OS === 'web' ? 16 : undefined}
        onMomentumScrollEnd={commitOffset}
        onScrollEndDrag={commitOffset}
      >
        {options.map((option) => {
          const selected = option.value === selectedValue;
          return (
            <View
              key={String(option.value)}
              style={[styles.row, { height: ITEM_HEIGHT }]}
            >
              <Text
                style={{
                  color: selected ? colors.primary : colors.textSecondary,
                  fontWeight: selected ? '700' : '400',
                  fontSize: typography.fontSize.md,
                }}
              >
                {option.label}
              </Text>
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}

export function TimeWheelPicker({
  value,
  onChange,
  disabled = false,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const { colors, spacing, typography } = useTheme();
  const parts = sleepTimeToPickerParts(value);

  const hourOptions = Array.from({ length: 12 }, (_, index) => ({
    label: String(index + 1),
    value: index + 1,
  }));
  const minuteOptions = Array.from({ length: 60 }, (_, index) => ({
    label: String(index).padStart(2, '0'),
    value: index,
  }));
  const meridiemOptions = [
    { label: 'AM', value: 'AM' as const },
    { label: 'PM', value: 'PM' as const },
  ];

  return (
    <View style={{ gap: spacing.xs }}>
      <View style={styles.headerRow}>
        {['Hour', 'Minute', 'AM/PM'].map((label) => (
          <Text
            key={label}
            style={[
              styles.headerCell,
              { color: colors.textMuted, fontSize: typography.fontSize.xs },
            ]}
          >
            {label}
          </Text>
        ))}
      </View>
      <View style={styles.columnsRow}>
        <WheelColumn
          options={hourOptions}
          selectedValue={parts.hour}
          onChange={(hour) => onChange(pickerPartsToSleepTime({ ...parts, hour }))}
          disabled={disabled}
          accessibilityLabel="Hour"
        />
        <WheelColumn
          options={minuteOptions}
          selectedValue={parts.minute}
          onChange={(minute) => onChange(pickerPartsToSleepTime({ ...parts, minute }))}
          disabled={disabled}
          accessibilityLabel="Minute"
        />
        <WheelColumn
          options={meridiemOptions}
          selectedValue={parts.meridiem}
          onChange={(meridiem) => onChange(pickerPartsToSleepTime({ ...parts, meridiem }))}
          disabled={disabled}
          accessibilityLabel="AM or PM"
        />
      </View>
    </View>
  );
}

export function DurationWheelPicker({
  value,
  onChange,
  minMinutes = 0,
  maxMinutes = 24 * 60,
  disabled = false,
}: {
  value: string;
  onChange: (value: string) => void;
  minMinutes?: number;
  maxMinutes?: number;
  disabled?: boolean;
}) {
  const { colors, spacing, typography } = useTheme();
  const effectiveMaxMinutes =
    Number.isFinite(maxMinutes) && maxMinutes >= 0 ? Math.round(maxMinutes) : 24 * 60;
  const parsed = parseNonNegativeNumber(value);
  const parts = minutesToDurationParts(parsed ?? 0, effectiveMaxMinutes);
  const maxHours = Math.floor(effectiveMaxMinutes / 60);
  const minutesAtMaxHour = effectiveMaxMinutes % 60;
  const atMaxHour = parts.hours === maxHours;
  const minuteLimit = atMaxHour && minutesAtMaxHour > 0 ? minutesAtMaxHour : 59;

  const hourOptions = Array.from({ length: maxHours + 1 }, (_, index) => ({
    label: String(index),
    value: index,
  }));
  const minuteOptions = Array.from({ length: minuteLimit + 1 }, (_, index) => ({
    label: String(index).padStart(2, '0'),
    value: index,
  }));

  const setHours = (hours: number) => {
    const minutes =
      hours === maxHours
        ? minutesAtMaxHour === 0
          ? 0
          : Math.min(parts.minutes, minutesAtMaxHour)
        : parts.minutes;
    onChange(
      String(
        durationPartsToMinutes(
          { hours, minutes },
          minMinutes,
          effectiveMaxMinutes,
        ),
      ),
    );
  };

  const setMinutes = (minutes: number) => {
    onChange(
      String(
        durationPartsToMinutes(
          { hours: parts.hours, minutes },
          minMinutes,
          effectiveMaxMinutes,
        ),
      ),
    );
  };

  return (
    <View style={{ gap: spacing.xs }}>
      <View style={styles.headerRow}>
        {['Hours', 'Minutes'].map((label) => (
          <Text
            key={label}
            style={[
              styles.headerCell,
              { color: colors.textMuted, fontSize: typography.fontSize.xs },
            ]}
          >
            {label}
          </Text>
        ))}
      </View>
      <View style={styles.columnsRow}>
        <WheelColumn
          options={hourOptions}
          selectedValue={parts.hours}
          onChange={setHours}
          disabled={disabled}
          accessibilityLabel="Hours"
        />
        <WheelColumn
          options={minuteOptions}
          selectedValue={parts.minutes}
          onChange={setMinutes}
          disabled={disabled || (atMaxHour && minutesAtMaxHour === 0)}
          accessibilityLabel="Minutes"
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  columnsRow: { flexDirection: 'row', gap: 8 },
  headerRow: { flexDirection: 'row', gap: 8 },
  headerCell: { flex: 1, textAlign: 'center', fontWeight: '600' },
  row: { alignItems: 'center', justifyContent: 'center' },
});
