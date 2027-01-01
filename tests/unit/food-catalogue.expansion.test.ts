import { describe, expect, it } from 'vitest';

import {
  PUBLISHED_FOOD_CATALOGUE_ENTRIES,
  PUBLISHED_FOOD_CATALOGUE_SIGNOFF,
  PUBLISHED_SOURCE_LICENCE_POLICIES,
} from '@/services/food-catalogue/food-catalogue.published.generated';
import {
  buildFoodCatalogueSearchIndex,
  searchFoodCatalogue,
} from '@/services/food-catalogue/food-catalogue.search';
import { calculateFoodLogNutrients } from '@/services/food-logging/food-logging.calculation';
import { resolveFoodLogSelection } from '@/services/food-logging/food-logging.service';

const EXPANDED_INDEX = buildFoodCatalogueSearchIndex(
  PUBLISHED_FOOD_CATALOGUE_ENTRIES,
  { policies: PUBLISHED_SOURCE_LICENCE_POLICIES },
);

describe('expanded USDA published catalogue verification', () => {
  it('publishes 7,867 safe foods with the original four approvals preserved', () => {
    const foods = new Map(
      PUBLISHED_FOOD_CATALOGUE_ENTRIES.map((entry) => [
        entry.food.id,
        entry.food,
      ]),
    );
    const sourceCounts = PUBLISHED_FOOD_CATALOGUE_ENTRIES.reduce<
      Record<string, number>
    >((counts, entry) => {
      const sourceId = entry.sourceRecord.sourceId;
      counts[sourceId] = (counts[sourceId] ?? 0) + 1;
      return counts;
    }, {});
    expect(foods.size).toBe(7867);
    expect(PUBLISHED_FOOD_CATALOGUE_ENTRIES).toHaveLength(7871);
    expect(sourceCounts).toEqual({
      usda_fdc_foundation: 228,
      usda_fdc_sr_legacy: 7643,
    });
    expect(PUBLISHED_FOOD_CATALOGUE_SIGNOFF.requestedReviewItems).toHaveLength(
      4,
    );
    expect(
      PUBLISHED_FOOD_CATALOGUE_SIGNOFF.requestedStandaloneFoods,
    ).toHaveLength(7863);
    expect(PUBLISHED_FOOD_CATALOGUE_SIGNOFF.approvedBy).toBe('Dev-H');
    expect(PUBLISHED_FOOD_CATALOGUE_SIGNOFF.approvalRole).toBe(
      'Elixer Product Owner',
    );
    expect(PUBLISHED_FOOD_CATALOGUE_SIGNOFF.productionApproval).toBe(
      'not_granted',
    );
    expect(PUBLISHED_FOOD_CATALOGUE_SIGNOFF.clinicalValidation).toBe(
      'not_granted',
    );
    expect(
      PUBLISHED_FOOD_CATALOGUE_ENTRIES.every(
        (entry) =>
          entry.food.status === 'approved' &&
          entry.profile.status === 'approved' &&
          entry.published,
      ),
    ).toBe(true);
    expect(
      PUBLISHED_SOURCE_LICENCE_POLICIES.every(
        (policy) => policy.acceptanceStatus === 'accepted',
      ),
    ).toBe(true);
  });

  it('searches and logs expanded foods with automatic selection and missing nutrients', () => {
    expect(EXPANDED_INDEX.items).toHaveLength(7867);

    const crabapples = searchFoodCatalogue(EXPANDED_INDEX, {
      query: 'Crabapples',
      limit: 10,
    });
    expect(crabapples.items).toHaveLength(1);
    const crabappleItem = crabapples.items[0];
    expect(crabappleItem.food.displayName).toBe('Crabapples, raw');
    const crabappleSelection = resolveFoodLogSelection(
      EXPANDED_INDEX,
      crabappleItem.food.id,
    );
    expect(crabappleSelection.source.sourceRecord.sourceId).toBe(
      'usda_fdc_sr_legacy',
    );
    const crabappleLog = calculateFoodLogNutrients(
      crabappleSelection.source.profile,
      { kind: 'grams', grams: 100 },
      crabappleSelection.source.standardPortions,
    );
    expect(crabappleLog.nutrients.energy_kcal).toBe(76);
    expect(crabappleLog.nutrients.fibre).toBeNull();
    expect(crabappleLog.nutrients.sugar).toBeNull();

    const rawBeef = resolveFoodLogSelection(
      EXPANDED_INDEX,
      'canonical-food:91e2710cb394893d972b7449',
    );
    expect(rawBeef.source.sourceRecord.sourceId).toBe('usda_fdc_foundation');
    expect(
      calculateFoodLogNutrients(rawBeef.source.profile, {
        kind: 'grams',
        grams: 100,
      }).nutrients.energy_kcal,
    ).toBeCloseTo(247.813, 3);

    const cookedChicken = searchFoodCatalogue(EXPANDED_INDEX, {
      query: 'Chicken, broilers or fryers, breast, meat only, cooked, roasted',
      limit: 5,
    });
    expect(
      cookedChicken.items.some(
        (item) =>
          item.food.id === 'canonical-food:c9689988dad575cafbe5d5c3' &&
          item.food.preparationState === 'cooked',
      ),
    ).toBe(true);
    expect(
      cookedChicken.items.some(
        (item) => item.food.id === 'canonical-food:91e2710cb394893d972b7449',
      ),
    ).toBe(false);
  });
});
