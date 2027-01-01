import { describe, expect, it } from 'vitest';

import {
  DEFAULT_SOURCE_LICENCE_POLICIES,
  FOOD_CATEGORIES,
  FOOD_KINDS,
  FOOD_PREPARATION_STATES,
  NUTRIENT_CODES,
  NUTRIENT_DEFINITIONS,
  PRIMARY_NUTRIENT_CODES,
} from '@/services/food-catalogue/food-catalogue.constants';
import {
  validateCanonicalFood,
  validateExternalSourceRecord,
  validateFoodAlias,
  validateMetadataOrigin,
  validateNutritionProfile,
  validateSourceLicencePolicy,
  validateStandardPortion,
} from '@/services/food-catalogue/food-catalogue.validation';

const VALID_CANONICAL_FOOD = {
  id: 'food-1',
  displayName: 'Rice, cooked',
  category: 'grains_and_pasta',
  foodKind: 'cooked',
  preparationState: 'cooked',
  status: 'approved',
} as const;

const VALID_PROFILE = {
  id: 'profile-1',
  version: '2026-10-01',
  canonicalFoodId: 'food-1',
  origin: {
    kind: 'external_source',
    sourceId: 'usda_fdc_foundation',
    sourceVersion: 'foundation-2026-10',
    sourceRecordId: '12345',
    licenceId: 'CC0-1.0',
  },
  basis: { quantity: 100, unit: 'g' },
  values: {
    energy_kcal: 130,
    protein: 2.7,
    carbohydrate: 28.2,
    fat: 0.3,
    fibre: null,
    sugar: 0,
  },
  status: 'approved',
} as const;

describe('food catalogue vocabulary and nutrient definitions', () => {
  it('exports unique controlled food metadata values', () => {
    expect(FOOD_CATEGORIES).toContain('grains_and_pasta');
    expect(FOOD_CATEGORIES).toContain('other');
    expect(FOOD_KINDS).toEqual(['raw', 'cooked', 'composite', 'packaged']);
    expect(FOOD_PREPARATION_STATES).toEqual(['raw', 'cooked', 'processed', 'packaged']);
    expect(new Set(FOOD_CATEGORIES).size).toBe(FOOD_CATEGORIES.length);
  });

  it('defines every nutrient code exactly once with a valid unit and group', () => {
    expect(NUTRIENT_DEFINITIONS.map((definition) => definition.code)).toEqual([
      ...NUTRIENT_CODES,
    ]);
    expect(new Set(NUTRIENT_DEFINITIONS.map((definition) => definition.code)).size).toBe(
      NUTRIENT_DEFINITIONS.length,
    );
    for (const definition of NUTRIENT_DEFINITIONS) {
      expect(['primary', 'advanced']).toContain(definition.group);
      expect(['kcal', 'g', 'mg']).toContain(definition.unit);
      expect(definition.displayName.length).toBeGreaterThan(0);
    }
  });

  it('keeps the primary nutrient core explicit and separate from optional nutrients', () => {
    expect(PRIMARY_NUTRIENT_CODES).toEqual([
      'energy_kcal',
      'protein',
      'carbohydrate',
      'fat',
    ]);
    expect(NUTRIENT_CODES).toContain('fibre');
    expect(NUTRIENT_CODES).toContain('sugar');
    expect(NUTRIENT_CODES).toContain('saturated_fat');
    expect(NUTRIENT_CODES).toContain('sodium');
  });
});

