/// <reference types="jest" />

import { getFoodPresentation } from '@/components/diet/food-presentation';
import { PUBLISHED_FOOD_CATALOGUE_ENTRIES } from '@/services/food-catalogue/food-catalogue.published.generated';
import type { CanonicalFood } from '@/services/food-catalogue/food-catalogue.types';

describe('food presentation', () => {
  it('uses friendly names and preparation descriptions for approved foods', () => {
    const foodById = new Map(
      PUBLISHED_FOOD_CATALOGUE_ENTRIES.map((entry) => [
        entry.food.id,
        entry.food,
      ]),
    );
    expect(
      getFoodPresentation(
        foodById.get('canonical-food:21a8f8cca34d8aadcfe30e22')!,
      ),
    ).toEqual({ title: 'Green beans', subtitle: 'Raw' });
    expect(
      getFoodPresentation(
        foodById.get('canonical-food:d4929fa1e86a3bec75835d8b')!,
      ),
    ).toEqual({ title: 'Canned green beans', subtitle: 'Drained' });
    expect(
      getFoodPresentation(
        foodById.get('canonical-food:91e2710cb394893d972b7449')!,
      ),
    ).toEqual({ title: 'Ground beef', subtitle: 'Raw · 80% lean' });
    expect(
      getFoodPresentation(
        foodById.get('canonical-food:25177813833b88240360c8ca')!,
      ),
    ).toEqual({ title: 'Whole-wheat bread', subtitle: 'Commercially prepared' });
  });

  it('falls back to the canonical name and humanized preparation state', () => {
    const food = {
      id: 'food-custom',
      displayName: 'Rice, cooked',
      preparationState: 'cooked',
    } as Pick<CanonicalFood, 'id' | 'displayName' | 'preparationState'> as CanonicalFood;
    expect(getFoodPresentation(food)).toEqual({
      title: 'Rice, cooked',
      subtitle: 'Cooked',
    });
  });
});
