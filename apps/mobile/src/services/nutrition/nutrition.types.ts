export type NutritionGoal =
  | 'fit_lose'
  | 'fit_gain'
  | 'muscular'
  | 'athleticism'
  | 'maintenance';

export type ActivityLevel =
  | 'sedentary'
  | 'light'
  | 'moderate'
  | 'very_active'
  | 'extra_active';

export type MetabolicSex = 'female' | 'male';

export type ScreeningAnswer = 'yes' | 'no' | 'not_applicable' | 'unknown';

export type NutritionSafetyScreening = {
  pregnancyOrBreastfeeding: ScreeningAnswer;
  eatingDisorderHistory: ScreeningAnswer;
  medicalConditionAffectingNutrition: ScreeningAnswer;
  medicationAffectingNutrition: ScreeningAnswer;
  clinicianDirectedDiet: ScreeningAnswer;
};

export type NutritionCalculationInput = {
  ageYears: number;
  weightKg: number;
  heightCm: number | null;
  activityLevel: ActivityLevel;
  goal: NutritionGoal;
  safetyScreening: NutritionSafetyScreening;
  metabolicSex?: MetabolicSex | null;
  bodyFatPercent?: number | null;
};

export type NutritionErrorCode =
  | 'MISSING_AGE'
  | 'INVALID_AGE'
  | 'AGE_UNDER_18'
  | 'AGE_ABOVE_SUPPORTED_RANGE'
  | 'MISSING_WEIGHT'
  | 'INVALID_WEIGHT'
  | 'MISSING_HEIGHT'
  | 'INVALID_HEIGHT'
  | 'MISSING_GOAL'
  | 'INVALID_GOAL'
  | 'MISSING_ACTIVITY_LEVEL'
  | 'INVALID_ACTIVITY_LEVEL'
  | 'INVALID_METABOLIC_SEX'
  | 'INVALID_BODY_FAT'
  | 'BODY_FAT_OUT_OF_RANGE'
  | 'SCREENING_INCOMPLETE'
  | 'INVALID_SCREENING_ANSWER'
  | 'PREGNANCY_BREASTFEEDING_RESTRICTION'
  | 'EATING_DISORDER_RESTRICTION'
  | 'MEDICAL_CONDITION_REVIEW_REQUIRED'
  | 'MEDICATION_REVIEW_REQUIRED'
  | 'CLINICIAN_DIRECTED_DIET_REVIEW_REQUIRED'
  | 'MISSING_BMR_BASIS'
  | 'BMI_UNDERWEIGHT_RESTRICTION'
  | 'BMI_UNDERWEIGHT_DEFICIT_RESTRICTION'
  | 'BMI_CLASS_III_REVIEW_REQUIRED'
  | 'CALORIE_TARGET_BELOW_FLOOR'
  | 'CALORIE_TARGET_ABOVE_AUTOMATED_LIMIT'
  | 'PROTEIN_SHARE_EXCEEDS_LIMIT'
  | 'MACRO_TARGET_INFEASIBLE'
  | 'FIBRE_EXCEEDS_CARBS'
  | 'MACRO_ENERGY_MISMATCH'
  | 'OUTPUT_NOT_FINITE';

export type NutritionWarningCode =
  | 'BMI_UNDERWEIGHT_NON_DEFICIT_CAUTION'
  | 'MACRO_ENERGY_ROUNDING_DIFFERENCE'
  | 'LOW_NORMAL_BMI_DEFICIT_CAUTION';

export type NutritionBmrMethod = 'mifflin_st_jeor' | 'katch_mccardle';

export type NutritionEstimate = {
  bmi: number;
  bmrKcal: number;
  tdeeKcal: number;
};

export type NutritionTargets = {
  caloriesKcal: number;
  proteinG: number;
  fatG: number;
  carbohydrateG: number;
  fibreG: number;
  macroEnergyKcal: number;
};

export type NutritionMeta = {
  engineVersion: string;
  methodologyVersion: string;
  bmrMethod: NutritionBmrMethod | null;
};

export type NutritionCalculationSuccess = {
  status: 'ok';
  targets: NutritionTargets;
  estimates: NutritionEstimate;
  warnings: NutritionWarningCode[];
  meta: NutritionMeta;
};

export type NutritionCalculationBlocked = {
  status: 'blocked';
  errors: NutritionErrorCode[];
  warnings: NutritionWarningCode[];
  meta: NutritionMeta;
};

export type NutritionCalculationResult =
  | NutritionCalculationSuccess
  | NutritionCalculationBlocked;
