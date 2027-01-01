import { describe, expect, it } from 'vitest';

import {
  DEFAULT_SOURCE_LICENCE_POLICIES,
} from '@/services/food-catalogue/food-catalogue.constants';
import {
  buildFoodCatalogueSearchIndex,
} from '@/services/food-catalogue/food-catalogue.search';
import type {
  CatalogueSearchEntry,
  CanonicalFood,
  ExternalFoodSourceId,
  ExternalMetadataOrigin,
  ExternalSourceRecord,
  FoodAlias,
  MetadataOrigin,
  NutrientValues,
  NutritionProfile,
  SourceLicencePolicy,
  StandardPortion,
} from '@/services/food-catalogue/food-catalogue.types';
import {
  FoodLoggingError,
  calculateDailyNutritionTotals,
  calculateFoodLogNutrients,
} from '@/services/food-logging/food-logging.calculation';
import { createFoodLogService } from '@/services/food-logging/food-logging.service';
import type { FoodLogErrorCode } from '@/services/food-logging/food-logging.types';

const ELIXER_ORIGIN: MetadataOrigin = {
  kind: 'elixer_authored',
  authoredVersion: '2026-12-25',
  licenceId: 'ELIXER-INTERNAL',
};

const ACCEPTED_POLICIES: readonly SourceLicencePolicy[] =
  DEFAULT_SOURCE_LICENCE_POLICIES.map((policy) =>
    policy.sourceId === 'elixer_authored'
      ? policy
      : { ...policy, acceptanceStatus: 'accepted' as const },
  );

function externalOrigin(
  sourceId: ExternalFoodSourceId,
  sourceVersion: string,
  sourceRecordId: string,
): ExternalMetadataOrigin {
  return {
    kind: 'external_source',
    sourceId,
    sourceVersion,
    sourceRecordId,
    licenceId: 'CC0-1.0',
  };
}

function foundationValues(overrides: Partial<NutrientValues> = {}): NutrientValues {
  return {
    energy_kcal: 130,
    protein: 2.7,
    carbohydrate: 28.2,
    fat: 0.3,
    fibre: null,
    sugar: 0,
    saturated_fat: null,
    sodium: null,
    ...overrides,
  };
}

function makeFood(overrides: Partial<CanonicalFood> = {}): CanonicalFood {
  return {
    id: 'food-1',
    displayName: 'Rice, cooked',
    category: 'grains_and_pasta',
    foodKind: 'cooked',
    preparationState: 'cooked',
    status: 'approved',
    ...overrides,
  };
}

function makeSourceRecord(
  overrides: Partial<ExternalSourceRecord> = {},
): ExternalSourceRecord {
  return {
    recordId: 'record-1',
    sourceId: 'usda_fdc_foundation',
    sourceVersion: '2026-10-29',
    sourceRecordId: '12345',
    originalName: 'Rice, cooked',
    licenceId: 'CC0-1.0',
    mapping: { status: 'mapped', canonicalFoodId: 'food-1' },
    ...overrides,
  };
}

function makeProfile(
  overrides: Partial<NutritionProfile> = {},
): NutritionProfile {
  return {
    id: 'profile-1',
    version: '1.0.0',
    canonicalFoodId: 'food-1',
    origin: externalOrigin('usda_fdc_foundation', '2026-10-29', '12345'),
    basis: { quantity: 100, unit: 'g' },
    values: foundationValues(),
    status: 'approved',
    ...overrides,
  };
}

function makePortion(
  overrides: Partial<StandardPortion> = {},
): StandardPortion {
  return {
    id: 'portion-1',
    foodId: 'food-1',
    label: '1 bowl',
    measurement: { amount: 180, unit: 'g' },
    origin: ELIXER_ORIGIN,
    ...overrides,
  };
}

function makeEntry(
  options: {
    food?: Partial<CanonicalFood>;
    sourceRecord?: Partial<ExternalSourceRecord>;
    profile?: Partial<NutritionProfile>;
    standardPortions?: StandardPortion[];
    aliases?: FoodAlias[];
    published?: boolean;
  } = {},
): CatalogueSearchEntry {
  const food = makeFood(options.food);
  const sourceRecord = makeSourceRecord({
    mapping: { status: 'mapped', canonicalFoodId: food.id },
    ...options.sourceRecord,
  });
  const profile = makeProfile({
    canonicalFoodId: food.id,
    origin: externalOrigin(
      sourceRecord.sourceId,
      sourceRecord.sourceVersion,
      sourceRecord.sourceRecordId,
    ),
    ...options.profile,
  });

  return {
    food,
    sourceRecord,
    profile,
    aliases: options.aliases ?? [],
    standardPortions: options.standardPortions ?? [],
    published: options.published ?? true,
  };
}

function foundationRiceEntry(): CatalogueSearchEntry {
  return makeEntry({
    standardPortions: [
      makePortion({
        id: 'portion-1',
        label: '1 bowl',
        measurement: { amount: 180, unit: 'g' },
      }),
    ],
  });
}

function srRiceEntry(): CatalogueSearchEntry {
  return makeEntry({
    sourceRecord: {
      recordId: 'record-2',
      sourceId: 'usda_fdc_sr_legacy',
      sourceVersion: '2018-04',
      sourceRecordId: '999',
      originalName: 'Rice, cooked',
      mapping: { status: 'mapped', canonicalFoodId: 'food-1' },
    },
    profile: {
      id: 'profile-2',
      origin: externalOrigin('usda_fdc_sr_legacy', '2018-04', '999'),
      values: foundationValues({
        energy_kcal: 123,
        protein: 2.5,
        carbohydrate: 27.1,
        fat: 0.2,
        fibre: 1.2,
        sugar: 0,
        saturated_fat: 0.1,
        sodium: 5,
      }),
    },
    standardPortions: [
      makePortion({
        id: 'portion-2',
        label: '1 cup',
        measurement: { amount: 158, unit: 'g' },
        origin: externalOrigin('usda_fdc_sr_legacy', '2018-04', '999'),
      }),
    ],
  });
}

