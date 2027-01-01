import { evaluateFoodPublication } from '../food-catalogue/food-catalogue.publication';
import { getFoodCatalogueItem } from '../food-catalogue/food-catalogue.search';
import type {
  CatalogueSearchIndex,
  CatalogueSearchItem,
  CatalogueSearchSource,
  ExternalFoodSourceId,
} from '../food-catalogue/food-catalogue.types';
import {
  FoodLoggingError,
  calculateDailyNutritionTotals,
  calculateFoodLogNutrients,
  validateFoodLogDate,
  validateMealCategory,
} from './food-logging.calculation';
import type {
  CreateFoodLogInput,
  DailyNutritionAggregate,
  FoodLogEntry,
  FoodLogErrorCode,
  FoodLogService,
  UpdateFoodLogInput,
} from './food-logging.types';

function fail(code: FoodLogErrorCode, message: string): never {
  throw new FoodLoggingError(code, message);
}

function compareStrings(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function validateLogId(id: unknown): string {
  if (typeof id !== 'string' || id.trim().length === 0) {
    fail('INVALID_LOG_ID', 'Food log id must be a non-empty string.');
  }
  return id;
}

function cloneValue<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => cloneValue(item)) as T;
  }
  if (value !== null && typeof value === 'object') {
    const copy: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value)) {
      copy[key] = cloneValue(nested);
    }
    return copy as T;
  }
  return value;
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const nested of Object.values(value as Record<string, unknown>)) {
      deepFreeze(nested);
    }
    Object.freeze(value);
  }
  return value;
}

const SOURCE_PRIORITY: Record<ExternalFoodSourceId, number> = {
  usda_fdc_foundation: 0,
  usda_fdc_sr_legacy: 1,
};

export function selectAutomaticFoodLogSource(
  item: CatalogueSearchItem,
): CatalogueSearchSource | null {
  const ordered = item.sources
    .map((source, index) => ({ source, index }))
    .sort(
      (left, right) =>
        SOURCE_PRIORITY[left.source.sourceRecord.sourceId] -
          SOURCE_PRIORITY[right.source.sourceRecord.sourceId] ||
        left.index - right.index,
    );

  for (const { source } of ordered) {
    const result = evaluateFoodPublication(
      {
        food: item.food,
        sourceRecord: source.sourceRecord,
        profile: source.profile,
        standardPortions: source.standardPortions,
      },
      [source.sourcePolicy],
    );
    if (!result.ok) continue;
    return {
      ...source,
      profile: result.value.profile,
      standardPortions: result.value.standardPortions,
      sourcePolicy: result.value.sourcePolicy,
      attributionText: result.value.attributionText,
    };
  }
  return null;
}

export function resolveFoodLogSelection(
  index: CatalogueSearchIndex,
  canonicalFoodId: string,
): { item: CatalogueSearchItem; source: CatalogueSearchSource } {
  if (typeof canonicalFoodId !== 'string' || canonicalFoodId.trim() === '') {
    fail('INVALID_FOOD_REFERENCE', 'A canonical food id is required.');
  }
  const item = getFoodCatalogueItem(index, canonicalFoodId);
  if (item === null) {
    fail(
      'INVALID_FOOD_REFERENCE',
      `Published canonical food not found: ${canonicalFoodId}`,
    );
  }

  const source = selectAutomaticFoodLogSource(item);
  if (source === null) {
    fail(
      'NO_SUITABLE_PROFILE',
      `No eligible published nutrition profile exists for: ${canonicalFoodId}`,
    );
  }
  return { item, source };
}

export function createFoodLogService(index: CatalogueSearchIndex): FoodLogService {
  const logs = new Map<string, FoodLogEntry>();

  function createLog(input: CreateFoodLogInput): FoodLogEntry {
    if (typeof input !== 'object' || input === null) {
      fail('INVALID_LOG_ID', 'Food log input is required.');
    }
    const id = validateLogId(input.id);
    if (logs.has(id)) {
      fail('DUPLICATE_LOG_ID', `Food log already exists: ${id}`);
    }
    const date = validateFoodLogDate(input.date);
    const mealCategory = validateMealCategory(input.mealCategory);
    const { item, source } = resolveFoodLogSelection(
      index,
      input.canonicalFoodId,
    );
    const calculation = calculateFoodLogNutrients(
      source.profile,
      input.amount,
      source.standardPortions,
    );
    const entry = deepFreeze({
      id,
      date,
      revision: 1,
      mealCategory,
      food: cloneValue(item.food),
      sourceRecord: cloneValue(source.sourceRecord),
      profile: cloneValue(source.profile),
      standardPortions: cloneValue(source.standardPortions),
      customPortion: cloneValue(calculation.customPortion),
      amount: cloneValue(calculation.amount),
      nutrients: cloneValue(calculation.nutrients),
    });
    logs.set(id, entry);
    return entry;
  }

  function updateLog(id: string, updates: UpdateFoodLogInput): FoodLogEntry {
    validateLogId(id);
    if (
      typeof updates !== 'object' ||
      updates === null ||
      (updates.date === undefined &&
        updates.amount === undefined &&
        updates.mealCategory === undefined)
    ) {
      fail('EMPTY_LOG_UPDATE', 'Provide a date, amount or meal category to update.');
    }
    const existing = logs.get(id);
    if (existing === undefined) {
      fail('LOG_NOT_FOUND', `Food log not found: ${id}`);
    }

    const date =
      updates.date === undefined
        ? existing.date
        : validateFoodLogDate(updates.date);
    const mealCategory =
      updates.mealCategory === undefined
        ? existing.mealCategory
        : validateMealCategory(updates.mealCategory);
    let customPortion = existing.customPortion;
    let amount = existing.amount;
    let nutrients = existing.nutrients;
    if (updates.amount !== undefined) {
      const calculation = calculateFoodLogNutrients(
        existing.profile,
        updates.amount,
        existing.standardPortions,
      );
      customPortion = deepFreeze(calculation.customPortion);
      amount = deepFreeze(calculation.amount);
      nutrients = deepFreeze(calculation.nutrients);
    }

    const entry: FoodLogEntry = deepFreeze({
      ...existing,
      date,
      revision: existing.revision + 1,
      mealCategory,
      customPortion,
      amount,
      nutrients,
    });
    logs.set(id, entry);
    return entry;
  }

  function removeLog(id: string): FoodLogEntry {
    validateLogId(id);
    const existing = logs.get(id);
    if (existing === undefined) {
      fail('LOG_NOT_FOUND', `Food log not found: ${id}`);
    }
    logs.delete(id);
    return existing;
  }

  function getLog(id: string): FoodLogEntry | null {
    validateLogId(id);
    return logs.get(id) ?? null;
  }

  function listLogs(date?: string): FoodLogEntry[] {
    const validDate =
      date === undefined ? undefined : validateFoodLogDate(date);
    return [...logs.values()]
      .filter((entry) => validDate === undefined || entry.date === validDate)
      .sort(
        (left, right) =>
          compareStrings(left.date, right.date) ||
          compareStrings(left.id, right.id),
      );
  }

  function getDailySummary(date: string): DailyNutritionAggregate {
    const validDate = validateFoodLogDate(date);
    return calculateDailyNutritionTotals(validDate, [...logs.values()]);
  }

  return {
    createLog,
    updateLog,
    removeLog,
    getLog,
    listLogs,
    getDailySummary,
  };
}
