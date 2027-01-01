import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  authGetSession: vi.fn(),
  from: vi.fn(),
}));

vi.mock('@/lib/supabase/client', () => ({
  supabase: {
    auth: { getSession: mocks.authGetSession },
    from: mocks.from,
  },
}));

import { DEFAULT_SOURCE_LICENCE_POLICIES } from '@/services/food-catalogue/food-catalogue.constants';
import {
  PUBLISHED_FOOD_CATALOGUE_ENTRIES,
  PUBLISHED_SOURCE_LICENCE_POLICIES,
} from '@/services/food-catalogue/food-catalogue.published.generated';
import { buildFoodCatalogueSearchIndex } from '@/services/food-catalogue/food-catalogue.search';
import type {
  CatalogueSearchEntry,
  CanonicalFood,
  ExternalFoodSourceId,
  ExternalMetadataOrigin,
  ExternalSourceRecord,
  MetadataOrigin,
  NutrientValues,
  NutritionProfile,
  SourceLicencePolicy,
  StandardPortion,
} from '@/services/food-catalogue/food-catalogue.types';
import { FoodLoggingError } from '@/services/food-logging/food-logging.calculation';
import { createFoodLogRepository } from '@/services/food-logging/food-logging.repository';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_USER_ID = '22222222-2222-4222-8222-222222222222';
const DATE = '2026-12-28';
const TABLE = 'user_food_logs';

type Row = Record<string, any>;
type Operation = {
  table: string;
  action: string;
  payload?: unknown;
  filters: [string, unknown][];
};

function clone<T>(value: T): T {
  if (value === undefined) return value;
  return JSON.parse(JSON.stringify(value));
}

function createFakeDatabase() {
  const tables = new Map<string, Row[]>();
  const operations: Operation[] = [];

  function rows(table: string): Row[] {
    if (!tables.has(table)) tables.set(table, []);
    return tables.get(table)!;
  }

  function from(table: string) {
    const state: {
      action: 'select' | 'insert' | 'update' | 'delete';
      payload?: any;
      filters: [string, unknown][];
      orders: { column: string; ascending: boolean }[];
    } = {
      action: 'select',
      filters: [],
      orders: [],
    };

    function matches(row: Row): boolean {
      return state.filters.every(([column, value]) => row[column] === value);
    }

    function execute(): { data: Row[]; error: unknown } {
      operations.push({
        table,
        action: state.action,
        payload: clone(state.payload),
        filters: clone(state.filters),
      });

      if (state.action === 'select') {
        const selected = rows(table)
          .filter(matches)
          .map((row) => clone(row));
        for (const order of [...state.orders].reverse()) {
          selected.sort((left, right) => {
            const a = left[order.column];
            const b = right[order.column];
            if (a === b) return 0;
            const result = a < b ? -1 : 1;
            return order.ascending ? result : -result;
          });
        }
        return { data: selected, error: null };
      }

      if (state.action === 'insert') {
        const payloads = Array.isArray(state.payload)
          ? state.payload
          : [state.payload];
        const inserted: Row[] = [];
        for (const payload of payloads) {
          const row = clone(payload);
          const uniqueKeys: Record<string, string[]> = {
            user_food_logs: ['user_id', 'log_id'],
            user_personal_foods: ['user_id', 'food_id'],
            user_custom_portions: ['user_id', 'portion_id'],
          };
          const keyColumns = uniqueKeys[table] ?? ['user_id'];
          if (
            rows(table).some((existing) =>
              keyColumns.every((column) => existing[column] === row[column]),
            )
          ) {
            return {
              data: [],
              error: {
                code: '23505',
                message: 'duplicate key value violates unique constraint',
              },
            };
          }
          row.created_at = row.created_at ?? '2026-12-28T00:00:00.000Z';
          row.updated_at = row.updated_at ?? '2026-12-28T00:00:00.000Z';
          rows(table).push(row);
          inserted.push(clone(row));
        }
        return { data: inserted, error: null };
      }

      if (state.action === 'update') {
        const updated: Row[] = [];
        for (const row of rows(table)) {
          if (!matches(row)) continue;
          Object.assign(row, clone(state.payload));
          row.updated_at = '2026-12-28T00:01:00.000Z';
          updated.push(clone(row));
        }
        return { data: updated, error: null };
      }

      const removed: Row[] = [];
      const remaining: Row[] = [];
      for (const row of rows(table)) {
        if (matches(row)) removed.push(clone(row));
        else remaining.push(row);
      }
      tables.set(table, remaining);
      return { data: removed, error: null };
    }

    const builder: Record<string, any> = {
      select: () => builder,
      insert: (payload: unknown) => {
        state.action = 'insert';
        state.payload = payload;
        return builder;
      },
      update: (payload: unknown) => {
        state.action = 'update';
        state.payload = payload;
        return builder;
      },
      delete: () => {
        state.action = 'delete';
        return builder;
      },
      eq: (column: string, value: unknown) => {
        state.filters.push([column, value]);
        return builder;
      },
      order: (column: string, options?: { ascending?: boolean }) => {
        state.orders.push({
          column,
          ascending: options?.ascending !== false,
        });
        return builder;
      },
      single: () => {
        const result = execute();
        if (result.error) return Promise.resolve(result);
        if (result.data.length !== 1) {
          return Promise.resolve({
            data: null,
            error: { message: 'expected exactly one row' },
          });
        }
        return Promise.resolve({
          data: result.data[0],
          error: null,
        });
      },
      maybeSingle: () => {
        const result = execute();
        if (result.error) return Promise.resolve(result);
        return Promise.resolve({
          data: result.data[0] ?? null,
          error: null,
        });
      },
      then: (
        onFulfilled?: (value: unknown) => unknown,
        onRejected?: (reason: unknown) => unknown,
      ) => {
        const result = execute();
        return Promise.resolve({
          data: result.data,
          error: result.error,
        }).then(onFulfilled, onRejected);
      },
    };
    return builder;
  }

  return {
    from,
    operations,
    rows,
    seed(table: string, row: Row) {
      rows(table).push(clone(row));
    },
  };
}

let database: ReturnType<typeof createFakeDatabase>;

const ACCEPTED_POLICIES: readonly SourceLicencePolicy[] =
  DEFAULT_SOURCE_LICENCE_POLICIES.map((policy) =>
    policy.sourceId === 'elixer_authored'
      ? policy
      : { ...policy, acceptanceStatus: 'accepted' as const },
  );

const ELIXER_ORIGIN: MetadataOrigin = {
  kind: 'elixer_authored',
  authoredVersion: '2026-12-25',
  licenceId: 'ELIXER-INTERNAL',
};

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
  overrides: Partial<ExternalSourceRecord> & { provenance?: unknown } = {},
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
  } as ExternalSourceRecord;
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
    sourceRecord?: Partial<ExternalSourceRecord> & { provenance?: unknown };
    profile?: Partial<NutritionProfile>;
    standardPortions?: StandardPortion[];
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
    aliases: [],
    standardPortions: options.standardPortions ?? [],
    published: options.published ?? true,
  };
}

function foundationRiceEntry(): CatalogueSearchEntry {
  return makeEntry({
    sourceRecord: {
      recordId: 'record-1',
      sourceRecordId: '12345',
      provenance: {
        archiveSha256: 'a'.repeat(64),
        sourceDataset: 'Foundation Foods',
      },
    },
    standardPortions: [makePortion()],
  });
}

function srRiceEntry(): CatalogueSearchEntry {
  return makeEntry({
    sourceRecord: {
      recordId: 'record-2',
      sourceId: 'usda_fdc_sr_legacy',
      sourceVersion: '2018-04',
      sourceRecordId: '45678',
      originalName: 'Rice, cooked',
      mapping: { status: 'mapped', canonicalFoodId: 'food-1' },
      provenance: {
        archiveSha256: 'b'.repeat(64),
        sourceDataset: 'SR Legacy',
      },
    },
    profile: {
      id: 'profile-2',
      origin: externalOrigin('usda_fdc_sr_legacy', '2018-04', '45678'),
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
        id: 'sr-portion-1',
        label: '1 cup',
        measurement: { amount: 158, unit: 'g' },
        origin: externalOrigin('usda_fdc_sr_legacy', '2018-04', '45678'),
      }),
    ],
  });
}

function zeroFibreEntry(): CatalogueSearchEntry {
  return makeEntry({
    food: {
      id: 'food-2',
      displayName: 'Zeros, cooked',
      category: 'vegetables',
      foodKind: 'cooked',
      preparationState: 'cooked',
    },
    sourceRecord: {
      recordId: 'record-3',
      sourceRecordId: '33333',
      mapping: { status: 'mapped', canonicalFoodId: 'food-2' },
    },
    profile: {
      id: 'profile-3',
      canonicalFoodId: 'food-2',
      origin: externalOrigin('usda_fdc_foundation', '2026-10-29', '33333'),
      values: {
        energy_kcal: 130,
        protein: 2.69,
        carbohydrate: 28.17,
        fat: 0.28,
        fibre: 0,
        sugar: 0.05,
        saturated_fat: 0.077,
        sodium: 1,
      },
    },
  });
}

