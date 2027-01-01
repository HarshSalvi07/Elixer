import { describe, expect, it } from 'vitest';

import {
  DEFAULT_SOURCE_LICENCE_POLICIES,
  USDA_FDC_ATTRIBUTION_TEXT,
} from '@/services/food-catalogue/food-catalogue.constants';
import {
  evaluateFoodPublication,
  isAliasSearchable,
} from '@/services/food-catalogue/food-catalogue.publication';
import type {
  FoodAlias,
  SourceLicencePolicy,
  StandardPortion,
} from '@/services/food-catalogue/food-catalogue.types';

const BASE_FOOD = {
  id: 'food-1',
  displayName: 'Rice, cooked',
  category: 'grains_and_pasta',
  foodKind: 'cooked',
  preparationState: 'cooked',
  status: 'approved',
} as const;

const BASE_RECORD = {
  recordId: 'record-1',
  sourceId: 'usda_fdc_foundation',
  sourceVersion: 'foundation-2026-10',
  sourceRecordId: '12345',
  originalName: 'Rice, cooked',
  licenceId: 'CC0-1.0',
  mapping: { status: 'mapped', canonicalFoodId: 'food-1' },
} as const;

const BASE_PROFILE = {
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

const ACCEPTED_USDA_POLICIES: readonly SourceLicencePolicy[] =
  DEFAULT_SOURCE_LICENCE_POLICIES.map((policy) =>
    policy.sourceId === 'elixer_authored'
      ? policy
      : { ...policy, acceptanceStatus: 'accepted' as const },
  );

function acceptedPolicy(sourceId: 'usda_fdc_foundation' | 'usda_fdc_sr_legacy'): SourceLicencePolicy {
  return {
    sourceId,
    licenceId: 'CC0-1.0',
    acceptanceStatus: 'accepted',
    attributionText: USDA_FDC_ATTRIBUTION_TEXT,
  };
}

function makeAlias(overrides: Partial<FoodAlias> = {}): FoodAlias {
  return {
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
    ...overrides,
  };
}

function makePortion(overrides: Partial<StandardPortion> = {}): StandardPortion {
  return {
    id: 'portion-1',
    foodId: 'food-1',
    label: '1 bowl',
    measurement: { amount: 180, unit: 'g' },
    origin: {
      kind: 'elixer_authored',
      authoredVersion: '2026-12-25',
      licenceId: 'ELIXER-INTERNAL',
    },
    ...overrides,
  };
}

function candidate(overrides: Record<string, unknown> = {}) {
  return {
    food: BASE_FOOD,
    sourceRecord: BASE_RECORD,
    profile: BASE_PROFILE,
    aliases: [] as FoodAlias[],
    standardPortions: [] as StandardPortion[],
    ...overrides,
  };
}

describe('food publication licensing gates', () => {
  it('blocks USDA publication while default policies remain pending product sign-off', () => {
    expect(evaluateFoodPublication(candidate())).toEqual({
      ok: false,
      errors: ['SOURCE_NOT_APPROVED'],
    });
  });

  it('publishes with an explicitly accepted USDA CC0 policy and returns attribution', () => {
    const result = evaluateFoodPublication(candidate(), ACCEPTED_USDA_POLICIES);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.value.food).toEqual(BASE_FOOD);
    expect(result.value.profile).toEqual({
      ...BASE_PROFILE,
      values: {
        ...BASE_PROFILE.values,
        saturated_fat: null,
        sodium: null,
      },
    });
    expect(result.value.sourcePolicy).toEqual(acceptedPolicy('usda_fdc_foundation'));
    expect(result.value.attributionText).toBe(USDA_FDC_ATTRIBUTION_TEXT);
    expect(result.value.searchableTerms).toEqual([
      { kind: 'canonical_name', text: 'Rice, cooked' },
    ]);
    expect(result.value.standardPortions).toEqual([]);
  });

  it('blocks publication when the source policy is blocked', () => {
    const policies: SourceLicencePolicy[] = DEFAULT_SOURCE_LICENCE_POLICIES.map((policy) =>
      policy.sourceId === 'usda_fdc_foundation'
        ? { ...policy, acceptanceStatus: 'blocked' as const }
        : policy,
    );

    expect(evaluateFoodPublication(candidate(), policies)).toEqual({
      ok: false,
      errors: ['SOURCE_NOT_APPROVED'],
    });
  });

  it('blocks publication when no policy exists for the source', () => {
    expect(evaluateFoodPublication(candidate(), [])).toEqual({
      ok: false,
      errors: ['SOURCE_POLICY_NOT_FOUND'],
    });
  });

  it('blocks publication when the policy licence does not match the profile origin', () => {
    const policies: SourceLicencePolicy[] = [
      {
        sourceId: 'usda_fdc_foundation',
        licenceId: 'ELIXER-INTERNAL',
        acceptanceStatus: 'accepted',
        attributionText: 'Incorrect licence',
      },
    ];

    expect(evaluateFoodPublication(candidate(), policies)).toEqual({
      ok: false,
      errors: ['LICENCE_MISMATCH'],
    });
  });

  it('supports SR Legacy records when their policy is accepted', () => {
    const record = {
      ...BASE_RECORD,
      sourceId: 'usda_fdc_sr_legacy' as const,
      sourceVersion: '2018',
      sourceRecordId: '747',
    };
    const profile = {
      ...BASE_PROFILE,
      origin: {
        ...BASE_PROFILE.origin,
        sourceId: 'usda_fdc_sr_legacy' as const,
        sourceVersion: '2018',
        sourceRecordId: '747',
      },
    };

    const result = evaluateFoodPublication(
      candidate({ sourceRecord: record, profile }),
      [acceptedPolicy('usda_fdc_sr_legacy')],
    );
    expect(result.ok).toBe(true);
  });
});

