import type {
  CanonicalFood,
  ElixerMetadataOrigin,
  ExternalSourceRecord,
  NutrientCode,
  NutritionProfile,
  PortionMeasurement,
  StandardPortion,
} from '../food-catalogue/food-catalogue.types';

export type FoodLogErrorCode =
  | 'INVALID_LOG_ID'
  | 'DUPLICATE_LOG_ID'
  | 'LOG_NOT_FOUND'
  | 'EMPTY_LOG_UPDATE'
  | 'INVALID_DATE'
  | 'INVALID_MEAL_CATEGORY'
  | 'INVALID_FOOD_REFERENCE'
  | 'NO_SUITABLE_PROFILE'
  | 'INVALID_AMOUNT'
  | 'INVALID_PORTION'
  | 'UNIT_MISMATCH'
  | 'INVALID_NUTRIENT_VALUE'
  | 'INVALID_CALCULATION_BASIS'
  | 'INVALID_PERSONAL_FOOD'
  | 'DUPLICATE_PERSONAL_FOOD'
  | 'PERSONAL_FOOD_NOT_FOUND'
  | 'DUPLICATE_CUSTOM_PORTION'
  | 'CUSTOM_PORTION_NOT_FOUND';

export type MealCategory =
  | 'breakfast'
  | 'post_breakfast'
  | 'lunch'
  | 'post_lunch'
  | 'dinner'
  | 'post_dinner';

export type CustomPortion = {
  readonly id: string;
  readonly label: string;
  readonly weightGrams: number;
};

export type PersonalFoodSourceRecord = Readonly<{
  recordId: string;
  sourceId: 'elixer_authored';
  sourceVersion: string;
  sourceRecordId: string;
  originalName: string;
  licenceId: 'ELIXER-INTERNAL';
  mapping: Readonly<{
    status: 'mapped';
    canonicalFoodId: string;
  }>;
}>;

export type FoodLogSourceRecord =
  | ExternalSourceRecord
  | PersonalFoodSourceRecord;

export type PersonalNutritionProfile = Readonly<{
  id: string;
  version: string;
  canonicalFoodId: string;
  origin: ElixerMetadataOrigin;
  basis: { quantity: 100; unit: 'g' };
  values: Partial<Record<NutrientCode, number | null>>;
  status: 'approved';
}>;

export type FoodLogNutritionProfile =
  | NutritionProfile
  | PersonalNutritionProfile;

export type FoodLogFood = Readonly<
  CanonicalFood & {
    description?: string | null;
    personalCategory?: string | null;
  }
>;

export type PersonalFood = Readonly<{
  id: string;
  name: string;
  caloriesPer100g: number;
  proteinPer100g: number;
  carbohydratePer100g: number;
  fatPer100g: number;
  fibrePer100g: number | null;
  description: string | null;
  category: string | null;
}>;

export type PersonalFoodInput = Omit<PersonalFood, 'id'>;

export type CreatePersonalFoodInput = PersonalFoodInput & { id?: string };

export type UpdatePersonalFoodInput = Partial<PersonalFoodInput>;

export type SavedCustomPortion = Readonly<
  CustomPortion & {
    foodId: string;
  }
>;

export type CreateCustomPortionInput = Readonly<{
  portionId: string;
  foodId: string;
  label: string;
  weightGrams: number;
}>;

export type UpdateCustomPortionInput = Partial<
  Pick<SavedCustomPortion, 'label' | 'weightGrams'>
>;

export type FoodLogAmountInput =
  | { kind: 'grams'; grams: number }
  | {
      kind: 'portion';
      portionId: string;
      quantity?: number;
      customPortion?: CustomPortion;
    };

export type FoodLogResolvedAmount =
  | { kind: 'grams'; grams: number; unit: 'g' }
  | {
      kind: 'portion';
      portionId: string;
      label: string;
      quantity: number;
      measurement: PortionMeasurement;
    };

export type FoodLogCalculatedNutrients = Readonly<
  Record<NutrientCode, number | null>
>;

export type FoodLogEntry = Readonly<{
  id: string;
  date: string;
  revision: number;
  mealCategory: MealCategory | null;
  food: FoodLogFood;
  sourceRecord: FoodLogSourceRecord;
  profile: FoodLogNutritionProfile;
  standardPortions: readonly StandardPortion[];
  customPortion: CustomPortion | null;
  amount: FoodLogResolvedAmount;
  nutrients: FoodLogCalculatedNutrients;
}>;

export type FoodLogNutritionResult = {
  amount: FoodLogResolvedAmount;
  nutrients: FoodLogCalculatedNutrients;
  customPortion: CustomPortion | null;
};

export type DailyNutrientCode =
  | 'energy_kcal'
  | 'protein'
  | 'carbohydrate'
  | 'fat'
  | 'fibre';

export type DailyNutritionTotals = Readonly<
  Record<DailyNutrientCode, number | null>
>;

export type DailyNutritionAggregate = {
  readonly date: string;
  readonly logCount: number;
  readonly logIds: readonly string[];
  readonly totals: DailyNutritionTotals;
};

export type CreateFoodLogInput = {
  id: string;
  date: string;
  canonicalFoodId: string;
  personalFoodId?: string;
  amount: FoodLogAmountInput;
  mealCategory: MealCategory;
};

export type UpdateFoodLogInput = {
  date?: string;
  amount?: FoodLogAmountInput;
  mealCategory?: MealCategory;
};

export type FoodLogService = {
  createLog(input: CreateFoodLogInput): FoodLogEntry;
  updateLog(id: string, updates: UpdateFoodLogInput): FoodLogEntry;
  removeLog(id: string): FoodLogEntry;
  getLog(id: string): FoodLogEntry | null;
  listLogs(date?: string): FoodLogEntry[];
  getDailySummary(date: string): DailyNutritionAggregate;
};
