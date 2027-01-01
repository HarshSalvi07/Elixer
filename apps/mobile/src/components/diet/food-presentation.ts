import type { CanonicalFood } from '@/services/food-catalogue/food-catalogue.types';

type FoodPresentation = {
  title: string;
  subtitle: string;
};

const FOOD_PRESENTATION_BY_ID: Record<string, FoodPresentation> = {
  'canonical-food:21a8f8cca34d8aadcfe30e22': {
    title: 'Green beans',
    subtitle: 'Raw',
  },
  'canonical-food:d4929fa1e86a3bec75835d8b': {
    title: 'Canned green beans',
    subtitle: 'Drained',
  },
  'canonical-food:91e2710cb394893d972b7449': {
    title: 'Ground beef',
    subtitle: 'Raw · 80% lean',
  },
  'canonical-food:25177813833b88240360c8ca': {
    title: 'Whole-wheat bread',
    subtitle: 'Commercially prepared',
  },
};

function humanizeCode(value: string): string {
  const text = value.replace(/_/g, ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function getFoodPresentation(food: CanonicalFood): FoodPresentation {
  const known = FOOD_PRESENTATION_BY_ID[food.id];
  if (known) return known;
  return {
    title: food.displayName,
    subtitle: humanizeCode(food.preparationState),
  };
}