describe('food publication data integrity gates', () => {
  it('blocks invalid, draft, or deprecated canonical foods', () => {
    expect(
      evaluateFoodPublication(
        candidate({ food: { ...BASE_FOOD, id: '' } }),
        ACCEPTED_USDA_POLICIES,
      ),
    ).toEqual({ ok: false, errors: ['INVALID_CANONICAL_FOOD'] });

    expect(
      evaluateFoodPublication(
        candidate({ food: { ...BASE_FOOD, status: 'draft' } }),
        ACCEPTED_USDA_POLICIES,
      ),
    ).toEqual({ ok: false, errors: ['FOOD_NOT_APPROVED'] });

    expect(
      evaluateFoodPublication(
        candidate({ food: { ...BASE_FOOD, status: 'deprecated' } }),
        ACCEPTED_USDA_POLICIES,
      ),
    ).toEqual({ ok: false, errors: ['FOOD_NOT_APPROVED'] });
  });

  it('blocks invalid source records and records not mapped to this canonical food', () => {
    expect(
      evaluateFoodPublication(
        candidate({ sourceRecord: { ...BASE_RECORD, recordId: '' } }),
        ACCEPTED_USDA_POLICIES,
      ),
    ).toEqual({ ok: false, errors: ['INVALID_SOURCE_RECORD'] });

    expect(
      evaluateFoodPublication(
        candidate({
          sourceRecord: {
            ...BASE_RECORD,
            mapping: { status: 'unmapped', canonicalFoodId: null },
          },
        }),
        ACCEPTED_USDA_POLICIES,
      ),
    ).toEqual({ ok: false, errors: ['SOURCE_RECORD_NOT_MAPPED'] });

    expect(
      evaluateFoodPublication(
        candidate({
          sourceRecord: {
            ...BASE_RECORD,
            mapping: { status: 'mapped', canonicalFoodId: 'food-other' },
          },
        }),
        ACCEPTED_USDA_POLICIES,
      ),
    ).toEqual({ ok: false, errors: ['SOURCE_RECORD_NOT_MAPPED'] });
  });

  it('blocks invalid profiles, unapproved profiles, and profile/food mismatches', () => {
    expect(
      evaluateFoodPublication(
        candidate({ profile: { ...BASE_PROFILE, id: '' } }),
        ACCEPTED_USDA_POLICIES,
      ),
    ).toEqual({ ok: false, errors: ['INVALID_NUTRITION_PROFILE'] });

    expect(
      evaluateFoodPublication(
        candidate({ profile: { ...BASE_PROFILE, status: 'draft' } }),
        ACCEPTED_USDA_POLICIES,
      ),
    ).toEqual({ ok: false, errors: ['PROFILE_NOT_APPROVED'] });

    expect(
      evaluateFoodPublication(
        candidate({
          profile: { ...BASE_PROFILE, canonicalFoodId: 'food-other' },
        }),
        ACCEPTED_USDA_POLICIES,
      ),
    ).toEqual({ ok: false, errors: ['PROFILE_FOOD_MISMATCH'] });
  });

  it('blocks profile provenance that does not match the external source record', () => {
    expect(
      evaluateFoodPublication(
        candidate({
          profile: {
            ...BASE_PROFILE,
            origin: {
              ...BASE_PROFILE.origin,
              sourceRecordId: '99999',
            },
          },
        }),
        ACCEPTED_USDA_POLICIES,
      ),
    ).toEqual({ ok: false, errors: ['PROFILE_SOURCE_MISMATCH'] });

    expect(
      evaluateFoodPublication(
        candidate({
          profile: {
            ...BASE_PROFILE,
            origin: {
              ...BASE_PROFILE.origin,
              sourceVersion: 'foundation-old',
            },
          },
        }),
        ACCEPTED_USDA_POLICIES,
      ),
    ).toEqual({ ok: false, errors: ['PROFILE_SOURCE_MISMATCH'] });
  });

  it('requires the four primary nutrients but allows fibre and advanced nutrients to be missing', () => {
    expect(
      evaluateFoodPublication(
        candidate({
          profile: {
            ...BASE_PROFILE,
            values: {
              energy_kcal: 130,
              protein: null,
              carbohydrate: 28.2,
              fat: 0.3,
            },
          },
        }),
        ACCEPTED_USDA_POLICIES,
      ),
    ).toEqual({ ok: false, errors: ['INCOMPLETE_PRIMARY_NUTRIENTS'] });

    expect(
      evaluateFoodPublication(
        candidate({
          profile: {
            ...BASE_PROFILE,
            values: {
              energy_kcal: 130,
              protein: 2.7,
              carbohydrate: 28.2,
              fat: 0.3,
              fibre: null,
            },
          },
        }),
        ACCEPTED_USDA_POLICIES,
      ).ok,
    ).toBe(true);
  });

  it('blocks portions that are invalid, belong to another food, or use the wrong measurement unit', () => {
    expect(
      evaluateFoodPublication(
        candidate({
          standardPortions: [
            makePortion({ measurement: { amount: 0, unit: 'g' } }),
          ],
        }),
        ACCEPTED_USDA_POLICIES,
      ),
    ).toEqual({ ok: false, errors: ['INVALID_STANDARD_PORTION'] });

    expect(
      evaluateFoodPublication(
        candidate({
          standardPortions: [makePortion({ foodId: 'food-other' })],
        }),
        ACCEPTED_USDA_POLICIES,
      ),
    ).toEqual({ ok: false, errors: ['STANDARD_PORTION_FOOD_MISMATCH'] });

    expect(
      evaluateFoodPublication(
        candidate({
          standardPortions: [
            makePortion({ measurement: { amount: 180, unit: 'ml' } }),
          ],
        }),
        ACCEPTED_USDA_POLICIES,
      ),
    ).toEqual({ ok: false, errors: ['STANDARD_PORTION_UNIT_MISMATCH'] });
  });

  it('includes compatible explicit gram portions for gram-basis foods and millilitre portions for millilitre-basis foods', () => {
    const portion = makePortion();
    const gramResult = evaluateFoodPublication(
      candidate({ standardPortions: [portion] }),
      ACCEPTED_USDA_POLICIES,
    );
    expect(gramResult.ok).toBe(true);
    if (!gramResult.ok) return;
    expect(gramResult.value.standardPortions).toEqual([portion]);

    const liquidProfile = {
      ...BASE_PROFILE,
      basis: { quantity: 100, unit: 'ml' as const },
    };
    const liquidPortion = makePortion({
      id: 'portion-2',
      label: '1 glass',
      measurement: { amount: 250, unit: 'ml' },
    });
    const mlResult = evaluateFoodPublication(
      candidate({
        profile: liquidProfile,
        standardPortions: [liquidPortion],
      }),
      ACCEPTED_USDA_POLICIES,
    );
    expect(mlResult.ok).toBe(true);
    if (!mlResult.ok) return;
    expect(mlResult.value.standardPortions).toEqual([liquidPortion]);
  });
});

