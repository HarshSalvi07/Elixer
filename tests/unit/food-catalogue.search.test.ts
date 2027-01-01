import { describe, expect, it } from 'vitest';

import {
  DEFAULT_SOURCE_LICENCE_POLICIES,
  USDA_FDC_ATTRIBUTION_TEXT,
} from '@/services/food-catalogue/food-catalogue.constants';
import {
  buildFoodCatalogueSearchIndex,
  getFoodCatalogueItem,
  searchFoodCatalogue,
} from '@/services/food-catalogue/food-catalogue.search';
import type {
  CatalogueSearchEntry,
  FoodAlias,
  SourceLicencePolicy,
  StandardPortion,
} from '@/services/food-catalogue/food-catalogue.types';

const ACCEPTED_POLICIES: readonly SourceLicencePolicy[] =
  DEFAULT_SOURCE_LICENCE_POLICIES.map((policy) =>
    policy.sourceId === 'elixer_authored'
      ? policy
      : { ...policy, acceptanceStatus: 'accepted' as const },
  );

function externalOrigin(
  sourceId: 'usda_fdc_foundation' | 'usda_fdc_sr_legacy',
  sourceVersion: string,
  sourceRecordId: string,
) {
  return {
    kind: 'external_source' as const,
    sourceId,
    sourceVersion,
    sourceRecordId,
    licenceId: 'CC0-1.0' as const,
  };
}

const ELIXER_ORIGIN = {
  kind: 'elixer_authored' as const,
  authoredVersion: '2026-12-25',
  licenceId: 'ELIXER-INTERNAL' as const,
};

function makeFood(overrides: Record<string, unknown> = {}) {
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

function makeSourceRecord(overrides: Record<string, unknown> = {}) {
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

function makeProfile(overrides: Record<string, unknown> = {}) {
  return {
    id: 'profile-1',
    version: '1.0.0',
    canonicalFoodId: 'food-1',
    origin: externalOrigin('usda_fdc_foundation', '2026-10-29', '12345'),
    basis: { quantity: 100, unit: 'g' },
    values: {
      energy_kcal: 130,
      protein: 2.7,
      carbohydrate: 28.2,
      fat: 0.3,
      fibre: null,
      sugar: 0,
      saturated_fat: null,
      sodium: null,
    },
    status: 'approved',
    ...overrides,
  };
}

function makeAlias(overrides: Partial<FoodAlias> = {}): FoodAlias {
  return {
    id: 'alias-1',
    foodId: 'food-1',
    text: 'Chawal',
    language: 'hi-Latn',
    origin: ELIXER_ORIGIN,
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
    origin: ELIXER_ORIGIN,
    ...overrides,
  };
}

function makeEntry(
  overrides: {
    food?: Record<string, unknown>;
    sourceRecord?: Record<string, unknown>;
    profile?: Record<string, unknown>;
    aliases?: FoodAlias[];
    standardPortions?: StandardPortion[];
    published?: boolean;
  } = {},
): CatalogueSearchEntry {
  return {
    food: makeFood(overrides.food),
    sourceRecord: makeSourceRecord(overrides.sourceRecord),
    profile: makeProfile(overrides.profile),
    aliases: overrides.aliases ?? [],
    standardPortions: overrides.standardPortions ?? [],
    published: overrides.published ?? true,
  } as unknown as CatalogueSearchEntry;
}

function riceEntries(): CatalogueSearchEntry[] {
  return [
    makeEntry({
      aliases: [
        makeAlias(),
        makeAlias({
          id: 'alias-pending',
          text: 'Ricey',
          approvalStatus: 'pending',
        }),
        makeAlias({
          id: 'alias-rejected',
          text: 'Grain',
          approvalStatus: 'rejected',
        }),
      ],
      standardPortions: [makePortion()],
    }),
    makeEntry({
      sourceRecord: {
        recordId: 'record-2',
        sourceId: 'usda_fdc_sr_legacy',
        sourceVersion: '2018-04',
        sourceRecordId: '999',
      },
      profile: {
        id: 'profile-2',
        origin: externalOrigin('usda_fdc_sr_legacy', '2018-04', '999'),
        values: {
          energy_kcal: 123,
          protein: 2.5,
          carbohydrate: 27.1,
          fat: 0.2,
          fibre: 1.2,
          sugar: 0,
          saturated_fat: 0.1,
          sodium: 5,
        },
      },
      standardPortions: [
        makePortion({
          id: 'portion-2',
          label: '1 cup',
          measurement: { amount: 158, unit: 'g' },
          origin: externalOrigin('usda_fdc_sr_legacy', '2018-04', '999'),
        }),
      ],
    }),
  ];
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
      values: {
        energy_kcal: 31,
        protein: 1.82,
        carbohydrate: 6.97,
        fat: 0.22,
        fibre: 2.7,
        sugar: 3.26,
        saturated_fat: 0.05,
        sodium: 6,
      },
    },
    aliases: [
      makeAlias({
        id: 'alias-beans',
        foodId: 'food-2',
        text: 'String beans',
      }),
    ],
  });
}

