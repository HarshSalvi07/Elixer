import { StyleSheet, Text, TextInput, View } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';

type PoiGoalInputsProps = {
  poiName: string;
  baseline: string;
  target: string;
  onBaselineChange: (value: string) => void;
  onTargetChange: (value: string) => void;
};

export function PoiGoalInputs({
  poiName,
  baseline,
  target,
  onBaselineChange,
  onTargetChange,
}: PoiGoalInputsProps) {
  const { colors, spacing, radius, typography } = useTheme();

  const inputStyle = {
    backgroundColor: colors.surfaceSecondary,
    color: colors.text,
    borderColor: colors.border,
    borderRadius: radius.md,
    fontSize: typography.fontSize.md,
    lineHeight: typography.lineHeight.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  };

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: colors.surface,
          borderColor: colors.border,
          borderRadius: radius.lg,
          padding: spacing.lg,
          marginTop: spacing.md,
        },
      ]}
    >
      <Text
        style={[
          styles.poiName,
          {
            color: colors.text,
            fontSize: typography.fontSize.md,
            lineHeight: typography.lineHeight.md,
            marginBottom: spacing.sm,
          },
        ]}
      >
        {poiName}
      </Text>

      <Text
        style={[
          styles.label,
          {
            color: colors.text,
            fontSize: typography.fontSize.sm,
            marginBottom: spacing.xs,
          },
        ]}
      >
        Current Me
      </Text>
      <TextInput
        value={baseline}
        onChangeText={onBaselineChange}
        placeholder="Where are you now? (optional)"
        placeholderTextColor={colors.textMuted}
        multiline
        textAlignVertical="top"
        style={[styles.input, inputStyle]}
      />

      <Text
        style={[
          styles.label,
          {
            color: colors.text,
            fontSize: typography.fontSize.sm,
            marginTop: spacing.md,
            marginBottom: spacing.xs,
          },
        ]}
      >
        Ideal Me
      </Text>
      <TextInput
        value={target}
        onChangeText={onTargetChange}
        placeholder="Where do you want to be? (optional)"
        placeholderTextColor={colors.textMuted}
        multiline
        textAlignVertical="top"
        style={[styles.input, inputStyle]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderWidth: 1,
  },
  poiName: {
    fontWeight: '600',
  },
  label: {
    fontWeight: '600',
  },
  input: {
    borderWidth: 1,
    minHeight: 96,
  },
});