describe('canonical food validation', () => {
  it('accepts a complete canonical food', () => {
    const result = validateCanonicalFood(VALID_CANONICAL_FOOD);
    expect(result).toEqual({ ok: true, value: VALID_CANONICAL_FOOD });
  });

  it('allows different canonical food ids with the same display name without merging', () => {
    const first = validateCanonicalFood({ ...VALID_CANONICAL_FOOD, id: 'food-a' });
    const second = validateCanonicalFood({
      ...VALID_CANONICAL_FOOD,
      id: 'food-b',
      displayName: 'Rice, raw',
      foodKind: 'raw',
      preparationState: 'raw',
    });

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    if (!first.ok || !second.ok) return;
    expect(first.value.id).not.toBe(second.value.id);
  });

  it('reports every invalid canonical food field in deterministic order', () => {
    expect(validateCanonicalFood({})).toEqual({
      ok: false,
      errors: [
        'MISSING_FOOD_ID',
        'MISSING_DISPLAY_NAME',
        'INVALID_CATEGORY',
        'INVALID_FOOD_KIND',
        'INVALID_PREPARATION_STATE',
        'INVALID_FOOD_STATUS',
      ],
    });
  });

  it('rejects blank ids and names and unknown vocabulary values', () => {
    expect(
      validateCanonicalFood({
        ...VALID_CANONICAL_FOOD,
        id: '   ',
        displayName: '  ',
        category: 'made_up',
        foodKind: 'fermented',
        preparationState: 'microwaved',
        status: 'live',
      }),
    ).toEqual({
      ok: false,
      errors: [
        'MISSING_FOOD_ID',
        'MISSING_DISPLAY_NAME',
        'INVALID_CATEGORY',
        'INVALID_FOOD_KIND',
        'INVALID_PREPARATION_STATE',
        'INVALID_FOOD_STATUS',
      ],
    });
  });
});

describe('source and licence provenance validation', () => {
  it('ships default USDA policies pending product sign-off with attribution text', () => {
    const foundation = DEFAULT_SOURCE_LICENCE_POLICIES.find(
      (policy) => policy.sourceId === 'usda_fdc_foundation',
    );
    const legacy = DEFAULT_SOURCE_LICENCE_POLICIES.find(
      (policy) => policy.sourceId === 'usda_fdc_sr_legacy',
    );
    const elixer = DEFAULT_SOURCE_LICENCE_POLICIES.find(
      (policy) => policy.sourceId === 'elixer_authored',
    );

    expect(foundation).toMatchObject({
      licenceId: 'CC0-1.0',
      acceptanceStatus: 'pending_product_signoff',
    });
    expect(foundation?.attributionText).toContain('FoodData Central');
    expect(legacy).toMatchObject({
      licenceId: 'CC0-1.0',
      acceptanceStatus: 'pending_product_signoff',
    });
    expect(elixer).toEqual({
      sourceId: 'elixer_authored',
      licenceId: 'ELIXER-INTERNAL',
      acceptanceStatus: 'accepted',
      attributionText: '',
    });
  });

  it('allows explicit acceptance of a USDA source policy', () => {
    const policy = {
      sourceId: 'usda_fdc_foundation',
      licenceId: 'CC0-1.0',
      acceptanceStatus: 'accepted',
      attributionText: 'USDA FoodData Central',
    } as const;

    expect(validateSourceLicencePolicy(policy)).toEqual({ ok: true, value: policy });
  });

  it('rejects mismatched source/licence combinations and malformed policies', () => {
    expect(
      validateSourceLicencePolicy({
        sourceId: 'usda_fdc_foundation',
        licenceId: 'ELIXER-INTERNAL',
        acceptanceStatus: 'accepted',
        attributionText: '',
      }),
    ).toEqual({ ok: false, errors: ['INVALID_LICENCE_ID'] });

    expect(
      validateSourceLicencePolicy({
        sourceId: 'usda_fdc_foundation',
        licenceId: 'CC0-1.0',
        acceptanceStatus: 'maybe',
        attributionText: '',
      }),
    ).toEqual({ ok: false, errors: ['INVALID_POLICY_ACCEPTANCE_STATUS'] });

    expect(
      validateSourceLicencePolicy({
        sourceId: 'open_food_facts',
        licenceId: 'ODbL-1.0',
        acceptanceStatus: 'accepted',
        attributionText: '',
      }),
    ).toEqual({ ok: false, errors: ['INVALID_SOURCE_ID'] });

    expect(
      validateSourceLicencePolicy({
        sourceId: 'usda_fdc_sr_legacy',
        licenceId: 'CC0-1.0',
        acceptanceStatus: 'accepted',
        attributionText: null,
      }),
    ).toEqual({ ok: false, errors: ['INVALID_ATTRIBUTION_TEXT'] });
  });

  it('validates external and Elixer-authored metadata origins', () => {
    const external = {
      kind: 'external_source',
      sourceId: 'usda_fdc_sr_legacy',
      sourceVersion: '2018',
      sourceRecordId: '747',
      licenceId: 'CC0-1.0',
    } as const;
    const authored = {
      kind: 'elixer_authored',
      authoredVersion: '2026-12-25',
      licenceId: 'ELIXER-INTERNAL',
    } as const;

    expect(validateMetadataOrigin(external)).toEqual({ ok: true, value: external });
    expect(validateMetadataOrigin(authored)).toEqual({ ok: true, value: authored });
  });

  it('rejects invalid metadata origins and missing provenance fields', () => {
    expect(validateMetadataOrigin(null)).toEqual({
      ok: false,
      errors: ['INVALID_METADATA_ORIGIN'],
    });

    expect(
      validateMetadataOrigin({
        kind: 'external_source',
        sourceId: 'elixer_authored',
        sourceVersion: '',
        sourceRecordId: '',
        licenceId: 'ELIXER-INTERNAL',
      }),
    ).toEqual({
      ok: false,
      errors: [
        'INVALID_SOURCE_ID',
        'INVALID_LICENCE_ID',
        'MISSING_SOURCE_VERSION',
        'MISSING_SOURCE_RECORD_ID',
      ],
    });

    expect(
      validateMetadataOrigin({
        kind: 'elixer_authored',
        authoredVersion: ' ',
        licenceId: 'CC0-1.0',
      }),
    ).toEqual({ ok: false, errors: ['MISSING_SOURCE_VERSION', 'INVALID_LICENCE_ID'] });
  });
});

