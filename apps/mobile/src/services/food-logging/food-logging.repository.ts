import { supabase } from '@/lib/supabase/client';
import { NUTRIENT_CODES, NUTRIENT_CODE_SET } from '../food-catalogue/food-catalogue.constants';
import type {
  CatalogueSearchIndex,
  CanonicalFood,
  ExternalSourceRecord,
  NutrientCode,
  NutritionProfile,
  StandardPortion,
} from '../food-catalogue/food-catalogue.types';
import {
  validateCanonicalFood,
  validateExternalSourceRecord,
  validateNutritionProfile,
  validateStandardPortion,
} from '../food-catalogue/food-catalogue.validation';
import {
  FoodLoggingError,
  MEAL_CATEGORIES,
  calculateDailyNutritionTotals,
  calculateFoodLogNutrients,
  validateFoodLogDate,
  validateMealCategory,
} from './food-logging.calculation';
import {
  buildPersonalFoodSnapshot,
  normalizePersonalFood,
  validatePersistedFoodFood,
  validatePersistedPersonalProfile,
  validatePersistedPersonalSourceRecord,
} from './food-logging.personal-food';
import { resolveFoodLogSelection } from './food-logging.service';
import type {
  CreateCustomPortionInput,
  CreateFoodLogInput,
  CreatePersonalFoodInput,
  CustomPortion,
  DailyNutritionAggregate,
  FoodLogAmountInput,
  FoodLogCalculatedNutrients,
  FoodLogEntry,
  FoodLogErrorCode,
  FoodLogFood,
  FoodLogNutritionProfile,
  FoodLogResolvedAmount,
  FoodLogSourceRecord,
  MealCategory,
  PersonalFood,
  SavedCustomPortion,
  UpdateCustomPortionInput,
  UpdateFoodLogInput,
  UpdatePersonalFoodInput,
} from './food-logging.types';

const TABLE = 'user_food_logs';
const PERSONAL_FOODS_TABLE = 'user_personal_foods';
const CUSTOM_PORTIONS_TABLE = 'user_custom_portions';
const PERSONAL_FOOD_COLUMNS =
  'user_id, food_id, name, calories_per_100g, protein_per_100g, carbohydrate_per_100g, fat_per_100g, fibre_per_100g, description, category';
const CUSTOM_PORTION_COLUMNS =
  'user_id, portion_id, food_id, label, weight_grams';
const LOG_COLUMNS = [
  'user_id',
  'log_id',
  'log_date',
  'revision',
  'meal_category',
  'canonical_food_id',
  'source_record_id',
  'source_id',
  'source_version',
  'profile_id',
  'amount_kind',
  'amount_quantity',
  'amount_unit',
  'amount_portion_id',
  'portion_quantity',
  'custom_portion',
  'food',
  'source_record',
  'profile',
  'standard_portions',
  'amount',
  'nutrients',
].join(', ');

export type FoodLogRepository = {
  createFoodLog(
    userId: string,
    input: CreateFoodLogInput,
  ): Promise<FoodLogEntry>;
  getFoodLogsByDate(userId: string, date: string): Promise<FoodLogEntry[]>;
  updateFoodLog(
    userId: string,
    id: string,
    updates: UpdateFoodLogInput,
  ): Promise<FoodLogEntry>;
  deleteFoodLog(userId: string, id: string): Promise<FoodLogEntry>;
  getDailyNutritionSummary(
    userId: string,
    date: string,
  ): Promise<DailyNutritionAggregate>;
  getPersonalFoods(userId: string): Promise<PersonalFood[]>;
  createPersonalFood(
    userId: string,
    input: CreatePersonalFoodInput,
  ): Promise<PersonalFood>;
  updatePersonalFood(
    userId: string,
    id: string,
    updates: UpdatePersonalFoodInput,
  ): Promise<PersonalFood>;
  deletePersonalFood(userId: string, id: string): Promise<PersonalFood>;
  getCustomPortions(
    userId: string,
    foodId?: string,
  ): Promise<SavedCustomPortion[]>;
  createCustomPortion(
    userId: string,
    input: CreateCustomPortionInput,
  ): Promise<SavedCustomPortion>;
  updateCustomPortion(
    userId: string,
    id: string,
    updates: UpdateCustomPortionInput,
  ): Promise<SavedCustomPortion>;
  deleteCustomPortion(
    userId: string,
    id: string,
  ): Promise<SavedCustomPortion>;
};

function fail(code: FoodLogErrorCode, message: string): never {
  throw new FoodLoggingError(code, message);
}

function failPersisted(detail: string): never {
  throw new Error(`Invalid persisted food log: ${detail}`);
}

function compareStrings(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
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

function validateLogId(id: unknown): string {
  if (typeof id !== 'string' || id.trim().length === 0) {
    fail('INVALID_LOG_ID', 'Food log id must be a non-empty string.');
  }
  return id;
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string' && message.length > 0) return message;
  }
  return fallback;
}

function throwDatabaseError(
  error: unknown,
  duplicateCode: FoodLogErrorCode = 'DUPLICATE_LOG_ID',
): never {
  const message = errorMessage(error, 'Food log persistence operation failed.');
  if (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === '23505'
  ) {
    throw new FoodLoggingError(duplicateCode, message);
  }
  throw new Error(message);
}