function portionQuantityEntry(): CatalogueSearchEntry {
  return makeEntry({
    profile: {
      values: foundationValues({ energy_kcal: 100 }),
    },
    standardPortions: [
      makePortion({
        id: 'portion-24',
        label: '1 serving',
        measurement: { amount: 24, unit: 'g' },
      }),
    ],
  });
}

function makeIndex(entries: CatalogueSearchEntry[]) {
  return buildFoodCatalogueSearchIndex(entries, {
    policies: ACCEPTED_POLICIES,
  });
}

function makeRepository(entries = [foundationRiceEntry(), srRiceEntry()]) {
  return createFoodLogRepository(makeIndex(entries));
}

function expectFoodLoggingError(code: string) {
  return expect.objectContaining({ name: 'FoodLoggingError', code });
}

beforeEach(() => {
  vi.clearAllMocks();
  database = createFakeDatabase();
  mocks.from.mockImplementation((table: string) => database.from(table));
  mocks.authGetSession.mockResolvedValue({
    data: { session: { user: { id: USER_ID } } },
    error: null,
  });
});

describe('food log repository authentication and ownership', () => {
  it('requires a signed-in session before querying the database', async () => {
    mocks.authGetSession.mockResolvedValue({
      data: { session: null },
      error: null,
    });
    const repo = makeRepository();

    await expect(
      repo.createFoodLog(USER_ID, {
        id: 'log-1',
        date: DATE,
        mealCategory: 'breakfast' as const,
        canonicalFoodId: 'food-1',
        amount: { kind: 'grams', grams: 100 },
      }),
    ).rejects.toThrow(/signed[- ]in/i);
    expect(database.operations).toHaveLength(0);
  });

  it('rejects session lookup errors before querying the database', async () => {
    mocks.authGetSession.mockResolvedValue({
      data: { session: null },
      error: new Error('session unavailable'),
    });
    const repo = makeRepository();

    await expect(repo.getFoodLogsByDate(USER_ID, DATE)).rejects.toThrow(
      /session unavailable/i,
    );
    expect(database.operations).toHaveLength(0);
  });

  it('rejects a mismatched user for every operation before querying', async () => {
    mocks.authGetSession.mockResolvedValue({
      data: { session: { user: { id: OTHER_USER_ID } } },
      error: null,
    });
    const repo = makeRepository();

    await expect(
      repo.createFoodLog(USER_ID, {
        id: 'log-1',
        date: DATE,
        mealCategory: 'breakfast' as const,
        canonicalFoodId: 'food-1',
        amount: { kind: 'grams', grams: 100 },
      }),
    ).rejects.toThrow(/own food logs/i);
    await expect(repo.getFoodLogsByDate(USER_ID, DATE)).rejects.toThrow(
      /own food logs/i,
    );
    await expect(
      repo.updateFoodLog(USER_ID, 'log-1', { date: DATE }),
    ).rejects.toThrow(/own food logs/i);
    await expect(repo.deleteFoodLog(USER_ID, 'log-1')).rejects.toThrow(
      /own food logs/i,
    );
    await expect(repo.getDailyNutritionSummary(USER_ID, DATE)).rejects.toThrow(
      /own food logs/i,
    );
    expect(database.operations).toHaveLength(0);
  });

  it('scopes reads, updates, deletes and summaries to the authenticated owner', async () => {
    const repo = makeRepository();
    const input = {
      id: 'shared-log',
      date: DATE,
      mealCategory: 'breakfast' as const,
      canonicalFoodId: 'food-1',
      amount: { kind: 'grams' as const, grams: 100 },
    };
    await repo.createFoodLog(USER_ID, input);

    mocks.authGetSession.mockResolvedValue({
      data: { session: { user: { id: OTHER_USER_ID } } },
      error: null,
    });
    await repo.createFoodLog(OTHER_USER_ID, input);

    mocks.authGetSession.mockResolvedValue({
      data: { session: { user: { id: USER_ID } } },
      error: null,
    });
    const ownLogs = await repo.getFoodLogsByDate(USER_ID, DATE);
    expect(ownLogs.map((entry) => entry.id)).toEqual(['shared-log']);
    expect(
      database.operations
        .filter((operation) => operation.action === 'select')
        .every((operation) =>
          operation.filters.some(
            ([column, value]) => column === 'user_id' && value === USER_ID,
          ),
        ),
    ).toBe(true);

    await expect(
      repo.deleteFoodLog(USER_ID, 'missing-shared-log'),
    ).rejects.toThrow(FoodLoggingError);

    mocks.authGetSession.mockResolvedValue({
      data: { session: { user: { id: OTHER_USER_ID } } },
      error: null,
    });
    const otherLogs = await repo.getFoodLogsByDate(OTHER_USER_ID, DATE);
    expect(otherLogs).toHaveLength(1);
    expect(otherLogs[0].id).toBe('shared-log');

    mocks.authGetSession.mockResolvedValue({
      data: { session: { user: { id: USER_ID } } },
      error: null,
    });
    const summary = await repo.getDailyNutritionSummary(USER_ID, DATE);
    expect(summary.logIds).toEqual(['shared-log']);
  });
});

