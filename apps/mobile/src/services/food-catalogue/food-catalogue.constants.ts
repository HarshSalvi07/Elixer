import type {
  ExternalFoodSourceId,
  FoodCategory,
  FoodKind,
  FoodPreparationState,
  FoodSourceId,
  LicenceId,
  NutrientCode,
  NutrientDefinition,
  SourceLicencePolicy,
} from './food-catalogue.types';

export const FOOD_CATEGORIES = [
  'grains_and_pasta',
  'vegetables',
  'fruits',
  'legumes_and_pulses',
  'nuts_and_seeds',
  'dairy_and_alternatives',
  'meat_poultry_and_fish',
  'eggs',
  'fats_and_oils',
  'beverages',
  'sweets_and_snacks',
  'mixed_dishes',
  'other',
] as const satisfies readonly FoodCategory[];

export const FOOD_KINDS = [
  'raw',
  'cooked',
  'composite',
  'packaged',
] as const satisfies readonly FoodKind[];

export const FOOD_PREPARATION_STATES = [
  'raw',
  'cooked',
  'processed',
  'packaged',
] as const satisfies readonly FoodPreparationState[];

export const EXTERNAL_FOOD_SOURCE_IDS = [
  'usda_fdc_foundation',
  'usda_fdc_sr_legacy',
] as const satisfies readonly ExternalFoodSourceId[];

export const FOOD_SOURCE_IDS = [
  ...EXTERNAL_FOOD_SOURCE_IDS,
  'elixer_authored',
] as const satisfies readonly FoodSourceId[];

export const LICENCE_IDS = ['CC0-1.0', 'ELIXER-INTERNAL'] as const satisfies readonly LicenceId[];

export const USDA_FDC_ATTRIBUTION_TEXT =
  'U.S. Department of Agriculture, Agricultural Research Service. FoodData Central, 2019. fdc.nal.usda.gov.';

export const DEFAULT_SOURCE_LICENCE_POLICIES: readonly SourceLicencePolicy[] = [
  {
    sourceId: 'usda_fdc_foundation',
    licenceId: 'CC0-1.0',
    acceptanceStatus: 'pending_product_signoff',
    attributionText: USDA_FDC_ATTRIBUTION_TEXT,
  },
  {
    sourceId: 'usda_fdc_sr_legacy',
    licenceId: 'CC0-1.0',
    acceptanceStatus: 'pending_product_signoff',
    attributionText: USDA_FDC_ATTRIBUTION_TEXT,
  },
  {
    sourceId: 'elixer_authored',
    licenceId: 'ELIXER-INTERNAL',
    acceptanceStatus: 'accepted',
    attributionText: '',
  },
];

export const NUTRIENT_DEFINITIONS = [
  {
    code: 'energy_kcal',
    displayName: 'Calories',
    unit: 'kcal',
    group: 'primary',
  },
  {
    code: 'protein',
    displayName: 'Protein',
    unit: 'g',
    group: 'primary',
  },
  {
    code: 'carbohydrate',
    displayName: 'Carbohydrate',
    unit: 'g',
    group: 'primary',
  },
  {
    code: 'fat',
    displayName: 'Fat',
    unit: 'g',
    group: 'primary',
  },
  {
    code: 'fibre',
    displayName: 'Fibre',
    unit: 'g',
    group: 'advanced',
  },
  {
    code: 'sugar',
    displayName: 'Sugar',
    unit: 'g',
    group: 'advanced',
  },
  {
    code: 'saturated_fat',
    displayName: 'Saturated fat',
    unit: 'g',
    group: 'advanced',
  },
  {
    code: 'sodium',
    displayName: 'Sodium',
    unit: 'mg',
    group: 'advanced',
  },
] as const satisfies readonly NutrientDefinition[];

export const NUTRIENT_CODES = [
  'energy_kcal',
  'protein',
  'carbohydrate',
  'fat',
  'fibre',
  'sugar',
  'saturated_fat',
  'sodium',
] as const satisfies readonly NutrientCode[];

export const PRIMARY_NUTRIENT_CODES = [
  'energy_kcal',
  'protein',
  'carbohydrate',
  'fat',
] as const satisfies readonly NutrientCode[];

export const FOOD_CATEGORY_SET: ReadonlySet<string> = new Set(FOOD_CATEGORIES);
export const FOOD_KIND_SET: ReadonlySet<string> = new Set(FOOD_KINDS);
export const FOOD_PREPARATION_STATE_SET: ReadonlySet<string> = new Set(
  FOOD_PREPARATION_STATES,
);
export const FOOD_SOURCE_ID_SET: ReadonlySet<string> = new Set(FOOD_SOURCE_IDS);
export const EXTERNAL_FOOD_SOURCE_ID_SET: ReadonlySet<string> = new Set(
  EXTERNAL_FOOD_SOURCE_IDS,
);
export const NUTRIENT_CODE_SET: ReadonlySet<string> = new Set(NUTRIENT_CODES);