function beansEntry(): CatalogueSearchEntry {
  return makeEntry({
    food: {
      id: 'food-2',
      displayName: 'Beans, green, raw',
      category: 'vegetables',
      foodKind: 'raw',
      preparationState: 'raw',
    },
    sourceRecord: {
      recordId: 'record-beans',
      sourceRecordId: '22222',
      originalName: 'Beans, green, raw',
      mapping: { status: 'mapped', canonicalFoodId: 'food-2' },
    },
    profile: {
      id: 'profile-beans',
      canonicalFoodId: 'food-2',
      origin: externalOrigin('usda_fdc_foundation', '2026-10-29', '22222'),
      values: foundationValues({
        energy_kcal: 31,
        protein: 1.82,
        carbohydrate: 6.97,
        fat: 0.22,
        fibre: 2.7,
        sugar: 3.26,
        saturated_fat: 0.05,
        sodium: 6,
      }),
    },
  });
}

function zeroFibreEntry(): CatalogueSearchEntry {
  return makeEntry({
    food: {
      id: 'food-3',
      displayName: 'Rice, white, cooked',
    },
    sourceRecord: {
      recordId: 'record-zero',
      sourceRecordId: '33333',
      originalName: 'Rice, white, cooked',
      mapping: { status: 'mapped', canonicalFoodId: 'food-3' },
    },
    profile: {
      id: 'profile-zero',
      canonicalFoodId: 'food-3',
      origin: externalOrigin('usda_fdc_foundation', '2026-10-29', '33333'),
      values: foundationValues({
        energy_kcal: 130,
        protein: 2.69,
        carbohydrate: 28.17,
        fat: 0.28,
        fibre: 0,
        sugar: 0.05,
        saturated_fat: 0.077,
        sodium: 1,
      }),
    },
  });
}

function roundingEntry(): CatalogueSearchEntry {
  return makeEntry({
    food: {
      id: 'food-4',
      displayName: 'Rounding fixture',
    },
    sourceRecord: {
      recordId: 'record-rounding',
      sourceRecordId: '44444',
      originalName: 'Rounding fixture',
      mapping: { status: 'mapped', canonicalFoodId: 'food-4' },
    },
    profile: {
      id: 'profile-rounding',
      canonicalFoodId: 'food-4',
      origin: externalOrigin('usda_fdc_foundation', '2026-10-29', '44444'),
      values: foundationValues({
        energy_kcal: 123.45,
        protein: 1.235,
        carbohydrate: 28.2,
        fat: 0.3,
        fibre: 0.015,
        sugar: 0.1235,
        saturated_fat: 0.1,
        sodium: 0.1,
      }),
    },
  });
}

function millilitreEntry(): CatalogueSearchEntry {
  return makeEntry({
    food: {
      id: 'food-5',
      displayName: 'Milk, liquid',
      category: 'dairy_and_alternatives',
      foodKind: 'raw',
      preparationState: 'raw',
    },
    sourceRecord: {
      recordId: 'record-milk',
      sourceRecordId: '55555',
      originalName: 'Milk, liquid',
      mapping: { status: 'mapped', canonicalFoodId: 'food-5' },
    },
    profile: {
      id: 'profile-milk',
      canonicalFoodId: 'food-5',
      origin: externalOrigin('usda_fdc_foundation', '2026-10-29', '55555'),
      basis: { quantity: 100, unit: 'ml' },
      values: foundationValues({
        energy_kcal: 64,
        protein: 3.3,
        carbohydrate: 4.8,
        fat: 3.6,
        fibre: 0,
        sugar: 4.8,
        saturated_fat: 2.3,
        sodium: 43,
      }),
    },
    standardPortions: [
      makePortion({
        id: 'portion-milk',
        foodId: 'food-5',
        label: '1 cup',
        measurement: { amount: 250, unit: 'ml' },
      }),
    ],
  });
}

function makeIndex(
  entries: CatalogueSearchEntry[] = [
    foundationRiceEntry(),
    srRiceEntry(),
    beansEntry(),
    zeroFibreEntry(),
  ],
): ReturnType<typeof buildFoodCatalogueSearchIndex> {
  return buildFoodCatalogueSearchIndex(entries, {
    policies: ACCEPTED_POLICIES,
  });
}

function expectFoodLogError(run: () => unknown, code: FoodLogErrorCode): void {
  let thrown: unknown;
  try {
    run();
  } catch (error) {
    thrown = error;
  }
  expect(thrown).toBeInstanceOf(FoodLoggingError);
  expect((thrown as FoodLoggingError).code).toBe(code);
}