describe('food log repository create and retrieval', () => {
  it('persists the selected source snapshot and nutrients', async () => {
    const repo = makeRepository([zeroFibreEntry()]);
    const input = {
      id: 'log-1',
      date: DATE,
      mealCategory: 'breakfast' as const,
      canonicalFoodId: 'food-2',
      amount: { kind: 'grams' as const, grams: 100 },
    };
    const before = clone(input);

    const created = await repo.createFoodLog(USER_ID, input);

    expect(input).toEqual(before);
    expect(created.id).toBe('log-1');
    expect(created.date).toBe(DATE);
    expect(created.revision).toBe(1);
    expect(created.food.id).toBe('food-2');
    expect(created.sourceRecord.recordId).toBe('record-3');
    expect(created.profile.id).toBe('profile-3');
    expect(created.nutrients).toEqual({
      energy_kcal: 130,
      protein: 2.69,
      carbohydrate: 28.17,
      fat: 0.28,
      fibre: 0,
      sugar: 0.05,
      saturated_fat: 0.077,
      sodium: 1,
    });
    expect(created.nutrients.fibre).toBe(0);
    expect(Object.isFrozen(created)).toBe(true);
    expect(Object.isFrozen(created.nutrients)).toBe(true);

    const insert = database.operations.find(
      (operation) => operation.action === 'insert',
    );
    expect(insert?.table).toBe(TABLE);
    expect(insert?.payload).toMatchObject({
      user_id: USER_ID,
      log_id: 'log-1',
      log_date: DATE,
      revision: 1,
      canonical_food_id: 'food-2',
      source_record_id: 'record-3',
      source_id: 'usda_fdc_foundation',
      source_version: '2026-10-29',
      profile_id: 'profile-3',
      amount_kind: 'grams',
      amount_quantity: 100,
      amount_unit: 'g',
      amount_portion_id: null,
    });
    expect((insert?.payload as Row).nutrients.fibre).toBe(0);
  });

  it('preserves null as missing and source record identity in snapshots', async () => {
    const repo = makeRepository();
    const created = await repo.createFoodLog(USER_ID, {
      id: 'log-1',
      date: DATE,
      mealCategory: 'breakfast' as const,
      canonicalFoodId: 'food-1',
      amount: { kind: 'grams', grams: 100 },
    });

    expect(created.nutrients.fibre).toBeNull();
    expect(created.nutrients.sugar).toBe(0);
    expect(created.sourceRecord).toMatchObject({
      recordId: 'record-1',
      sourceId: 'usda_fdc_foundation',
      sourceVersion: '2026-10-29',
      sourceRecordId: '12345',
      licenceId: 'CC0-1.0',
    });

    const [loaded] = await repo.getFoodLogsByDate(USER_ID, DATE);
    expect(loaded.nutrients.fibre).toBeNull();
    expect(loaded.nutrients.sugar).toBe(0);
    expect(loaded.sourceRecord).toEqual(created.sourceRecord);
  });

  it('prefers an approved Foundation profile and its portion when both profiles are available', async () => {
    const repo = makeRepository();
    const created = await repo.createFoodLog(USER_ID, {
      id: 'log-portion',
      date: DATE,
      mealCategory: 'breakfast' as const,
      canonicalFoodId: 'food-1',
      amount: { kind: 'portion', portionId: 'portion-1' },
    });

    expect(created.sourceRecord).toMatchObject({
      recordId: 'record-1',
      sourceId: 'usda_fdc_foundation',
      sourceVersion: '2026-10-29',
    });
    expect(created.profile.id).toBe('profile-1');
    expect(created.amount).toEqual({
      kind: 'portion',
      portionId: 'portion-1',
      label: '1 bowl',
      quantity: 1,
      measurement: { amount: 180, unit: 'g' },
    });
    expect(created.nutrients).toEqual({
      energy_kcal: 234,
      protein: 4.86,
      carbohydrate: 50.76,
      fat: 0.54,
      fibre: null,
      sugar: 0,
      saturated_fat: null,
      sodium: null,
    });

    const insert = database.operations.find(
      (operation) => operation.action === 'insert',
    );
    expect(insert?.payload).toMatchObject({
      amount_kind: 'portion',
      amount_quantity: 180,
      amount_unit: 'g',
      amount_portion_id: 'portion-1',
    });
  });

  it('falls back to an approved SR Legacy profile and its standard portion when no Foundation profile is available', async () => {
    const repo = makeRepository([srRiceEntry()]);
    const created = await repo.createFoodLog(USER_ID, {
      id: 'log-sr-portion',
      date: DATE,
      mealCategory: 'breakfast' as const,
      canonicalFoodId: 'food-1',
      amount: { kind: 'portion', portionId: 'sr-portion-1' },
    });

    expect(created.sourceRecord).toMatchObject({
      recordId: 'record-2',
      sourceId: 'usda_fdc_sr_legacy',
      sourceVersion: '2018-04',
    });
    expect(created.profile.id).toBe('profile-2');
    expect(created.amount).toEqual({
      kind: 'portion',
      portionId: 'sr-portion-1',
      label: '1 cup',
      quantity: 1,
      measurement: { amount: 158, unit: 'g' },
    });
    expect(created.nutrients).toEqual({
      energy_kcal: 194.34,
      protein: 3.95,
      carbohydrate: 42.818,
      fat: 0.316,
      fibre: 1.896,
      sugar: 0,
      saturated_fat: 0.158,
      sodium: 7.9,
    });

    const insert = database.operations.find(
      (operation) => operation.action === 'insert',
    );
    expect(insert?.payload).toMatchObject({
      amount_kind: 'portion',
      amount_quantity: 158,
      amount_unit: 'g',
      amount_portion_id: 'sr-portion-1',
    });
    expect((insert?.payload as Row).standard_portions).toEqual([
      expect.objectContaining({ id: 'sr-portion-1', label: '1 cup' }),
    ]);
  });

  it('persists meal category and portion quantity and returns scaled totals', async () => {
    const repo = makeRepository([portionQuantityEntry()]);
    const created = await repo.createFoodLog(USER_ID, {
      id: 'log-portion-qty',
      date: DATE,
      mealCategory: 'post_dinner',
      canonicalFoodId: 'food-1',
      amount: { kind: 'portion', portionId: 'portion-24', quantity: 5 },
    });

    expect(created.mealCategory).toBe('post_dinner');
    expect(created.amount).toEqual({
      kind: 'portion',
      portionId: 'portion-24',
      label: '1 serving',
      quantity: 5,
      measurement: { amount: 24, unit: 'g' },
    });
    expect(created.nutrients.energy_kcal).toBe(120);

    const insert = database.operations.find(
      (operation) => operation.action === 'insert',
    );
    expect(insert?.payload).toMatchObject({
      meal_category: 'post_dinner',
      amount_kind: 'portion',
      amount_quantity: 120,
      amount_unit: 'g',
      amount_portion_id: 'portion-24',
      portion_quantity: 5,
    });

    const categoryOnly = await repo.updateFoodLog(
      USER_ID,
      'log-portion-qty',
      { mealCategory: 'breakfast' },
    );
    expect(categoryOnly.mealCategory).toBe('breakfast');
    expect(categoryOnly.amount).toEqual(created.amount);
    expect(categoryOnly.nutrients).toEqual(created.nutrients);
    expect(categoryOnly.revision).toBe(2);
  });

  it('maps legacy rows without category or portion quantity and keeps them editable', async () => {
    const repo = makeRepository();
    const created = await repo.createFoodLog(USER_ID, {
      id: 'log-legacy-row',
      date: DATE,
      mealCategory: 'breakfast',
      canonicalFoodId: 'food-1',
      amount: { kind: 'portion', portionId: 'portion-1' },
    });
    const row = database.rows(TABLE)[0];
    delete row.meal_category;
    delete row.portion_quantity;
    delete row.amount.quantity;

    const [legacy] = await repo.getFoodLogsByDate(USER_ID, DATE);
    expect(legacy.id).toBe(created.id);
    expect(legacy.mealCategory).toBeNull();
    expect(legacy.amount).toEqual({
      kind: 'portion',
      portionId: 'portion-1',
      label: '1 bowl',
      quantity: 1,
      measurement: { amount: 180, unit: 'g' },
    });

    const edited = await repo.updateFoodLog(USER_ID, created.id, {
      mealCategory: 'dinner',
    });
    expect(edited.mealCategory).toBe('dinner');
    expect(edited.amount).toEqual(legacy.amount);
    expect(edited.revision).toBe(2);
  });

  it('rejects a duplicate log id without overwriting the original', async () => {
    const repo = makeRepository();
    const input = {
      id: 'log-1',
      date: DATE,
      mealCategory: 'breakfast' as const,
      canonicalFoodId: 'food-1',
      amount: { kind: 'grams' as const, grams: 100 },
    };
    const first = await repo.createFoodLog(USER_ID, input);

    await expect(
      repo.createFoodLog(USER_ID, {
        ...input,
        amount: { kind: 'grams', grams: 200 },
      }),
    ).rejects.toMatchObject(expectFoodLoggingError('DUPLICATE_LOG_ID'));

    const [stored] = await repo.getFoodLogsByDate(USER_ID, DATE);
    expect(stored).toEqual(first);
    expect(database.rows(TABLE)).toHaveLength(1);
  });

  it('rejects invalid references, dates, amounts and portions before inserting', async () => {
    const repo = makeRepository();
    const base = {
      id: 'log-1',
      date: DATE,
      mealCategory: 'breakfast' as const,
      canonicalFoodId: 'food-1',
      amount: { kind: 'grams' as const, grams: 100 },
    };

    await expect(
      repo.createFoodLog(USER_ID, { ...base, canonicalFoodId: 'missing' }),
    ).rejects.toMatchObject(expectFoodLoggingError('INVALID_FOOD_REFERENCE'));
    await expect(
      makeRepository([]).createFoodLog(USER_ID, base),
    ).rejects.toMatchObject(expectFoodLoggingError('INVALID_FOOD_REFERENCE'));
    await expect(
      repo.createFoodLog(USER_ID, { ...base, date: '2026-02-30' }),
    ).rejects.toMatchObject(expectFoodLoggingError('INVALID_DATE'));
    await expect(
      repo.createFoodLog(USER_ID, {
        ...base,
        amount: { kind: 'grams', grams: 0 },
      }),
    ).rejects.toMatchObject(expectFoodLoggingError('INVALID_AMOUNT'));
    await expect(
      repo.createFoodLog(USER_ID, {
        ...base,
        amount: { kind: 'portion', portionId: 'missing-portion' },
      }),
    ).rejects.toMatchObject(expectFoodLoggingError('INVALID_PORTION'));
    await expect(
      repo.createFoodLog(USER_ID, {
        ...base,
        mealCategory: 'snack' as never,
      }),
    ).rejects.toMatchObject(expectFoodLoggingError('INVALID_MEAL_CATEGORY'));
    await expect(
      repo.updateFoodLog(USER_ID, 'log-1', {
        mealCategory: 'snack' as never,
      }),
    ).rejects.toMatchObject(expectFoodLoggingError('INVALID_MEAL_CATEGORY'));

    expect(
      database.operations.filter((operation) => operation.action === 'insert'),
    ).toHaveLength(0);
  });

  it('lists logs by owner and date in deterministic order', async () => {
    const repo = makeRepository();
    const base = {
      date: DATE,
      mealCategory: 'breakfast' as const,
      canonicalFoodId: 'food-1',
      amount: { kind: 'grams' as const, grams: 100 },
    };
    await repo.createFoodLog(USER_ID, { ...base, id: 'log-b' });
    await repo.createFoodLog(USER_ID, { ...base, id: 'log-a' });
    await repo.createFoodLog(USER_ID, {
      ...base,
      id: 'log-other-day',
      date: '2026-12-29',
    });

    mocks.authGetSession.mockResolvedValue({
      data: { session: { user: { id: OTHER_USER_ID } } },
      error: null,
    });
    await repo.createFoodLog(OTHER_USER_ID, {
      ...base,
      id: 'log-other-user',
    });

    mocks.authGetSession.mockResolvedValue({
      data: { session: { user: { id: USER_ID } } },
      error: null,
    });
    const logs = await repo.getFoodLogsByDate(USER_ID, DATE);

    expect(logs.map((entry) => entry.id)).toEqual(['log-a', 'log-b']);
    expect(
      database.operations.at(-1)?.filters,
    ).toEqual([
      ['user_id', USER_ID],
      ['log_date', DATE],
    ]);
  });

  it('rejects malformed persisted snapshots', async () => {
    const repo = makeRepository();
    await repo.createFoodLog(USER_ID, {
      id: 'log-1',
      date: DATE,
      mealCategory: 'breakfast' as const,
      canonicalFoodId: 'food-1',
      amount: { kind: 'grams', grams: 100 },
    });
    const row = database.rows(TABLE)[0];
    delete row.nutrients.fibre;

    await expect(repo.getFoodLogsByDate(USER_ID, DATE)).rejects.toThrow(
      /persisted food log|nutrient/i,
    );
  });
});