describe('approved alias searchability and publication', () => {
  it('marks only approved aliases from accepted sources as searchable', () => {
    const approvedElixer = makeAlias();
    expect(isAliasSearchable(approvedElixer)).toBe(true);

    expect(isAliasSearchable(makeAlias({ approvalStatus: 'pending' }))).toBe(false);
    expect(isAliasSearchable(makeAlias({ approvalStatus: 'rejected' }))).toBe(false);

    const externalApproved = makeAlias({
      id: 'alias-usda',
      text: 'Rice',
      language: null,
      origin: {
        kind: 'external_source',
        sourceId: 'usda_fdc_foundation',
        sourceVersion: 'foundation-2026-10',
        sourceRecordId: '12345',
        licenceId: 'CC0-1.0',
      },
    });
    expect(isAliasSearchable(externalApproved)).toBe(false);
    expect(isAliasSearchable(externalApproved, ACCEPTED_USDA_POLICIES)).toBe(true);
  });

  it('publishes only approved, source-cleared aliases for the current food', () => {
    const approvedElixer = makeAlias();
    const approvedExternal = makeAlias({
      id: 'alias-usda',
      text: 'Rice',
      language: null,
      origin: {
        kind: 'external_source',
        sourceId: 'usda_fdc_foundation',
        sourceVersion: 'foundation-2026-10',
        sourceRecordId: '12345',
        licenceId: 'CC0-1.0',
      },
    });
    const pending = makeAlias({ id: 'alias-pending', text: 'Pending name', approvalStatus: 'pending' });
    const rejected = makeAlias({ id: 'alias-rejected', text: 'Rejected name', approvalStatus: 'rejected' });
    const otherFood = makeAlias({ id: 'alias-other', foodId: 'food-other', text: 'Other food' });

    const result = evaluateFoodPublication(
      candidate({
        aliases: [approvedElixer, approvedExternal, pending, rejected, otherFood],
      }),
      ACCEPTED_USDA_POLICIES,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.value.searchableTerms).toEqual([
      { kind: 'canonical_name', text: 'Rice, cooked' },
      {
        kind: 'approved_alias',
        aliasId: 'alias-1',
        text: 'Chawal',
        language: 'hi-Latn',
      },
      {
        kind: 'approved_alias',
        aliasId: 'alias-usda',
        text: 'Rice',
        language: null,
      },
    ]);
    expect(JSON.stringify(result.value.searchableTerms)).not.toContain('Pending name');
    expect(JSON.stringify(result.value.searchableTerms)).not.toContain('Rejected name');
    expect(JSON.stringify(result.value.searchableTerms)).not.toContain('Other food');
  });
});