describe('food log nutrition calculation', () => {
  it('calculates custom gram weights proportionally from the published profile', () => {
    const service = createFoodLogService(makeIndex([beansEntry()]));
    const entry = service.createLog({
      id: 'log-1',
      date: '2026-12-28',
      mealCategory: 'breakfast' as const,
      canonicalFoodId: 'food-2',
      amount: { kind: 'grams', grams: 50 },
    });

    expect(entry.revision).toBe(1);
    expect(entry.food.id).toBe('food-2');
    expect(entry.sourceRecord.recordId).toBe('record-beans');
    expect(entry.profile.id).toBe('profile-beans');
    expect(entry.amount).toEqual({ kind: 'grams', grams: 50, unit: 'g' });
    expect(entry.nutrients).toEqual({
      energy_kcal: 15.5,
      protein: 0.91,
      carbohydrate: 3.485,
      fat: 0.11,
      fibre: 1.35,
      sugar: 1.63,
      saturated_fat: 0.025,
      sodium: 3,
    });
  });

  it('prefers an approved Foundation profile when Foundation and SR Legacy are both suitable', () => {
    const service = createFoodLogService(
      makeIndex([foundationRiceEntry(), srRiceEntry()]),
    );

    const foundation = service.createLog({
      id: 'log-foundation',
      date: '2026-12-28',
      mealCategory: 'breakfast' as const,
      canonicalFoodId: 'food-1',
      amount: { kind: 'portion', portionId: 'portion-1' },
    });

    expect(foundation.sourceRecord.sourceId).toBe('usda_fdc_foundation');
    expect(foundation.sourceRecord.recordId).toBe('record-1');
    expect(foundation.profile.id).toBe('profile-1');
    expect(foundation.amount).toEqual({
      kind: 'portion',
      portionId: 'portion-1',
      label: '1 bowl',
      quantity: 1,
      measurement: { amount: 180, unit: 'g' },
    });
    expect(foundation.nutrients).toEqual({
      energy_kcal: 234,
      protein: 4.86,
      carbohydrate: 50.76,
      fat: 0.54,
      fibre: null,
      sugar: 0,
      saturated_fat: null,
      sodium: null,
    });
  });

  it('falls back to an approved SR Legacy profile and its portions when no Foundation profile is suitable', () => {
    const service = createFoodLogService(makeIndex([srRiceEntry()]));

    const srLegacy = service.createLog({
      id: 'log-sr',
      date: '2026-12-28',
      mealCategory: 'breakfast' as const,
      canonicalFoodId: 'food-1',
      amount: { kind: 'portion', portionId: 'portion-2' },
    });

    expect(srLegacy.sourceRecord.sourceId).toBe('usda_fdc_sr_legacy');
    expect(srLegacy.sourceRecord.recordId).toBe('record-2');
    expect(srLegacy.profile.id).toBe('profile-2');
    expect(srLegacy.amount).toEqual({
      kind: 'portion',
      portionId: 'portion-2',
      label: '1 cup',
      quantity: 1,
      measurement: { amount: 158, unit: 'g' },
    });
    expect(srLegacy.nutrients).toEqual({
      energy_kcal: 194.34,
      protein: 3.95,
      carbohydrate: 42.818,
      fat: 0.316,
      fibre: 1.896,
      sugar: 0,
      saturated_fat: 0.158,
      sodium: 7.9,
    });
  });

  it('defaults portion quantity to 1 and scales total grams and nutrients for whole or decimal quantities', () => {
    const entry = makeEntry({
      standardPortions: [
        makePortion({
          id: 'portion-24',
          label: '1 serving',
          measurement: { amount: 24, unit: 'g' },
        }),
      ],
    });
    const service = createFoodLogService(makeIndex([entry]));

    const single = service.createLog({
      id: 'log-single',
      date: '2026-12-28',
      canonicalFoodId: 'food-1',
      mealCategory: 'breakfast',
      amount: { kind: 'portion', portionId: 'portion-24' },
    });
    expect(single.amount).toEqual({
      kind: 'portion',
      portionId: 'portion-24',
      label: '1 serving',
      quantity: 1,
      measurement: { amount: 24, unit: 'g' },
    });
    expect(single.nutrients.energy_kcal).toBe(31.2);

    const five = service.createLog({
      id: 'log-five',
      date: '2026-12-28',
      canonicalFoodId: 'food-1',
      mealCategory: 'lunch',
      amount: { kind: 'portion', portionId: 'portion-24', quantity: 5 },
    });
    expect(five.amount).toEqual({
      kind: 'portion',
      portionId: 'portion-24',
      label: '1 serving',
      quantity: 5,
      measurement: { amount: 24, unit: 'g' },
    });
    expect(five.nutrients.energy_kcal).toBe(156);

    const decimal = service.createLog({
      id: 'log-decimal',
      date: '2026-12-28',
      canonicalFoodId: 'food-1',
      mealCategory: 'dinner',
      amount: { kind: 'portion', portionId: 'portion-24', quantity: 1.5 },
    });
    expect(decimal.nutrients.energy_kcal).toBe(46.8);
  });

  it('never substitutes a newer Foundation profile from a different preparation or food', () => {
    const rawFoundation = makeEntry({
      food: {
        id: 'food-raw',
        displayName: 'Rice, raw',
        foodKind: 'raw',
        preparationState: 'raw',
      },
      sourceRecord: {
        recordId: 'record-raw-foundation',
        sourceRecordId: '11111',
        mapping: { status: 'mapped', canonicalFoodId: 'food-raw' },
      },
      profile: {
        id: 'profile-raw-foundation',
        canonicalFoodId: 'food-raw',
        origin: externalOrigin('usda_fdc_foundation', '2026-10-29', '11111'),
      },
    });
    const cookedSrLegacy = makeEntry({
      food: {
        id: 'food-cooked',
        displayName: 'Rice, cooked',
        foodKind: 'cooked',
        preparationState: 'cooked',
      },
      sourceRecord: {
        recordId: 'record-cooked-sr',
        sourceId: 'usda_fdc_sr_legacy',
        sourceVersion: '2018-04',
        sourceRecordId: '999',
        mapping: { status: 'mapped', canonicalFoodId: 'food-cooked' },
      },
      profile: {
        id: 'profile-cooked-sr',
        canonicalFoodId: 'food-cooked',
        origin: externalOrigin('usda_fdc_sr_legacy', '2018-04', '999'),
        values: foundationValues({ energy_kcal: 123 }),
      },
    });
    const service = createFoodLogService(
      makeIndex([rawFoundation, cookedSrLegacy]),
    );

    const cooked = service.createLog({
      id: 'log-cooked',
      date: '2026-12-28',
      mealCategory: 'breakfast' as const,
      canonicalFoodId: 'food-cooked',
      amount: { kind: 'grams', grams: 100 },
    });

    expect(cooked.food.id).toBe('food-cooked');
    expect(cooked.food.preparationState).toBe('cooked');
    expect(cooked.sourceRecord.sourceId).toBe('usda_fdc_sr_legacy');
    expect(cooked.profile.id).toBe('profile-cooked-sr');
    expect(cooked.nutrients.energy_kcal).toBe(123);
  });

  it('rejects unapproved, mismatched, incomplete or missing profiles instead of selecting them', () => {
    const srEntry = makeEntry({
      sourceRecord: {
        recordId: 'record-sr',
        sourceId: 'usda_fdc_sr_legacy',
        sourceVersion: '2018-04',
        sourceRecordId: '999',
        mapping: { status: 'mapped', canonicalFoodId: 'food-1' },
      },
      profile: {
        id: 'profile-sr',
        origin: externalOrigin('usda_fdc_sr_legacy', '2018-04', '999'),
      },
    });
    const baseIndex = makeIndex([srEntry]);
    const baseItem = baseIndex.byId.get('food-1')!;
    const baseSource = baseItem.sources[0];

    const fabricated = (
      sources: (typeof baseItem.sources[number])[],
    ) => {
      const item = { ...baseItem, sources };
      return {
        items: [item],
        byId: new Map([[baseItem.food.id, item]]),
      };
    };

    const draftProfile = {
      ...baseSource,
      profile: { ...baseSource.profile, status: 'draft' as const },
    };
    const pendingPolicy = {
      ...baseSource,
      sourcePolicy: {
        ...baseSource.sourcePolicy,
        acceptanceStatus: 'pending_product_signoff' as const,
      },
    };
    const incompleteNutrients = {
      ...baseSource,
      profile: {
        ...baseSource.profile,
        values: { ...baseSource.profile.values, protein: null },
      },
    };
    const wrongFoodMapping = {
      ...baseSource,
      sourceRecord: {
        ...baseSource.sourceRecord,
        mapping: {
          status: 'mapped' as const,
          canonicalFoodId: 'food-other',
        },
      },
    };

    for (const source of [
      draftProfile,
      pendingPolicy,
      incompleteNutrients,
      wrongFoodMapping,
    ]) {
      const service = createFoodLogService(fabricated([source]));
      expectFoodLogError(
        () =>
          service.createLog({
            id: 'log-unusable',
            date: '2026-12-28',
            mealCategory: 'breakfast' as const,
            canonicalFoodId: 'food-1',
            amount: { kind: 'grams', grams: 100 },
          }),
        'NO_SUITABLE_PROFILE',
      );
    }

    const noSources = createFoodLogService(fabricated([]));
    expectFoodLogError(
      () =>
        noSources.createLog({
          id: 'log-no-sources',
          date: '2026-12-28',
          mealCategory: 'breakfast' as const,
          canonicalFoodId: 'food-1',
          amount: { kind: 'grams', grams: 100 },
        }),
      'NO_SUITABLE_PROFILE',
    );
  });

  it('rounds scaled nutrients deterministically half-up to three decimals', () => {
    const service = createFoodLogService(makeIndex([roundingEntry()]));
    const entry = service.createLog({
      id: 'log-rounding',
      date: '2026-12-28',
      mealCategory: 'breakfast' as const,
      canonicalFoodId: 'food-4',
      amount: { kind: 'grams', grams: 33 },
    });

    expect(entry.nutrients.energy_kcal).toBe(40.739);
    expect(entry.nutrients.protein).toBe(0.408);
    expect(entry.nutrients.carbohydrate).toBe(9.306);
    expect(entry.nutrients.fat).toBe(0.099);
    expect(entry.nutrients.fibre).toBe(0.005);
    expect(entry.nutrients.sugar).toBe(0.041);
  });

  it('preserves null as missing and zero as an actual value', () => {
    const service = createFoodLogService(makeIndex([foundationRiceEntry()]));
    const entry = service.createLog({
      id: 'log-missing-zero',
      date: '2026-12-28',
      mealCategory: 'breakfast' as const,
      canonicalFoodId: 'food-1',
      amount: { kind: 'grams', grams: 50 },
    });

    expect(entry.nutrients.fibre).toBeNull();
    expect(entry.nutrients.saturated_fat).toBeNull();
    expect(entry.nutrients.sodium).toBeNull();
    expect(entry.nutrients.sugar).toBe(0);

    const result = calculateFoodLogNutrients(
      makeProfile({
        values: {
          energy_kcal: 100,
          protein: 1,
          carbohydrate: 2,
          fat: 3,
        },
      }),
      { kind: 'grams', grams: 100 },
    );

    expect(result.nutrients).toEqual({
      energy_kcal: 100,
      protein: 1,
      carbohydrate: 2,
      fat: 3,
      fibre: null,
      sugar: null,
      saturated_fat: null,
      sodium: null,
    });
  });

  it('supports millilitre-basis standard portions and rejects mismatched units', () => {
    const service = createFoodLogService(makeIndex([millilitreEntry()]));

    expectFoodLogError(
      () =>
        service.createLog({
          id: 'log-ml-grams',
          date: '2026-12-28',
          mealCategory: 'breakfast' as const,
          canonicalFoodId: 'food-5',
          amount: { kind: 'grams', grams: 250 },
        }),
      'UNIT_MISMATCH',
    );

    const entry = service.createLog({
      id: 'log-ml-portion',
      date: '2026-12-28',
      mealCategory: 'breakfast' as const,
      canonicalFoodId: 'food-5',
      amount: { kind: 'portion', portionId: 'portion-milk' },
    });

    expect(entry.nutrients).toEqual({
      energy_kcal: 160,
      protein: 8.25,
      carbohydrate: 12,
      fat: 9,
      fibre: 0,
      sugar: 12,
      saturated_fat: 5.75,
      sodium: 107.5,
    });

    expectFoodLogError(
      () =>
        calculateFoodLogNutrients(
          makeProfile({ basis: { quantity: 100, unit: 'ml' } }),
          { kind: 'portion', portionId: 'portion-1' },
          [makePortion({ measurement: { amount: 180, unit: 'g' } })],
        ),
      'UNIT_MISMATCH',
    );
  });
});

