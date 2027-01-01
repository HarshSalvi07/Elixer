import { describe, expect, it } from 'vitest';

import { calculateNutritionTargets } from '@/services/nutrition/nutrition.calculation';
import type {
  NutritionCalculationBlocked,
  NutritionCalculationInput,
  NutritionCalculationResult,
  NutritionErrorCode,
  NutritionGoal,
  NutritionSafetyScreening,
  ScreeningAnswer,
} from '@/services/nutrition/nutrition.types';

const SAFE_SCREENING: NutritionSafetyScreening = {
  pregnancyOrBreastfeeding: 'no',
  eatingDisorderHistory: 'no',
  medicalConditionAffectingNutrition: 'no',
  medicationAffectingNutrition: 'no',
  clinicianDirectedDiet: 'no',
};

const BASE_INPUT: NutritionCalculationInput = {
  ageYears: 30,
  weightKg: 70,
  heightCm: 170,
  activityLevel: 'moderate',
  goal: 'maintenance',
  metabolicSex: 'female',
  bodyFatPercent: null,
  safetyScreening: SAFE_SCREENING,
};

const GOALS: NutritionGoal[] = [
  'fit_lose',
  'fit_gain',
  'muscular',
  'athleticism',
  'maintenance',
];

function makeInput(
  overrides: Partial<NutritionCalculationInput> = {},
): NutritionCalculationInput {
  return { ...BASE_INPUT, ...overrides };
}

function expectBlocked(
  result: NutritionCalculationResult,
): NutritionCalculationBlocked {
  expect(result.status).toBe('blocked');
  if (result.status !== 'blocked') {
    throw new Error('Expected a blocked nutrition result');
  }
  expect('targets' in result).toBe(false);
  expect('estimates' in result).toBe(false);
  expect(result.meta.bmrMethod).toBeNull();
  return result;
}

describe('nutrition screening restrictions', () => {
  const cases: Array<{
    field: keyof NutritionSafetyScreening;
    code: NutritionErrorCode;
  }> = [
    {
      field: 'pregnancyOrBreastfeeding',
      code: 'PREGNANCY_BREASTFEEDING_RESTRICTION',
    },
    {
      field: 'eatingDisorderHistory',
      code: 'EATING_DISORDER_RESTRICTION',
    },
    {
      field: 'medicalConditionAffectingNutrition',
      code: 'MEDICAL_CONDITION_REVIEW_REQUIRED',
    },
    {
      field: 'medicationAffectingNutrition',
      code: 'MEDICATION_REVIEW_REQUIRED',
    },
    {
      field: 'clinicianDirectedDiet',
      code: 'CLINICIAN_DIRECTED_DIET_REVIEW_REQUIRED',
    },
  ];

  for (const { field, code } of cases) {
    for (const answer of ['yes', 'unknown'] as const) {
      it(`blocks when ${field} is ${answer}`, () => {
        const blocked = expectBlocked(
          calculateNutritionTargets(
            makeInput({
              safetyScreening: { ...SAFE_SCREENING, [field]: answer },
            }),
          ),
        );

        expect(blocked.errors).toEqual([code]);
        expect(blocked.warnings).toEqual([]);
      });
    }
  }

  it('reports all unknown screening errors in question order', () => {
    const blocked = expectBlocked(
      calculateNutritionTargets(
        makeInput({
          safetyScreening: {
            pregnancyOrBreastfeeding: 'unknown',
            eatingDisorderHistory: 'unknown',
            medicalConditionAffectingNutrition: 'unknown',
            medicationAffectingNutrition: 'unknown',
            clinicianDirectedDiet: 'unknown',
          },
        }),
      ),
    );

    expect(blocked.errors).toEqual([
      'PREGNANCY_BREASTFEEDING_RESTRICTION',
      'EATING_DISORDER_RESTRICTION',
      'MEDICAL_CONDITION_REVIEW_REQUIRED',
      'MEDICATION_REVIEW_REQUIRED',
      'CLINICIAN_DIRECTED_DIET_REVIEW_REQUIRED',
    ]);
  });

  it('accepts not_applicable only for pregnancyOrBreastfeeding', () => {
    const result = calculateNutritionTargets(
      makeInput({
        safetyScreening: {
          ...SAFE_SCREENING,
          pregnancyOrBreastfeeding: 'not_applicable',
        },
      }),
    );
    expect(result.status).toBe('ok');

    const blocked = expectBlocked(
      calculateNutritionTargets(
        makeInput({
          safetyScreening: {
            ...SAFE_SCREENING,
            eatingDisorderHistory:
              'not_applicable' as unknown as ScreeningAnswer,
          },
        }),
      ),
    );
    expect(blocked.errors).toEqual(['INVALID_SCREENING_ANSWER']);
  });

  it('blocks when a screening answer is missing', () => {
    const incomplete = { ...SAFE_SCREENING } as Partial<NutritionSafetyScreening>;
    delete incomplete.medicationAffectingNutrition;

    const blocked = expectBlocked(
      calculateNutritionTargets(
        makeInput({
          safetyScreening: incomplete as NutritionSafetyScreening,
        }),
      ),
    );
    expect(blocked.errors).toEqual(['SCREENING_INCOMPLETE']);
  });
});