function brownRiceEntry(): CatalogueSearchEntry {
  return makeEntry({
    food: {
      id: 'food-3',
      displayName: 'Rice, brown, cooked',
      foodKind: 'cooked',
      preparationState: 'cooked',
    },
    sourceRecord: {
      recordId: 'record-brown',
      sourceRecordId: '33333',
      originalName: 'Rice, brown, long-grain, cooked',
      mapping: { status: 'mapped', canonicalFoodId: 'food-3' },
    },
    profile: {
      id: 'profile-brown',
      canonicalFoodId: 'food-3',
      origin: externalOrigin('usda_fdc_foundation', '2026-10-29', '33333'),
    },
  });
}

describe('food catalogue search index gating', () => {
  it('indexes only published, approved, policy-cleared records', () => {
    const entries = [
      ...riceEntries(),
      beansEntry(),
      makeEntry({
        food: {
          id: 'food-unpublished',
          displayName: 'Rice, unpublished',
          status: 'approved',
        },
        published: false,
      }),
      makeEntry({
        food: {
          id: 'food-draft',
          displayName: 'Rice, draft',
          status: 'draft',
        },
      }),
      makeEntry({
        profile: { id: 'profile-draft', status: 'draft' },
      }),
    ];

    const defaultIndex = buildFoodCatalogueSearchIndex(entries);
    expect(searchFoodCatalogue(defaultIndex).items).toEqual([]);

    const deniedIndex = buildFoodCatalogueSearchIndex(entries, {
      policies: ACCEPTED_POLICIES.map((policy) =>
        policy.sourceId === 'usda_fdc_sr_legacy'
          ? { ...policy, acceptanceStatus: 'blocked' as const }
          : policy,
      ),
    });

    const index = buildFoodCatalogueSearchIndex([...entries], {
      policies: ACCEPTED_POLICIES,
    });
    const all = searchFoodCatalogue(index, { limit: 50 });

    expect(all.items.map((item) => item.food.id)).toEqual(['food-2', 'food-1']);
    expect(index.items.map((item) => item.food.id)).toEqual(['food-1', 'food-2']);
    expect(
      deniedIndex.items.map((item) => item.food.id).sort(),
    ).toEqual(['food-1', 'food-2']);
    expect(getFoodCatalogueItem(deniedIndex, 'food-1')?.sources).toHaveLength(1);
    expect(buildFoodCatalogueSearchIndex(entries.slice(0, 2), {
      policies: ACCEPTED_POLICIES,
    }).items.map((item) => item.food.id)).toEqual(['food-1']);
  });

  it('handles an empty catalogue safely', () => {
    const index = buildFoodCatalogueSearchIndex([], {
      policies: ACCEPTED_POLICIES,
    });

    expect(index.items).toEqual([]);
    expect(searchFoodCatalogue(index)).toEqual({
      items: [],
      total: 0,
      limit: 20,
      offset: 0,
      hasMore: false,
      nextOffset: null,
    });
    expect(searchFoodCatalogue(index, { query: 'rice', category: 'fruits' })).toEqual({
      items: [],
      total: 0,
      limit: 20,
      offset: 0,
      hasMore: false,
      nextOffset: null,
    });
    expect(getFoodCatalogueItem(index, 'missing-food')).toBeNull();
    expect(getFoodCatalogueItem(index, '')).toBeNull();
  });
});