describe('food log daily aggregates', () => {
  it('aggregates calories, protein, carbohydrates, fat and fibre by date', () => {
    const service = createFoodLogService(
      makeIndex([
        foundationRiceEntry(),
        beansEntry(),
        zeroFibreEntry(),
      ]),
    );

    service.createLog({
      id: 'log-rice',
      date: '2026-12-28',
      mealCategory: 'breakfast' as const,
      canonicalFoodId: 'food-1',
      amount: { kind: 'grams', grams: 50 },
    });
    service.createLog({
      id: 'log-beans',
      date: '2026-12-28',
      mealCategory: 'breakfast' as const,
      canonicalFoodId: 'food-2',
      amount: { kind: 'grams', grams: 100 },
    });
    service.createLog({
      id: 'log-zero',
      date: '2026-12-29',
      mealCategory: 'breakfast' as const,
      canonicalFoodId: 'food-3',
      amount: { kind: 'grams', grams: 100 },
    });
    service.createLog({
      id: 'log-beans-2',
      date: '2026-12-29',
      mealCategory: 'breakfast' as const,
      canonicalFoodId: 'food-2',
      amount: { kind: 'grams', grams: 100 },
    });

    expect(service.getDailySummary('2026-12-28')).toEqual({
      date: '2026-12-28',
      logCount: 2,
      logIds: ['log-beans', 'log-rice'],
      totals: {
        energy_kcal: 96,
        protein: 3.17,
        carbohydrate: 21.07,
        fat: 0.37,
        fibre: null,
      },
    });

    expect(service.getDailySummary('2026-12-29')).toEqual({
      date: '2026-12-29',
      logCount: 2,
      logIds: ['log-beans-2', 'log-zero'],
      totals: {
        energy_kcal: 161,
        protein: 4.51,
        carbohydrate: 35.14,
        fat: 0.5,
        fibre: 2.7,
      },
    });

    expect(service.getDailySummary('2026-12-30')).toEqual({
      date: '2026-12-30',
      logCount: 0,
      logIds: [],
      totals: {
        energy_kcal: 0,
        protein: 0,
        carbohydrate: 0,
        fat: 0,
        fibre: 0,
      },
    });
  });

  it('keeps daily totals null when any log is missing that nutrient and preserves numeric zero', () => {
    const zeroService = createFoodLogService(makeIndex([zeroFibreEntry()]));
    zeroService.createLog({
      id: 'log-zero',
      date: '2026-12-28',
      mealCategory: 'breakfast' as const,
      canonicalFoodId: 'food-3',
      amount: { kind: 'grams', grams: 100 },
    });

    expect(zeroService.getDailySummary('2026-12-28').totals.fibre).toBe(0);

    const mixedService = createFoodLogService(
      makeIndex([foundationRiceEntry(), beansEntry()]),
    );
    mixedService.createLog({
      id: 'log-rice',
      date: '2026-12-28',
      mealCategory: 'breakfast' as const,
      canonicalFoodId: 'food-1',
      amount: { kind: 'grams', grams: 50 },
    });
    mixedService.createLog({
      id: 'log-beans',
      date: '2026-12-28',
      mealCategory: 'breakfast' as const,
      canonicalFoodId: 'food-2',
      amount: { kind: 'grams', grams: 50 },
    });

    const summary = mixedService.getDailySummary('2026-12-28');
    expect(summary.totals.fibre).toBeNull();
    expect(summary.totals.energy_kcal).toBe(80.5);

    const direct = calculateDailyNutritionTotals('2026-12-28', []);
    expect(direct.totals.fibre).toBe(0);
  });

  it('rounds daily sums and keeps aggregation deterministic across creation order', () => {
    const first = createFoodLogService(
      makeIndex([foundationRiceEntry(), beansEntry(), zeroFibreEntry()]),
    );
    const second = createFoodLogService(
      makeIndex([foundationRiceEntry(), beansEntry(), zeroFibreEntry()]),
    );

    const inputs = [
      {
        id: 'log-b',
        date: '2026-12-28',
        mealCategory: 'breakfast' as const,
        canonicalFoodId: 'food-2',
        amount: { kind: 'grams' as const, grams: 100 },
      },
      {
        id: 'log-a',
        date: '2026-12-28',
        mealCategory: 'breakfast' as const,
        canonicalFoodId: 'food-3',
        amount: { kind: 'grams' as const, grams: 100 },
      },
    ];

    const firstA = first.createLog(inputs[0]);
    const firstB = first.createLog(inputs[1]);
    const secondB = second.createLog(inputs[1]);
    const secondA = second.createLog(inputs[0]);

    expect(firstA).toEqual(secondA);
    expect(firstB).toEqual(secondB);
    expect(first.listLogs()).toEqual(second.listLogs());
    expect(first.listLogs('2026-12-28').map((entry) => entry.id)).toEqual([
      'log-a',
      'log-b',
    ]);
    expect(first.getDailySummary('2026-12-28')).toEqual(
      second.getDailySummary('2026-12-28'),
    );
    expect(calculateDailyNutritionTotals('2026-12-28', first.listLogs())).toEqual(
      first.getDailySummary('2026-12-28'),
    );
  });
});