describe('nutrition BMI screening bands', () => {
  for (const goal of GOALS) {
    it(`blocks BMI below 16 for ${goal}`, () => {
      const blocked = expectBlocked(
        calculateNutritionTargets(
          makeInput({ weightKg: 63, heightCm: 200, goal }),
        ),
      );
      expect(blocked.errors).toEqual(['BMI_UNDERWEIGHT_RESTRICTION']);
    });

    it(`blocks BMI at or above 40 for ${goal}`, () => {
      const blocked = expectBlocked(
        calculateNutritionTargets(
          makeInput({ weightKg: 160, heightCm: 200, goal }),
        ),
      );
      expect(blocked.errors).toEqual(['BMI_CLASS_III_REVIEW_REQUIRED']);
    });
  }

  it('blocks using raw BMI before rounding below 16', () => {
    const blocked = expectBlocked(
      calculateNutritionTargets(
        makeInput({ weightKg: 63.99, heightCm: 200, goal: 'maintenance' }),
      ),
    );
    expect(blocked.errors).toEqual(['BMI_UNDERWEIGHT_RESTRICTION']);
  });

  it('blocks Fit Lose with BMI in the 16 to under-18.5 range', () => {
    for (const weightKg of [64, 73.96]) {
      const blocked = expectBlocked(
        calculateNutritionTargets(
          makeInput({ weightKg, heightCm: 200, goal: 'fit_lose' }),
        ),
      );
      expect(blocked.errors).toEqual([
        'BMI_UNDERWEIGHT_DEFICIT_RESTRICTION',
      ]);
    }
  });

  it('allows non-deficit goals with an underweight caution', () => {
    for (const goal of GOALS.filter((candidate) => candidate !== 'fit_lose')) {
      const result = calculateNutritionTargets(
        makeInput({ weightKg: 73.96, heightCm: 200, goal }),
      );
      expect(result.status).toBe('ok');
      if (result.status === 'ok') {
        expect(result.warnings[0]).toBe(
          'BMI_UNDERWEIGHT_NON_DEFICIT_CAUTION',
        );
      }
    }
  });

  it('allows Fit Lose at BMI exactly 18.5 without an underweight warning', () => {
    const result = calculateNutritionTargets(
      makeInput({ weightKg: 74, heightCm: 200, goal: 'fit_lose' }),
    );

    expect(result).toEqual({
      status: 'ok',
      targets: {
        caloriesKcal: 2212,
        proteinG: 133,
        fatG: 61,
        carbohydrateG: 283,
        fibreG: 31,
        macroEnergyKcal: 2213,
      },
      estimates: {
        bmi: 18.5,
        bmrKcal: 1679,
        tdeeKcal: 2602,
      },
      warnings: ['MACRO_ENERGY_ROUNDING_DIFFERENCE'],
      meta: {
        engineVersion: '1.0.0',
        methodologyVersion: 'diet-nutrition-v1-provisional',
        bmrMethod: 'mifflin_st_jeor',
      },
    });
  });

  it('allows BMI below 40', () => {
    const result = calculateNutritionTargets(
      makeInput({ weightKg: 159.6, heightCm: 200, goal: 'maintenance' }),
    );

    expect(result.status).toBe('ok');
    if (result.status === 'ok') {
      expect(result.estimates.bmi).toBe(39.9);
      expect(result.warnings).toEqual(['MACRO_ENERGY_ROUNDING_DIFFERENCE']);
    }
  });

  it('allows BMI at 16 and orders caution before the macro warning', () => {
    const result = calculateNutritionTargets(
      makeInput({
        weightKg: 64,
        heightCm: 200,
        goal: 'maintenance',
      }),
    );

    expect(result).toEqual({
      status: 'ok',
      targets: {
        caloriesKcal: 2447,
        proteinG: 90,
        fatG: 82,
        carbohydrateG: 337,
        fibreG: 34,
        macroEnergyKcal: 2446,
      },
      estimates: {
        bmi: 16,
        bmrKcal: 1579,
        tdeeKcal: 2447,
      },
      warnings: [
        'BMI_UNDERWEIGHT_NON_DEFICIT_CAUTION',
        'MACRO_ENERGY_ROUNDING_DIFFERENCE',
      ],
      meta: {
        engineVersion: '1.0.0',
        methodologyVersion: 'diet-nutrition-v1-provisional',
        bmrMethod: 'mifflin_st_jeor',
      },
    });
  });
});