describe('external source record validation', () => {
  const VALID_RECORD = {
    recordId: 'record-1',
    sourceId: 'usda_fdc_foundation',
    sourceVersion: 'foundation-2026-10',
    sourceRecordId: '12345',
    originalName: 'Rice, cooked',
    licenceId: 'CC0-1.0',
    mapping: { status: 'mapped', canonicalFoodId: 'food-1' },
  } as const;

  it('accepts valid USDA Foundation and SR Legacy source records', () => {
    expect(validateExternalSourceRecord(VALID_RECORD)).toEqual({
      ok: true,
      value: VALID_RECORD,
    });

    const legacy = {
      ...VALID_RECORD,
      recordId: 'record-2',
      sourceId: 'usda_fdc_sr_legacy',
      sourceVersion: '2018',
      sourceRecordId: '747',
      mapping: { status: 'unmapped', canonicalFoodId: null },
    } as const;
    expect(validateExternalSourceRecord(legacy)).toEqual({ ok: true, value: legacy });
  });

  it('rejects an empty external source record in field order', () => {
    expect(validateExternalSourceRecord({})).toEqual({
      ok: false,
      errors: [
        'MISSING_RECORD_ID',
        'INVALID_SOURCE_ID',
        'INVALID_LICENCE_ID',
        'MISSING_SOURCE_VERSION',
        'MISSING_SOURCE_RECORD_ID',
        'MISSING_ORIGINAL_NAME',
        'INVALID_SOURCE_MAPPING',
      ],
    });
  });

  it('does not accept Elixer-authored or other datasets as external source records', () => {
    expect(
      validateExternalSourceRecord({
        ...VALID_RECORD,
        sourceId: 'elixer_authored',
      }),
    ).toEqual({ ok: false, errors: ['INVALID_SOURCE_ID'] });

    expect(
      validateExternalSourceRecord({
        ...VALID_RECORD,
        sourceId: 'open_food_facts',
      }),
    ).toEqual({ ok: false, errors: ['INVALID_SOURCE_ID'] });
  });

  it('requires mapped records to name a canonical food and unmapped records to omit one', () => {
    expect(
      validateExternalSourceRecord({
        ...VALID_RECORD,
        mapping: { status: 'mapped', canonicalFoodId: null },
      }),
    ).toEqual({ ok: false, errors: ['MISSING_CANONICAL_FOOD_ID'] });

    expect(
      validateExternalSourceRecord({
        ...VALID_RECORD,
        mapping: { status: 'unmapped', canonicalFoodId: 'food-1' },
      }),
    ).toEqual({ ok: false, errors: ['INVALID_SOURCE_MAPPING'] });

    expect(
      validateExternalSourceRecord({
        ...VALID_RECORD,
        mapping: { status: 'unknown', canonicalFoodId: null },
      }),
    ).toEqual({ ok: false, errors: ['INVALID_SOURCE_MAPPING'] });
  });
});