describe('food log repository update and delete', () => {
  it('recalculates updated amounts from the persisted snapshot, not a newer catalogue', async () => {
    const created = await makeRepository().createFoodLog(USER_ID, {
      id: 'log-1',
      date: DATE,
      mealCategory: 'breakfast' as const,
      canonicalFoodId: 'food-1',
      amount: { kind: 'grams', grams: 100 },
    });

    const changedEntry = makeEntry({
      sourceRecord: {
        recordId: 'record-1',
        sourceRecordId: '12345',
        provenance: {
          archiveSha256: 'a'.repeat(64),
          sourceDataset: 'Foundation Foods',
        },
      },
      profile: {
        values: foundationValues({ energy_kcal: 999, protein: 99 }),
      },
      standardPortions: [makePortion()],
    });
    const changedRepo = createFoodLogRepository(makeIndex([changedEntry]));
    const updated = await changedRepo.updateFoodLog(USER_ID, 'log-1', {
      amount: { kind: 'grams', grams: 200 },
    });

    expect(updated.revision).toBe(2);
    expect(updated.nutrients).toEqual({
      ...created.nutrients,
      energy_kcal: 260,
      protein: 5.4,
      carbohydrate: 56.4,
      fat: 0.6,
    });
    expect(updated.profile).toEqual(created.profile);
    expect(updated.sourceRecord).toEqual(created.sourceRecord);
    expect(updated.food).toEqual(created.food);

    const update = database.operations.find(
      (operation) => operation.action === 'update',
    );
    expect(Object.keys(update?.payload as object).sort()).toEqual([
      'amount',
      'amount_kind',
      'amount_portion_id',
      'amount_quantity',
      'amount_unit',
      'custom_portion',
      'log_date',
      'meal_category',
      'nutrients',
      'portion_quantity',
      'revision',
    ]);
    expect((update?.payload as Row).log_date).toBe(DATE);
    expect((update?.payload as Row).nutrients.energy_kcal).toBe(260);
    const stored = database.rows(TABLE)[0];
    expect(stored.profile.values.energy_kcal).toBe(130);
  });

  it('keeps an existing SR Legacy snapshot and source when Foundation later becomes available', async () => {
    const srOnlyRepo = makeRepository([srRiceEntry()]);
    const original = await srOnlyRepo.createFoodLog(USER_ID, {
      id: 'log-legacy',
      date: DATE,
      mealCategory: 'breakfast' as const,
      canonicalFoodId: 'food-1',
      amount: { kind: 'grams', grams: 100 },
    });
    expect(original.sourceRecord.sourceId).toBe('usda_fdc_sr_legacy');
    expect(original.profile.id).toBe('profile-2');

    const newerCatalogueRepo = makeRepository([
      foundationRiceEntry(),
      srRiceEntry(),
    ]);
    const beforeEdit = await newerCatalogueRepo.getFoodLogsByDate(USER_ID, DATE);
    expect(beforeEdit).toEqual([original]);
    expect(beforeEdit[0].sourceRecord).toEqual(original.sourceRecord);
    expect(beforeEdit[0].nutrients).toEqual(original.nutrients);

    const updated = await newerCatalogueRepo.updateFoodLog(USER_ID, 'log-legacy', {
      amount: { kind: 'grams', grams: 200 },
    });

    expect(updated.sourceRecord).toEqual(original.sourceRecord);
    expect(updated.profile).toEqual(original.profile);
    expect(updated.food).toEqual(original.food);
    expect(updated.sourceRecord.sourceId).toBe('usda_fdc_sr_legacy');
    expect(updated.nutrients.energy_kcal).toBe(246);
    expect(original.nutrients.energy_kcal).toBe(123);
    const afterEdit = await newerCatalogueRepo.getFoodLogsByDate(USER_ID, DATE);
    expect(afterEdit[0].sourceRecord).toEqual(original.sourceRecord);
    expect(afterEdit[0].profile).toEqual(original.profile);
    expect(database.operations.filter((operation) => operation.action === 'insert')).toHaveLength(1);
  });

  it('supports date-only updates without changing the amount or nutrients', async () => {
    const repo = makeRepository();
    const created = await repo.createFoodLog(USER_ID, {
      id: 'log-1',
      date: DATE,
      mealCategory: 'breakfast' as const,
      canonicalFoodId: 'food-1',
      amount: { kind: 'grams', grams: 100 },
    });

    const updated = await repo.updateFoodLog(USER_ID, 'log-1', {
      date: '2026-12-29',
    });

    expect(updated.date).toBe('2026-12-29');
    expect(updated.revision).toBe(2);
    expect(updated.amount).toEqual(created.amount);
    expect(updated.nutrients).toEqual(created.nutrients);
    expect(created.date).toBe(DATE);
    expect(await repo.getFoodLogsByDate(USER_ID, DATE)).toEqual([]);
    const [moved] = await repo.getFoodLogsByDate(USER_ID, '2026-12-29');
    expect(moved.date).toBe('2026-12-29');
  });

  it('rejects missing, empty or invalid updates and deletes', async () => {
    const repo = makeRepository();

    await expect(
      repo.updateFoodLog(USER_ID, 'log-1', {}),
    ).rejects.toMatchObject(expectFoodLoggingError('EMPTY_LOG_UPDATE'));
    await expect(
      repo.updateFoodLog(USER_ID, 'log-1', { date: 'not-a-date' }),
    ).rejects.toMatchObject(expectFoodLoggingError('INVALID_DATE'));
    await expect(
      repo.updateFoodLog(USER_ID, 'missing', { date: DATE }),
    ).rejects.toMatchObject(expectFoodLoggingError('LOG_NOT_FOUND'));
    await expect(
      repo.deleteFoodLog(USER_ID, 'missing'),
    ).rejects.toMatchObject(expectFoodLoggingError('LOG_NOT_FOUND'));
    await expect(
      repo.deleteFoodLog(USER_ID, '   '),
    ).rejects.toMatchObject(expectFoodLoggingError('INVALID_LOG_ID'));
  });

  it('deletes only the owner log and returns the removed snapshot', async () => {
    const repo = makeRepository();
    const created = await repo.createFoodLog(USER_ID, {
      id: 'log-1',
      date: DATE,
      mealCategory: 'breakfast' as const,
      canonicalFoodId: 'food-1',
      amount: { kind: 'grams', grams: 100 },
    });
    await repo.createFoodLog(USER_ID, {
      id: 'log-2',
      date: DATE,
      mealCategory: 'breakfast' as const,
      canonicalFoodId: 'food-1',
      amount: { kind: 'grams', grams: 50 },
    });

    const removed = await repo.deleteFoodLog(USER_ID, 'log-1');

    expect(removed).toEqual(created);
    expect(await repo.getFoodLogsByDate(USER_ID, DATE)).toHaveLength(1);
    expect(database.rows(TABLE).map((row) => row.log_id)).toEqual(['log-2']);
    const deleteOperation = database.operations.find(
      (operation) => operation.action === 'delete',
    );
    expect(deleteOperation?.filters).toEqual([
      ['user_id', USER_ID],
      ['log_id', 'log-1'],
    ]);
  });
});

