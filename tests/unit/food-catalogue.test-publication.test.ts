import { describe, expect, it } from 'vitest';

import { DEFAULT_SOURCE_LICENCE_POLICIES } from '@/services/food-catalogue/food-catalogue.constants';
import { evaluateFoodPublication } from '@/services/food-catalogue/food-catalogue.publication';
import {
  PUBLISHED_FOOD_CATALOGUE_APPROVAL_STATUS,
  PUBLISHED_FOOD_CATALOGUE_ENTRIES,
  PUBLISHED_FOOD_CATALOGUE_SIGNOFF,
  PUBLISHED_SOURCE_LICENCE_POLICIES,
} from '@/services/food-catalogue/food-catalogue.published.generated';
import {
  buildFoodCatalogueSearchIndex,
  searchFoodCatalogue,
} from '@/services/food-catalogue/food-catalogue.search';
import { calculateFoodLogNutrients } from '@/services/food-logging/food-logging.calculation';

const EXPECTED_FOODS = [
  'canonical-food:21a8f8cca34d8aadcfe30e22',
  'canonical-food:25177813833b88240360c8ca',
  'canonical-food:91e2710cb394893d972b7449',
  'canonical-food:d4929fa1e86a3bec75835d8b',
];

const EXPECTED_SCOPE_ITEMS = [
  'accepted-match-group:exact-0001',
  'accepted-match-group:exact-0002',
  'accepted-match-group:exact-0003',
  'accepted-match-group:exact-0015',
];

const USDA_ATTRIBUTION =
  'U.S. Department of Agriculture, Agricultural Research Service. FoodData Central, 2019. fdc.nal.usda.gov.';