let personalFoodSequence = 0;

function nextPersonalFoodId(): string {
  personalFoodSequence += 1;
  return `personal-food-${Date.now().toString(36)}-${personalFoodSequence.toString(36)}`;
}

function mapRowToPersonalFood(row: unknown): PersonalFood {
  if (typeof row !== 'object' || row === null || Array.isArray(row)) {
    throw new Error('Personal food query returned malformed data.');
  }
  const record = row as Record<string, unknown>;
  try {
    return normalizePersonalFood(record.food_id, {
      name: record.name,
      caloriesPer100g: record.calories_per_100g,
      proteinPer100g: record.protein_per_100g,
      carbohydratePer100g: record.carbohydrate_per_100g,
      fatPer100g: record.fat_per_100g,
      fibrePer100g: record.fibre_per_100g,
      description: record.description,
      category: record.category,
    });
  } catch (error) {
    throw new Error(errorMessage(error, 'Personal food row is invalid.'));
  }
}

function normalizeCustomPortionFields(
  foodId: unknown,
  label: unknown,
  weightGrams: unknown,
): { foodId: string; label: string; weightGrams: number } {
  if (typeof foodId !== 'string' || foodId.trim().length === 0) {
    fail('INVALID_PORTION', 'A food id is required for a custom portion.');
  }
  if (typeof label !== 'string' || label.trim().length === 0) {
    fail('INVALID_PORTION', 'Custom portion name is required.');
  }
  if (
    typeof weightGrams !== 'number' ||
    !Number.isFinite(weightGrams) ||
    weightGrams <= 0
  ) {
    fail('INVALID_PORTION', 'Custom portion weight must be a positive finite number of grams.');
  }
  return { foodId, label: label.trim(), weightGrams };
}

function mapRowToSavedCustomPortion(row: unknown): SavedCustomPortion {
  if (typeof row !== 'object' || row === null || Array.isArray(row)) {
    throw new Error('Custom portion query returned malformed data.');
  }
  const record = row as Record<string, unknown>;
  if (
    typeof record.portion_id !== 'string' ||
    record.portion_id.trim().length === 0
  ) {
    throw new Error('Custom portion row is invalid.');
  }
  const fields = normalizeCustomPortionFields(
    record.food_id,
    record.label,
    record.weight_grams,
  );
  return {
    id: record.portion_id,
    ...fields,
  };
}

async function requireAuthenticatedUserId(userId: string): Promise<string> {
  const sessionResult = await supabase.auth.getSession();
  if (sessionResult.error) {
    throw new Error(
      errorMessage(sessionResult.error, 'Unable to verify signed-in user.'),
    );
  }
  const authenticatedUserId = sessionResult.data.session?.user?.id;
  if (!authenticatedUserId) {
    throw new Error('A signed-in user is required to access food logs.');
  }
  if (authenticatedUserId !== userId) {
    throw new Error('Users may only access their own food logs.');
  }
  return authenticatedUserId;
}

function validatePersistedFood(food: unknown): CanonicalFood {
  const result = validateCanonicalFood(food);
  if (!result.ok) {
    failPersisted(`food is invalid (${result.errors.join(', ')}).`);
  }
  if (result.value.status !== 'approved') {
    failPersisted('food is not approved.');
  }
  return result.value;
}

function validatePersistedSourceRecord(source: unknown): ExternalSourceRecord {
  const result = validateExternalSourceRecord(source);
  if (!result.ok) {
    failPersisted(`source record is invalid (${result.errors.join(', ')}).`);
  }
  if (result.value.mapping.status !== 'mapped') {
    failPersisted('source record is not mapped.');
  }
  return result.value;
}

function validatePersistedProfile(profile: unknown): NutritionProfile {
  const result = validateNutritionProfile(profile);
  if (!result.ok) {
    failPersisted(`profile is invalid (${result.errors.join(', ')}).`);
  }
  if (result.value.status !== 'approved') {
    failPersisted('profile is not approved.');
  }
  return result.value;
}

function validatePersistedPortions(portions: unknown): StandardPortion[] {
  if (!Array.isArray(portions)) {
    failPersisted('standard portions must be an array.');
  }
  for (const portion of portions) {
    const result = validateStandardPortion(portion);
    if (!result.ok) {
      failPersisted(`standard portion is invalid (${result.errors.join(', ')}).`);
    }
  }
  return portions as StandardPortion[];
}

function validatePersistedCustomPortion(
  value: unknown,
): CustomPortion | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'object' || Array.isArray(value)) {
    failPersisted('custom portion must be an object.');
  }
  const custom = value as Record<string, unknown>;
  if (
    typeof custom.id !== 'string' ||
    custom.id.trim().length === 0 ||
    typeof custom.label !== 'string' ||
    custom.label.trim().length === 0 ||
    typeof custom.weightGrams !== 'number' ||
    !Number.isFinite(custom.weightGrams) ||
    custom.weightGrams <= 0
  ) {
    failPersisted('custom portion is invalid.');
  }
  return {
    id: custom.id,
    label: custom.label.trim(),
    weightGrams: custom.weightGrams,
  };
}