describe('food log repository with generated signed catalogue', () => {
  it('persists, updates, summarizes and deletes all four signed foods from their snapshots', async () => {
    const generatedIndex = buildFoodCatalogueSearchIndex(
      PUBLISHED_FOOD_CATALOGUE_ENTRIES,
      { policies: PUBLISHED_SOURCE_LICENCE_POLICIES },
    );
    const repo = createFoodLogRepository(generatedIndex);
    const rawBeansId = 'canonical-food:21a8f8cca34d8aadcfe30e22';
    const breadId = 'canonical-food:25177813833b88240360c8ca';
    const beefId = 'canonical-food:91e2710cb394893d972b7449';
    const cannedBeansId = 'canonical-food:d4929fa1e86a3bec75835d8b';

    const rawBeans = await repo.createFoodLog(USER_ID, {
      id: 'log-raw-beans',
      date: DATE,
      mealCategory: 'breakfast' as const,
      canonicalFoodId: rawBeansId,
      amount: { kind: 'grams', grams: 100 },
    });
    const bread = await repo.createFoodLog(USER_ID, {
      id: 'log-bread',
      date: DATE,
      mealCategory: 'breakfast' as const,
      canonicalFoodId: breadId,
      amount: {
        kind: 'portion',
        portionId:
          'standard-portion:canonical-food:25177813833b88240360c8ca:usda_fdc_foundation:2026-10-29:335240:121952',
      },
    });
    const beef = await repo.createFoodLog(USER_ID, {
      id: 'log-beef',
      date: DATE,
      mealCategory: 'breakfast' as const,
      canonicalFoodId: beefId,
      amount: { kind: 'grams', grams: 100 },
    });
    const cannedBeans = await repo.createFoodLog(USER_ID, {
      id: 'log-canned-beans',
      date: DATE,
      mealCategory: 'breakfast' as const,
      canonicalFoodId: cannedBeansId,
      amount: {
        kind: 'portion',
        portionId:
          'standard-portion:canonical-food:d4929fa1e86a3bec75835d8b:usda_fdc_foundation:2026-10-29:321611:118859',
      },
    });

    expect(rawBeans.sourceRecord.sourceId).toBe('usda_fdc_foundation');
    expect(rawBeans.nutrients).toMatchObject({
      energy_kcal: 33.568,
      protein: 1.969,
      carbohydrate: 7.412,
      fat: 0.275,
      fibre: 3.011,
    });
    expect(bread.amount).toEqual({
      kind: 'portion',
      portionId:
        'standard-portion:canonical-food:25177813833b88240360c8ca:usda_fdc_foundation:2026-10-29:335240:121952',
      label: 'Serving',
      quantity: 1,
      measurement: { amount: 32.1, unit: 'g' },
    });
    expect(bread.nutrients).toMatchObject({
      energy_kcal: 81.534,
      protein: 3.948,
      carbohydrate: 13.835,
      fat: 1.14,
      fibre: 1.926,
    });
    expect(beef.nutrients.fibre).toBeNull();
    expect(beef.nutrients.sugar).toBeNull();
    expect(cannedBeans.sourceRecord.sourceId).toBe('usda_fdc_foundation');
    expect(cannedBeans.amount).toMatchObject({
      kind: 'portion',
      label: 'drained',
      quantity: 1,
      measurement: { amount: 129, unit: 'g' },
    });
    expect(cannedBeans.nutrients).toMatchObject({
      energy_kcal: 25.8,
      protein: 1.342,
      carbohydrate: 5.302,
      fat: 0.503,
      fibre: null,
    });

    const logs = await repo.getFoodLogsByDate(USER_ID, DATE);
    expect(logs.map((entry) => entry.id)).toEqual([
      'log-beef',
      'log-bread',
      'log-canned-beans',
      'log-raw-beans',
    ]);
    expect(await repo.getDailyNutritionSummary(USER_ID, DATE)).toEqual({
      date: DATE,
      logCount: 4,
      logIds: [
        'log-beef',
        'log-bread',
        'log-canned-beans',
        'log-raw-beans',
      ],
      totals: {
        energy_kcal: 388.715,
        protein: 24.79,
        carbohydrate: 26.549,
        fat: 21.358,
        fibre: null,
      },
    });

    const updatedBread = await repo.updateFoodLog(USER_ID, 'log-bread', {
      amount: { kind: 'grams', grams: 64.2 },
    });
    expect(updatedBread.revision).toBe(2);
    expect(updatedBread.food.id).toBe(breadId);
    expect(updatedBread.profile).toEqual(bread.profile);
    expect(updatedBread.sourceRecord).toEqual(bread.sourceRecord);
    expect(updatedBread.nutrients).toMatchObject({
      energy_kcal: 163.068,
      protein: 7.897,
      carbohydrate: 27.67,
      fat: 2.279,
      fibre: 3.852,
    });

    const deleted = await repo.deleteFoodLog(USER_ID, 'log-raw-beans');
    expect(deleted).toEqual(rawBeans);
    expect(
      (await repo.getFoodLogsByDate(USER_ID, DATE)).map((entry) => entry.id),
    ).toEqual(['log-beef', 'log-bread', 'log-canned-beans']);
  });
});

