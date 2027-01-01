import { describe, expect, it } from 'vitest';

import {
  calculateNutritionTargets,
  roundHalfUp,
} from '@/services/nutrition/nutrition.calculation';
import {
  NUTRITION_ENGINE_VERSION,
  NUTRITION_METHODOLOGY_VERSION,
} from '@/services/nutrition/nutrition.constants';
import type {
  ActivityLevel,
  NutritionCalculationBlocked,
  NutritionCalculationInput,
  NutritionCalculationResult,
  NutritionCalculationSuccess,
  NutritionGoal,
  NutritionSafetyScreening,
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

function makeInput(
  overrides: Partial<NutritionCalculationInput> = {},
): NutritionCalculationInput {
  return { ...BASE_INPUT, ...overrides };
}

function expectOk(result: NutritionCalculationResult): NutritionCalculationSuccess {
  expect(result.status).toBe('ok');
  if (result.status !== 'ok') {
    throw new Error('Expected a successful nutrition result');
  }
  return result;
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

describe('roundHalfUp', () => {
  it('rounds half ties upward with decimal-aware precision', () => {
    expect(roundHalfUp(2.5)).toBe(3);
    expect(roundHalfUp(31.5)).toBe(32);
    expect(roundHalfUp(114.75)).toBe(115);
    expect(roundHalfUp(2447.5)).toBe(2448);
    expect(roundHalfUp(1.005, 2)).toBe(1.01);
    expect(roundHalfUp(2.675, 2)).toBe(2.68);
  });

  it('does not round sub-tie values upward', () => {
    expect(roundHalfUp(2.674999999, 2)).toBe(2.67);
    expect(roundHalfUp(2447.45)).toBe(2447);
  });

  it('rounds the decimal half-up examples used by the engine', () => {
    expect(roundHalfUp(2249.825)).toBe(2250);
  });
});

describe('nutrition engine input contracts', () => {
  it('returns ordered validation errors for an empty input without throwing', () => {
    const blocked = expectBlocked(
      calculateNutritionTargets({} as NutritionCalculationInput),
    );

    expect(blocked.errors).toEqual([
      'MISSING_AGE',
      'MISSING_WEIGHT',
      'MISSING_HEIGHT',
      'MISSING_GOAL',
      'MISSING_ACTIVITY_LEVEL',
      'SCREENING_INCOMPLETE',
    ]);
    expect(blocked.warnings).toEqual([]);
  });

  it.each([18, 100])('accepts supported age boundary %i', (ageYears) => {
    expect(calculateNutritionTargets(makeInput({ ageYears })).status).toBe('ok');
  });

  it.each([
    [17, 'AGE_UNDER_18'],
    [101, 'AGE_ABOVE_SUPPORTED_RANGE'],
  ] as const)('blocks age %i with %s', (ageYears, code) => {
    const blocked = expectBlocked(
      calculateNutritionTargets(makeInput({ ageYears })),
    );
    expect(blocked.errors).toEqual([code]);
  });

  it('blocks missing height even when Katch–McArdle could use body fat', () => {
    const blocked = expectBlocked(
      calculateNutritionTargets(
        makeInput({
          heightCm: null,
          metabolicSex: null,
          bodyFatPercent: 20,
        }),
      ),
    );
    expect(blocked.errors).toEqual(['MISSING_HEIGHT']);
  });

  it('blocks missing metabolic sex and body fat with MISSING_BMR_BASIS', () => {
    const blocked = expectBlocked(
      calculateNutritionTargets(
        makeInput({ metabolicSex: null, bodyFatPercent: null }),
      ),
    );
    expect(blocked.errors).toEqual(['MISSING_BMR_BASIS']);
  });

  it('validates body fat even when Mifflin–St Jeor is selected', () => {
    const blocked = expectBlocked(
      calculateNutritionTargets(makeInput({ bodyFatPercent: 80 })),
    );
    expect(blocked.errors).toEqual(['BODY_FAT_OUT_OF_RANGE']);
  });
});

describe('Mifflin–St Jeor and Katch–McArdle calculations', () => {
  it('calculates the female Mifflin–St Jeor golden case', () => {
    expect(calculateNutritionTargets(makeInput())).toEqual({
      status: 'ok',
      targets: {
        caloriesKcal: 2250,
        proteinG: 98,
        fatG: 75,
        carbohydrateG: 296,
        fibreG: 32,
        macroEnergyKcal: 2251,
      },
      estimates: {
        bmi: 24.2,
        bmrKcal: 1452,
        tdeeKcal: 2250,
      },
      warnings: ['MACRO_ENERGY_ROUNDING_DIFFERENCE'],
      meta: {
        engineVersion: '1.0.0',
        methodologyVersion: 'diet-nutrition-v1-provisional',
        bmrMethod: 'mifflin_st_jeor',
      },
    });
  });

  it('calculates the male Mifflin–St Jeor golden case', () => {
    expect(
      calculateNutritionTargets(
        makeInput({ metabolicSex: 'male', weightKg: 80, heightCm: 180 }),
      ),
    ).toEqual({
      status: 'ok',
      targets: {
        caloriesKcal: 2759,
        proteinG: 112,
        fatG: 92,
        carbohydrateG: 371,
        fibreG: 39,
        macroEnergyKcal: 2760,
      },
      estimates: {
        bmi: 24.7,
        bmrKcal: 1780,
        tdeeKcal: 2759,
      },
      warnings: ['MACRO_ENERGY_ROUNDING_DIFFERENCE'],
      meta: {
        engineVersion: '1.0.0',
        methodologyVersion: 'diet-nutrition-v1-provisional',
        bmrMethod: 'mifflin_st_jeor',
      },
    });
  });

  it('falls back to Katch–McArdle when sex is absent and body fat is supplied', () => {
    expect(
      calculateNutritionTargets(
        makeInput({ metabolicSex: null, bodyFatPercent: 20 }),
      ),
    ).toEqual({
      status: 'ok',
      targets: {
        caloriesKcal: 2448,
        proteinG: 98,
        fatG: 82,
        carbohydrateG: 330,
        fibreG: 34,
        macroEnergyKcal: 2450,
      },
      estimates: {
        bmi: 24.2,
        bmrKcal: 1580,
        tdeeKcal: 2448,
      },
      warnings: ['MACRO_ENERGY_ROUNDING_DIFFERENCE'],
      meta: {
        engineVersion: '1.0.0',
        methodologyVersion: 'diet-nutrition-v1-provisional',
        bmrMethod: 'katch_mccardle',
      },
    });
  });

  it('prefers Mifflin–St Jeor when explicit sex is present even with body fat', () => {
    const expected = calculateNutritionTargets(makeInput());
    const result = calculateNutritionTargets(makeInput({ bodyFatPercent: 20 }));

    expect(result).toEqual(expected);
    expect(expectOk(result).meta.bmrMethod).toBe('mifflin_st_jeor');
  });

  it('does not infer metabolic sex from extra profile fields', () => {
    const disguised = {
      ...makeInput({ metabolicSex: null, bodyFatPercent: 20 }),
      gender: 'Male',
    } as unknown as NutritionCalculationInput;

    const result = expectOk(calculateNutritionTargets(disguised));
    expect(result.meta.bmrMethod).toBe('katch_mccardle');
  });
});

describe('activity level multipliers', () => {
  const cases: Array<[ActivityLevel, number]> = [
    ['sedentary', 2136],
    ['light', 2448],
    ['moderate', 2759],
    ['very_active', 3071],
    ['extra_active', 3382],
  ];

  it.each(cases)('applies the %s multiplier', (activityLevel, tdee) => {
    const result = expectOk(
      calculateNutritionTargets(
        makeInput({
          metabolicSex: 'male',
          weightKg: 80,
          heightCm: 180,
          activityLevel,
        }),
      ),
    );

    expect(result.estimates).toEqual({
      bmi: 24.7,
      bmrKcal: 1780,
      tdeeKcal: tdee,
    });
    expect(result.targets.caloriesKcal).toBe(tdee);
  });
});

describe('goal policies and macro calculations', () => {
  const cases: Array<{
    goal: NutritionGoal;
    targets: NutritionCalculationSuccess['targets'];
    warnings: NutritionCalculationSuccess['warnings'];
  }> = [
    {
      goal: 'fit_lose',
      targets: {
        caloriesKcal: 2875,
        proteinG: 144,
        fatG: 80,
        carbohydrateG: 395,
        fibreG: 40,
        macroEnergyKcal: 2876,
      },
      warnings: ['MACRO_ENERGY_ROUNDING_DIFFERENCE'],
    },
    {
      goal: 'fit_gain',
      targets: {
        caloriesKcal: 3720,
        proteinG: 128,
        fatG: 103,
        carbohydrateG: 570,
        fibreG: 52,
        macroEnergyKcal: 3719,
      },
      warnings: ['MACRO_ENERGY_ROUNDING_DIFFERENCE'],
    },
    {
      goal: 'muscular',
      targets: {
        caloriesKcal: 3636,
        proteinG: 160,
        fatG: 101,
        carbohydrateG: 522,
        fibreG: 51,
        macroEnergyKcal: 3637,
      },
      warnings: ['MACRO_ENERGY_ROUNDING_DIFFERENCE'],
    },
    {
      goal: 'athleticism',
      targets: {
        caloriesKcal: 3382,
        proteinG: 128,
        fatG: 94,
        carbohydrateG: 506,
        fibreG: 47,
        macroEnergyKcal: 3382,
      },
      warnings: [],
    },
    {
      goal: 'maintenance',
      targets: {
        caloriesKcal: 3382,
        proteinG: 112,
        fatG: 113,
        carbohydrateG: 479,
        fibreG: 47,
        macroEnergyKcal: 3381,
      },
      warnings: ['MACRO_ENERGY_ROUNDING_DIFFERENCE'],
    },
  ];

  it.each(cases)('calculates %s without active caps', ({ goal, targets, warnings }) => {
    const result = expectOk(
      calculateNutritionTargets(
        makeInput({
          metabolicSex: 'male',
          weightKg: 80,
          heightCm: 180,
          activityLevel: 'extra_active',
          goal,
        }),
      ),
    );

    expect(result.targets).toEqual(targets);
    expect(result.warnings).toEqual(warnings);
    expect(result.estimates).toEqual({
      bmi: 24.7,
      bmrKcal: 1780,
      tdeeKcal: 3382,
    });
  });

  it('applies the fat floor and reports the Katch method', () => {
    const result = expectOk(
      calculateNutritionTargets(
        makeInput({
          ageYears: 100,
          weightKg: 150,
          heightCm: 200,
          metabolicSex: null,
          bodyFatPercent: 70,
          activityLevel: 'sedentary',
          goal: 'maintenance',
        }),
      ),
    );

    expect(result.targets).toEqual({
      caloriesKcal: 1610,
      proteinG: 210,
      fatG: 75,
      carbohydrateG: 24,
      fibreG: 23,
      macroEnergyKcal: 1611,
    });
    expect(result.estimates).toEqual({
      bmi: 37.5,
      bmrKcal: 1342,
      tdeeKcal: 1610,
    });
    expect(result.warnings).toEqual(['MACRO_ENERGY_ROUNDING_DIFFERENCE']);
    expect(result.meta.bmrMethod).toBe('katch_mccardle');
  });

  it('blocks when the fat minimum leaves no room for carbohydrates', () => {
    const blocked = expectBlocked(
      calculateNutritionTargets(
        makeInput({
          ageYears: 100,
          weightKg: 20,
          heightCm: 100,
          metabolicSex: 'female',
          activityLevel: 'sedentary',
          goal: 'maintenance',
        }),
      ),
    );

    expect(blocked.errors).toEqual(['MACRO_TARGET_INFEASIBLE']);
    expect(blocked.warnings).toEqual([]);
  });

  it('blocks when fibre exceeds the carbohydrate target', () => {
    const blocked = expectBlocked(
      calculateNutritionTargets(
        makeInput({
          ageYears: 100,
          weightKg: 20,
          heightCm: 101,
          metabolicSex: 'female',
          activityLevel: 'sedentary',
          goal: 'maintenance',
        }),
      ),
    );

    expect(blocked.errors).toEqual(['FIBRE_EXCEEDS_CARBS']);
    expect(blocked.warnings).toEqual([
      'MACRO_ENERGY_ROUNDING_DIFFERENCE',
    ]);
  });
});

describe('Fit Lose calorie floor and non-Lose behavior', () => {
  it('blocks a raw Fit Lose target below 1200 kcal', () => {
    const blocked = expectBlocked(
      calculateNutritionTargets(
        makeInput({
          ageYears: 50,
          weightKg: 45,
          heightCm: 155,
          metabolicSex: 'female',
          activityLevel: 'sedentary',
          goal: 'fit_lose',
        }),
      ),
    );

    expect(blocked.errors).toEqual(['CALORIE_TARGET_BELOW_FLOOR']);
  });

  it('blocks a raw target just below 1200 even if rounding would reach 1200', () => {
    const blocked = expectBlocked(
      calculateNutritionTargets(
        makeInput({
          ageYears: 50,
          weightKg: 61.84,
          heightCm: 155,
          metabolicSex: 'female',
          activityLevel: 'sedentary',
          goal: 'fit_lose',
        }),
      ),
    );

    expect(blocked.errors).toEqual(['CALORIE_TARGET_BELOW_FLOOR']);
  });

  it('allows Fit Lose when the raw target is exactly 1200', () => {
    expect(
      calculateNutritionTargets(
        makeInput({
          ageYears: 50,
          weightKg: 61.87205882352941,
          heightCm: 155,
          metabolicSex: 'female',
          activityLevel: 'sedentary',
          goal: 'fit_lose',
        }),
      ),
    ).toEqual({
      status: 'ok',
      targets: {
        caloriesKcal: 1200,
        proteinG: 111,
        fatG: 33,
        carbohydrateG: 115,
        fibreG: 17,
        macroEnergyKcal: 1201,
      },
      estimates: {
        bmi: 25.8,
        bmrKcal: 1176,
        tdeeKcal: 1412,
      },
      warnings: ['MACRO_ENERGY_ROUNDING_DIFFERENCE'],
      meta: {
        engineVersion: '1.0.0',
        methodologyVersion: 'diet-nutrition-v1-provisional',
        bmrMethod: 'mifflin_st_jeor',
      },
    });
  });

  it('allows non-Lose goals below 1200 kcal', () => {
    expect(
      calculateNutritionTargets(
        makeInput({
          ageYears: 50,
          weightKg: 43,
          heightCm: 155,
          metabolicSex: 'female',
          activityLevel: 'sedentary',
          goal: 'maintenance',
        }),
      ),
    ).toEqual({
      status: 'ok',
      targets: {
        caloriesKcal: 1185,
        proteinG: 60,
        fatG: 40,
        carbohydrateG: 146,
        fibreG: 17,
        macroEnergyKcal: 1184,
      },
      estimates: {
        bmi: 17.9,
        bmrKcal: 988,
        tdeeKcal: 1185,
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

describe('determinism, purity, privacy, and versioning', () => {
  it('returns identical results for repeated calls with frozen input', () => {
    const screening = Object.freeze({ ...SAFE_SCREENING });
    const input = Object.freeze({
      ...makeInput({ metabolicSex: null, bodyFatPercent: 20 }),
      safetyScreening: screening,
    }) as NutritionCalculationInput;

    const first = calculateNutritionTargets(input);
    const second = calculateNutritionTargets(input);

    expect(second).toEqual(first);
    expect(first.meta.engineVersion).toBe(NUTRITION_ENGINE_VERSION);
    expect(first.meta.methodologyVersion).toBe(NUTRITION_METHODOLOGY_VERSION);
    expect(first.meta.engineVersion).toMatch(/^\d+\.\d+\.\d+$/);
    expect(first.meta.methodologyVersion).toBe(
      'diet-nutrition-v1-provisional',
    );
  });

  it('ignores unrelated input fields and has no side effects on input', () => {
    const base = makeInput();
    const withExtra = {
      ...base,
      gender: 'Male',
      dietaryPreference: 'Vegan',
      weightLogs: [{ weightKg: 90 }],
      mlPrediction: { calories: 9999 },
    } as unknown as NutritionCalculationInput;

    expect(calculateNutritionTargets(withExtra)).toEqual(
      calculateNutritionTargets(base),
    );
    expect(base.weightKg).toBe(70);
    expect(base.safetyScreening.medicalConditionAffectingNutrition).toBe('no');
  });

  it('never includes targets or estimates in blocked results', () => {
    const blockedResults = [
      calculateNutritionTargets(
        makeInput({
          safetyScreening: {
            ...SAFE_SCREENING,
            clinicianDirectedDiet: 'yes',
          },
        }),
      ),
      calculateNutritionTargets(
        makeInput({ weightKg: 63, heightCm: 200 }),
      ),
      calculateNutritionTargets(
        makeInput({
          ageYears: 50,
          weightKg: 45,
          heightCm: 155,
          metabolicSex: 'female',
          activityLevel: 'sedentary',
          goal: 'fit_lose',
        }),
      ),
      calculateNutritionTargets(
        makeInput({
          ageYears: 100,
          weightKg: 20,
          heightCm: 100,
          metabolicSex: 'female',
          activityLevel: 'sedentary',
        }),
      ),
    ];

    for (const result of blockedResults) {
      const blocked = expectBlocked(result);
      expect(blocked.meta).toEqual({
        engineVersion: NUTRITION_ENGINE_VERSION,
        methodologyVersion: NUTRITION_METHODOLOGY_VERSION,
        bmrMethod: null,
      });
    }
  });
});

const INACTIVE_CODES = [
  'CALORIE_TARGET_ABOVE_AUTOMATED_LIMIT',
  'PROTEIN_SHARE_EXCEEDS_LIMIT',
  'LOW_NORMAL_BMI_DEFICIT_CAUTION',
] as const;

function expectNoInactiveCodes(result: NutritionCalculationResult): void {
  const serialized = JSON.stringify(result);
  for (const code of INACTIVE_CODES) {
    expect(serialized).not.toContain(code);
  }
}

describe('calculation stage ordering with simultaneous blocking conditions', () => {
  it('stops after input validation before screening, BMI, and BMR checks', () => {
    const blocked = expectBlocked(
      calculateNutritionTargets(
        makeInput({
          ageYears: 17,
          weightKg: 63,
          heightCm: 200,
          metabolicSex: null,
          bodyFatPercent: null,
          safetyScreening: {
            ...SAFE_SCREENING,
            pregnancyOrBreastfeeding: 'yes',
          },
        }),
      ),
    );

    expect(blocked.errors).toEqual(['AGE_UNDER_18']);
    expect(blocked.warnings).toEqual([]);
  });

  it('stops after screening restrictions before BMI and BMR checks', () => {
    const blocked = expectBlocked(
      calculateNutritionTargets(
        makeInput({
          weightKg: 63,
          heightCm: 200,
          metabolicSex: null,
          bodyFatPercent: null,
          safetyScreening: {
            ...SAFE_SCREENING,
            pregnancyOrBreastfeeding: 'yes',
          },
        }),
      ),
    );

    expect(blocked.errors).toEqual([
      'PREGNANCY_BREASTFEEDING_RESTRICTION',
    ]);
    expect(blocked.warnings).toEqual([]);
  });

  it('stops after BMI screening before the Fit Lose calorie floor', () => {
    const blocked = expectBlocked(
      calculateNutritionTargets(
        makeInput({
          ageYears: 50,
          weightKg: 45,
          heightCm: 163,
          activityLevel: 'sedentary',
          metabolicSex: 'female',
          goal: 'fit_lose',
        }),
      ),
    );

    expect(blocked.errors).toEqual([
      'BMI_UNDERWEIGHT_DEFICIT_RESTRICTION',
    ]);
    expect(blocked.warnings).toEqual([]);
  });

  it('keeps the BMI caution when BMR selection later blocks calculation', () => {
    const blocked = expectBlocked(
      calculateNutritionTargets(
        makeInput({
          weightKg: 64,
          heightCm: 200,
          metabolicSex: null,
          bodyFatPercent: null,
          goal: 'maintenance',
        }),
      ),
    );

    expect(blocked.errors).toEqual(['MISSING_BMR_BASIS']);
    expect(blocked.warnings).toEqual([
      'BMI_UNDERWEIGHT_NON_DEFICIT_CAUTION',
    ]);
  });
});

describe('reserved inactive rules are never emitted', () => {
  const highTdeeCases: Array<{
    goal: NutritionGoal;
    targets: NutritionCalculationSuccess['targets'];
  }> = [
    {
      goal: 'fit_lose',
      targets: {
        caloriesKcal: 8689,
        proteinG: 646,
        fatG: 241,
        carbohydrateG: 984,
        fibreG: 122,
        macroEnergyKcal: 8689,
      },
    },
    {
      goal: 'fit_gain',
      targets: {
        caloriesKcal: 11244,
        proteinG: 574,
        fatG: 312,
        carbohydrateG: 1535,
        fibreG: 157,
        macroEnergyKcal: 11244,
      },
    },
    {
      goal: 'muscular',
      targets: {
        caloriesKcal: 10989,
        proteinG: 718,
        fatG: 305,
        carbohydrateG: 1343,
        fibreG: 154,
        macroEnergyKcal: 10989,
      },
    },
    {
      goal: 'athleticism',
      targets: {
        caloriesKcal: 10222,
        proteinG: 574,
        fatG: 284,
        carbohydrateG: 1343,
        fibreG: 143,
        macroEnergyKcal: 10224,
      },
    },
    {
      goal: 'maintenance',
      targets: {
        caloriesKcal: 10222,
        proteinG: 503,
        fatG: 341,
        carbohydrateG: 1285,
        fibreG: 143,
        macroEnergyKcal: 10221,
      },
    },
  ];

  it.each(highTdeeCases)(
    'does not apply inactive goal caps or the 6000 kcal limit for $goal',
    ({ goal, targets }) => {
      const result = expectOk(
        calculateNutritionTargets(
          makeInput({
            ageYears: 18,
            weightKg: 359,
            heightCm: 300,
            metabolicSex: 'male',
            activityLevel: 'extra_active',
            goal,
          }),
        ),
      );

      expect(result.targets).toEqual(targets);
      expectNoInactiveCodes(result);
    },
  );

  it('does not emit the inactive low-normal BMI deficit warning', () => {
    const result = expectOk(
      calculateNutritionTargets(
        makeInput({
          weightKg: 78,
          heightCm: 200,
          metabolicSex: 'female',
          activityLevel: 'moderate',
          goal: 'fit_lose',
        }),
      ),
    );

    expect(result.targets).toEqual({
      caloriesKcal: 2265,
      proteinG: 140,
      fatG: 63,
      carbohydrateG: 285,
      fibreG: 32,
      macroEnergyKcal: 2267,
    });
    expect(result.warnings).toEqual([
      'MACRO_ENERGY_ROUNDING_DIFFERENCE',
    ]);
    expect(result.estimates.bmi).toBe(19.5);
    expectNoInactiveCodes(result);
  });

  it('does not enforce the inactive 40 percent protein-energy limit', () => {
    const result = expectOk(
      calculateNutritionTargets(
        makeInput({
          ageYears: 18,
          weightKg: 99,
          heightCm: 160,
          metabolicSex: 'female',
          activityLevel: 'sedentary',
          goal: 'fit_lose',
        }),
      ),
    );

    expect(result.targets).toEqual({
      caloriesKcal: 1774,
      proteinG: 178,
      fatG: 50,
      carbohydrateG: 153,
      fibreG: 25,
      macroEnergyKcal: 1774,
    });
    expect(result.warnings).toEqual([]);
    expect((4 * result.targets.proteinG) / result.targets.caloriesKcal).toBeGreaterThan(0.4);
    expectNoInactiveCodes(result);
  });
});
