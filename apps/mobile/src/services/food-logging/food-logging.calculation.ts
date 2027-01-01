import {
  NUTRIENT_CODES,
  NUTRIENT_CODE_SET,
} from '../food-catalogue/food-catalogue.constants';
import type {
  NutrientCode,
  StandardPortion,
} from '../food-catalogue/food-catalogue.types';
import { roundHalfUp } from '../nutrition/nutrition.calculation';
import type {
  CustomPortion,
  DailyNutrientCode,
  DailyNutritionAggregate,
  FoodLogAmountInput,
  FoodLogEntry,
  FoodLogErrorCode,
  FoodLogNutritionProfile,
  FoodLogNutritionResult,
  FoodLogResolvedAmount,
  MealCategory,
} from './food-logging.types';

export const MEAL_CATEGORIES: readonly MealCategory[] = [
  'breakfast',
  'post_breakfast',
  'lunch',
  'post_lunch',
  'dinner',
  'post_dinner',
];

const ROUNDING_DECIMALS = 3;

const DAILY_NUTRIENT_CODES: readonly DailyNutrientCode[] = [
  'energy_kcal',
  'protein',
  'carbohydrate',
  'fat',
  'fibre',
];

export class FoodLoggingError extends Error {
  readonly code: FoodLogErrorCode;

  constructor(code: FoodLogErrorCode, message: string) {
    super(message);
    this.name = 'FoodLoggingError';
    this.code = code;
  }
}

function fail(code: FoodLogErrorCode, message: string): never {
  throw new FoodLoggingError(code, message);
}

function isFinitePositive(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function isMeasurementUnit(value: unknown): value is 'g' | 'ml' {
  return value === 'g' || value === 'ml';
}

export function validateMealCategory(value: unknown): MealCategory {
  if (
    typeof value !== 'string' ||
    !MEAL_CATEGORIES.includes(value as MealCategory)
  ) {
    fail(
      'INVALID_MEAL_CATEGORY',
      'Meal category must be breakfast, post_breakfast, lunch, post_lunch, dinner or post_dinner.',
    );
  }
  return value as MealCategory;
}

export function validateFoodLogDate(value: unknown): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    fail('INVALID_DATE', 'Food log date must use YYYY-MM-DD format.');
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== value
  ) {
    fail('INVALID_DATE', 'Food log date must be a real calendar date.');
  }
  return value;
}

function validateNutrientValues(values: unknown): Record<NutrientCode, number | null> {
  if (typeof values !== 'object' || values === null || Array.isArray(values)) {
    fail('INVALID_NUTRIENT_VALUE', 'Nutrient values must be an object.');
  }

  const source = values as Record<string, unknown>;
  for (const key of Object.keys(source)) {
    if (!NUTRIENT_CODE_SET.has(key)) {
      fail('INVALID_NUTRIENT_VALUE', `Unknown nutrient code: ${key}`);
    }
  }

  const normalized = {} as Record<NutrientCode, number | null>;
  for (const code of NUTRIENT_CODES) {
    const raw = source[code];
    if (raw === undefined || raw === null) {
      normalized[code as NutrientCode] = null;
    } else if (
      typeof raw !== 'number' ||
      !Number.isFinite(raw) ||
      raw < 0
    ) {
      fail(
        'INVALID_NUTRIENT_VALUE',
        `Nutrient value for ${code} must be null or a finite non-negative number.`,
      );
    } else {
      normalized[code as NutrientCode] = raw;
    }
  }
  return normalized;
}

export function validateCustomPortion(value: unknown): CustomPortion {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    fail('INVALID_PORTION', 'Custom portion must be an object.');
  }
  const record = value as Record<string, unknown>;
  if (
    typeof record.id !== 'string' ||
    record.id.trim().length === 0 ||
    typeof record.label !== 'string' ||
    record.label.trim().length === 0 ||
    !isFinitePositive(record.weightGrams)
  ) {
    fail(
      'INVALID_PORTION',
      'Custom portion requires a name, id and positive finite weight in grams.',
    );
  }
  return {
    id: record.id,
    label: record.label.trim(),
    weightGrams: record.weightGrams,
  };
}

