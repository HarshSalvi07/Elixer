import {
  NUTRIENT_CODES,
  NUTRIENT_CODE_SET,
} from '../food-catalogue/food-catalogue.constants';
import type {
  CanonicalFood,
  NutrientCode,
  StandardPortion,
} from '../food-catalogue/food-catalogue.types';
import { FoodLoggingError } from './food-logging.calculation';
import type {
  FoodLogFood,
  FoodLogSourceRecord,
  PersonalFood,
  PersonalFoodInput,
  PersonalFoodSourceRecord,
  PersonalNutritionProfile,
} from './food-logging.types';

export const PERSONAL_FOOD_NUTRIENT_CODES = NUTRIENT_CODES;

function fail(message: string): never {
  throw new FoodLoggingError('INVALID_PERSONAL_FOOD', message);
}

function isFiniteNonNegative(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function readRequiredNumber(value: unknown, label: string): number {
  if (!isFiniteNonNegative(value)) {
    fail(`${label} must be a finite non-negative number.`);
  }
  return value;
}

function readOptionalNumber(value: unknown, label: string): number | null {
  if (value === null || value === undefined) return null;
  if (!isFiniteNonNegative(value)) {
    fail(`${label} must be a finite non-negative number.`);
  }
  return value;
}

function readOptionalText(value: unknown, label: string): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') {
    fail(`${label} must be text.`);
  }
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

export function normalizePersonalFoodInput(value: unknown): PersonalFoodInput {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    fail('Personal food must be an object.');
  }
  const record = value as Record<string, unknown>;
  if (typeof record.name !== 'string' || record.name.trim().length === 0) {
    fail('Personal food name is required.');
  }
  const caloriesPer100g = readRequiredNumber(
    record.caloriesPer100g,
    'Calories per 100 g',
  );
  const proteinPer100g = readRequiredNumber(
    record.proteinPer100g,
    'Protein per 100 g',
  );
  const carbohydratePer100g = readRequiredNumber(
    record.carbohydratePer100g,
    'Carbohydrates per 100 g',
  );
  const fatPer100g = readRequiredNumber(record.fatPer100g, 'Fat per 100 g');
  const fibrePer100g = readOptionalNumber(
    record.fibrePer100g,
    'Fibre per 100 g',
  );

  if (caloriesPer100g > 900) {
    fail('Calories per 100 g cannot exceed 900 kcal.');
  }
  const macroGrams = proteinPer100g + carbohydratePer100g + fatPer100g;
  if (macroGrams > 105) {
    fail(
      'Protein, carbohydrates and fat together cannot exceed 100 g per 100 g.',
    );
  }

  return {
    name: record.name.trim(),
    caloriesPer100g,
    proteinPer100g,
    carbohydratePer100g,
    fatPer100g,
    fibrePer100g,
    description: readOptionalText(record.description, 'Description'),
    category: readOptionalText(record.category, 'Category'),
  };
}

export function normalizePersonalFood(
  id: unknown,
  value: unknown,
): PersonalFood {
  if (typeof id !== 'string' || id.trim().length === 0) {
    fail('Personal food id must be a non-empty string.');
  }
  return { id, ...normalizePersonalFoodInput(value) };
}

export function buildPersonalFoodSnapshot(food: PersonalFood): {
  food: FoodLogFood;
  sourceRecord: PersonalFoodSourceRecord;
  profile: PersonalNutritionProfile;
  standardPortions: readonly StandardPortion[];
} {
  const canonical: FoodLogFood = {
    id: food.id,
    displayName: food.name,
    category: 'other',
    foodKind: 'composite',
    preparationState: 'processed',
    status: 'approved',
    description: food.description,
    personalCategory: food.category,
  };
  const values: Partial<Record<NutrientCode, number | null>> = {};
  for (const code of NUTRIENT_CODES) values[code] = null;
  values.energy_kcal = food.caloriesPer100g;
  values.protein = food.proteinPer100g;
  values.carbohydrate = food.carbohydratePer100g;
  values.fat = food.fatPer100g;
  values.fibre = food.fibrePer100g;

  return {
    food: canonical,
    sourceRecord: {
      recordId: `personal-record-${food.id}`,
      sourceId: 'elixer_authored',
      sourceVersion: '1',
      sourceRecordId: `personal-${food.id}`,
      originalName: food.name,
      licenceId: 'ELIXER-INTERNAL',
      mapping: { status: 'mapped', canonicalFoodId: food.id },
    },
    profile: {
      id: `personal-profile-${food.id}`,
      version: '1',
      canonicalFoodId: food.id,
      origin: {
        kind: 'elixer_authored',
        authoredVersion: 'personal',
        licenceId: 'ELIXER-INTERNAL',
      },
      basis: { quantity: 100, unit: 'g' },
      values,
      status: 'approved',
    },
    standardPortions: [],
  };
}