describe('food log repository daily summaries', () => {
  it('aggregates persisted logs with null-versus-zero and rounding semantics', async () => {
    const repo = makeRepository([
      foundationRiceEntry(),
      zeroFibreEntry(),
    ]);
    await repo.createFoodLog(USER_ID, {
      id: 'log-rice',
      date: DATE,
      mealCategory: 'breakfast' as const,
      canonicalFoodId: 'food-1',
      amount: { kind: 'grams', grams: 50 },
    });
    await repo.createFoodLog(USER_ID, {
      id: 'log-zero',
      date: DATE,
      mealCategory: 'breakfast' as const,
      canonicalFoodId: 'food-2',
      amount: { kind: 'grams', grams: 100 },
    });
    await repo.createFoodLog(USER_ID, {
      id: 'log-other-day',
      date: '2026-12-29',
      mealCategory: 'breakfast' as const,
      canonicalFoodId: 'food-1',
      amount: { kind: 'grams', grams: 50 },
    });

    const summary = await repo.getDailyNutritionSummary(USER_ID, DATE);

    expect(summary).toEqual({
      date: DATE,
      logCount: 2,
      logIds: ['log-rice', 'log-zero'],
      totals: {
        energy_kcal: 195,
        protein: 4.04,
        carbohydrate: 42.27,
        fat: 0.43,
        fibre: null,
      },
    });
    expect(summary.totals.fibre).toBeNull();
  });

  it('returns zero totals for a date with no logs', async () => {
    const repo = makeRepository();

    const summary = await repo.getDailyNutritionSummary(USER_ID, DATE);

    expect(summary).toEqual({
      date: DATE,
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
});

describe('custom user food portions repository persistence', () => {
  const customPortion = {
    id: 'custom-portion-1',
    label: '1 bowl',
    weightGrams: 150,
  };

  function customEntry(): CatalogueSearchEntry {
    return makeEntry({
      profile: {
        values: foundationValues({
          energy_kcal: 100,
          protein: 4,
          carbohydrate: 20,
          fat: 2,
        }),
      },
      standardPortions: [],
    });
  }

  it('persists a user custom portion and restores it after restart with scaled nutrition', async () => {
    const repo = makeRepository([customEntry()]);
    const created = await repo.createFoodLog(USER_ID, {
      id: 'log-custom',
      date: DATE,
      mealCategory: 'lunch',
      canonicalFoodId: 'food-1',
      amount: {
        kind: 'portion',
        portionId: customPortion.id,
        quantity: 2,
        customPortion,
      },
    });

    expect(created.customPortion).toEqual(customPortion);
    expect(created.amount).toEqual({
      kind: 'portion',
      portionId: customPortion.id,
      label: '1 bowl',
      quantity: 2,
      measurement: { amount: 150, unit: 'g' },
    });
    expect(created.nutrients.energy_kcal).toBe(300);

    const insert = database.operations.find(
      (operation) => operation.action === 'insert',
    );
    expect(insert?.payload).toMatchObject({
      custom_portion: customPortion,
      amount_kind: 'portion',
      amount_quantity: 300,
      amount_unit: 'g',
      amount_portion_id: customPortion.id,
      portion_quantity: 2,
    });

    const restartedRepo = createFoodLogRepository(
      makeIndex([customEntry()]),
    );
    const restored = await restartedRepo.getFoodLogsByDate(USER_ID, DATE);
    expect(restored).toHaveLength(1);
    expect(restored[0].customPortion).toEqual(customPortion);
    expect(restored[0].amount).toEqual(created.amount);
    expect(restored[0].nutrients).toEqual(created.nutrients);

    const edited = await restartedRepo.updateFoodLog(USER_ID, 'log-custom', {
      mealCategory: 'dinner',
      amount: {
        kind: 'portion',
        portionId: customPortion.id,
        quantity: 3,
        customPortion,
      },
    });
    expect(edited.mealCategory).toBe('dinner');
    expect(edited.customPortion).toEqual(customPortion);
    expect(edited.amount).toEqual({
      kind: 'portion',
      portionId: customPortion.id,
      label: '1 bowl',
      quantity: 3,
      measurement: { amount: 150, unit: 'g' },
    });
    expect(edited.nutrients.energy_kcal).toBe(450);
  });

  it('scopes custom portions to the owning user and rejects cross-user access', async () => {
    const repo = makeRepository([customEntry()]);
    await repo.createFoodLog(USER_ID, {
      id: 'private-custom-log',
      date: DATE,
      mealCategory: 'lunch',
      canonicalFoodId: 'food-1',
      amount: {
        kind: 'portion',
        portionId: customPortion.id,
        quantity: 2,
        customPortion,
      },
    });

    mocks.authGetSession.mockResolvedValue({
      data: { session: { user: { id: OTHER_USER_ID } } },
      error: null,
    });
    await expect(repo.getFoodLogsByDate(USER_ID, DATE)).rejects.toThrow(
      /own food logs/i,
    );
    await expect(
      repo.updateFoodLog(USER_ID, 'private-custom-log', {
        amount: { kind: 'grams', grams: 100 },
      }),
    ).rejects.toThrow(/own food logs/i);

    const otherUserLogs = await repo.getFoodLogsByDate(OTHER_USER_ID, DATE);
    expect(otherUserLogs).toEqual([]);
    expect(
      database.operations
        .filter((operation) => operation.action === 'select')
        .every((operation) =>
          operation.filters.some(
            ([column, value]) =>
              column === 'user_id' &&
              (value === USER_ID || value === OTHER_USER_ID),
          ),
        ),
    ).toBe(true);
  });

  it('maps legacy rows without custom_portion and rejects inconsistent persisted custom portions', async () => {
    const repo = makeRepository([customEntry()]);
    await repo.createFoodLog(USER_ID, {
      id: 'log-custom',
      date: DATE,
      mealCategory: 'lunch',
      canonicalFoodId: 'food-1',
      amount: {
        kind: 'portion',
        portionId: customPortion.id,
        quantity: 2,
        customPortion,
      },
    });
    const row = database.rows(TABLE)[0];
    delete row.custom_portion;

    const [legacy] = await repo.getFoodLogsByDate(USER_ID, DATE);
    expect(legacy.customPortion).toBeNull();
    expect(legacy.amount).toEqual({
      kind: 'portion',
      portionId: customPortion.id,
      label: '1 bowl',
      quantity: 2,
      measurement: { amount: 150, unit: 'g' },
    });

    row.custom_portion = { ...customPortion, weightGrams: 200 };
    await expect(repo.getFoodLogsByDate(USER_ID, DATE)).rejects.toThrow(
      /Invalid persisted food log/i,
    );
  });

  it('stores multiple reusable custom portions for foods with standard portions and restores them after restart', async () => {
    const repo = makeRepository([foundationRiceEntry()]);
    const first = await repo.createCustomPortion(USER_ID, {
      portionId: 'custom-scoop',
      foodId: 'food-1',
      label: '  1 scoop  ',
      weightGrams: 37.5,
    });
    const second = await repo.createCustomPortion(USER_ID, {
      portionId: 'custom-plate',
      foodId: 'food-1',
      label: '1 plate',
      weightGrams: 250,
    });

    expect(first).toEqual({
      id: 'custom-scoop',
      foodId: 'food-1',
      label: '1 scoop',
      weightGrams: 37.5,
    });
    expect(second.label).toBe('1 plate');

    const restarted = makeRepository([foundationRiceEntry()]);
    expect(await restarted.getCustomPortions(USER_ID, 'food-1')).toEqual([
      second,
      first,
    ]);
    expect(await restarted.getCustomPortions(USER_ID)).toEqual([second, first]);

    await expect(
      restarted.createCustomPortion(USER_ID, {
        portionId: 'custom-other-case',
        foodId: 'food-1',
        label: '1 SCOOP',
        weightGrams: 40,
      }),
    ).rejects.toMatchObject(expectFoodLoggingError('DUPLICATE_CUSTOM_PORTION'));
    await expect(
      restarted.createCustomPortion(USER_ID, {
        portionId: 'custom-scoop',
        foodId: 'food-1',
        label: 'Different label',
        weightGrams: 40,
      }),
    ).rejects.toMatchObject(expectFoodLoggingError('DUPLICATE_CUSTOM_PORTION'));

    for (const invalid of [
      { label: '   ', weightGrams: 50 },
      { label: 'Valid', weightGrams: 0 },
      { label: 'Valid', weightGrams: -5 },
      { label: 'Valid', weightGrams: Number.NaN },
      { label: 'Valid', weightGrams: Number.POSITIVE_INFINITY },
    ]) {
      await expect(
        restarted.createCustomPortion(USER_ID, {
          portionId: 'custom-invalid',
          foodId: 'food-1',
          ...invalid,
        }),
      ).rejects.toMatchObject(expectFoodLoggingError('INVALID_PORTION'));
    }

    const logged = await restarted.createFoodLog(USER_ID, {
      id: 'log-standard-custom-portion',
      date: DATE,
      mealCategory: 'lunch',
      canonicalFoodId: 'food-1',
      amount: {
        kind: 'portion',
        portionId: first.id,
        quantity: 1.5,
        customPortion: first,
      },
    });
    expect(logged.food.id).toBe('food-1');
    expect(logged.standardPortions).toHaveLength(1);
    expect(logged.standardPortions[0].label).toBe('1 bowl');
    expect(logged.customPortion).toEqual({
      id: first.id,
      label: first.label,
      weightGrams: first.weightGrams,
    });
    expect(logged.amount).toEqual({
      kind: 'portion',
      portionId: first.id,
      label: '1 scoop',
      quantity: 1.5,
      measurement: { amount: 37.5, unit: 'g' },
    });
    expect(logged.nutrients.energy_kcal).toBe(73.125);
  });

  it('updates and deletes custom portions without changing historical log snapshots', async () => {
    const repo = makeRepository([foundationRiceEntry()]);
    const original = await repo.createCustomPortion(USER_ID, {
      portionId: 'custom-scoop',
      foodId: 'food-1',
      label: '1 scoop',
      weightGrams: 37.5,
    });
    await repo.createCustomPortion(USER_ID, {
      portionId: 'custom-plate',
      foodId: 'food-1',
      label: '1 plate',
      weightGrams: 250,
    });
    const oldLog = await repo.createFoodLog(USER_ID, {
      id: 'log-old-custom',
      date: DATE,
      mealCategory: 'breakfast',
      canonicalFoodId: 'food-1',
      amount: {
        kind: 'portion',
        portionId: original.id,
        customPortion: original,
      },
    });

    const updated = await repo.updateCustomPortion(USER_ID, 'custom-scoop', {
      label: '1 large scoop',
      weightGrams: 50,
    });
    expect(updated).toEqual({
      id: 'custom-scoop',
      foodId: 'food-1',
      label: '1 large scoop',
      weightGrams: 50,
    });
    await expect(
      repo.updateCustomPortion(USER_ID, 'custom-scoop', {
        label: '1 PLATE',
      }),
    ).rejects.toMatchObject(expectFoodLoggingError('DUPLICATE_CUSTOM_PORTION'));
    for (const invalid of [
      { label: '  ' },
      { weightGrams: 0 },
      { weightGrams: -1 },
      { weightGrams: Number.NaN },
      { weightGrams: Number.POSITIVE_INFINITY },
    ]) {
      await expect(
        repo.updateCustomPortion(USER_ID, 'custom-scoop', invalid),
      ).rejects.toMatchObject(expectFoodLoggingError('INVALID_PORTION'));
    }

    const [restoredOld] = await repo.getFoodLogsByDate(USER_ID, DATE);
    expect(restoredOld.customPortion).toEqual({
      id: original.id,
      label: original.label,
      weightGrams: original.weightGrams,
    });
    expect(restoredOld.nutrients).toEqual(oldLog.nutrients);

    const newLog = await repo.createFoodLog(USER_ID, {
      id: 'log-new-custom',
      date: DATE,
      mealCategory: 'lunch',
      canonicalFoodId: 'food-1',
      amount: {
        kind: 'portion',
        portionId: updated.id,
        customPortion: updated,
      },
    });
    expect(newLog.customPortion).toEqual({
      id: updated.id,
      label: updated.label,
      weightGrams: updated.weightGrams,
    });
    expect(newLog.nutrients.energy_kcal).toBe(65);

    const deleted = await repo.deleteCustomPortion(USER_ID, 'custom-plate');
    expect(deleted.label).toBe('1 plate');
    expect(
      (await repo.getCustomPortions(USER_ID, 'food-1')).map(
        (portion) => portion.id,
      ),
    ).toEqual(['custom-scoop']);
    await expect(
      repo.deleteCustomPortion(USER_ID, 'custom-plate'),
    ).rejects.toMatchObject(expectFoodLoggingError('CUSTOM_PORTION_NOT_FOUND'));
    expect(await repo.getFoodLogsByDate(USER_ID, DATE)).toHaveLength(2);
  });

  it('isolates custom portions per user', async () => {
    const repo = makeRepository([foundationRiceEntry()]);
    await repo.createCustomPortion(USER_ID, {
      portionId: 'shared-portion',
      foodId: 'food-1',
      label: 'My scoop',
      weightGrams: 40,
    });

    mocks.authGetSession.mockResolvedValue({
      data: { session: { user: { id: OTHER_USER_ID } } },
      error: null,
    });
    expect(await repo.getCustomPortions(OTHER_USER_ID)).toEqual([]);
    await repo.createCustomPortion(OTHER_USER_ID, {
      portionId: 'shared-portion',
      foodId: 'food-1',
      label: 'My scoop',
      weightGrams: 55,
    });
    expect(await repo.getCustomPortions(OTHER_USER_ID)).toEqual([
      {
        id: 'shared-portion',
        foodId: 'food-1',
        label: 'My scoop',
        weightGrams: 55,
      },
    ]);
    await expect(
      repo.updateCustomPortion(OTHER_USER_ID, 'shared-portion', {
        label: 'Changed',
      }),
    ).resolves.toMatchObject({ label: 'Changed', weightGrams: 55 });
    await expect(
      repo.deleteCustomPortion(OTHER_USER_ID, 'missing-portion'),
    ).rejects.toMatchObject(expectFoodLoggingError('CUSTOM_PORTION_NOT_FOUND'));

    mocks.authGetSession.mockResolvedValue({
      data: { session: { user: { id: USER_ID } } },
      error: null,
    });
    expect(await repo.getCustomPortions(USER_ID)).toEqual([
      {
        id: 'shared-portion',
        foodId: 'food-1',
        label: 'My scoop',
        weightGrams: 40,
      },
    ]);
  });
});

describe('personal food library repository', () => {
  const personalInput = {
    name: '  Homemade Granola  ',
    caloriesPer100g: 400,
    proteinPer100g: 10,
    carbohydratePer100g: 60,
    fatPer100g: 15,
    fibrePer100g: 7.5,
    description: '  My kitchen batch  ',
    category: '  Breakfast  ',
  };

  it('validates and persists personal foods for the owning user across restarts', async () => {
    const repo = makeRepository([]);
    const created = await repo.createPersonalFood(USER_ID, personalInput);
    expect(created).toEqual({
      id: expect.any(String),
      name: 'Homemade Granola',
      caloriesPer100g: 400,
      proteinPer100g: 10,
      carbohydratePer100g: 60,
      fatPer100g: 15,
      fibrePer100g: 7.5,
      description: 'My kitchen batch',
      category: 'Breakfast',
    });

    const restarted = makeRepository([]);
    expect(await restarted.getPersonalFoods(USER_ID)).toEqual([created]);

    await expect(
      restarted.createPersonalFood(USER_ID, {
        ...personalInput,
        name: ' homemade granola ',
      }),
    ).rejects.toMatchObject(expectFoodLoggingError('DUPLICATE_PERSONAL_FOOD'));

    mocks.authGetSession.mockResolvedValue({
      data: { session: { user: { id: OTHER_USER_ID } } },
      error: null,
    });
    const otherUserFood = await restarted.createPersonalFood(
      OTHER_USER_ID,
      personalInput,
    );
    expect((await restarted.getPersonalFoods(OTHER_USER_ID)).map((food) => food.id)).toEqual(
      [otherUserFood.id],
    );

    mocks.authGetSession.mockResolvedValue({
      data: { session: { user: { id: USER_ID } } },
      error: null,
    });
    expect((await restarted.getPersonalFoods(USER_ID)).map((food) => food.name)).toEqual(
      ['Homemade Granola'],
    );
  });

  it('rejects invalid personal nutrition without inserting or coercing values', async () => {
    const repo = makeRepository([]);
    const invalidInputs: Record<string, unknown>[] = [
      { ...personalInput, name: '   ' },
      { ...personalInput, caloriesPer100g: -1 },
      { ...personalInput, caloriesPer100g: 901 },
      { ...personalInput, caloriesPer100g: Number.NaN },
      { ...personalInput, caloriesPer100g: Number.POSITIVE_INFINITY },
      { ...personalInput, proteinPer100g: -0.1 },
      { ...personalInput, proteinPer100g: Number.NaN },
      { ...personalInput, carbohydratePer100g: Number.POSITIVE_INFINITY },
      { ...personalInput, fatPer100g: -2 },
      { ...personalInput, fatPer100g: Number.NaN },
      { ...personalInput, fibrePer100g: -1 },
      { ...personalInput, fibrePer100g: Number.NaN },
      { ...personalInput, fibrePer100g: Number.POSITIVE_INFINITY },
      { ...personalInput, proteinPer100g: 50, carbohydratePer100g: 50, fatPer100g: 6 },
      { ...personalInput, name: 123 },
    ];
    for (const input of invalidInputs) {
      await expect(
        repo.createPersonalFood(USER_ID, input as never),
      ).rejects.toMatchObject(expectFoodLoggingError('INVALID_PERSONAL_FOOD'));
    }
    expect(database.rows('user_personal_foods')).toHaveLength(0);

    const minimal = await repo.createPersonalFood(USER_ID, {
      name: 'Plain oats',
      caloriesPer100g: 389,
      proteinPer100g: 16.9,
      carbohydratePer100g: 66.3,
      fatPer100g: 6.9,
      fibrePer100g: null,
      description: null,
      category: null,
    });
    expect(minimal).toMatchObject({
      name: 'Plain oats',
      fibrePer100g: null,
      description: null,
      category: null,
    });
  });

  it('logs personal foods with immutable snapshots and combines them with USDA daily totals across all six categories', async () => {
    const repo = makeRepository([zeroFibreEntry()]);
    const personal = await repo.createPersonalFood(USER_ID, {
      name: 'Personal Bowl',
      caloriesPer100g: 200,
      proteinPer100g: 10,
      carbohydratePer100g: 5,
      fatPer100g: 4,
      fibrePer100g: 3,
      description: 'House recipe',
      category: 'Dinner',
    });
    const categories = [
      'breakfast',
      'post_breakfast',
      'lunch',
      'post_lunch',
      'dinner',
      'post_dinner',
    ] as const;
    for (const [index, mealCategory] of categories.entries()) {
      const entry = await repo.createFoodLog(USER_ID, {
        id: `personal-log-${index}`,
        date: DATE,
        mealCategory,
        canonicalFoodId: personal.id,
        personalFoodId: personal.id,
        amount: { kind: 'grams', grams: 10 },
      });
      expect(entry.mealCategory).toBe(mealCategory);
      expect(entry.food).toMatchObject({
        id: personal.id,
        displayName: 'Personal Bowl',
        category: 'other',
        personalCategory: 'Dinner',
        description: 'House recipe',
      });
      expect(entry.sourceRecord).toMatchObject({
        sourceId: 'elixer_authored',
        licenceId: 'ELIXER-INTERNAL',
        mapping: { status: 'mapped', canonicalFoodId: personal.id },
      });
      expect(entry.profile).toMatchObject({
        canonicalFoodId: personal.id,
        origin: { kind: 'elixer_authored', licenceId: 'ELIXER-INTERNAL' },
        basis: { quantity: 100, unit: 'g' },
      });
      expect(entry.standardPortions).toEqual([]);
      expect(entry.customPortion).toBeNull();
      expect(entry.nutrients).toMatchObject({
        energy_kcal: 20,
        protein: 1,
        carbohydrate: 0.5,
        fat: 0.4,
        fibre: 0.3,
        sugar: null,
      });
    }
    await repo.createFoodLog(USER_ID, {
      id: 'usda-lunch',
      date: DATE,
      mealCategory: 'lunch',
      canonicalFoodId: 'food-2',
      amount: { kind: 'grams', grams: 100 },
    });

    const summary = await repo.getDailyNutritionSummary(USER_ID, DATE);
    expect(summary.logCount).toBe(7);
    expect(summary.totals).toEqual({
      energy_kcal: 250,
      protein: 8.69,
      carbohydrate: 31.17,
      fat: 2.68,
      fibre: 1.8,
    });

    await expect(
      repo.createFoodLog(USER_ID, {
        id: 'personal-mismatch',
        date: DATE,
        mealCategory: 'lunch',
        canonicalFoodId: 'food-2',
        personalFoodId: personal.id,
        amount: { kind: 'grams', grams: 10 },
      }),
    ).rejects.toMatchObject(expectFoodLoggingError('INVALID_FOOD_REFERENCE'));
    await expect(
      repo.createFoodLog(USER_ID, {
        id: 'personal-missing',
        date: DATE,
        mealCategory: 'lunch',
        canonicalFoodId: 'missing-personal',
        personalFoodId: 'missing-personal',
        amount: { kind: 'grams', grams: 10 },
      }),
    ).rejects.toMatchObject(expectFoodLoggingError('PERSONAL_FOOD_NOT_FOUND'));
  });

  it('updates new personal logs while preserving old log snapshots and recalculation profiles', async () => {
    const repo = makeRepository([]);
    const created = await repo.createPersonalFood(USER_ID, {
      name: 'Original Soup',
      caloriesPer100g: 100,
      proteinPer100g: 5,
      carbohydratePer100g: 10,
      fatPer100g: 2,
      fibrePer100g: null,
      description: null,
      category: null,
    });
    const oldLog = await repo.createFoodLog(USER_ID, {
      id: 'old-personal-log',
      date: DATE,
      mealCategory: 'dinner',
      canonicalFoodId: created.id,
      personalFoodId: created.id,
      amount: { kind: 'grams', grams: 100 },
    });
    expect(oldLog.nutrients.energy_kcal).toBe(100);
    expect(oldLog.food.displayName).toBe('Original Soup');

    const updated = await repo.updatePersonalFood(USER_ID, created.id, {
      name: 'Richer Soup',
      caloriesPer100g: 200,
      proteinPer100g: 8,
      carbohydratePer100g: 20,
      fatPer100g: 4,
      fibrePer100g: 1,
      description: 'Updated recipe',
      category: 'Soup',
    });
    expect(updated).toMatchObject({
      id: created.id,
      name: 'Richer Soup',
      caloriesPer100g: 200,
    });

    const [persistedOld] = await repo.getFoodLogsByDate(USER_ID, DATE);
    expect(persistedOld.food.displayName).toBe('Original Soup');
    expect(persistedOld.profile).toMatchObject({
      values: {
        energy_kcal: 100,
        protein: 5,
        carbohydrate: 10,
        fat: 2,
        fibre: null,
      },
    });
    expect(persistedOld.nutrients.energy_kcal).toBe(100);

    const newLog = await repo.createFoodLog(USER_ID, {
      id: 'new-personal-log',
      date: DATE,
      mealCategory: 'lunch',
      canonicalFoodId: created.id,
      personalFoodId: created.id,
      amount: { kind: 'grams', grams: 100 },
    });
    expect(newLog.food.displayName).toBe('Richer Soup');
    expect(newLog.food.description).toBe('Updated recipe');
    expect(newLog.food.personalCategory).toBe('Soup');
    expect(newLog.nutrients.energy_kcal).toBe(200);
    expect(newLog.nutrients.fibre).toBe(1);

    const editedOldAmount = await repo.updateFoodLog(
      USER_ID,
      'old-personal-log',
      { amount: { kind: 'grams', grams: 50 } },
    );
    expect(editedOldAmount.nutrients.energy_kcal).toBe(50);
    expect(editedOldAmount.food.displayName).toBe('Original Soup');

    const beforeConflict = database.rows('user_personal_foods').length;
    await expect(
      repo.updatePersonalFood(USER_ID, created.id, {
        proteinPer100g: -1,
      }),
    ).rejects.toMatchObject(expectFoodLoggingError('INVALID_PERSONAL_FOOD'));
    await expect(
      repo.updatePersonalFood(USER_ID, 'missing-personal', {
        name: 'Nope',
      }),
    ).rejects.toMatchObject(expectFoodLoggingError('PERSONAL_FOOD_NOT_FOUND'));
    expect(database.rows('user_personal_foods')).toHaveLength(beforeConflict);
  });

  it('deletes personal foods and their custom portions while keeping historical logs', async () => {
    const repo = makeRepository([]);
    const personal = await repo.createPersonalFood(USER_ID, {
      name: 'Temporary Smoothie',
      caloriesPer100g: 80,
      proteinPer100g: 2,
      carbohydratePer100g: 15,
      fatPer100g: 1,
      fibrePer100g: null,
      description: null,
      category: null,
    });
    const portion = await repo.createCustomPortion(USER_ID, {
      portionId: 'smoothie-cup',
      foodId: personal.id,
      label: '1 cup',
      weightGrams: 240,
    });
    const log = await repo.createFoodLog(USER_ID, {
      id: 'smoothie-log',
      date: DATE,
      mealCategory: 'breakfast',
      canonicalFoodId: personal.id,
      personalFoodId: personal.id,
      amount: {
        kind: 'portion',
        portionId: portion.id,
        customPortion: portion,
      },
    });
    expect(log.nutrients.energy_kcal).toBe(192);

    expect(await repo.deletePersonalFood(USER_ID, personal.id)).toEqual(
      personal,
    );
    expect(await repo.getPersonalFoods(USER_ID)).toEqual([]);
    expect(await repo.getCustomPortions(USER_ID)).toEqual([]);

    const [restored] = await repo.getFoodLogsByDate(USER_ID, DATE);
    expect(restored).toEqual(log);
    expect(restored.food.displayName).toBe('Temporary Smoothie');
    expect(restored.customPortion).toEqual({
      id: portion.id,
      label: portion.label,
      weightGrams: portion.weightGrams,
    });
    expect((await repo.getDailyNutritionSummary(USER_ID, DATE)).totals.energy_kcal).toBe(
      192,
    );

    await expect(
      repo.createFoodLog(USER_ID, {
        id: 'after-delete',
        date: DATE,
        mealCategory: 'lunch',
        canonicalFoodId: personal.id,
        personalFoodId: personal.id,
        amount: { kind: 'grams', grams: 100 },
      }),
    ).rejects.toMatchObject(expectFoodLoggingError('PERSONAL_FOOD_NOT_FOUND'));
    await expect(
      repo.deletePersonalFood(USER_ID, personal.id),
    ).rejects.toMatchObject(expectFoodLoggingError('PERSONAL_FOOD_NOT_FOUND'));
  });

  it('rejects duplicate personal names on edit and isolates personal foods per user', async () => {
    const repo = makeRepository([]);
    const first = await repo.createPersonalFood(USER_ID, {
      ...personalInput,
      name: 'First Food',
    });
    const second = await repo.createPersonalFood(USER_ID, {
      ...personalInput,
      name: 'Second Food',
    });
    await expect(
      repo.updatePersonalFood(USER_ID, second.id, { name: ' first food ' }),
    ).rejects.toMatchObject(expectFoodLoggingError('DUPLICATE_PERSONAL_FOOD'));

    mocks.authGetSession.mockResolvedValue({
      data: { session: { user: { id: OTHER_USER_ID } } },
      error: null,
    });
    expect(await repo.getPersonalFoods(OTHER_USER_ID)).toEqual([]);
    await expect(
      repo.updatePersonalFood(OTHER_USER_ID, first.id, { name: 'Stolen' }),
    ).rejects.toMatchObject(expectFoodLoggingError('PERSONAL_FOOD_NOT_FOUND'));
    await expect(
      repo.deletePersonalFood(OTHER_USER_ID, first.id),
    ).rejects.toMatchObject(expectFoodLoggingError('PERSONAL_FOOD_NOT_FOUND'));
    await expect(
      repo.createFoodLog(OTHER_USER_ID, {
        id: 'other-user-personal-log',
        date: DATE,
        mealCategory: 'lunch',
        canonicalFoodId: first.id,
        personalFoodId: first.id,
        amount: { kind: 'grams', grams: 100 },
      }),
    ).rejects.toMatchObject(expectFoodLoggingError('PERSONAL_FOOD_NOT_FOUND'));

    mocks.authGetSession.mockResolvedValue({
      data: { session: { user: { id: USER_ID } } },
      error: null,
    });
    expect((await repo.getPersonalFoods(USER_ID)).map((food) => food.name)).toEqual([
      'First Food',
      'Second Food',
    ]);
  });

  it('rejects mismatched sessions for every personal food and custom portion operation before querying', async () => {
    const repo = makeRepository([foundationRiceEntry()]);
    mocks.authGetSession.mockResolvedValue({
      data: { session: { user: { id: OTHER_USER_ID } } },
      error: null,
    });
    const calls: Promise<unknown>[] = [
      repo.getPersonalFoods(USER_ID),
      repo.createPersonalFood(USER_ID, {
        ...personalInput,
        name: 'Blocked Food',
      } as never),
      repo.updatePersonalFood(USER_ID, 'food-id', { name: 'Blocked' }),
      repo.deletePersonalFood(USER_ID, 'food-id'),
      repo.getCustomPortions(USER_ID, 'food-1'),
      repo.createCustomPortion(USER_ID, {
        portionId: 'blocked-portion',
        foodId: 'food-1',
        label: 'Blocked',
        weightGrams: 10,
      }),
      repo.updateCustomPortion(USER_ID, 'portion-id', { label: 'Blocked' }),
      repo.deleteCustomPortion(USER_ID, 'portion-id'),
      repo.createFoodLog(USER_ID, {
        id: 'blocked-personal-log',
        date: DATE,
        mealCategory: 'lunch',
        canonicalFoodId: 'personal-id',
        personalFoodId: 'personal-id',
        amount: { kind: 'grams', grams: 10 },
      }),
    ];
    for (const call of calls) {
      await expect(call).rejects.toThrow(/own food logs/i);
    }
    expect(database.operations).toHaveLength(0);
  });
});