function validatePersistedAmounts(
  value: unknown,
  kind: unknown,
  quantity: unknown,
  unit: unknown,
  portionId: unknown,
  persistedPortionQuantity: unknown,
  customPortion: CustomPortion | null,
  profile: FoodLogNutritionProfile,
): FoodLogResolvedAmount {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    failPersisted('amount must be an object.');
  }
  const amount = value as Record<string, unknown>;
  const basisUnit = profile.basis.unit;

  if (amount.kind === 'grams') {
    const grams = amount.grams;
    if (
      typeof grams !== 'number' ||
      !Number.isFinite(grams) ||
      grams <= 0 ||
      amount.unit !== 'g' ||
      kind !== 'grams' ||
      quantity !== grams ||
      unit !== 'g' ||
      portionId !== null ||
      (persistedPortionQuantity !== null &&
        persistedPortionQuantity !== undefined) ||
      customPortion !== null ||
      basisUnit !== 'g'
    ) {
      failPersisted('gram amount snapshot is inconsistent.');
    }
    return { kind: 'grams', grams, unit: 'g' };
  }

  if (amount.kind === 'portion') {
    const measurement = amount.measurement;
    if (
      typeof amount.portionId !== 'string' ||
      amount.portionId.trim().length === 0 ||
      typeof amount.label !== 'string' ||
      amount.label.trim().length === 0 ||
      typeof measurement !== 'object' ||
      measurement === null ||
      Array.isArray(measurement)
    ) {
      failPersisted('portion amount snapshot is invalid.');
    }
    const measurementRecord = measurement as Record<string, unknown>;
    const measurementAmount = measurementRecord.amount;
    const measurementUnit = measurementRecord.unit;
    const snapshotQuantity = amount.quantity;
    const columnQuantity = persistedPortionQuantity;
    let portionQuantity = 1;
    if (snapshotQuantity !== undefined) {
      if (
        typeof snapshotQuantity !== 'number' ||
        !Number.isFinite(snapshotQuantity) ||
        snapshotQuantity <= 0
      ) {
        failPersisted('portion quantity in amount snapshot is invalid.');
      }
      portionQuantity = snapshotQuantity;
    }
    if (columnQuantity !== null && columnQuantity !== undefined) {
      if (
        typeof columnQuantity !== 'number' ||
        !Number.isFinite(columnQuantity) ||
        columnQuantity <= 0
      ) {
        failPersisted('portion quantity column is invalid.');
      }
      if (
        snapshotQuantity !== undefined &&
        columnQuantity !== portionQuantity
      ) {
        failPersisted('portion quantity snapshots disagree.');
      }
      portionQuantity = columnQuantity;
    }
    if (
      typeof measurementAmount !== 'number' ||
      !Number.isFinite(measurementAmount) ||
      measurementAmount <= 0 ||
      (measurementUnit !== 'g' && measurementUnit !== 'ml') ||
      kind !== 'portion' ||
      quantity !== measurementAmount * portionQuantity ||
      unit !== measurementUnit ||
      portionId !== amount.portionId ||
      basisUnit !== measurementUnit
    ) {
      failPersisted('portion amount snapshot is inconsistent.');
    }
    if (
      customPortion !== null &&
      (amount.portionId !== customPortion.id ||
        amount.label !== customPortion.label ||
        measurementUnit !== 'g' ||
        measurementAmount !== customPortion.weightGrams)
    ) {
      failPersisted('custom portion snapshot is inconsistent.');
    }
    return {
      kind: 'portion',
      portionId: amount.portionId,
      label: amount.label,
      quantity: portionQuantity,
      measurement: {
        amount: measurementAmount,
        unit: measurementUnit,
      },
    };
  }

  failPersisted('amount kind is invalid.');
}

function validatePersistedMealCategory(value: unknown): MealCategory | null {
  if (value === null || value === undefined) return null;
  if (
    typeof value !== 'string' ||
    !MEAL_CATEGORIES.includes(value as MealCategory)
  ) {
    failPersisted('meal_category is invalid.');
  }
  return value as MealCategory;
}

function validatePersistedNutrients(value: unknown): FoodLogCalculatedNutrients {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    failPersisted('nutrients must be an object.');
  }
  const source = value as Record<string, unknown>;
  const keys = Object.keys(source);
  if (
    keys.length !== NUTRIENT_CODES.length ||
    keys.some((key) => !NUTRIENT_CODE_SET.has(key))
  ) {
    failPersisted('nutrients have missing or unknown keys.');
  }

  const nutrients = {} as Record<NutrientCode, number | null>;
  for (const code of NUTRIENT_CODES) {
    if (!(code in source)) {
      failPersisted(`nutrient ${code} is missing.`);
    }
    const raw = source[code];
    if (raw === null) {
      nutrients[code] = null;
    } else if (
      typeof raw === 'number' &&
      Number.isFinite(raw) &&
      raw >= 0
    ) {
      nutrients[code] = raw;
    } else {
      failPersisted(`nutrient ${code} must be null or non-negative finite.`);
    }
  }
  return nutrients;
}

