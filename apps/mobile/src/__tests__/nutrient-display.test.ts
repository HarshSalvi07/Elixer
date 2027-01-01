/// <reference types="jest" />

import {
  formatNutrientAmount,
  formatNutrientValue,
} from '@/services/nutrition/nutrient-display';

describe('nutrient display formatter', () => {
  it('truncates positive values to one decimal place without rounding', () => {
    expect(formatNutrientValue(17.7839343)).toBe('17.7');
    expect(formatNutrientValue(19.449)).toBe('19.4');
    expect(formatNutrientValue(42.099)).toBe('42.0');
    expect(formatNutrientValue(247.812675)).toBe('247.8');
    expect(formatNutrientValue(1.999)).toBe('1.9');
    expect(formatNutrientValue(0.39)).toBe('0.3');
    expect(formatNutrientValue(0.3)).toBe('0.3');
    expect(formatNutrientValue(36.933)).toBe('36.9');
  });

  it('shows Missing for null, undefined and invalid values', () => {
    expect(formatNutrientValue(null)).toBe('Missing');
    expect(formatNutrientValue(undefined)).toBe('Missing');
    expect(formatNutrientValue(Number.NaN)).toBe('Missing');
    expect(formatNutrientValue(Number.POSITIVE_INFINITY)).toBe('Missing');
    expect(formatNutrientValue(-1)).toBe('Missing');
    expect(formatNutrientAmount(null, 'g')).toBe('Missing');
  });

  it('shows genuine zero with one decimal place and appends units', () => {
    expect(formatNutrientValue(0)).toBe('0.0');
    expect(formatNutrientAmount(0, 'g')).toBe('0.0 g');
    expect(formatNutrientAmount(10, 'kcal')).toBe('10.0 kcal');
    expect(formatNutrientAmount(247.812675, 'kcal')).toBe('247.8 kcal');
  });
});