describe('food log snapshots and lifecycle', () => {
  it('stores frozen snapshots isolated from later catalogue profile changes', () => {
    const index = makeIndex([beansEntry()]);
    const service = createFoodLogService(index);
    const entry = service.createLog({
      id: 'log-1',
      date: '2026-12-28',
      mealCategory: 'breakfast' as const,
      canonicalFoodId: 'food-2',
      amount: { kind: 'grams', grams: 50 },
    });

    expect(Object.isFrozen(entry)).toBe(true);
    expect(Object.isFrozen(entry.nutrients)).toBe(true);
    expect(Object.isFrozen(entry.profile)).toBe(true);
    expect(Object.isFrozen(entry.profile.values)).toBe(true);
    expect(Object.isFrozen(entry.sourceRecord)).toBe(true);
    expect(() => {
      (entry.nutrients as Record<string, number | null>).protein = 999;
    }).toThrow(TypeError);

    (
      index.items[0].sources[0].profile.values as Record<string, number | null>
    ).energy_kcal = 9999;

    expect(entry.nutrients.energy_kcal).toBe(15.5);
    expect(entry.profile.values.energy_kcal).toBe(31);
  });

  it('updates amounts and dates without mutating prior snapshots', () => {
    const service = createFoodLogService(
      makeIndex([foundationRiceEntry(), beansEntry()]),
    );
    const original = service.createLog({
      id: 'log-1',
      date: '2026-12-28',
      mealCategory: 'breakfast' as const,
      canonicalFoodId: 'food-1',
      amount: { kind: 'grams', grams: 50 },
    });
    const other = service.createLog({
      id: 'log-2',
      date: '2026-12-28',
      mealCategory: 'breakfast' as const,
      canonicalFoodId: 'food-2',
      amount: { kind: 'grams', grams: 100 },
    });
    const originalSnapshot = original.nutrients;

    const updated = service.updateLog('log-1', {
      amount: { kind: 'grams', grams: 100 },
    });

    expect(updated.id).toBe('log-1');
    expect(updated.revision).toBe(2);
    expect(updated.nutrients.energy_kcal).toBe(130);
    expect(updated.nutrients.protein).toBe(2.7);
    expect(original.revision).toBe(1);
    expect(original.nutrients).toBe(originalSnapshot);
    expect(original.nutrients.energy_kcal).toBe(65);
    expect(original.nutrients.protein).toBe(1.35);
    expect(service.getLog('log-2')).toEqual(other);
    expect(service.getDailySummary('2026-12-28').totals).toEqual({
      energy_kcal: 161,
      protein: 4.52,
      carbohydrate: 35.17,
      fat: 0.52,
      fibre: null,
    });

    const moved = service.updateLog('log-1', { date: '2026-12-29' });
    expect(moved.revision).toBe(3);
    expect(moved.nutrients).toBe(updated.nutrients);
    expect(updated.revision).toBe(2);
    expect(service.getDailySummary('2026-12-28').logIds).toEqual(['log-2']);
    expect(service.getDailySummary('2026-12-28').totals.energy_kcal).toBe(31);
    expect(service.getDailySummary('2026-12-29').logIds).toEqual(['log-1']);
    expect(service.getDailySummary('2026-12-29').totals.energy_kcal).toBe(130);
  });

  it('persists meal categories through creation and category-only updates without changing totals', () => {
    const service = createFoodLogService(
      makeIndex([foundationRiceEntry(), beansEntry()]),
    );
    const rice = service.createLog({
      id: 'log-rice',
      date: '2026-12-28',
      canonicalFoodId: 'food-1',
      mealCategory: 'breakfast',
      amount: { kind: 'grams', grams: 50 },
    });
    service.createLog({
      id: 'log-beans',
      date: '2026-12-28',
      canonicalFoodId: 'food-2',
      mealCategory: 'dinner',
      amount: { kind: 'grams', grams: 100 },
    });

    expect(rice.mealCategory).toBe('breakfast');
    expect(service.getLog('log-beans')?.mealCategory).toBe('dinner');
    const beforeTotals = service.getDailySummary('2026-12-28').totals;

    const recategorized = service.updateLog('log-rice', {
      mealCategory: 'post_lunch',
    });
    expect(recategorized.mealCategory).toBe('post_lunch');
    expect(recategorized.revision).toBe(2);
    expect(recategorized.amount).toBe(rice.amount);
    expect(recategorized.nutrients).toBe(rice.nutrients);
    expect(service.getDailySummary('2026-12-28').totals).toEqual(beforeTotals);
    expect(rice.mealCategory).toBe('breakfast');

    expectFoodLogError(
      () =>
        service.updateLog('log-rice', {
          mealCategory: 'snack' as never,
        }),
      'INVALID_MEAL_CATEGORY',
    );
    expect(service.getLog('log-rice')?.mealCategory).toBe('post_lunch');
  });

  it('removes logs without affecting other snapshots or daily totals', () => {
    const service = createFoodLogService(
      makeIndex([foundationRiceEntry(), beansEntry()]),
    );
    const rice = service.createLog({
      id: 'log-1',
      date: '2026-12-28',
      mealCategory: 'breakfast' as const,
      canonicalFoodId: 'food-1',
      amount: { kind: 'grams', grams: 50 },
    });
    service.createLog({
      id: 'log-2',
      date: '2026-12-28',
      mealCategory: 'breakfast' as const,
      canonicalFoodId: 'food-2',
      amount: { kind: 'grams', grams: 100 },
    });

    const removed = service.removeLog('log-2');

    expect(removed.id).toBe('log-2');
    expect(service.getLog('log-2')).toBeNull();
    expect(service.getLog('log-1')).toBe(rice);
    expect(service.listLogs()).toEqual([rice]);
    expect(service.getDailySummary('2026-12-28')).toEqual({
      date: '2026-12-28',
      logCount: 1,
      logIds: ['log-1'],
      totals: {
        energy_kcal: 65,
        protein: 1.35,
        carbohydrate: 14.1,
        fat: 0.15,
        fibre: null,
      },
    });
    expectFoodLogError(() => service.removeLog('log-2'), 'LOG_NOT_FOUND');
  });
});

