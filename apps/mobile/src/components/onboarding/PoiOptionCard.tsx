import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { PoiCatalogueItem } from '@/services/poi/poi.types';
import { useTheme } from '@/theme/ThemeProvider';

type PoiOptionCardProps = {
  poi: PoiCatalogueItem;
  selected: boolean;
  onToggle: (poiId: string) => void;
};

export function PoiOptionCard({ poi, selected, onToggle }: PoiOptionCardProps) {
  const { colors, spacing, radius, typography } = useTheme();

  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={poi.name}
      onPress={() => onToggle(poi.id)}
      style={[
        styles.card,
        {
          backgroundColor: selected ? colors.surfaceSecondary : colors.surface,
          borderColor: selected ? colors.primary : colors.border,
          borderRadius: radius.lg,
          padding: spacing.lg,
        },
      ]}
    >
      <View style={styles.row}>
        <View
          style={[
            styles.indicator,
            {
              borderColor: selected ? colors.primary : colors.textMuted,
              backgroundColor: selected ? colors.primary : colors.surface,
              borderRadius: radius.xs,
            },
          ]}
        >
          {selected ? (
            <Text
              style={[
                styles.indicatorMark,
                { color: colors.textOnPrimary, fontSize: typography.fontSize.xs },
              ]}
            >
              ✓
            </Text>
          ) : null}
        </View>

        <View style={styles.content}>
          <Text
            style={[
              styles.name,
              {
                color: colors.text,
                fontSize: typography.fontSize.md,
                lineHeight: typography.lineHeight.md,
              },
            ]}
          >
            {poi.name}
          </Text>
          <Text
            style={[
              styles.description,
              {
                color: colors.textSecondary,
                fontSize: typography.fontSize.sm,
                lineHeight: typography.lineHeight.sm,
                marginTop: spacing.xs,
              },
            ]}
          >
            {poi.description}
          </Text>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  indicator: {
    width: 22,
    height: 22,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  indicatorMark: {
    fontWeight: '700',
  },
  content: {
    flex: 1,
    marginLeft: 12,
  },
  name: {
    fontWeight: '600',
  },
  description: {},
});