export function isPersonalSourceRecord(
  sourceRecord: FoodLogSourceRecord,
): sourceRecord is PersonalFoodSourceRecord {
  return sourceRecord.sourceId === 'elixer_authored';
}

export function validatePersistedPersonalSourceRecord(
  value: unknown,
): PersonalFoodSourceRecord {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Invalid persisted food log: personal source is invalid.');
  }
  const record = value as Record<string, unknown>;
  const mapping = record.mapping as Record<string, unknown> | undefined;
  if (
    typeof record.recordId !== 'string' ||
    record.recordId.trim().length === 0 ||
    record.sourceId !== 'elixer_authored' ||
    typeof record.sourceVersion !== 'string' ||
    record.sourceVersion.trim().length === 0 ||
    typeof record.sourceRecordId !== 'string' ||
    record.sourceRecordId.trim().length === 0 ||
    typeof record.originalName !== 'string' ||
    record.originalName.trim().length === 0 ||
    record.licenceId !== 'ELIXER-INTERNAL' ||
    typeof mapping !== 'object' ||
    mapping === null ||
    mapping.status !== 'mapped' ||
    typeof mapping.canonicalFoodId !== 'string' ||
    mapping.canonicalFoodId.trim().length === 0
  ) {
    throw new Error('Invalid persisted food log: personal source is invalid.');
  }
  return record as unknown as PersonalFoodSourceRecord;
}

export function validatePersistedPersonalProfile(
  value: unknown,
): PersonalNutritionProfile {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Invalid persisted food log: personal profile is invalid.');
  }
  const record = value as Record<string, unknown>;
  const origin = record.origin as Record<string, unknown> | undefined;
  const basis = record.basis as Record<string, unknown> | undefined;
  const values = record.values as Record<string, unknown> | undefined;
  if (
    typeof record.id !== 'string' ||
    record.id.trim().length === 0 ||
    typeof record.version !== 'string' ||
    record.version.trim().length === 0 ||
    typeof record.canonicalFoodId !== 'string' ||
    record.canonicalFoodId.trim().length === 0 ||
    record.status !== 'approved' ||
    typeof origin !== 'object' ||
    origin === null ||
    origin.kind !== 'elixer_authored' ||
    typeof origin.authoredVersion !== 'string' ||
    origin.authoredVersion.trim().length === 0 ||
    origin.licenceId !== 'ELIXER-INTERNAL' ||
    typeof basis !== 'object' ||
    basis === null ||
    basis.quantity !== 100 ||
    basis.unit !== 'g' ||
    typeof values !== 'object' ||
    values === null ||
    Array.isArray(values)
  ) {
    throw new Error('Invalid persisted food log: personal profile is invalid.');
  }
  for (const [code, nutrientValue] of Object.entries(values)) {
    if (
      !NUTRIENT_CODE_SET.has(code) ||
      (nutrientValue !== null && !isFiniteNonNegative(nutrientValue))
    ) {
      throw new Error('Invalid persisted food log: personal profile is invalid.');
    }
  }
  return record as unknown as PersonalNutritionProfile;
}

export function validatePersistedFoodFood(value: unknown): FoodLogFood {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Invalid persisted food log: food is invalid.');
  }
  const record = value as Record<string, unknown>;
  if (
    typeof record.id !== 'string' ||
    record.id.trim().length === 0 ||
    typeof record.displayName !== 'string' ||
    record.displayName.trim().length === 0 ||
    record.category !== 'other' ||
    record.foodKind !== 'composite' ||
    record.preparationState !== 'processed' ||
    record.status !== 'approved'
  ) {
    throw new Error('Invalid persisted food log: food is invalid.');
  }
  return record as unknown as FoodLogFood;
}

export function asFoodLogFood(
  food: Readonly<CanonicalFood>,
): FoodLogFood {
  return food as FoodLogFood;
}