describe('food log validation and publication gating', () => {
  it('uses only the published search index and rejects unpublished or missing foods', () => {
    const published = createFoodLogService(
      buildFoodCatalogueSearchIndex([beansEntry()], {
        policies: ACCEPTED_POLICIES,
      }),
    );
    expect(
      published.createLog({
        id: 'log-published',
        date: '2026-12-28',
        mealCategory: 'breakfast' as const,
        canonicalFoodId: 'food-2',
        amount: { kind: 'grams', grams: 100 },
      }).food.id,
    ).toBe('food-2');

    const defaultPolicies = createFoodLogService(
      buildFoodCatalogueSearchIndex([beansEntry()]),
    );
    expectFoodLogError(
      () =>
        defaultPolicies.createLog({
          id: 'log-gated',
          date: '2026-12-28',
          mealCategory: 'breakfast' as const,
          canonicalFoodId: 'food-2',
          amount: { kind: 'grams', grams: 100 },
        }),
      'INVALID_FOOD_REFERENCE',
    );

    const unpublished = createFoodLogService(
      buildFoodCatalogueSearchIndex([beansEntry()], {
        policies: ACCEPTED_POLICIES,
      }),
    );
    expectFoodLogError(
      () =>
        unpublished.createLog({
          id: 'log-missing-food',
          date: '2026-12-28',
          mealCategory: 'breakfast' as const,
          canonicalFoodId: 'food-missing',
          amount: { kind: 'grams', grams: 100 },
        }),
      'INVALID_FOOD_REFERENCE',
    );

    const notPublished = createFoodLogService(
      makeIndex([makeEntry({ published: false })]),
    );
    expectFoodLogError(
      () =>
        notPublished.createLog({
          id: 'log-unpublished',
          date: '2026-12-28',
          mealCategory: 'breakfast' as const,
          canonicalFoodId: 'food-1',
          amount: { kind: 'grams', grams: 100 },
        }),
      'INVALID_FOOD_REFERENCE',
    );
  });

  it('rejects invalid identities, dates, quantities and portions', () => {
    const service = createFoodLogService(
      makeIndex([foundationRiceEntry(), srRiceEntry()]),
    );

    expectFoodLogError(
      () =>
        service.createLog({
          id: '  ',
          date: '2026-12-28',
          mealCategory: 'breakfast' as const,
          canonicalFoodId: 'food-1',
          amount: { kind: 'grams', grams: 100 },
        }),
      'INVALID_LOG_ID',
    );

    for (const date of ['2026-02-30', '2026-12-28T00:00:00Z', '12/28/2026']) {
      expectFoodLogError(
        () =>
          service.createLog({
            id: `log-date-${date}`,
            date,
            mealCategory: 'breakfast' as const,
            canonicalFoodId: 'food-1',
            amount: { kind: 'grams', grams: 100 },
          }),
        'INVALID_DATE',
      );
      expectFoodLogError(() => service.getDailySummary(date), 'INVALID_DATE');
      expectFoodLogError(() => service.listLogs(date), 'INVALID_DATE');
    }

    for (const grams of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expectFoodLogError(
        () =>
          service.createLog({
            id: `log-grams-${grams}`,
            date: '2026-12-28',
            mealCategory: 'breakfast' as const,
            canonicalFoodId: 'food-1',
            amount: { kind: 'grams', grams },
          }),
        'INVALID_AMOUNT',
      );
    }

    for (const quantity of [
      0,
      -1,
      Number.NaN,
      Number.POSITIVE_INFINITY,
    ]) {
      expectFoodLogError(
        () =>
          service.createLog({
            id: `log-quantity-${quantity}`,
            date: '2026-12-28',
            mealCategory: 'breakfast' as const,
            canonicalFoodId: 'food-1',
            amount: { kind: 'portion', portionId: 'portion-1', quantity },
          }),
        'INVALID_AMOUNT',
      );
    }

    for (const mealCategory of ['', 'snack', null, undefined]) {
      expectFoodLogError(
        () =>
          service.createLog({
            id: `log-category-${String(mealCategory)}`,
            date: '2026-12-28',
            mealCategory: mealCategory as never,
            canonicalFoodId: 'food-1',
            amount: { kind: 'grams', grams: 100 },
          }),
        'INVALID_MEAL_CATEGORY',
      );
    }

    expectFoodLogError(
      () =>
        service.createLog({
          id: 'log-portion-missing',
          date: '2026-12-28',
          mealCategory: 'breakfast' as const,
          canonicalFoodId: 'food-1',
          amount: { kind: 'portion', portionId: 'portion-missing' },
        }),
      'INVALID_PORTION',
    );

    const validInput = {
      id: 'log-valid',
      date: '2026-12-28',
      mealCategory: 'breakfast' as const,
      canonicalFoodId: 'food-1',
      amount: { kind: 'grams' as const, grams: 100 },
    };
    service.createLog(validInput);
    expectFoodLogError(
      () => service.createLog(validInput),
      'DUPLICATE_LOG_ID',
    );
  });

  it('validates updates and pure calculation inputs without corrupting stored logs', () => {
    const service = createFoodLogService(
      makeIndex([foundationRiceEntry()]),
    );
    const original = service.createLog({
      id: 'log-1',
      date: '2026-12-28',
      mealCategory: 'breakfast' as const,
      canonicalFoodId: 'food-1',
      amount: { kind: 'grams', grams: 50 },
    });

    expectFoodLogError(() => service.updateLog('log-1', {}), 'EMPTY_LOG_UPDATE');
    expectFoodLogError(
      () => service.updateLog('missing', { date: '2026-12-29' }),
      'LOG_NOT_FOUND',
    );
    expectFoodLogError(
      () => service.updateLog('log-1', { date: '2026-02-30' }),
      'INVALID_DATE',
    );
    expectFoodLogError(
      () =>
        service.updateLog('log-1', {
          amount: { kind: 'grams', grams: 0 },
        }),
      'INVALID_AMOUNT',
    );
    expect(service.getLog('log-1')).toBe(original);
    expect(service.getLog('log-1')?.revision).toBe(1);

    expectFoodLogError(
      () =>
        calculateFoodLogNutrients(
          makeProfile({
            values: foundationValues({ protein: -1 }),
          }),
          { kind: 'grams', grams: 100 },
        ),
      'INVALID_NUTRIENT_VALUE',
    );
    expectFoodLogError(
      () =>
        calculateFoodLogNutrients(
          makeProfile({
            values: foundationValues({ energy_kcal: Number.NaN }),
          }),
          { kind: 'grams', grams: 100 },
        ),
      'INVALID_NUTRIENT_VALUE',
    );
    expectFoodLogError(
      () =>
        calculateFoodLogNutrients(
          {
            ...makeProfile(),
            basis: { quantity: 50, unit: 'g' },
          } as unknown as Pick<NutritionProfile, 'basis' | 'values'>,
          { kind: 'grams', grams: 100 },
        ),
      'INVALID_CALCULATION_BASIS',
    );
    expectFoodLogError(
      () =>
        calculateFoodLogNutrients(
          {
            ...makeProfile(),
            basis: { quantity: 100, unit: 'oz' },
          } as unknown as Pick<NutritionProfile, 'basis' | 'values'>,
          { kind: 'grams', grams: 100 },
        ),
      'INVALID_CALCULATION_BASIS',
    );
  });
});

