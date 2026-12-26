import { describe, expect, it } from 'vitest';

import {
  GENDER_OPTIONS,
  buildProfileDetails,
  convertHeightInputs,
  convertWeightInput,
  type ProfileFormState,
} from '@/services/profile/profile.validation';

const VALID_FORM: ProfileFormState = {
  preferredName: '  Asha  ',
  age: '29',
  gender: 'Female',
  height: '165',
  heightInches: '',
  heightUnit: 'cm',
  weight: '62.5',
  weightUnit: 'kg',
};

function form(overrides: Partial<ProfileFormState> = {}): ProfileFormState {
  return { ...VALID_FORM, ...overrides };
}

describe('profile validation', () => {
  it('builds trimmed profile details from valid form values', () => {
    expect(buildProfileDetails(VALID_FORM)).toEqual({
      ok: true,
      data: {
        preferred_name: 'Asha',
        age: 29,
        gender: 'Female',
        height_cm: 165,
        weight_kg: 62.5,
      },
    });
  });

  it('converts feet/inches and pounds to stored metric values', () => {
    expect(
      buildProfileDetails(
        form({
          height: '5',
          heightInches: '11',
          heightUnit: 'ft',
          weight: '140',
          weightUnit: 'lb',
        }),
      ),
    ).toEqual({
      ok: true,
      data: {
        preferred_name: 'Asha',
        age: 29,
        gender: 'Female',
        height_cm: 180,
        weight_kg: 63.5,
      },
    });
  });

  it('stores empty optional gender and height as null', () => {
    expect(
      buildProfileDetails(form({ gender: null, height: '', heightInches: '' })),
    ).toEqual({
      ok: true,
      data: {
        preferred_name: 'Asha',
        age: 29,
        gender: null,
        height_cm: null,
        weight_kg: 62.5,
      },
    });
  });

  it('rejects an empty preferred name', () => {
    expect(buildProfileDetails(form({ preferredName: '   ' }))).toEqual({
      ok: false,
      error: 'Please enter your preferred name.',
    });
  });

  it.each(['', '12', '13.5', '121', 'abc'])(
    'rejects invalid age %j',
    (age) => {
      expect(buildProfileDetails(form({ age }))).toEqual({
        ok: false,
        error: 'Please enter a valid age between 13 and 120.',
      });
    },
  );

  it.each(['13', '120'])('accepts age boundary %s', (age) => {
    const result = buildProfileDetails(form({ age }));
    expect(result.ok && result.data.age).toBe(Number(age));
  });

  it.each(['', '0', '-1', 'abc'])(
    'rejects invalid weight %j',
    (weight) => {
      expect(buildProfileDetails(form({ weight }))).toEqual({
        ok: false,
        error: 'Please enter a valid weight.',
      });
    },
  );

  it.each(['19.9', '500.1'])(
    'rejects out-of-range weight %s kg',
    (weight) => {
      expect(buildProfileDetails(form({ weight }))).toEqual({
        ok: false,
        error: 'Please enter a weight within a valid range.',
      });
    },
  );

  it('rejects weight outside the stored range after pounds conversion', () => {
    expect(buildProfileDetails(form({ weight: '44', weightUnit: 'lb' }))).toEqual(
      {
        ok: false,
        error: 'Please enter a weight within a valid range.',
      },
    );
  });

  it.each(['20', '500'])('accepts weight boundary %s kg', (weight) => {
    const result = buildProfileDetails(form({ weight }));
    expect(result.ok && result.data.weight_kg).toBe(Number(weight));
  });

  it.each(['49', '301', 'abc'])(
    'rejects invalid height in centimetres %j',
    (height) => {
      expect(buildProfileDetails(form({ height }))).toEqual({
        ok: false,
        error: 'Please enter a valid height in centimetres.',
      });
    },
  );

  it.each(['50', '300'])('accepts height boundary %s cm', (height) => {
    const result = buildProfileDetails(form({ height }));
    expect(result.ok && result.data.height_cm).toBe(Number(height));
  });

  it.each([
    { height: '0', heightInches: '0' },
    { height: '9', heightInches: '0' },
    { height: '5', heightInches: '12' },
    { height: '5', heightInches: '-1' },
    { height: 'abc', heightInches: '0' },
  ])('rejects invalid height in feet/inches %j', ({ height, heightInches }) => {
    expect(
      buildProfileDetails(
        form({ height, heightInches, heightUnit: 'ft' }),
      ),
    ).toEqual({
      ok: false,
      error: 'Please enter a valid height in feet and inches.',
    });
  });

  it('rejects a gender value outside the onboarding options', () => {
    expect(
      buildProfileDetails(
        form({ gender: 'Unknown' as ProfileFormState['gender'] }),
      ),
    ).toEqual({
      ok: false,
      error: 'Please select a valid gender.',
    });
  });

  it('exports the same gender options as onboarding', () => {
    expect(GENDER_OPTIONS).toEqual([
      'Male',
      'Female',
      'Non-binary',
      'Other',
      'Prefer not to say',
    ]);
  });
});

describe('profile unit conversions', () => {
  it('converts centimetres to feet and inches', () => {
    expect(convertHeightInputs('180', '', 'cm', 'ft')).toEqual({
      height: '5',
      inches: '10.9',
    });
  });

  it('converts feet and inches to centimetres', () => {
    expect(convertHeightInputs('5', '11', 'ft', 'cm')).toEqual({
      height: '180',
      inches: '',
    });
  });

  it('leaves blank height unchanged during unit conversion', () => {
    expect(convertHeightInputs('', '', 'cm', 'ft')).toEqual({
      height: '',
      inches: '',
    });
  });

  it('converts kilograms to pounds rounded to one decimal', () => {
    expect(convertWeightInput('70', 'kg', 'lb')).toBe('154.3');
  });

  it('converts pounds to kilograms rounded to one decimal', () => {
    expect(convertWeightInput('154.3', 'lb', 'kg')).toBe('70');
  });

  it('leaves blank weight unchanged during unit conversion', () => {
    expect(convertWeightInput('', 'kg', 'lb')).toBe('');
  });
});
