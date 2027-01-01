import {
  NUTRITION_BMI_BANDS,
  SCREENING_QUESTION_ORDER,
} from './nutrition.constants';
import type {
  NutritionErrorCode,
  NutritionGoal,
  NutritionSafetyScreening,
  NutritionWarningCode,
} from './nutrition.types';

type ScreeningQuestion = keyof NutritionSafetyScreening;

const SCREENING_RESTRICTION_CODES: Record<
  ScreeningQuestion,
  NutritionErrorCode
> = {
  pregnancyOrBreastfeeding: 'PREGNANCY_BREASTFEEDING_RESTRICTION',
  eatingDisorderHistory: 'EATING_DISORDER_RESTRICTION',
  medicalConditionAffectingNutrition: 'MEDICAL_CONDITION_REVIEW_REQUIRED',
  medicationAffectingNutrition: 'MEDICATION_REVIEW_REQUIRED',
  clinicianDirectedDiet: 'CLINICIAN_DIRECTED_DIET_REVIEW_REQUIRED',
};

export type NutritionSafetyEvaluation = {
  errors: NutritionErrorCode[];
  warnings: NutritionWarningCode[];
};

export function calculateRawBmi(weightKg: number, heightCm: number): number {
  const heightM = heightCm / 100;
  return weightKg / (heightM * heightM);
}

export function evaluateScreeningRestrictions(
  screening: NutritionSafetyScreening,
): NutritionErrorCode[] {
  const errors: NutritionErrorCode[] = [];

  for (const question of SCREENING_QUESTION_ORDER) {
    const answer = screening[question];
    if (answer === 'yes' || answer === 'unknown') {
      errors.push(SCREENING_RESTRICTION_CODES[question]);
    }
  }

  return errors;
}

export function evaluateBmiSafety(
  rawBmi: number,
  goal: NutritionGoal,
): NutritionSafetyEvaluation {
  if (rawBmi < NUTRITION_BMI_BANDS.severeUnderweightBelow) {
    return {
      errors: ['BMI_UNDERWEIGHT_RESTRICTION'],
      warnings: [],
    };
  }

  if (rawBmi < NUTRITION_BMI_BANDS.normalBelow) {
    if (goal === 'fit_lose') {
      return {
        errors: ['BMI_UNDERWEIGHT_DEFICIT_RESTRICTION'],
        warnings: [],
      };
    }

    return {
      errors: [],
      warnings: ['BMI_UNDERWEIGHT_NON_DEFICIT_CAUTION'],
    };
  }

  if (rawBmi >= NUTRITION_BMI_BANDS.classIIIAtOrAbove) {
    return {
      errors: ['BMI_CLASS_III_REVIEW_REQUIRED'],
      warnings: [],
    };
  }

  return { errors: [], warnings: [] };
}