describe('custom user-created portions', () => {
  const customPortion = {
    id: 'custom-portion-1',
    label: '1 bowl',
    weightGrams: 150,
  };

  it('resolves a custom portion, scales decimal weights and quantities, and never mutates the catalogue', () => {
    const entry = makeEntry({ standardPortions: [] });
    const catalogueBefore = JSON.stringify(entry);
    const service = createFoodLogService(makeIndex([entry]));

    const logged = service.createLog({
      id: 'log-custom',
      date: '2026-12-28',
      mealCategory: 'lunch',
      canonicalFoodId: 'food-1',
      amount: {
        kind: 'portion',
        portionId: customPortion.id,
        quantity: 2,
        customPortion,
      },
    });

    expect(logged.customPortion).toEqual(customPortion);
    expect(logged.amount).toEqual({
      kind: 'portion',
      portionId: customPortion.id,
      label: '1 bowl',
      quantity: 2,
      measurement: { amount: 150, unit: 'g' },
    });
    expect(logged.nutrients.energy_kcal).toBe(390);
    expect(logged.standardPortions).toEqual([]);
    expect(Object.isFrozen(logged.customPortion)).toBe(true);
    expect(JSON.stringify(entry)).toBe(catalogueBefore);

    const decimal = service.createLog({
      id: 'log-custom-decimal',
      date: '2026-12-28',
      mealCategory: 'lunch',
      canonicalFoodId: 'food-1',
      amount: {
        kind: 'portion',
        portionId: 'custom-portion-2',
        quantity: 1.5,
        customPortion: {
          id: 'custom-portion-2',
          label: ' 1 scoop ',
          weightGrams: 37.5,
        },
      },
    });
    expect(decimal.customPortion).toEqual({
      id: 'custom-portion-2',
      label: '1 scoop',
      weightGrams: 37.5,
    });
    expect(decimal.amount).toEqual({
      kind: 'portion',
      portionId: 'custom-portion-2',
      label: '1 scoop',
      quantity: 1.5,
      measurement: { amount: 37.5, unit: 'g' },
    });
    expect(decimal.nutrients.energy_kcal).toBe(73.125);
  });

  it('preserves custom portion details across category-only edits and clears them for gram edits', () => {
    const service = createFoodLogService(
      makeIndex([makeEntry({ standardPortions: [] })]),
    );
    const created = service.createLog({
      id: 'log-custom',
      date: '2026-12-28',
      mealCategory: 'lunch',
      canonicalFoodId: 'food-1',
      amount: {
        kind: 'portion',
        portionId: customPortion.id,
        quantity: 2,
        customPortion,
      },
    });

    const recategorized = service.updateLog('log-custom', {
      mealCategory: 'post_lunch',
    });
    expect(recategorized.customPortion).toEqual(customPortion);
    expect(recategorized.amount).toEqual(created.amount);
    expect(recategorized.nutrients).toEqual(created.nutrients);

    const grams = service.updateLog('log-custom', {
      amount: { kind: 'grams', grams: 50 },
    });
    expect(grams.customPortion).toBeNull();
    expect(grams.amount).toEqual({ kind: 'grams', grams: 50, unit: 'g' });
    expect(grams.nutrients.energy_kcal).toBe(65);
  });

  it('rejects invalid custom portion inputs and accepts custom portions when standard portions exist', () => {
    const customService = createFoodLogService(
      makeIndex([makeEntry({ standardPortions: [] })]),
    );
    const buildInput = (overrides: {
      customPortion?: unknown;
      quantity?: unknown;
      portionId?: string;
    }) => ({
      id: 'log-invalid-custom',
      date: '2026-12-28',
      mealCategory: 'lunch' as const,
      canonicalFoodId: 'food-1',
      amount: {
        kind: 'portion' as const,
        portionId: overrides.portionId ?? customPortion.id,
        quantity: overrides.quantity as number | undefined,
        customPortion: overrides.customPortion as never,
      },
    });

    for (const invalid of [
      { ...customPortion, id: '   ' },
      { ...customPortion, label: '' },
      { ...customPortion, label: '   ' },
      { ...customPortion, weightGrams: 0 },
      { ...customPortion, weightGrams: -10 },
      { ...customPortion, weightGrams: Number.NaN },
      { ...customPortion, weightGrams: Number.POSITIVE_INFINITY },
    ]) {
      expectFoodLogError(
        () => customService.createLog(buildInput({ customPortion: invalid })),
        'INVALID_PORTION',
      );
    }

    for (const quantity of [0, -2, Number.NaN, Number.POSITIVE_INFINITY]) {
      expectFoodLogError(
        () =>
          customService.createLog(
            buildInput({ customPortion, quantity }),
          ),
        'INVALID_AMOUNT',
      );
    }

    expectFoodLogError(
      () =>
        customService.createLog(
          buildInput({ customPortion, portionId: 'different-id' }),
        ),
      'INVALID_PORTION',
    );

    const standardService = createFoodLogService(
      makeIndex([foundationRiceEntry()]),
    );
    const created = standardService.createLog({
      id: 'log-standard-custom',
      date: '2026-12-28',
      mealCategory: 'lunch',
      canonicalFoodId: 'food-1',
      amount: {
        kind: 'portion',
        portionId: customPortion.id,
        customPortion,
      },
    });
    expect(created.standardPortions).toHaveLength(1);
    expect(created.customPortion).toEqual(customPortion);
    expect(created.amount).toEqual({
      kind: 'portion',
      portionId: customPortion.id,
      label: '1 bowl',
      quantity: 1,
      measurement: { amount: 150, unit: 'g' },
    });
    expect(created.nutrients.energy_kcal).toBe(195);
  });
});