function mapRowToEntry(row: unknown): FoodLogEntry {
  if (typeof row !== 'object' || row === null || Array.isArray(row)) {
    failPersisted('row must be an object.');
  }
  const record = row as Record<string, unknown>;

  if (typeof record.log_id !== 'string' || record.log_id.trim().length === 0) {
    failPersisted('log_id is invalid.');
  }
  if (typeof record.log_date !== 'string') {
    failPersisted('log_date is invalid.');
  }
  let date: string;
  try {
    date = validateFoodLogDate(record.log_date);
  } catch {
    failPersisted('log_date is invalid.');
  }
  if (
    typeof record.revision !== 'number' ||
    !Number.isInteger(record.revision) ||
    record.revision < 1
  ) {
    failPersisted('revision is invalid.');
  }

  const rawSource = record.source_record;
  const isPersonalSource =
    typeof rawSource === 'object' &&
    rawSource !== null &&
    !Array.isArray(rawSource) &&
    (rawSource as Record<string, unknown>).sourceId === 'elixer_authored';
  const food: FoodLogFood = isPersonalSource
    ? validatePersistedFoodFood(record.food)
    : validatePersistedFood(record.food);
  const sourceRecord: FoodLogSourceRecord = isPersonalSource
    ? validatePersistedPersonalSourceRecord(rawSource)
    : validatePersistedSourceRecord(rawSource);
  const profile: FoodLogNutritionProfile = isPersonalSource
    ? validatePersistedPersonalProfile(record.profile)
    : validatePersistedProfile(record.profile);
  const standardPortions = validatePersistedPortions(record.standard_portions);

  if (
    typeof record.canonical_food_id !== 'string' ||
    record.canonical_food_id !== food.id
  ) {
    failPersisted('canonical_food_id does not match the food snapshot.');
  }
  if (
    typeof record.source_record_id !== 'string' ||
    typeof record.source_id !== 'string' ||
    typeof record.source_version !== 'string' ||
    record.source_record_id !== sourceRecord.recordId ||
    record.source_id !== sourceRecord.sourceId ||
    record.source_version !== sourceRecord.sourceVersion
  ) {
    failPersisted('selected source record columns do not match the snapshot.');
  }
  if (
    sourceRecord.mapping.status !== 'mapped' ||
    sourceRecord.mapping.canonicalFoodId !== food.id
  ) {
    failPersisted('source record is not mapped to this canonical food.');
  }
  if (
    typeof record.profile_id !== 'string' ||
    record.profile_id !== profile.id ||
    profile.canonicalFoodId !== food.id
  ) {
    failPersisted('profile snapshot does not match the canonical food.');
  }
  if (standardPortions.some((portion) => portion.foodId !== food.id)) {
    failPersisted('standard portion does not match the canonical food.');
  }
  const customPortion = validatePersistedCustomPortion(
    record.custom_portion,
  );

  const amount = validatePersistedAmounts(
    record.amount,
    record.amount_kind,
    record.amount_quantity,
    record.amount_unit,
    record.amount_portion_id,
    record.portion_quantity,
    customPortion,
    profile,
  );
  const mealCategory = validatePersistedMealCategory(record.meal_category);
  const nutrients = validatePersistedNutrients(record.nutrients);

  return deepFreeze({
    id: record.log_id,
    date,
    revision: record.revision,
    mealCategory,
    food: cloneValue(food),
    sourceRecord: cloneValue(sourceRecord),
    profile: cloneValue(profile),
    standardPortions: cloneValue(standardPortions),
    customPortion: cloneValue(customPortion),
    amount: cloneValue(amount),
    nutrients: cloneValue(nutrients),
  });
}

function amountQuantity(amount: FoodLogResolvedAmount): number {
  return amount.kind === 'grams'
    ? amount.grams
    : amount.measurement.amount * amount.quantity;
}

function amountUnit(amount: FoodLogResolvedAmount): 'g' | 'ml' {
  return amount.kind === 'grams' ? 'g' : amount.measurement.unit;
}

function amountPortionId(amount: FoodLogResolvedAmount): string | null {
  return amount.kind === 'portion' ? amount.portionId : null;
}

function amountPortionQuantity(amount: FoodLogResolvedAmount): number | null {
  return amount.kind === 'portion' ? amount.quantity : null;
}

