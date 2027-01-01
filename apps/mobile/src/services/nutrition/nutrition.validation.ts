import {
  ACTIVITY_LEVELS,
  NUTRITION_AGE_RANGE,
  NUTRITION_BODY_FAT_RANGE_PERCENT,
  NUTRITION_GOALS,
  NUTRITION_HEIGHT_RANGE_CM,
  NUTRITION_WEIGHT_RANGE_KG,
  SCREENING_ANSWERS,
  SCREENING_QUESTION_ORDER,
} from './nutrition.constants';
import type {
  ActivityLevel,
  MetabolicSex,
  NutritionErrorCode,
  NutritionGoal,
  NutritionSafetyScreening,
  ScreeningAnswer,
} from './nutrition.types';

export type ValidatedNutritionInput = {
  ageYears: number;
  weightKg: number;
  heightCm: number;
  activityLevel: ActivityLevel;
  goal: NutritionGoal;
  safetyScreening: NutritionSafetyScreening;
  metabolicSex: MetabolicSex | null;
  bodyFatPercent: number | null;
};

export type NutritionInputValidationResult =
  | { ok: true; value: ValidatedNutritionInput }
  | { ok: false; errors: NutritionErrorCode[] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isGoal(value: unknown): value is NutritionGoal {
  return (
    typeof value === 'string' &&
    (NUTRITION_GOALS as readonly string[]).includes(value)
  );
}

function isActivityLevel(value: unknown): value is ActivityLevel {
  return (
    typeof value === 'string' &&
    (ACTIVITY_LEVELS as readonly string[]).includes(value)
  );
}

function isScreeningAnswer(value: unknown): value is ScreeningAnswer {
  return (
    typeof value === 'string' &&
    (SCREENING_ANSWERS as readonly string[]).includes(value)
  );
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function validateNutritionInput(
  input: unknown,
): NutritionInputValidationResult {
  const raw = isRecord(input) ? input : {};
  const errors: NutritionErrorCode[] = [];
  const addError = (code: NutritionErrorCode) => {
    if (!errors.includes(code)) errors.push(code);
  };

  let ageYears: number | null = null;
  if (raw.ageYears === undefined || raw.ageYears === null) {
    addError('MISSING_AGE');
  } else if (
    !isFiniteNumber(raw.ageYears) ||
    !Number.isInteger(raw.ageYears) ||
    raw.ageYears <= 0
  ) {
    addError('INVALID_AGE');
  } else if (raw.ageYears < NUTRITION_AGE_RANGE.min) {
    addError('AGE_UNDER_18');
  } else if (raw.ageYears > NUTRITION_AGE_RANGE.max) {
    addError('AGE_ABOVE_SUPPORTED_RANGE');
  } else {
    ageYears = raw.ageYears;
  }

  let weightKg: number | null = null;
  if (raw.weightKg === undefined || raw.weightKg === null) {
    addError('MISSING_WEIGHT');
  } else if (
    !isFiniteNumber(raw.weightKg) ||
    raw.weightKg < NUTRITION_WEIGHT_RANGE_KG.min ||
    raw.weightKg > NUTRITION_WEIGHT_RANGE_KG.max
  ) {
    addError('INVALID_WEIGHT');
  } else {
    weightKg = raw.weightKg;
  }

  let heightCm: number | null = null;
  if (raw.heightCm === undefined || raw.heightCm === null) {
    addError('MISSING_HEIGHT');
  } else if (
    !isFiniteNumber(raw.heightCm) ||
    raw.heightCm < NUTRITION_HEIGHT_RANGE_CM.min ||
    raw.heightCm > NUTRITION_HEIGHT_RANGE_CM.max
  ) {
    addError('INVALID_HEIGHT');
  } else {
    heightCm = raw.heightCm;
  }

  let goal: NutritionGoal | null = null;
  if (raw.goal === undefined || raw.goal === null) {
    addError('MISSING_GOAL');
  } else if (!isGoal(raw.goal)) {
    addError('INVALID_GOAL');
  } else {
    goal = raw.goal;
  }

  let activityLevel: ActivityLevel | null = null;
  if (raw.activityLevel === undefined || raw.activityLevel === null) {
    addError('MISSING_ACTIVITY_LEVEL');
  } else if (!isActivityLevel(raw.activityLevel)) {
    addError('INVALID_ACTIVITY_LEVEL');
  } else {
    activityLevel = raw.activityLevel;
  }

  let metabolicSex: MetabolicSex | null = null;
  if (raw.metabolicSex !== undefined && raw.metabolicSex !== null) {
    if (raw.metabolicSex === 'female' || raw.metabolicSex === 'male') {
      metabolicSex = raw.metabolicSex;
    } else {
      addError('INVALID_METABOLIC_SEX');
    }
  }

  let bodyFatPercent: number | null = null;
  if (raw.bodyFatPercent !== undefined && raw.bodyFatPercent !== null) {
    if (!isFiniteNumber(raw.bodyFatPercent)) {
      addError('INVALID_BODY_FAT');
    } else if (
      raw.bodyFatPercent < NUTRITION_BODY_FAT_RANGE_PERCENT.min ||
      raw.bodyFatPercent > NUTRITION_BODY_FAT_RANGE_PERCENT.max
    ) {
      addError('BODY_FAT_OUT_OF_RANGE');
    } else {
      bodyFatPercent = raw.bodyFatPercent;
    }
  }

  const screeningRaw = isRecord(raw.safetyScreening) ? raw.safetyScreening : null;
  const validAnswers: Partial<NutritionSafetyScreening> = {};
  for (const question of SCREENING_QUESTION_ORDER) {
    const answer = screeningRaw?.[question];
    if (answer === undefined || answer === null) {
      addError('SCREENING_INCOMPLETE');
    } else if (
      !isScreeningAnswer(answer) ||
      (answer === 'not_applicable' && question !== 'pregnancyOrBreastfeeding')
    ) {
      addError('INVALID_SCREENING_ANSWER');
    } else {
      validAnswers[question] = answer;
    }
  }

  if (
    errors.length > 0 ||
    ageYears === null ||
    weightKg === null ||
    heightCm === null ||
    goal === null ||
    activityLevel === null
  ) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    value: {
      ageYears,
      weightKg,
      heightCm,
      activityLevel,
      goal,
      safetyScreening: validAnswers as NutritionSafetyScreening,
      metabolicSex,
      bodyFatPercent,
    },
  };
}