describe('nutrition profile validation', () => {
  it('accepts per-100-g and per-100-ml profiles', () => {
    const result = validateNutritionProfile(VALID_PROFILE);
    expect(result.ok).toBe(true);

    const liquid = validateNutritionProfile({
      ...VALID_PROFILE,
      id: 'profile-2',
      basis: { quantity: 100, unit: 'ml' },
      values: {
        energy_kcal: 42,
        protein: 0.3,
        carbohydrate: 5,
        fat: 1,
        fibre: 0,
      },
    });
    expect(liquid.ok).toBe(true);
  });

  it('normalizes omitted nutrients to missing without converting missing to zero', () => {
    const result = validateNutritionProfile(VALID_PROFILE);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.value.values).toEqual({
      energy_kcal: 130,
      protein: 2.7,
      carbohydrate: 28.2,
      fat: 0.3,
      fibre: null,
      sugar: 0,
      saturated_fat: null,
      sodium: null,
    });
    expect(result.value.values.sugar).toBe(0);
    expect(result.value.values.fibre).toBeNull();
    expect(result.value.values.sodium).toBeNull();
  });

  it('rejects wrong basis quantities, invalid units, and invalid profile metadata', () => {
    expect(
      validateNutritionProfile({
        ...VALID_PROFILE,
        basis: { quantity: 99, unit: 'g' },
      }),
    ).toEqual({ ok: false, errors: ['INVALID_NUTRITION_BASIS'] });

    expect(
      validateNutritionProfile({
        ...VALID_PROFILE,
        basis: { quantity: 100, unit: 'cup' },
      }),
    ).toEqual({ ok: false, errors: ['INVALID_NUTRITION_BASIS'] });

    expect(
      validateNutritionProfile({
        ...VALID_PROFILE,
        id: '',
        version: '',
        canonicalFoodId: '',
        status: 'published',
      }),
    ).toEqual({
      ok: false,
      errors: [
        'MISSING_PROFILE_ID',
        'MISSING_PROFILE_VERSION',
        'MISSING_CANONICAL_FOOD_ID',
        'INVALID_PROFILE_STATUS',
      ],
    });
  });

  it('requires profiles to use an external-source origin', () => {
    expect(
      validateNutritionProfile({
        ...VALID_PROFILE,
        origin: {
          kind: 'elixer_authored',
          authoredVersion: '2026-12-25',
          licenceId: 'ELIXER-INTERNAL',
        },
      }),
    ).toEqual({ ok: false, errors: ['INVALID_METADATA_ORIGIN'] });
  });

  it('rejects unknown nutrient codes and invalid numeric values', () => {
    expect(
      validateNutritionProfile({
        ...VALID_PROFILE,
        values: null,
      }),
    ).toEqual({ ok: false, errors: ['INVALID_NUTRIENT_VALUES'] });

    expect(
      validateNutritionProfile({
        ...VALID_PROFILE,
        values: {
          energy_kcal: 130,
          protein: -1,
          carbohydrate: Number.NaN,
          fat: Number.POSITIVE_INFINITY,
          fibre: '3',
          mystery: 4,
        },
      }),
    ).toEqual({
      ok: false,
      errors: [
        'UNKNOWN_NUTRIENT_CODE',
        'INVALID_NUTRIENT_AMOUNT',
        'INVALID_NUTRIENT_AMOUNT',
        'INVALID_NUTRIENT_AMOUNT',
        'INVALID_NUTRIENT_AMOUNT',
      ],
    });
  });
});

