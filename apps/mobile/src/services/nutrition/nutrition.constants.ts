import type {
  ActivityLevel,
  NutritionGoal,
  NutritionSafetyScreening,
  ScreeningAnswer,
} from './nutrition.types';

export const NUTRITION_ENGINE_VERSION = '1.0.0';
export const NUTRITION_METHODOLOGY_VERSION = 'diet-nutrition-v1-provisional';

export const NUTRITION_AGE_RANGE = { min: 18, max: 100 } as const;
export const NUTRITION_WEIGHT_RANGE_KG = { min: 20, max: 500 } as const;
export const NUTRITION_HEIGHT_RANGE_CM = { min: 50, max: 300 } as const;
export const NUTRITION_BODY_FAT_RANGE_PERCENT = { min: 2, max: 70 } as const;

export const NUTRITION_FIT_LOSE_CALORIE_FLOOR_KCAL = 1200;
export const NUTRITION_FAT_FLOOR_G_PER_KG = 0.5;
export const NUTRITION_FIBRE_G_PER_1000_KCAL = 14;
export const NUTRITION_MACRO_ENERGY_TOLERANCE_KCAL = 2;

export const NUTRITION_BMI_BANDS = {
  severeUnderweightBelow: 16,
  normalBelow: 18.5,
  classIIIAtOrAbove: 40,
} as const;

export const NUTRITION_GOALS: readonly NutritionGoal[] = [
  'fit_lose',
  'fit_gain',
  'muscular',
  'athleticism',
  'maintenance',
];

export const ACTIVITY_LEVELS: readonly ActivityLevel[] = [
  'sedentary',
  'light',
  'moderate',
  'very_active',
  'extra_active',
];

export const ACTIVITY_MULTIPLIERS: Readonly<Record<ActivityLevel, number>> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  very_active: 1.725,
  extra_active: 1.9,
};

export type NutritionGoalPolicy = {
  calorieDeltaFraction: number;
  proteinGPerKg: number;
  fatFraction: number;
};

export const GOAL_POLICIES: Readonly<Record<NutritionGoal, NutritionGoalPolicy>> = {
  fit_lose: {
    calorieDeltaFraction: -0.15,
    proteinGPerKg: 1.8,
    fatFraction: 0.25,
  },
  fit_gain: {
    calorieDeltaFraction: 0.1,
    proteinGPerKg: 1.6,
    fatFraction: 0.25,
  },
  muscular: {
    calorieDeltaFraction: 0.075,
    proteinGPerKg: 2.0,
    fatFraction: 0.25,
  },
  athleticism: {
    calorieDeltaFraction: 0,
    proteinGPerKg: 1.6,
    fatFraction: 0.25,
  },
  maintenance: {
    calorieDeltaFraction: 0,
    proteinGPerKg: 1.4,
    fatFraction: 0.3,
  },
};

export const SCREENING_QUESTION_ORDER: readonly (keyof NutritionSafetyScreening)[] = [
  'pregnancyOrBreastfeeding',
  'eatingDisorderHistory',
  'medicalConditionAffectingNutrition',
  'medicationAffectingNutrition',
  'clinicianDirectedDiet',
];

export const SCREENING_ANSWERS: readonly ScreeningAnswer[] = [
  'yes',
  'no',
  'not_applicable',
  'unknown',
];