describe('food publication determinism', () => {
  it('reports errors in a stable stage order and does not mutate its input', () => {
    const input = candidate({
      food: { ...BASE_FOOD, status: 'draft' },
      profile: { ...BASE_PROFILE, status: 'draft' },
      standardPortions: [
        makePortion({ measurement: { amount: 180, unit: 'ml' } }),
      ],
    });
    const before = JSON.stringify(input);

    const first = evaluateFoodPublication(input);
    const second = evaluateFoodPublication(input);

    expect(first).toEqual(second);
    expect(first).toEqual({
      ok: false,
      errors: [
        'FOOD_NOT_APPROVED',
        'PROFILE_NOT_APPROVED',
        'SOURCE_NOT_APPROVED',
        'STANDARD_PORTION_UNIT_MISMATCH',
      ],
    });
    expect(JSON.stringify(input)).toBe(before);
  });

  it('repeated successful evaluation returns equal results without mutating input', () => {
    const input = candidate({ standardPortions: [makePortion()] });
    const before = JSON.stringify(input);

    const first = evaluateFoodPublication(input, ACCEPTED_USDA_POLICIES);
    const second = evaluateFoodPublication(input, ACCEPTED_USDA_POLICIES);

    expect(first).toEqual(second);
    expect(JSON.stringify(input)).toBe(before);
  });
});