function resolveAmount(
  amount: FoodLogAmountInput,
  basisQuantity: number,
  basisUnit: 'g' | 'ml',
  standardPortions: readonly StandardPortion[],
): {
  resolved: FoodLogResolvedAmount;
  scaledQuantity: number;
  customPortion: CustomPortion | null;
} {
  if (typeof amount !== 'object' || amount === null) {
    fail('INVALID_AMOUNT', 'Food amount is required.');
  }

  if (amount.kind === 'grams') {
    if (!isFinitePositive(amount.grams)) {
      fail('INVALID_AMOUNT', 'Gram amount must be a finite positive number.');
    }
    if (basisUnit !== 'g') {
      fail(
        'UNIT_MISMATCH',
        'Gram amounts require a gram-based nutrient profile.',
      );
    }
    return {
      resolved: { kind: 'grams', grams: amount.grams, unit: 'g' },
      scaledQuantity: amount.grams,
      customPortion: null,
    };
  }

  if (amount.kind === 'portion') {
    if (typeof amount.portionId !== 'string' || amount.portionId.trim() === '') {
      fail('INVALID_PORTION', 'A standard portion id is required.');
    }
    if (!Array.isArray(standardPortions)) {
      fail('INVALID_PORTION', 'Standard portions are malformed.');
    }

    if (amount.customPortion !== undefined && amount.customPortion !== null) {
      const customPortion = validateCustomPortion(amount.customPortion);
      if (customPortion.id !== amount.portionId) {
        fail(
          'INVALID_PORTION',
          'Custom portion id must match the selected portion id.',
        );
      }
      if (basisUnit !== 'g') {
        fail(
          'UNIT_MISMATCH',
          'Custom portions require a gram-based nutrient profile.',
        );
      }
      const quantity = amount.quantity === undefined ? 1 : amount.quantity;
      if (!isFinitePositive(quantity)) {
        fail(
          'INVALID_AMOUNT',
          'Portion quantity must be a finite positive number.',
        );
      }
      return {
        resolved: {
          kind: 'portion',
          portionId: customPortion.id,
          label: customPortion.label,
          quantity,
          measurement: { amount: customPortion.weightGrams, unit: 'g' },
        },
        scaledQuantity: customPortion.weightGrams * quantity,
        customPortion,
      };
    }

    const portion = standardPortions.find(
      (candidate) => candidate.id === amount.portionId,
    );
    if (portion === undefined) {
      fail('INVALID_PORTION', `Unknown standard portion: ${amount.portionId}`);
    }
    const measurement = portion.measurement;
    if (
      typeof measurement !== 'object' ||
      measurement === null ||
      !isFinitePositive(measurement.amount) ||
      !isMeasurementUnit(measurement.unit)
    ) {
      fail('INVALID_PORTION', 'Standard portion measurement is invalid.');
    }
    if (measurement.unit !== basisUnit) {
      fail(
        'UNIT_MISMATCH',
        'Standard portion unit must match the nutrient profile basis unit.',
      );
    }
    const quantity = amount.quantity === undefined ? 1 : amount.quantity;
    if (!isFinitePositive(quantity)) {
      fail('INVALID_AMOUNT', 'Portion quantity must be a finite positive number.');
    }
    return {
      resolved: {
        kind: 'portion',
        portionId: portion.id,
        label: portion.label,
        quantity,
        measurement: {
          amount: measurement.amount,
          unit: measurement.unit,
        },
      },
      scaledQuantity: measurement.amount * quantity,
      customPortion: null,
    };
  }

  fail('INVALID_AMOUNT', 'Unsupported food amount kind.');
}

export function calculateFoodLogNutrients(
  profile: Pick<FoodLogNutritionProfile, 'basis' | 'values'>,
  amount: FoodLogAmountInput,
  standardPortions: readonly StandardPortion[] = [],
): FoodLogNutritionResult {
  if (typeof profile !== 'object' || profile === null) {
    fail('INVALID_CALCULATION_BASIS', 'Nutrient profile is required.');
  }
  const basis = profile.basis as unknown;
  if (typeof basis !== 'object' || basis === null) {
    fail('INVALID_CALCULATION_BASIS', 'Nutrition basis is required.');
  }
  const basisRecord = basis as Record<string, unknown>;
  if (
    basisRecord.quantity !== 100 ||
    !isMeasurementUnit(basisRecord.unit)
  ) {
    fail(
      'INVALID_CALCULATION_BASIS',
      'Nutrition basis must be exactly 100 g or 100 ml.',
    );
  }
  const basisUnit = basisRecord.unit;
  const baseValues = validateNutrientValues(
    (profile as { values?: unknown }).values,
  );
  const { resolved, scaledQuantity, customPortion } = resolveAmount(
    amount,
    basisRecord.quantity,
    basisUnit,
    standardPortions,
  );

  const factor = scaledQuantity / basisRecord.quantity;
  const nutrients = {} as Record<NutrientCode, number | null>;
  for (const code of NUTRIENT_CODES) {
    const value = baseValues[code];
    nutrients[code] =
      value === null
        ? null
        : roundHalfUp(value * factor, ROUNDING_DECIMALS);
  }

  return { amount: resolved, nutrients, customPortion };
}

export function calculateDailyNutritionTotals(
  date: string,
  entries: readonly FoodLogEntry[],
): DailyNutritionAggregate {
  const validDate = validateFoodLogDate(date);
  const dayEntries = entries.filter((entry) => entry.date === validDate);
  const logIds = dayEntries
    .map((entry) => entry.id)
    .sort((left, right) => (left < right ? -1 : left > right ? 1 : 0));

  const totals = {} as Record<DailyNutrientCode, number | null>;
  for (const code of DAILY_NUTRIENT_CODES) {
    let sum = 0;
    let missing = false;
    for (const entry of dayEntries) {
      const raw = (entry.nutrients as Record<string, unknown>)[code];
      if (raw === null) {
        missing = true;
        continue;
      }
      if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0) {
        fail(
          'INVALID_NUTRIENT_VALUE',
          `Nutrient value for ${code} must be null or a finite non-negative number.`,
        );
      }
      sum += raw;
    }
    totals[code] = missing ? null : roundHalfUp(sum, ROUNDING_DECIMALS);
  }

  return {
    date: validDate,
    logCount: dayEntries.length,
    logIds,
    totals,
  };
}
