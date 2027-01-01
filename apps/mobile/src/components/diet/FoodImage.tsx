import { useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';

import { DashboardColors } from '@/theme/colors';
import { Radius } from '@/theme/radius';
import { Typography } from '@/theme/typography';

const FOOD_IMAGE_SOURCES: Record<string, number> = {
  'canonical-food:21a8f8cca34d8aadcfe30e22': require('@/assets/images/foods/green-beans-raw.jpg'),
  'canonical-food:25177813833b88240360c8ca': require('@/assets/images/foods/whole-wheat-bread.jpg'),
  'canonical-food:91e2710cb394893d972b7449': require('@/assets/images/foods/ground-beef-raw.jpg'),
  'canonical-food:d4929fa1e86a3bec75835d8b': require('@/assets/images/foods/green-beans-canned.png'),
};

type FoodImageProps = {
  foodId: string;
  name: string;
  size: number;
};

function getInitials(name: string): string {
  const words = name
    .replace(/[^a-zA-Z0-9\s-]/g, ' ')
    .split(/[\s-]+/)
    .filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

export function FoodImage({ foodId, name, size }: FoodImageProps) {
  const [failedFoodId, setFailedFoodId] = useState<string | null>(null);
  const source = FOOD_IMAGE_SOURCES[foodId];
  const failed = failedFoodId === foodId;

  const frameStyle = {
    width: size,
    height: size,
    borderRadius: Math.max(Radius.md, Math.round(size * 0.24)),
  };

  if (!source || failed) {
    return (
      <View
        testID={`food-image-fallback-${foodId}`}
        accessibilityLabel={`Image unavailable for ${name}`}
        style={[styles.fallback, frameStyle]}
      >
        <Text style={styles.initials}>{getInitials(name)}</Text>
      </View>
    );
  }

  return (
    <Image
      testID={`food-image-${foodId}`}
      accessibilityLabel={`${name} image`}
      source={source}
      onError={() => setFailedFoodId(foodId)}
      resizeMode="cover"
      style={[styles.image, frameStyle]}
    />
  );
}

const styles = StyleSheet.create({
  image: {
    backgroundColor: DashboardColors.secondaryBackground,
  },
  fallback: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: DashboardColors.secondaryBackground,
    borderWidth: 1,
    borderColor: DashboardColors.divider,
  },
  initials: {
    color: DashboardColors.textSecondary,
    fontFamily: Typography.fontFamily.bold,
    fontWeight: Typography.fontWeight.bold,
    fontSize: Typography.fontSize.md,
    letterSpacing: 0.5,
  },
});
