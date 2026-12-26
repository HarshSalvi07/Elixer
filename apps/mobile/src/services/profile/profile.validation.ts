import type { ProfileDetailsInput } from './profile.service';

export const GENDER_OPTIONS = [
  'Male',
  'Female',
  'Non-binary',
  'Other',
  'Prefer not to say',
] as const;

export type ProfileGender = (typeof GENDER_OPTIONS)[number];
export type HeightUnit = 'cm' | 'ft';
export type WeightUnit = 'kg' | 'lb';

export type ProfileFormState = {
  preferredName: string;
  age: string;
  gender: ProfileGender | null;
  height: string;
  heightInches: string;
  heightUnit: HeightUnit;
  weight: string;
  weightUnit: WeightUnit;
};

export type ProfileValidationResult =
  | { ok: true; data: ProfileDetailsInput }
  | { ok: false; error: string };

const KG_PER_LB = 2.20462;
const CM_PER_INCH = 2.54;

export function convertHeightInputs(
  height: string,
  inches: string,
  from: HeightUnit,
  to: HeightUnit,
): { height: string; inches: string } {
  if (from === to) {
    return { height, inches };
  }

  const heightText = height.trim();

  if (!heightText) {
    return { height: '', inches: '' };
  }

  const parsedHeight = Number(heightText);

  if (!Number.isFinite(parsedHeight)) {
    return { height, inches };
  }

  if (from === 'cm' && to === 'ft') {
    const totalInches = parsedHeight / CM_PER_INCH;
    return {
      height: String(Math.floor(totalInches / 12)),
      inches: String(Math.round((totalInches % 12) * 10) / 10),
    };
  }

  const parsedInches = Number(inches.trim() || '0');

  if (!Number.isFinite(parsedInches)) {
    return { height, inches };
  }

  return {
    height: String(
      Math.round((parsedHeight * 12 + parsedInches) * CM_PER_INCH),
    ),
    inches: '',
  };
}

export function convertWeightInput(
  weight: string,
  from: WeightUnit,
  to: WeightUnit,
): string {
  if (from === to) {
    return weight;
  }

  const weightText = weight.trim();

  if (!weightText) {
    return '';
  }

  const parsedWeight = Number(weightText);

  if (!Number.isFinite(parsedWeight)) {
    return weight;
  }

  const converted =
    from === 'kg' ? parsedWeight * KG_PER_LB : parsedWeight / KG_PER_LB;

  return String(Math.round(converted * 10) / 10);
}

export function buildProfileDetails(
  form: ProfileFormState,
): ProfileValidationResult {
  const preferredName = form.preferredName.trim();

  if (!preferredName) {
    return { ok: false, error: 'Please enter your preferred name.' };
  }

  const parsedAge = Number(form.age.trim());

  if (
    !form.age.trim() ||
    !Number.isInteger(parsedAge) ||
    parsedAge < 13 ||
    parsedAge > 120
  ) {
    return {
      ok: false,
      error: 'Please enter a valid age between 13 and 120.',
    };
  }

  if (
    form.gender !== null &&
    !GENDER_OPTIONS.includes(form.gender as ProfileGender)
  ) {
    return { ok: false, error: 'Please select a valid gender.' };
  }

  const weightText = form.weight.trim();
  const parsedWeight = Number(weightText);

  if (
    !weightText ||
    !Number.isFinite(parsedWeight) ||
    parsedWeight <= 0
  ) {
    return { ok: false, error: 'Please enter a valid weight.' };
  }

  const weightKg =
    form.weightUnit === 'kg' ? parsedWeight : parsedWeight / KG_PER_LB;

  if (weightKg < 20 || weightKg > 500) {
    return {
      ok: false,
      error: 'Please enter a weight within a valid range.',
    };
  }

  const heightText = form.height.trim();
  let heightCm: number | null = null;

  if (heightText) {
    if (form.heightUnit === 'cm') {
      const parsedHeight = Number(heightText);

      if (
        !Number.isFinite(parsedHeight) ||
        parsedHeight < 50 ||
        parsedHeight > 300
      ) {
        return {
          ok: false,
          error: 'Please enter a valid height in centimetres.',
        };
      }

      heightCm = parsedHeight;
    } else {
      const feet = Number(heightText);
      const parsedInches = Number(form.heightInches.trim() || '0');

      if (
        !Number.isFinite(feet) ||
        !Number.isFinite(parsedInches) ||
        feet < 1 ||
        feet > 8 ||
        parsedInches < 0 ||
        parsedInches > 11
      ) {
        return {
          ok: false,
          error: 'Please enter a valid height in feet and inches.',
        };
      }

      heightCm = Math.round((feet * 12 + parsedInches) * CM_PER_INCH);
    }
  }

  return {
    ok: true,
    data: {
      preferred_name: preferredName,
      age: parsedAge,
      gender: form.gender,
      height_cm: heightCm,
      weight_kg: Math.round(weightKg * 10) / 10,
    },
  };
}