describe('approved alias representation and validation', () => {
  const VALID_ALIAS = {
    id: 'alias-1',
    foodId: 'food-1',
    text: 'Chawal',
    language: 'hi-Latn',
    origin: {
      kind: 'elixer_authored',
      authoredVersion: '2026-12-25',
      licenceId: 'ELIXER-INTERNAL',
    },
    approvalStatus: 'approved',
  } as const;

  it('accepts an approved alias with a language and an external pending alias', () => {
    expect(validateFoodAlias(VALID_ALIAS)).toEqual({ ok: true, value: VALID_ALIAS });

    const external = {
      ...VALID_ALIAS,
      id: 'alias-2',
      text: 'Rice',
      language: null,
      origin: {
        kind: 'external_source',
        sourceId: 'usda_fdc_sr_legacy',
        sourceVersion: '2018',
        sourceRecordId: '747',
        licenceId: 'CC0-1.0',
      },
      approvalStatus: 'pending',
    } as const;
    expect(validateFoodAlias(external)).toEqual({ ok: true, value: external });
  });

  it('rejects malformed aliases with field-ordered errors', () => {
    expect(validateFoodAlias({})).toEqual({
      ok: false,
      errors: [
        'MISSING_ALIAS_ID',
        'MISSING_ALIAS_FOOD_ID',
        'MISSING_ALIAS_TEXT',
        'INVALID_METADATA_ORIGIN',
        'INVALID_ALIAS_STATUS',
      ],
    });

    expect(
      validateFoodAlias({
        ...VALID_ALIAS,
        text: ' ',
        language: '',
        approvalStatus: 'live',
      }),
    ).toEqual({
      ok: false,
      errors: ['MISSING_ALIAS_TEXT', 'INVALID_ALIAS_LANGUAGE', 'INVALID_ALIAS_STATUS'],
    });
  });
});

describe('standard portion validation', () => {
  const VALID_PORTION = {
    id: 'portion-1',
    foodId: 'food-1',
    label: '1 bowl',
    measurement: { amount: 180, unit: 'g' },
    origin: {
      kind: 'elixer_authored',
      authoredVersion: '2026-12-25',
      licenceId: 'ELIXER-INTERNAL',
    },
  } as const;

  it('accepts explicit gram and millilitre portions', () => {
    expect(validateStandardPortion(VALID_PORTION)).toEqual({
      ok: true,
      value: VALID_PORTION,
    });

    const liquid = {
      ...VALID_PORTION,
      id: 'portion-2',
      label: '1 glass',
      measurement: { amount: 250, unit: 'ml' },
    } as const;
    expect(validateStandardPortion(liquid)).toEqual({ ok: true, value: liquid });
  });

  it('rejects missing portions, invalid units, and non-positive amounts', () => {
    expect(validateStandardPortion({})).toEqual({
      ok: false,
      errors: [
        'MISSING_PORTION_ID',
        'MISSING_PORTION_FOOD_ID',
        'MISSING_PORTION_LABEL',
        'INVALID_PORTION_AMOUNT',
        'INVALID_PORTION_UNIT',
        'INVALID_METADATA_ORIGIN',
      ],
    });

    expect(
      validateStandardPortion({
        ...VALID_PORTION,
        measurement: { amount: 0, unit: 'g' },
      }),
    ).toEqual({ ok: false, errors: ['INVALID_PORTION_AMOUNT'] });

    expect(
      validateStandardPortion({
        ...VALID_PORTION,
        measurement: { amount: 180, unit: 'oz' },
      }),
    ).toEqual({ ok: false, errors: ['INVALID_PORTION_UNIT'] });

    expect(
      validateStandardPortion({
        ...VALID_PORTION,
        measurement: { amount: Number.NaN, unit: 'g' },
      }),
    ).toEqual({ ok: false, errors: ['INVALID_PORTION_AMOUNT'] });
  });
});