describe('food catalogue search and retrieval', () => {
  function makeIndex() {
    return buildFoodCatalogueSearchIndex(
      [...riceEntries(), beansEntry(), brownRiceEntry()],
      { policies: ACCEPTED_POLICIES },
    );
  }

  it('searches canonical names and approved aliases with normalized text', () => {
    const index = makeIndex();

    expect(
      searchFoodCatalogue(index, { query: '  RICE, COOKED  ' }).items.map(
        (item) => item.food.id,
      ),
    ).toEqual(['food-1']);
    expect(
      searchFoodCatalogue(index, { query: 'chawal' }).items.map(
        (item) => item.food.id,
      ),
    ).toEqual(['food-1']);
    expect(
      searchFoodCatalogue(index, { query: 'STRING BEANS' }).items.map(
        (item) => item.food.id,
      ),
    ).toEqual(['food-2']);
    expect(
      searchFoodCatalogue(index, { query: 'ricey' }).items,
    ).toEqual([]);
    expect(
      searchFoodCatalogue(index, { query: 'grain' }).items,
    ).toEqual([]);
  });

  it('filters by category and combines category with query', () => {
    const index = makeIndex();

    expect(
      searchFoodCatalogue(index, { category: 'vegetables' }).items.map(
        (item) => item.food.id,
      ),
    ).toEqual(['food-2']);
    expect(
      searchFoodCatalogue(index, {
        query: 'rice',
        category: 'grains_and_pasta',
      }).items.map((item) => item.food.id),
    ).toEqual(['food-3', 'food-1']);
    expect(
      searchFoodCatalogue(index, { query: 'rice', category: 'fruits' }).items,
    ).toEqual([]);
    expect(
      searchFoodCatalogue(index, { category: 'not_a_category' as never }).items,
    ).toEqual([]);
  });

  it('groups linked source records with source-specific profiles and portions', () => {
    const index = makeIndex();
    const item = getFoodCatalogueItem(index, 'food-1');

    expect(item).not.toBeNull();
    if (item === null) return;

    expect(item.food).toEqual(makeFood());
    expect(item.sources.map((source) => source.sourceRecord.recordId)).toEqual([
      'record-1',
      'record-2',
    ]);
    expect(item.sources.map((source) => source.profile.id)).toEqual([
      'profile-1',
      'profile-2',
    ]);
    expect(item.sources.map((source) => source.profile.origin.sourceId)).toEqual([
      'usda_fdc_foundation',
      'usda_fdc_sr_legacy',
    ]);

    const foundation = item.sources[0];
    const srLegacy = item.sources[1];
    expect(foundation.profile.values.fibre).toBeNull();
    expect(foundation.profile.values.saturated_fat).toBeNull();
    expect(foundation.profile.values.sugar).toBe(0);
    expect(srLegacy.profile.values.fibre).toBe(1.2);
    expect(srLegacy.profile.values.sugar).toBe(0);

    expect(foundation.standardPortions).toEqual([makePortion()]);
    expect(srLegacy.standardPortions.map((portion) => portion.label)).toEqual([
      '1 cup',
    ]);
    expect(foundation.attributionText).toBe(USDA_FDC_ATTRIBUTION_TEXT);
    expect(JSON.stringify(item)).not.toContain('Ricey');
    expect(JSON.stringify(item)).not.toContain('Grain');
  });

  it('preserves source-specific portions and extra source metadata without mutation', () => {
    const richSourceRecord = {
      ...makeSourceRecord(),
      provenance: {
        sourceId: 'usda_fdc_foundation',
        archiveSha256: 'a'.repeat(64),
      },
      values: { fibre: null, sugar: 0 },
    };
    const entry = makeEntry({
      sourceRecord: richSourceRecord,
      standardPortions: [makePortion()],
    });
    const inputSnapshot = JSON.parse(JSON.stringify(entry));
    const index = buildFoodCatalogueSearchIndex([entry], {
      policies: ACCEPTED_POLICIES,
    });
    const item = getFoodCatalogueItem(index, 'food-1');

    expect(item?.sources[0].sourceRecord).toBe(entry.sourceRecord);
    expect(
      (item?.sources[0].sourceRecord as unknown as Record<string, unknown>).provenance,
    ).toEqual({
      sourceId: 'usda_fdc_foundation',
      archiveSha256: 'a'.repeat(64),
    });
    expect(item?.sources[0].profile.values.fibre).toBeNull();
    expect(item?.sources[0].profile.values.sugar).toBe(0);
    expect(item?.sources[0].standardPortions[0].measurement).toEqual({
      amount: 180,
      unit: 'g',
    });
    expect(entry).toEqual(inputSnapshot);
  });

  it('returns identical results regardless of input order and sorts deterministically', () => {
    const entries = [...riceEntries(), beansEntry(), brownRiceEntry()];
    const first = buildFoodCatalogueSearchIndex(entries, {
      policies: ACCEPTED_POLICIES,
    });
    const second = buildFoodCatalogueSearchIndex([...entries].reverse(), {
      policies: ACCEPTED_POLICIES,
    });

    expect(searchFoodCatalogue(first).items.map((item) => item.food.id)).toEqual([
      'food-2',
      'food-3',
      'food-1',
    ]);
    expect(searchFoodCatalogue(first)).toEqual(searchFoodCatalogue(second));
    expect(getFoodCatalogueItem(first, 'food-1')).toEqual(
      getFoodCatalogueItem(second, 'food-1'),
    );
  });

  it('paginates deterministically without gaps or overlaps', () => {
    const index = makeIndex();
    const pageOne = searchFoodCatalogue(index, { limit: 2, offset: 0 });
    const pageTwo = searchFoodCatalogue(index, { limit: 2, offset: 2 });

    expect(pageOne).toMatchObject({
      total: 3,
      limit: 2,
      offset: 0,
      hasMore: true,
      nextOffset: 2,
    });
    expect(pageOne.items.map((item) => item.food.id)).toEqual(['food-2', 'food-3']);
    expect(pageTwo).toMatchObject({
      total: 3,
      limit: 2,
      offset: 2,
      hasMore: false,
      nextOffset: null,
    });
    expect(pageTwo.items.map((item) => item.food.id)).toEqual(['food-1']);

    const beyond = searchFoodCatalogue(index, { limit: 2, offset: 10 });
    expect(beyond.items).toEqual([]);
    expect(beyond.total).toBe(3);
    expect(beyond.hasMore).toBe(false);
    expect(beyond.nextOffset).toBeNull();
  });

  it('rejects invalid pagination parameters predictably', () => {
    const index = makeIndex();

    expect(() => searchFoodCatalogue(index, { limit: 0 })).toThrow(RangeError);
    expect(() => searchFoodCatalogue(index, { limit: -1 })).toThrow(RangeError);
    expect(() => searchFoodCatalogue(index, { limit: 1.5 })).toThrow(RangeError);
    expect(() => searchFoodCatalogue(index, { limit: 101 })).toThrow(RangeError);
    expect(() => searchFoodCatalogue(index, { offset: -1 })).toThrow(RangeError);
    expect(() => searchFoodCatalogue(index, { offset: 1.2 })).toThrow(RangeError);
  });

  it('retrieves canonical items by id and preserves duplicate source record IDs', () => {
    const secondFoundation = makeEntry({
      sourceRecord: {
        recordId: 'record-3',
        sourceRecordId: '54321',
      },
      profile: {
        id: 'profile-3',
        origin: externalOrigin('usda_fdc_foundation', '2026-10-29', '54321'),
      },
    });
    const index = buildFoodCatalogueSearchIndex(
      [...riceEntries(), secondFoundation],
      { policies: ACCEPTED_POLICIES },
    );
    const item = getFoodCatalogueItem(index, 'food-1');

    expect(item?.sources.map((source) => source.sourceRecord.recordId)).toEqual([
      'record-1',
      'record-2',
      'record-3',
    ]);
    expect(getFoodCatalogueItem(index, 'food-2')).toBeNull();
    expect(getFoodCatalogueItem(index, '  food-1  ')).toBeNull();
  });
});