describe('expanded USDA test-catalogue publication integrity', () => {
  it('publishes 7,867 signed foods including the original four and 7,863 standalone foods', () => {
    expect(PUBLISHED_FOOD_CATALOGUE_APPROVAL_STATUS).toBe(
      'approved_internal_test_only',
    );
    expect(PUBLISHED_FOOD_CATALOGUE_SIGNOFF.approvalStatus).toBe(
      'approved_internal_test_only',
    );
    expect(PUBLISHED_FOOD_CATALOGUE_SIGNOFF.approvedBy).toBe('Dev-H');
    expect(PUBLISHED_FOOD_CATALOGUE_SIGNOFF.approvalRole).toBe(
      'Elixer Product Owner',
    );
    expect(PUBLISHED_FOOD_CATALOGUE_SIGNOFF.approvalScope).toBe(
      'Internal development and physical-device testing only.',
    );
    expect(PUBLISHED_FOOD_CATALOGUE_SIGNOFF.productionApproval).toBe(
      'not_granted',
    );
    expect(PUBLISHED_FOOD_CATALOGUE_SIGNOFF.clinicalValidation).toBe(
      'not_granted',
    );
    expect(PUBLISHED_FOOD_CATALOGUE_SIGNOFF.notProductionReady).toBe(true);
    expect(PUBLISHED_FOOD_CATALOGUE_SIGNOFF.notClinicallyValidated).toBe(true);
    expect(PUBLISHED_FOOD_CATALOGUE_SIGNOFF.approvedAt).toMatch(
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/,
    );
    expect(PUBLISHED_FOOD_CATALOGUE_SIGNOFF.approvedAt).not.toBe(
      '2026-12-28T12:00:00+00:00',
    );
    expect(PUBLISHED_FOOD_CATALOGUE_SIGNOFF.approvalScope).toBe(
      'Internal development and physical-device testing only.',
    );
    expect(PUBLISHED_FOOD_CATALOGUE_SIGNOFF.productionApproval).toBe(
      'not_granted',
    );
    expect(PUBLISHED_FOOD_CATALOGUE_SIGNOFF.clinicalValidation).toBe(
      'not_granted',
    );
    expect(
      PUBLISHED_FOOD_CATALOGUE_SIGNOFF.requestedReviewItems.map(
        (item) => item.reviewItemId,
      ),
    ).toEqual(EXPECTED_SCOPE_ITEMS);
    expect(
      PUBLISHED_FOOD_CATALOGUE_SIGNOFF.requestedStandaloneFoods,
    ).toHaveLength(7863);
    expect(
      new Set(
        PUBLISHED_FOOD_CATALOGUE_SIGNOFF.requestedStandaloneFoods.map(
          (item) => item.canonicalFoodId,
        ),
      ).size,
    ).toBe(7863);
    expect(PUBLISHED_FOOD_CATALOGUE_ENTRIES).toHaveLength(7871);
    expect(
      PUBLISHED_FOOD_CATALOGUE_ENTRIES.every((entry) => entry.published),
    ).toBe(true);

    const index = buildFoodCatalogueSearchIndex(
      PUBLISHED_FOOD_CATALOGUE_ENTRIES,
      { policies: PUBLISHED_SOURCE_LICENCE_POLICIES },
    );
    expect(index.items).toHaveLength(7867);
    const foodIds = new Set(index.items.map((item) => item.food.id));
    for (const foodId of EXPECTED_FOODS) {
      expect(foodIds.has(foodId)).toBe(true);
    }
    expect(
      index.items.reduce((count, item) => count + item.sources.length, 0),
    ).toBe(7871);
    expect(
      index.items.reduce(
        (count, item) =>
          count +
          item.sources.reduce(
            (sourceCount, source) =>
              sourceCount + source.standardPortions.length,
            0,
          ),
        0,
      ),
    ).toBe(14069);
    const sourceCounts = index.items.reduce<Record<string, number>>(
      (counts, item) => {
        for (const source of item.sources) {
          const sourceId = source.sourceRecord.sourceId;
          counts[sourceId] = (counts[sourceId] ?? 0) + 1;
        }
        return counts;
      },
      {},
    );
    expect(sourceCounts).toEqual({
      usda_fdc_foundation: 228,
      usda_fdc_sr_legacy: 7643,
    });
  });

  it('searches all four foods by their canonical display names', () => {
    const index = buildFoodCatalogueSearchIndex(
      PUBLISHED_FOOD_CATALOGUE_ENTRIES,
      { policies: PUBLISHED_SOURCE_LICENCE_POLICIES },
    );
    const canonicalNames = [
      'Beans, snap, green, raw',
      'Beans, snap, green, canned, regular pack, drained solids',
      'Beef, ground, 80% lean meat / 20% fat, raw',
      'Bread, whole-wheat, commercially prepared',
    ];
    for (const name of canonicalNames) {
      const page = searchFoodCatalogue(index, { query: name });
      expect(page.items[0]?.food.displayName).toBe(name);
      expect(page.items[0]?.sources).toHaveLength(2);
    }
  });

  it('selects source-specific profiles, grams and standard portions for all four foods', () => {
    const index = buildFoodCatalogueSearchIndex(
      PUBLISHED_FOOD_CATALOGUE_ENTRIES,
      { policies: PUBLISHED_SOURCE_LICENCE_POLICIES },
    );
    const calculate = (
      foodId: string,
      sourceId: 'usda_fdc_foundation' | 'usda_fdc_sr_legacy',
      amount:
        | { kind: 'grams'; grams: number }
        | { kind: 'portion'; portionId: string },
    ) => {
      const source = index.byId
        .get(foodId)
        ?.sources.find((candidate) => candidate.sourceRecord.sourceId === sourceId);
      expect(source).toBeDefined();
      return {
        source,
        result: calculateFoodLogNutrients(
          source!.profile,
          amount,
          source!.standardPortions,
        ),
      };
    };
    const rawBeansId = 'canonical-food:21a8f8cca34d8aadcfe30e22';
    const breadId = 'canonical-food:25177813833b88240360c8ca';
    const beefId = 'canonical-food:91e2710cb394893d972b7449';
    const cannedBeansId = 'canonical-food:d4929fa1e86a3bec75835d8b';

    const rawFoundation = calculate(rawBeansId, 'usda_fdc_foundation', {
      kind: 'grams',
      grams: 100,
    });
    expect(rawFoundation.result.nutrients).toMatchObject({
      energy_kcal: 33.568,
      protein: 1.969,
      carbohydrate: 7.412,
      fat: 0.275,
      fibre: 3.011,
    });

    const rawLegacySource = index.byId
      .get(rawBeansId)
      ?.sources.find(
        (source) => source.sourceRecord.sourceId === 'usda_fdc_sr_legacy',
      );
    const rawLegacyPortionId = rawLegacySource?.standardPortions.find(
      (portion) => portion.label === 'beans (4" long)',
    )?.id;
    expect(rawLegacyPortionId).toBeDefined();
    const rawLegacy = calculate(rawBeansId, 'usda_fdc_sr_legacy', {
      kind: 'portion',
      portionId: rawLegacyPortionId!,
    });
    expect(rawLegacy.result.amount).toMatchObject({
      kind: 'portion',
      label: 'beans (4" long)',
      measurement: { amount: 55, unit: 'g' },
    });
    expect(rawLegacy.result.nutrients).toMatchObject({
      energy_kcal: 17.05,
      protein: 1.007,
      fibre: 1.485,
    });

    const breadFoundationSource = index.byId.get(breadId)?.sources.find(
      (source) => source.sourceRecord.sourceId === 'usda_fdc_foundation',
    );
    const breadServingId = breadFoundationSource?.standardPortions.find(
      (portion) => portion.label === 'Serving',
    )?.id;
    const breadFoundation = calculate(breadId, 'usda_fdc_foundation', {
      kind: 'portion',
      portionId: breadServingId!,
    });
    expect(breadFoundation.result.nutrients).toMatchObject({
      energy_kcal: 81.534,
      protein: 3.948,
      carbohydrate: 13.835,
      fat: 1.14,
      fibre: 1.926,
    });

    const beefFoundation = calculate(beefId, 'usda_fdc_foundation', {
      kind: 'grams',
      grams: 100,
    });
    expect(beefFoundation.result.nutrients).toMatchObject({
      energy_kcal: 247.813,
      protein: 17.531,
      carbohydrate: 0,
      fat: 19.44,
      fibre: null,
      sugar: null,
    });

    const beefLegacySource = index.byId.get(beefId)?.sources.find(
      (source) => source.sourceRecord.sourceId === 'usda_fdc_sr_legacy',
    );
    const beefOunceId = beefLegacySource?.standardPortions.find(
      (portion) => portion.label === 'oz',
    )?.id;
    const beefLegacy = calculate(beefId, 'usda_fdc_sr_legacy', {
      kind: 'portion',
      portionId: beefOunceId!,
    });
    expect(beefLegacy.result.nutrients).toMatchObject({
      energy_kcal: 287.02,
      protein: 19.402,
      carbohydrate: 0,
      fat: 22.6,
      fibre: 0,
      sugar: 0,
    });

    const cannedFoundationSource = index.byId.get(cannedBeansId)?.sources.find(
      (source) => source.sourceRecord.sourceId === 'usda_fdc_foundation',
    );
    const cannedDrainedId = cannedFoundationSource?.standardPortions.find(
      (portion) => portion.label === 'drained',
    )?.id;
    const cannedFoundation = calculate(cannedBeansId, 'usda_fdc_foundation', {
      kind: 'portion',
      portionId: cannedDrainedId!,
    });
    expect(cannedFoundation.result.nutrients).toMatchObject({
      energy_kcal: 25.8,
      protein: 1.342,
      carbohydrate: 5.302,
      fat: 0.503,
      fibre: null,
    });

    const cannedLegacySource = index.byId.get(cannedBeansId)?.sources.find(
      (source) => source.sourceRecord.sourceId === 'usda_fdc_sr_legacy',
    );
    const cannedCupId = cannedLegacySource?.standardPortions.find(
      (portion) => portion.label === 'cup',
    )?.id;
    const cannedLegacy = calculate(cannedBeansId, 'usda_fdc_sr_legacy', {
      kind: 'portion',
      portionId: cannedCupId!,
    });
    expect(cannedLegacy.result.nutrients).toMatchObject({
      energy_kcal: 28.35,
      protein: 1.418,
      carbohydrate: 5.657,
      fat: 0.554,
      fibre: 2.565,
    });
  });

  it('keeps default USDA policies pending and signed policies explicit', () => {
    const defaultIndex = buildFoodCatalogueSearchIndex(
      PUBLISHED_FOOD_CATALOGUE_ENTRIES,
    );
    expect(defaultIndex.items).toHaveLength(0);
    const usdaPolicies = DEFAULT_SOURCE_LICENCE_POLICIES.filter((policy) =>
      policy.sourceId.startsWith('usda_fdc_'),
    );
    expect(usdaPolicies.map((policy) => policy.acceptanceStatus)).toEqual([
      'pending_product_signoff',
      'pending_product_signoff',
    ]);
    expect(PUBLISHED_SOURCE_LICENCE_POLICIES).toHaveLength(2);
    for (const policy of PUBLISHED_SOURCE_LICENCE_POLICIES) {
      expect(policy.licenceId).toBe('CC0-1.0');
      expect(policy.acceptanceStatus).toBe('accepted');
      expect(policy.attributionText).toBe(USDA_ATTRIBUTION);
      expect(policy.attributionText).toContain('FoodData Central');
      expect(policy.attributionText).not.toContain('USGS');
    }
  });

  it('keeps the runtime publication evaluator enforced for every entry', () => {
    for (const entry of PUBLISHED_FOOD_CATALOGUE_ENTRIES) {
      const defaultResult = evaluateFoodPublication(entry);
      expect(defaultResult.ok).toBe(false);
      if (!defaultResult.ok) {
        expect(defaultResult.errors).toContain('SOURCE_NOT_APPROVED');
      }
      expect(
        evaluateFoodPublication(entry, PUBLISHED_SOURCE_LICENCE_POLICIES).ok,
      ).toBe(true);
    }
  });

  it('preserves source-specific missing versus zero values', () => {
    const index = buildFoodCatalogueSearchIndex(
      PUBLISHED_FOOD_CATALOGUE_ENTRIES,
      { policies: PUBLISHED_SOURCE_LICENCE_POLICIES },
    );
    const beef = index.byId.get('canonical-food:91e2710cb394893d972b7449');
    expect(beef?.sources).toHaveLength(2);
    const foundation = beef?.sources.find(
      (source) => source.sourceRecord.sourceId === 'usda_fdc_foundation',
    );
    const legacy = beef?.sources.find(
      (source) => source.sourceRecord.sourceId === 'usda_fdc_sr_legacy',
    );
    expect(foundation?.profile.values.fibre).toBeNull();
    expect(foundation?.profile.values.sugar).toBeNull();
    expect(legacy?.profile.values.fibre).toBe(0);
    expect(legacy?.profile.values.sugar).toBe(0);
  });
});
