import {
  ACTIVITY_MULTIPLIERS,
  GOAL_POLICIES,
  NUTRITION_ENGINE_VERSION,
  NUTRITION_FAT_FLOOR_G_PER_KG,
  NUTRITION_FIBRE_G_PER_1000_KCAL,
  NUTRITION_FIT_LOSE_CALORIE_FLOOR_KCAL,
  NUTRITION_MACRO_ENERGY_TOLERANCE_KCAL,
  NUTRITION_METHODOLOGY_VERSION,
} from './nutrition.constants';
import {
  calculateRawBmi,
  evaluateBmiSafety,
  evaluateScreeningRestrictions,
} from './nutrition.safety';
import type {
  NutritionBmrMethod,
  NutritionCalculationBlocked,
  NutritionCalculationInput,
  NutritionCalculationResult,
  NutritionErrorCode,
  NutritionEstimate,
  NutritionMeta,
  NutritionTargets,
  NutritionWarningCode,
} from './nutrition.types';
import { validateNutritionInput } from './nutrition.validation';

export function roundHalfUp(value: number, decimals = 0): number {
  const factor = 10 ** decimals;
  const scaled = Math.abs(value) * factor;
  const tolerance = Number.EPSILON * Math.max(1, scaled) * 8;
  const sign = value < 0 ? -1 : 1;
  return (sign * Math.floor(scaled + 0.5 + tolerance)) / factor;
}

function buildMeta(bmrMethod: NutritionBmrMethod | null): NutritionMeta {
  return {
    engineVersion: NUTRITION_ENGINE_VERSION,
    methodologyVersion: NUTRITION_METHODOLOGY_VERSION,
    bmrMethod,
  };
}

function blockedResult(
  errors: NutritionErrorCode[],
  warnings: NutritionWarningCode[],
): NutritionCalculationBlocked {
  return {
    status: 'blocked',
    errors,
    warnings,
    meta: buildMeta(null),
  };
}

function isFinitePositive(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

export function calculateNutritionTargets(
  input: NutritionCalculationInput,
): NutritionCalculationResult {
  const validation = validateNutritionInput(input);
  if (!validation.ok) {
    return blockedResult(validation.errors, []);
  }

  const data = validation.value;
  const warnings: NutritionWarningCode[] = [];

  const screeningErrors = evaluateScreeningRestrictions(data.safetyScreening);
  if (screeningErrors.length > 0) {
    return blockedResult(screeningErrors, warnings);
  }

  const rawBmi = calculateRawBmi(data.weightKg, data.heightCm);
  const bmiSafety = evaluateBmiSafety(rawBmi, data.goal);
  warnings.push(...bmiSafety.warnings);
  if (bmiSafety.errors.length > 0) {
    return blockedResult(bmiSafety.errors, warnings);
  }

  let bmrMethod: NutritionBmrMethod;
  let rawBmr: number;

  if (data.metabolicSex !== null) {
    bmrMethod = 'mifflin_st_jeor';
    const sexConstant = data.metabolicSex === 'male' ? 5 : -161;
    rawBmr =
      10 * data.weightKg +
      6.25 * data.heightCm -
      5 * data.ageYears +
      sexConstant;
  } else if (data.bodyFatPercent !== null) {
    bmrMethod = 'katch_mccardle';
    const leanMassKg = data.weightKg * (1 - data.bodyFatPercent / 100);
    rawBmr = 370 + 21.6 * leanMassKg;
  } else {
    return blockedResult(['MISSING_BMR_BASIS'], warnings);
  }

  const rawTdee = rawBmr * ACTIVITY_MULTIPLIERS[data.activityLevel];
  const policy = GOAL_POLICIES[data.goal];
  const rawCalories = rawTdee + policy.calorieDeltaFraction * rawTdee;

  if (
    data.goal === 'fit_lose' &&
    rawCalories < NUTRITION_FIT_LOSE_CALORIE_FLOOR_KCAL
  ) {
    return blockedResult(['CALORIE_TARGET_BELOW_FLOOR'], warnings);
  }

  const caloriesKcal = roundHalfUp(rawCalories);
  const proteinG = roundHalfUp(data.weightKg * policy.proteinGPerKg);

  const fatAllocationG = (caloriesKcal * policy.fatFraction) / 9;
  const fatFloorG = data.weightKg * NUTRITION_FAT_FLOOR_G_PER_KG;
  const fatG = roundHalfUp(Math.max(fatAllocationG, fatFloorG));

  const remainingCalories = caloriesKcal - 4 * proteinG - 9 * fatG;
  if (remainingCalories < 0) {
    return blockedResult(['MACRO_TARGET_INFEASIBLE'], warnings);
  }

  const carbohydrateG = roundHalfUp(remainingCalories / 4);
  const macroEnergyKcal = 4 * proteinG + 9 * fatG + 4 * carbohydrateG;
  const macroEnergyDifference = Math.abs(macroEnergyKcal - caloriesKcal);

  if (macroEnergyDifference > NUTRITION_MACRO_ENERGY_TOLERANCE_KCAL) {
    return blockedResult(['MACRO_ENERGY_MISMATCH'], warnings);
  }
  if (macroEnergyDifference > 0) {
    warnings.push('MACRO_ENERGY_ROUNDING_DIFFERENCE');
  }

  const fibreG = roundHalfUp(
    (NUTRITION_FIBRE_G_PER_1000_KCAL * caloriesKcal) / 1000,
  );
  if (fibreG > carbohydrateG) {
    return blockedResult(['FIBRE_EXCEEDS_CARBS'], warnings);
  }

  const targets: NutritionTargets = {
    caloriesKcal,
    proteinG,
    fatG,
    carbohydrateG,
    fibreG,
    macroEnergyKcal,
  };
  const estimates: NutritionEstimate = {
    bmi: roundHalfUp(rawBmi, 1),
    bmrKcal: roundHalfUp(rawBmr),
    tdeeKcal: roundHalfUp(rawTdee),
  };

  if (
    !Object.values(targets).every(isFinitePositive) ||
    !Object.values(estimates).every(isFinitePositive)
  ) {
    return blockedResult(['OUTPUT_NOT_FINITE'], warnings);
  }

  return {
    status: 'ok',
    targets,
    estimates,
    warnings,
    meta: buildMeta(bmrMethod),
  };
}