export function createFoodLogRepository(
  index: CatalogueSearchIndex,
): FoodLogRepository {
  async function fetchLogsForDate(
    userId: string,
    date: string,
  ): Promise<FoodLogEntry[]> {
    const result = await supabase
      .from(TABLE)
      .select(LOG_COLUMNS)
      .eq('user_id', userId)
      .eq('log_date', date)
      .order('log_id', { ascending: true });
    if (result.error) throwDatabaseError(result.error);
    if (!Array.isArray(result.data)) {
      throw new Error('Food log query returned malformed data.');
    }
    return result.data
      .map(mapRowToEntry)
      .sort(
        (left, right) =>
          compareStrings(left.date, right.date) ||
          compareStrings(left.id, right.id),
      );
  }

  async function createFoodLog(
    userId: string,
    input: CreateFoodLogInput,
  ): Promise<FoodLogEntry> {
    const authenticatedUserId = await requireAuthenticatedUserId(userId);
    if (typeof input !== 'object' || input === null) {
      fail('INVALID_LOG_ID', 'Food log input is required.');
    }
    const id = validateLogId(input.id);
    const date = validateFoodLogDate(input.date);
    const mealCategory = validateMealCategory(input.mealCategory);

    let logFood: FoodLogFood;
    let logSource: FoodLogSourceRecord;
    let logProfile: FoodLogNutritionProfile;
    let standardPortions: readonly StandardPortion[];

    if (input.personalFoodId !== undefined) {
      if (
        typeof input.personalFoodId !== 'string' ||
        input.personalFoodId.trim().length === 0
      ) {
        fail('INVALID_FOOD_REFERENCE', 'A personal food id is required.');
      }
      if (input.canonicalFoodId !== input.personalFoodId) {
        fail(
          'INVALID_FOOD_REFERENCE',
          'Personal food id must match the canonical food id.',
        );
      }
      const personalResult = await supabase
        .from(PERSONAL_FOODS_TABLE)
        .select(PERSONAL_FOOD_COLUMNS)
        .eq('user_id', authenticatedUserId)
        .eq('food_id', input.personalFoodId)
        .maybeSingle();
      if (personalResult.error) {
        throwDatabaseError(personalResult.error);
      }
      if (!personalResult.data) {
        fail(
          'PERSONAL_FOOD_NOT_FOUND',
          `Personal food not found: ${input.personalFoodId}`,
        );
      }
      const personalFood = mapRowToPersonalFood(personalResult.data);
      const snapshot = buildPersonalFoodSnapshot(personalFood);
      logFood = snapshot.food;
      logSource = snapshot.sourceRecord;
      logProfile = snapshot.profile;
      standardPortions = snapshot.standardPortions;
    } else {
      const { item, source } = resolveFoodLogSelection(
        index,
        input.canonicalFoodId,
      );
      logFood = item.food;
      logSource = source.sourceRecord;
      logProfile = source.profile;
      standardPortions = source.standardPortions;
    }

    const calculation = calculateFoodLogNutrients(
      logProfile,
      input.amount,
      standardPortions,
    );

    const result = await supabase
      .from(TABLE)
      .insert({
        user_id: authenticatedUserId,
        log_id: id,
        log_date: date,
        revision: 1,
        meal_category: mealCategory,
        canonical_food_id: logFood.id,
        source_record_id: logSource.recordId,
        source_id: logSource.sourceId,
        source_version: logSource.sourceVersion,
        profile_id: logProfile.id,
        amount_kind: calculation.amount.kind,
        amount_quantity: amountQuantity(calculation.amount),
        amount_unit: amountUnit(calculation.amount),
        amount_portion_id: amountPortionId(calculation.amount),
        portion_quantity: amountPortionQuantity(calculation.amount),
        custom_portion: cloneValue(calculation.customPortion),
        food: cloneValue(logFood),
        source_record: cloneValue(logSource),
        profile: cloneValue(logProfile),
        standard_portions: cloneValue(standardPortions),
        amount: cloneValue(calculation.amount),
        nutrients: cloneValue(calculation.nutrients),
      })
      .select(LOG_COLUMNS)
      .single();
    if (result.error) throwDatabaseError(result.error);
    if (!result.data) {
      throw new Error('Food log insert did not return a persisted row.');
    }
    return mapRowToEntry(result.data);
  }

  async function getFoodLogsByDate(
    userId: string,
    date: string,
  ): Promise<FoodLogEntry[]> {
    const authenticatedUserId = await requireAuthenticatedUserId(userId);
    const validDate = validateFoodLogDate(date);
    return fetchLogsForDate(authenticatedUserId, validDate);
  }

  async function updateFoodLog(
    userId: string,
    id: string,
    updates: UpdateFoodLogInput,
  ): Promise<FoodLogEntry> {
    const authenticatedUserId = await requireAuthenticatedUserId(userId);
    const logId = validateLogId(id);
    if (
      typeof updates !== 'object' ||
      updates === null ||
      (updates.date === undefined &&
        updates.amount === undefined &&
        updates.mealCategory === undefined)
    ) {
      fail('EMPTY_LOG_UPDATE', 'Provide a date, amount or meal category to update.');
    }
    const requestedDate =
      updates.date === undefined
        ? undefined
        : validateFoodLogDate(updates.date);
    const requestedMealCategory =
      updates.mealCategory === undefined
        ? undefined
        : validateMealCategory(updates.mealCategory);

    const existingResult = await supabase
      .from(TABLE)
      .select(LOG_COLUMNS)
      .eq('user_id', authenticatedUserId)
      .eq('log_id', logId)
      .maybeSingle();
    if (existingResult.error) throwDatabaseError(existingResult.error);
    if (!existingResult.data) {
      fail('LOG_NOT_FOUND', `Food log not found: ${logId}`);
    }
    const existing = mapRowToEntry(existingResult.data);

    let nextAmount = existing.amount;
    let nextNutrients = existing.nutrients;
    let nextCustomPortion = existing.customPortion;
    if (updates.amount !== undefined) {
      const calculation = calculateFoodLogNutrients(
        existing.profile,
        updates.amount as FoodLogAmountInput,
        existing.standardPortions,
      );
      nextAmount = calculation.amount;
      nextNutrients = calculation.nutrients;
      nextCustomPortion = calculation.customPortion;
    }

    const result = await supabase
      .from(TABLE)
      .update({
        log_date: requestedDate ?? existing.date,
        revision: existing.revision + 1,
        meal_category:
          requestedMealCategory === undefined
            ? existing.mealCategory
            : requestedMealCategory,
        amount_kind: nextAmount.kind,
        amount_quantity: amountQuantity(nextAmount),
        amount_unit: amountUnit(nextAmount),
        amount_portion_id: amountPortionId(nextAmount),
        portion_quantity: amountPortionQuantity(nextAmount),
        custom_portion: cloneValue(nextCustomPortion),
        amount: cloneValue(nextAmount),
        nutrients: cloneValue(nextNutrients),
      })
      .eq('user_id', authenticatedUserId)
      .eq('log_id', logId)
      .select(LOG_COLUMNS)
      .single();
    if (result.error) throwDatabaseError(result.error);
    if (!result.data) {
      throw new Error('Food log update did not return a persisted row.');
    }
    return mapRowToEntry(result.data);
  }

  async function deleteFoodLog(
    userId: string,
    id: string,
  ): Promise<FoodLogEntry> {
    const authenticatedUserId = await requireAuthenticatedUserId(userId);
    const logId = validateLogId(id);
    const result = await supabase
      .from(TABLE)
      .delete()
      .eq('user_id', authenticatedUserId)
      .eq('log_id', logId)
      .select(LOG_COLUMNS)
      .maybeSingle();
    if (result.error) throwDatabaseError(result.error);
    if (!result.data) {
      fail('LOG_NOT_FOUND', `Food log not found: ${logId}`);
    }
    return mapRowToEntry(result.data);
  }

  async function getDailyNutritionSummary(
    userId: string,
    date: string,
  ): Promise<DailyNutritionAggregate> {
    const authenticatedUserId = await requireAuthenticatedUserId(userId);
    const validDate = validateFoodLogDate(date);
    const entries = await fetchLogsForDate(authenticatedUserId, validDate);
    return calculateDailyNutritionTotals(validDate, entries);
  }

  async function fetchPersonalFoods(
    userId: string,
  ): Promise<PersonalFood[]> {
    const result = await supabase
      .from(PERSONAL_FOODS_TABLE)
      .select(PERSONAL_FOOD_COLUMNS)
      .eq('user_id', userId)
      .order('food_id', { ascending: true });
    if (result.error) {
      throwDatabaseError(result.error, 'DUPLICATE_PERSONAL_FOOD');
    }
    if (!Array.isArray(result.data)) {
      throw new Error('Personal food query returned malformed data.');
    }
    return result.data.map(mapRowToPersonalFood);
  }

  async function getPersonalFoods(userId: string): Promise<PersonalFood[]> {
    const authenticatedUserId = await requireAuthenticatedUserId(userId);
    return fetchPersonalFoods(authenticatedUserId);
  }

  async function createPersonalFood(
    userId: string,
    input: CreatePersonalFoodInput,
  ): Promise<PersonalFood> {
    const authenticatedUserId = await requireAuthenticatedUserId(userId);
    if (typeof input !== 'object' || input === null || Array.isArray(input)) {
      fail('INVALID_PERSONAL_FOOD', 'Personal food input is required.');
    }
    const existing = await fetchPersonalFoods(authenticatedUserId);
    const id =
      input.id === undefined
        ? nextPersonalFoodId()
        : (() => {
            if (typeof input.id !== 'string' || input.id.trim().length === 0) {
              fail('INVALID_PERSONAL_FOOD', 'Personal food id must be a non-empty string.');
            }
            return input.id.trim();
          })();
    const normalized = normalizePersonalFood(id, input);
    if (existing.some((food) => food.id === id)) {
      fail('DUPLICATE_PERSONAL_FOOD', 'A personal food with this id already exists.');
    }
    if (
      existing.some(
        (food) => food.name.toLowerCase() === normalized.name.toLowerCase(),
      )
    ) {
      fail('DUPLICATE_PERSONAL_FOOD', 'A personal food with this name already exists.');
    }
    const result = await supabase
      .from(PERSONAL_FOODS_TABLE)
      .insert({
        user_id: authenticatedUserId,
        food_id: normalized.id,
        name: normalized.name,
        calories_per_100g: normalized.caloriesPer100g,
        protein_per_100g: normalized.proteinPer100g,
        carbohydrate_per_100g: normalized.carbohydratePer100g,
        fat_per_100g: normalized.fatPer100g,
        fibre_per_100g: normalized.fibrePer100g,
        description: normalized.description,
        category: normalized.category,
      })
      .select(PERSONAL_FOOD_COLUMNS)
      .single();
    if (result.error) {
      throwDatabaseError(result.error, 'DUPLICATE_PERSONAL_FOOD');
    }
    if (!result.data) {
      throw new Error('Personal food insert did not return a persisted row.');
    }
    return mapRowToPersonalFood(result.data);
  }

  async function updatePersonalFood(
    userId: string,
    id: string,
    updates: UpdatePersonalFoodInput,
  ): Promise<PersonalFood> {
    const authenticatedUserId = await requireAuthenticatedUserId(userId);
    if (typeof id !== 'string' || id.trim().length === 0) {
      fail('INVALID_PERSONAL_FOOD', 'Personal food id must be a non-empty string.');
    }
    if (typeof updates !== 'object' || updates === null || Array.isArray(updates)) {
      fail('INVALID_PERSONAL_FOOD', 'Personal food updates are required.');
    }
    const existingResult = await supabase
      .from(PERSONAL_FOODS_TABLE)
      .select(PERSONAL_FOOD_COLUMNS)
      .eq('user_id', authenticatedUserId)
      .eq('food_id', id)
      .maybeSingle();
    if (existingResult.error) {
      throwDatabaseError(existingResult.error, 'DUPLICATE_PERSONAL_FOOD');
    }
    if (!existingResult.data) {
      fail('PERSONAL_FOOD_NOT_FOUND', `Personal food not found: ${id}`);
    }
    const existing = mapRowToPersonalFood(existingResult.data);
    const normalized = normalizePersonalFood(id, {
      name: updates.name !== undefined ? updates.name : existing.name,
      caloriesPer100g:
        updates.caloriesPer100g !== undefined
          ? updates.caloriesPer100g
          : existing.caloriesPer100g,
      proteinPer100g:
        updates.proteinPer100g !== undefined
          ? updates.proteinPer100g
          : existing.proteinPer100g,
      carbohydratePer100g:
        updates.carbohydratePer100g !== undefined
          ? updates.carbohydratePer100g
          : existing.carbohydratePer100g,
      fatPer100g:
        updates.fatPer100g !== undefined
          ? updates.fatPer100g
          : existing.fatPer100g,
      fibrePer100g:
        updates.fibrePer100g !== undefined
          ? updates.fibrePer100g
          : existing.fibrePer100g,
      description:
        updates.description !== undefined
          ? updates.description
          : existing.description,
      category:
        updates.category !== undefined ? updates.category : existing.category,
    });
    const allFoods = await fetchPersonalFoods(authenticatedUserId);
    if (
      allFoods.some(
        (food) =>
          food.id !== id &&
          food.name.toLowerCase() === normalized.name.toLowerCase(),
      )
    ) {
      fail('DUPLICATE_PERSONAL_FOOD', 'A personal food with this name already exists.');
    }
    const result = await supabase
      .from(PERSONAL_FOODS_TABLE)
      .update({
        name: normalized.name,
        calories_per_100g: normalized.caloriesPer100g,
        protein_per_100g: normalized.proteinPer100g,
        carbohydrate_per_100g: normalized.carbohydratePer100g,
        fat_per_100g: normalized.fatPer100g,
        fibre_per_100g: normalized.fibrePer100g,
        description: normalized.description,
        category: normalized.category,
      })
      .eq('user_id', authenticatedUserId)
      .eq('food_id', id)
      .select(PERSONAL_FOOD_COLUMNS)
      .single();
    if (result.error) {
      throwDatabaseError(result.error, 'DUPLICATE_PERSONAL_FOOD');
    }
    if (!result.data) {
      throw new Error('Personal food update did not return a persisted row.');
    }
    return mapRowToPersonalFood(result.data);
  }

  async function deletePersonalFood(
    userId: string,
    id: string,
  ): Promise<PersonalFood> {
    const authenticatedUserId = await requireAuthenticatedUserId(userId);
    if (typeof id !== 'string' || id.trim().length === 0) {
      fail('INVALID_PERSONAL_FOOD', 'Personal food id must be a non-empty string.');
    }
    const result = await supabase
      .from(PERSONAL_FOODS_TABLE)
      .delete()
      .eq('user_id', authenticatedUserId)
      .eq('food_id', id)
      .select(PERSONAL_FOOD_COLUMNS)
      .maybeSingle();
    if (result.error) {
      throwDatabaseError(result.error, 'DUPLICATE_PERSONAL_FOOD');
    }
    if (!result.data) {
      fail('PERSONAL_FOOD_NOT_FOUND', `Personal food not found: ${id}`);
    }
    const deleted = mapRowToPersonalFood(result.data);
    const portionsResult = await supabase
      .from(CUSTOM_PORTIONS_TABLE)
      .delete()
      .eq('user_id', authenticatedUserId)
      .eq('food_id', deleted.id);
    if (portionsResult.error) {
      throwDatabaseError(portionsResult.error, 'DUPLICATE_CUSTOM_PORTION');
    }
    return deleted;
  }

  async function getCustomPortions(
    userId: string,
    foodId?: string,
  ): Promise<SavedCustomPortion[]> {
    const authenticatedUserId = await requireAuthenticatedUserId(userId);
    if (
      foodId !== undefined &&
      (typeof foodId !== 'string' || foodId.trim().length === 0)
    ) {
      fail('INVALID_PORTION', 'A food id is required.');
    }
    let query = supabase
      .from(CUSTOM_PORTIONS_TABLE)
      .select(CUSTOM_PORTION_COLUMNS)
      .eq('user_id', authenticatedUserId);
    if (foodId !== undefined) query = query.eq('food_id', foodId);
    const result = await query
      .order('food_id', { ascending: true })
      .order('portion_id', { ascending: true });
    if (result.error) {
      throwDatabaseError(result.error, 'DUPLICATE_CUSTOM_PORTION');
    }
    if (!Array.isArray(result.data)) {
      throw new Error('Custom portion query returned malformed data.');
    }
    return result.data.map(mapRowToSavedCustomPortion);
  }

  async function createCustomPortion(
    userId: string,
    input: CreateCustomPortionInput,
  ): Promise<SavedCustomPortion> {
    const authenticatedUserId = await requireAuthenticatedUserId(userId);
    if (typeof input !== 'object' || input === null || Array.isArray(input)) {
      fail('INVALID_PORTION', 'Custom portion input is required.');
    }
    if (
      typeof input.portionId !== 'string' ||
      input.portionId.trim().length === 0
    ) {
      fail('INVALID_PORTION', 'Custom portion id must be a non-empty string.');
    }
    const portionId = input.portionId.trim();
    const fields = normalizeCustomPortionFields(
      input.foodId,
      input.label,
      input.weightGrams,
    );
    const existing = await getCustomPortions(authenticatedUserId);
    if (existing.some((portion) => portion.id === portionId)) {
      fail('DUPLICATE_CUSTOM_PORTION', 'A custom portion with this id already exists.');
    }
    if (
      existing.some(
        (portion) =>
          portion.foodId === fields.foodId &&
          portion.label.toLowerCase() === fields.label.toLowerCase(),
      )
    ) {
      fail(
        'DUPLICATE_CUSTOM_PORTION',
        'A custom portion with this name already exists for this food.',
      );
    }
    const result = await supabase
      .from(CUSTOM_PORTIONS_TABLE)
      .insert({
        user_id: authenticatedUserId,
        portion_id: portionId,
        food_id: fields.foodId,
        label: fields.label,
        weight_grams: fields.weightGrams,
      })
      .select(CUSTOM_PORTION_COLUMNS)
      .single();
    if (result.error) {
      throwDatabaseError(result.error, 'DUPLICATE_CUSTOM_PORTION');
    }
    if (!result.data) {
      throw new Error('Custom portion insert did not return a persisted row.');
    }
    return mapRowToSavedCustomPortion(result.data);
  }

  async function updateCustomPortion(
    userId: string,
    id: string,
    updates: UpdateCustomPortionInput,
  ): Promise<SavedCustomPortion> {
    const authenticatedUserId = await requireAuthenticatedUserId(userId);
    if (typeof id !== 'string' || id.trim().length === 0) {
      fail('INVALID_PORTION', 'Custom portion id must be a non-empty string.');
    }
    if (typeof updates !== 'object' || updates === null || Array.isArray(updates)) {
      fail('INVALID_PORTION', 'Custom portion updates are required.');
    }
    const existingResult = await supabase
      .from(CUSTOM_PORTIONS_TABLE)
      .select(CUSTOM_PORTION_COLUMNS)
      .eq('user_id', authenticatedUserId)
      .eq('portion_id', id)
      .maybeSingle();
    if (existingResult.error) {
      throwDatabaseError(existingResult.error, 'DUPLICATE_CUSTOM_PORTION');
    }
    if (!existingResult.data) {
      fail('CUSTOM_PORTION_NOT_FOUND', `Custom portion not found: ${id}`);
    }
    const existing = mapRowToSavedCustomPortion(existingResult.data);
    const fields = normalizeCustomPortionFields(
      existing.foodId,
      updates.label !== undefined ? updates.label : existing.label,
      updates.weightGrams !== undefined
        ? updates.weightGrams
        : existing.weightGrams,
    );
    const siblings = await getCustomPortions(
      authenticatedUserId,
      existing.foodId,
    );
    if (
      siblings.some(
        (portion) =>
          portion.id !== id &&
          portion.label.toLowerCase() === fields.label.toLowerCase(),
      )
    ) {
      fail(
        'DUPLICATE_CUSTOM_PORTION',
        'A custom portion with this name already exists for this food.',
      );
    }
    const result = await supabase
      .from(CUSTOM_PORTIONS_TABLE)
      .update({
        label: fields.label,
        weight_grams: fields.weightGrams,
      })
      .eq('user_id', authenticatedUserId)
      .eq('portion_id', id)
      .select(CUSTOM_PORTION_COLUMNS)
      .single();
    if (result.error) {
      throwDatabaseError(result.error, 'DUPLICATE_CUSTOM_PORTION');
    }
    if (!result.data) {
      throw new Error('Custom portion update did not return a persisted row.');
    }
    return mapRowToSavedCustomPortion(result.data);
  }

  async function deleteCustomPortion(
    userId: string,
    id: string,
  ): Promise<SavedCustomPortion> {
    const authenticatedUserId = await requireAuthenticatedUserId(userId);
    if (typeof id !== 'string' || id.trim().length === 0) {
      fail('INVALID_PORTION', 'Custom portion id must be a non-empty string.');
    }
    const result = await supabase
      .from(CUSTOM_PORTIONS_TABLE)
      .delete()
      .eq('user_id', authenticatedUserId)
      .eq('portion_id', id)
      .select(CUSTOM_PORTION_COLUMNS)
      .maybeSingle();
    if (result.error) {
      throwDatabaseError(result.error, 'DUPLICATE_CUSTOM_PORTION');
    }
    if (!result.data) {
      fail('CUSTOM_PORTION_NOT_FOUND', `Custom portion not found: ${id}`);
    }
    return mapRowToSavedCustomPortion(result.data);
  }

  return {
    createFoodLog,
    getFoodLogsByDate,
    updateFoodLog,
    deleteFoodLog,
    getDailyNutritionSummary,
    getPersonalFoods,
    createPersonalFood,
    updatePersonalFood,
    deletePersonalFood,
    getCustomPortions,
    createCustomPortion,
    updateCustomPortion,
    deleteCustomPortion,
  };
}
