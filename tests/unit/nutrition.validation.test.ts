import { describe, expect, it } from 'vitest';

import type {
  NutritionCalculationInput,
  NutritionSafetyScreening,
} from '@/services/nutrition/nutrition.types';
import { validateNutritionInput } from '@/services/nutrition/nutrition.validation';

const SAFE_SCREENING: NutritionSafetyScreening = {
  pregnancyOrBreastfeeding: 'no',
  eatingDisorderHistory: 'no',
  medicalConditionAffectingNutrition: 'no',
  medicationAffectingNutrition: 'no',
  clinicianDirectedDiet: 'no',
};

const VALID_INPUT: NutritionCalculationInput = {
  ageYears: 30,
  weightKg: 70,
  heightCm: 170,
  activityLevel: 'moderate',
  goal: 'maintenance',
  safetyScreening: SAFE_SCREENING,
  metabolicSex: 'female',
  bodyFatPercent: null,
};

function inputWith(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { ...VALID_INPUT, ...overrides };
}

function errorsFor(input: unknown): string[] {
  const result = validateNutritionInput(input);
  expect(result.ok).toBe(false);
  return result.ok ? [] : [...result.errors];
}

describe('nutrition input validation', () => {
  it('normalizes a valid input and preserves all fields', () => {
    expect(validateNutritionInput(VALID_INPUT)).toEqual({
      ok: true,
      value: {
        ageYears: 30,
        weightKg: 70,
        heightCm: 170,
        activityLevel: 'moderate',
        goal: 'maintenance',
        safetyScreening: SAFE_SCREENING,
        metabolicSex: 'female',
        bodyFatPercent: null,
      },
    });
  });

  it('normalizes omitted optional fields to null', () => {
    const result = validateNutritionInput({
      ...VALID_INPUT,
      metabolicSex: undefined,
      bodyFatPercent: undefined,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.metabolicSex).toBeNull();
    expect(result.value.bodyFatPercent).toBeNull();
  });

  it('accepts a fully omitted optional profile', () => {
    const requiredInput: NutritionCalculationInput = {
      ageYears: VALID_INPUT.ageYears,
      weightKg: VALID_INPUT.weightKg,
      heightCm: VALID_INPUT.heightCm,
      activityLevel: VALID_INPUT.activityLevel,
      goal: VALID_INPUT.goal,
      safetyScreening: SAFE_SCREENING,
    };

    const result = validateNutritionInput(requiredInput);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.metabolicSex).toBeNull();
    expect(result.value.bodyFatPercent).toBeNull();
  });

  it('reports all missing fields in deterministic field order', () => {
    expect(errorsFor({})).toEqual([
      'MISSING_AGE',
      'MISSING_WEIGHT',
      'MISSING_HEIGHT',
      'MISSING_GOAL',
      'MISSING_ACTIVITY_LEVEL',
      'SCREENING_INCOMPLETE',
    ]);
  });

  it('reports multiple invalid fields in deterministic field order', () => {
    expect(
      errorsFor({
        ageYears: 16,
        weightKg: 19.99,
        heightCm: 49.99,
        goal: 'bulk',
        activityLevel: 'extreme',
        metabolicSex: 'other',
        bodyFatPercent: 1,
        safetyScreening: {
          ...SAFE_SCREENING,
          pregnancyOrBreastfeeding: 'maybe',
        },
      }),
    ).toEqual([
      'AGE_UNDER_18',
      'INVALID_WEIGHT',
      'INVALID_HEIGHT',
      'INVALID_GOAL',
      'INVALID_ACTIVITY_LEVEL',
      'INVALID_METABOLIC_SEX',
      'BODY_FAT_OUT_OF_RANGE',
      'INVALID_SCREENING_ANSWER',
    ]);
  });

  it.each([undefined, null])('reports missing age for %s', (ageYears) => {
    expect(errorsFor(inputWith({ ageYears }))).toEqual(['MISSING_AGE']);
  });

  it.each([0, -1, 18.5, Number.NaN, Number.POSITIVE_INFINITY, '30'])(
    'reports invalid age for %j',
    (ageYears) => {
      expect(errorsFor(inputWith({ ageYears }))).toEqual(['INVALID_AGE']);
    },
  );

  it.each([1, 13, 17])('blocks under-18 age %i', (ageYears) => {
    expect(errorsFor(inputWith({ ageYears }))).toEqual(['AGE_UNDER_18']);
  });

  it.each([18, 100])('accepts supported age boundary %i', (ageYears) => {
    expect(validateNutritionInput(inputWith({ ageYears })).ok).toBe(true);
  });

  it.each([101, 120])('blocks unsupported age >100: %i', (ageYears) => {
    expect(errorsFor(inputWith({ ageYears }))).toEqual(['AGE_ABOVE_SUPPORTED_RANGE']);
  });

  it.each([undefined, null])('reports missing weight for %s', (weightKg) => {
    expect(errorsFor(inputWith({ weightKg }))).toEqual(['MISSING_WEIGHT']);
  });

  it.each([19.99, 500.01, 0, Number.NaN, Number.POSITIVE_INFINITY, '70'])(
    'reports invalid weight for %j',
    (weightKg) => {
      expect(errorsFor(inputWith({ weightKg }))).toEqual(['INVALID_WEIGHT']);
    },
  );

  it.each([20, 500])('accepts weight boundary %i kg', (weightKg) => {
    expect(validateNutritionInput(inputWith({ weightKg })).ok).toBe(true);
  });

  it.each([undefined, null])('reports missing height for %s', (heightCm) => {
    expect(errorsFor(inputWith({ heightCm }))).toEqual(['MISSING_HEIGHT']);
  });

  it.each([49.99, 300.01, 0, Number.NaN, Number.POSITIVE_INFINITY, '170'])(
    'reports invalid height for %j',
    (heightCm) => {
      expect(errorsFor(inputWith({ heightCm }))).toEqual(['INVALID_HEIGHT']);
    },
  );

  it.each([50, 300])('accepts height boundary %i cm', (heightCm) => {
    expect(validateNutritionInput(inputWith({ heightCm })).ok).toBe(true);
  });

  it.each([undefined, null])('reports missing goal for %s', (goal) => {
    expect(errorsFor(inputWith({ goal }))).toEqual(['MISSING_GOAL']);
  });

  it.each(['', 'bulk', 123])('reports invalid goal for %j', (goal) => {
    expect(errorsFor(inputWith({ goal }))).toEqual(['INVALID_GOAL']);
  });

  it.each([
    'fit_lose',
    'fit_gain',
    'muscular',
    'athleticism',
    'maintenance',
  ])('accepts goal %s', (goal) => {
    expect(validateNutritionInput(inputWith({ goal })).ok).toBe(true);
  });

  it.each([undefined, null])('reports missing activity level for %s', (activityLevel) => {
    expect(errorsFor(inputWith({ activityLevel }))).toEqual(['MISSING_ACTIVITY_LEVEL']);
  });

  it.each(['', 'extreme', 123])('reports invalid activity level for %j', (activityLevel) => {
    expect(errorsFor(inputWith({ activityLevel }))).toEqual(['INVALID_ACTIVITY_LEVEL']);
  });

  it.each(['sedentary', 'light', 'moderate', 'very_active', 'extra_active'])(
    'accepts activity level %s',
    (activityLevel) => {
      expect(validateNutritionInput(inputWith({ activityLevel })).ok).toBe(true);
    },
  );

  it.each(['other', '', 0])('reports invalid metabolic sex for %j', (metabolicSex) => {
    expect(errorsFor(inputWith({ metabolicSex }))).toEqual(['INVALID_METABOLIC_SEX']);
  });

  it.each(['female', 'male'])('accepts metabolic sex %s', (metabolicSex) => {
    expect(validateNutritionInput(inputWith({ metabolicSex })).ok).toBe(true);
  });

  it.each([1.99, 70.01, 0])('reports out-of-range body fat for %s', (bodyFatPercent) => {
    expect(errorsFor(inputWith({ bodyFatPercent }))).toEqual(['BODY_FAT_OUT_OF_RANGE']);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, '20'])(
    'reports invalid body fat for %j',
    (bodyFatPercent) => {
      expect(errorsFor(inputWith({ bodyFatPercent }))).toEqual(['INVALID_BODY_FAT']);
    },
  );

  it.each([2, 70])('accepts body fat boundary %s', (bodyFatPercent) => {
    expect(validateNutritionInput(inputWith({ bodyFatPercent })).ok).toBe(true);
  });

  it('reports missing screening when the screening object is absent', () => {
    expect(errorsFor(inputWith({ safetyScreening: undefined }))).toEqual([
      'SCREENING_INCOMPLETE',
    ]);
  });

  it('reports missing screening for every missing screening answer', () => {
    expect(
      errorsFor(
        inputWith({
          safetyScreening: {
            ...SAFE_SCREENING,
            eatingDisorderHistory: undefined,
          },
        }),
      ),
    ).toEqual(['SCREENING_INCOMPLETE']);
  });

  it('accepts not_applicable only for pregnancy/breastfeeding', () => {
    expect(
      validateNutritionInput(
        inputWith({
          safetyScreening: {
            ...SAFE_SCREENING,
            pregnancyOrBreastfeeding: 'not_applicable',
          },
        }),
      ).ok,
    ).toBe(true);

    for (const field of [
      'eatingDisorderHistory',
      'medicalConditionAffectingNutrition',
      'medicationAffectingNutrition',
      'clinicianDirectedDiet',
    ] as const) {
      expect(
        errorsFor(
          inputWith({
            safetyScreening: { ...SAFE_SCREENING, [field]: 'not_applicable' },
          }),
        ),
      ).toEqual(['INVALID_SCREENING_ANSWER']);
    }
  });

  it.each([
    'pregnancyOrBreastfeeding',
    'eatingDisorderHistory',
    'medicalConditionAffectingNutrition',
    'medicationAffectingNutrition',
    'clinicianDirectedDiet',
  ] as const)('reports invalid screening answer for %s', (field) => {
    expect(
      errorsFor(
        inputWith({
          safetyScreening: { ...SAFE_SCREENING, [field]: 'prefer not to answer' },
        }),
      ),
    ).toEqual(['INVALID_SCREENING_ANSWER']);
  });

  it('accepts yes and unknown screening answers during validation', () => {
    expect(
      validateNutritionInput(
        inputWith({
          safetyScreening: {
            pregnancyOrBreastfeeding: 'yes',
            eatingDisorderHistory: 'unknown',
            medicalConditionAffectingNutrition: 'yes',
            medicationAffectingNutrition: 'no',
            clinicianDirectedDiet: 'unknown',
          },
        }),
      ).ok,
    ).toBe(true);
  });
});
