import {
  EXTERNAL_FOOD_SOURCE_ID_SET,
  FOOD_CATEGORY_SET,
  FOOD_KIND_SET,
  FOOD_PREPARATION_STATE_SET,
  FOOD_SOURCE_ID_SET,
  NUTRIENT_CODES,
  NUTRIENT_CODE_SET,
} from './food-catalogue.constants';
import type {
  AliasApprovalStatus,
  CanonicalFood,
  CanonicalFoodStatus,
  CatalogueValidationErrorCode,
  CatalogueValidationResult,
  ExternalFoodSourceId,
  ExternalMetadataOrigin,
  ExternalSourceMapping,
  ExternalSourceRecord,
  FoodAlias,
  FoodPreparationState,
  FoodSourceId,
  MetadataOrigin,
  NutrientCode,
  NutrientValues,
  NutritionBasis,
  NutritionProfile,
  PortionMeasurement,
  ProfileStatus,
  SourceAcceptanceStatus,
  SourceLicencePolicy,
  StandardPortion,
} from './food-catalogue.types';

const CANONICAL_FOOD_STATUSES: readonly CanonicalFoodStatus[] = [
  'draft',
  'approved',
  'deprecated',
];
const PROFILE_STATUSES: readonly ProfileStatus[] = ['draft', 'approved', 'rejected'];
const ALIAS_STATUSES: readonly AliasApprovalStatus[] = ['pending', 'approved', 'rejected'];
const SOURCE_ACCEPTANCE_STATUSES: readonly SourceAcceptanceStatus[] = [
  'pending_product_signoff',
  'accepted',
  'blocked',
];

const EXPECTED_LICENCE_BY_SOURCE: Record<FoodSourceId, SourceLicencePolicy['licenceId']> = {
  usda_fdc_foundation: 'CC0-1.0',
  usda_fdc_sr_legacy: 'CC0-1.0',
  elixer_authored: 'ELIXER-INTERNAL',
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isMeasurementUnit(value: unknown): value is 'g' | 'ml' {
  return value === 'g' || value === 'ml';
}

function failure<T>(
  errors: CatalogueValidationErrorCode[],
): CatalogueValidationResult<T> {
  return { ok: false, errors };
}

export function validateSourceLicencePolicy(
  input: unknown,
): CatalogueValidationResult<SourceLicencePolicy> {
  const errors: CatalogueValidationErrorCode[] = [];
  if (!isRecord(input)) {
    return failure(['INVALID_SOURCE_ID']);
  }

  const sourceId = input.sourceId;
  if (!FOOD_SOURCE_ID_SET.has(sourceId as string)) {
    errors.push('INVALID_SOURCE_ID');
  } else {
    const expectedLicence = EXPECTED_LICENCE_BY_SOURCE[sourceId as FoodSourceId];
    if (input.licenceId !== expectedLicence) {
      errors.push('INVALID_LICENCE_ID');
    }
  }

  if (!SOURCE_ACCEPTANCE_STATUSES.includes(input.acceptanceStatus as SourceAcceptanceStatus)) {
    errors.push('INVALID_POLICY_ACCEPTANCE_STATUS');
  }

  if (typeof input.attributionText !== 'string') {
    errors.push('INVALID_ATTRIBUTION_TEXT');
  }

  if (errors.length > 0) return failure(errors);

  return {
    ok: true,
    value: {
      sourceId: sourceId as FoodSourceId,
      licenceId: input.licenceId as SourceLicencePolicy['licenceId'],
      acceptanceStatus: input.acceptanceStatus as SourceAcceptanceStatus,
      attributionText: input.attributionText as string,
    },
  };
}

export function validateMetadataOrigin(
  input: unknown,
): CatalogueValidationResult<MetadataOrigin> {
  if (!isRecord(input)) return failure(['INVALID_METADATA_ORIGIN']);

  if (input.kind === 'external_source') {
    const errors: CatalogueValidationErrorCode[] = [];
    if (!EXTERNAL_FOOD_SOURCE_ID_SET.has(input.sourceId as string)) {
      errors.push('INVALID_SOURCE_ID');
    }
    if (input.licenceId !== 'CC0-1.0') {
      errors.push('INVALID_LICENCE_ID');
    }
    if (!isNonEmptyString(input.sourceVersion)) {
      errors.push('MISSING_SOURCE_VERSION');
    }
    if (!isNonEmptyString(input.sourceRecordId)) {
      errors.push('MISSING_SOURCE_RECORD_ID');
    }
    if (errors.length > 0) return failure(errors);

    return {
      ok: true,
      value: {
        kind: 'external_source',
        sourceId: input.sourceId as ExternalFoodSourceId,
        sourceVersion: input.sourceVersion as string,
        sourceRecordId: input.sourceRecordId as string,
        licenceId: 'CC0-1.0',
      },
    };
  }

  if (input.kind === 'elixer_authored') {
    const errors: CatalogueValidationErrorCode[] = [];
    if (!isNonEmptyString(input.authoredVersion)) {
      errors.push('MISSING_SOURCE_VERSION');
    }
    if (input.licenceId !== 'ELIXER-INTERNAL') {
      errors.push('INVALID_LICENCE_ID');
    }
    if (errors.length > 0) return failure(errors);

    return {
      ok: true,
      value: {
        kind: 'elixer_authored',
        authoredVersion: input.authoredVersion as string,
        licenceId: 'ELIXER-INTERNAL',
      },
    };
  }

  return failure(['INVALID_METADATA_ORIGIN']);
}

export function validateCanonicalFood(
  input: unknown,
): CatalogueValidationResult<CanonicalFood> {
  const errors: CatalogueValidationErrorCode[] = [];
  if (!isRecord(input)) {
    return failure([
      'MISSING_FOOD_ID',
      'MISSING_DISPLAY_NAME',
      'INVALID_CATEGORY',
      'INVALID_FOOD_KIND',
      'INVALID_PREPARATION_STATE',
      'INVALID_FOOD_STATUS',
    ]);
  }

  if (!isNonEmptyString(input.id)) errors.push('MISSING_FOOD_ID');
  if (!isNonEmptyString(input.displayName)) errors.push('MISSING_DISPLAY_NAME');
  if (!FOOD_CATEGORY_SET.has(input.category as string)) errors.push('INVALID_CATEGORY');
  if (!FOOD_KIND_SET.has(input.foodKind as string)) errors.push('INVALID_FOOD_KIND');
  if (!FOOD_PREPARATION_STATE_SET.has(input.preparationState as string)) {
    errors.push('INVALID_PREPARATION_STATE');
  }
  if (!CANONICAL_FOOD_STATUSES.includes(input.status as CanonicalFoodStatus)) {
    errors.push('INVALID_FOOD_STATUS');
  }

  if (errors.length > 0) return failure(errors);

  return {
    ok: true,
    value: {
      id: input.id as string,
      displayName: input.displayName as string,
      category: input.category as CanonicalFood['category'],
      foodKind: input.foodKind as CanonicalFood['foodKind'],
      preparationState: input.preparationState as FoodPreparationState,
      status: input.status as CanonicalFoodStatus,
    },
  };
}

export function validateExternalSourceRecord(
  input: unknown,
): CatalogueValidationResult<ExternalSourceRecord> {
  const errors: CatalogueValidationErrorCode[] = [];
  if (!isRecord(input)) {
    return failure([
      'MISSING_RECORD_ID',
      'INVALID_SOURCE_ID',
      'INVALID_LICENCE_ID',
      'MISSING_SOURCE_VERSION',
      'MISSING_SOURCE_RECORD_ID',
      'MISSING_ORIGINAL_NAME',
      'INVALID_SOURCE_MAPPING',
    ]);
  }

  if (!isNonEmptyString(input.recordId)) errors.push('MISSING_RECORD_ID');
  if (!EXTERNAL_FOOD_SOURCE_ID_SET.has(input.sourceId as string)) {
    errors.push('INVALID_SOURCE_ID');
  }
  if (input.licenceId !== 'CC0-1.0') errors.push('INVALID_LICENCE_ID');
  if (!isNonEmptyString(input.sourceVersion)) errors.push('MISSING_SOURCE_VERSION');
  if (!isNonEmptyString(input.sourceRecordId)) errors.push('MISSING_SOURCE_RECORD_ID');
  if (!isNonEmptyString(input.originalName)) errors.push('MISSING_ORIGINAL_NAME');

  let mapping: ExternalSourceMapping | null = null;
  if (!isRecord(input.mapping)) {
    errors.push('INVALID_SOURCE_MAPPING');
  } else if (input.mapping.status === 'mapped') {
    if (!isNonEmptyString(input.mapping.canonicalFoodId)) {
      errors.push('MISSING_CANONICAL_FOOD_ID');
    } else {
      mapping = {
        status: 'mapped',
        canonicalFoodId: input.mapping.canonicalFoodId as string,
      };
    }
  } else if (
    input.mapping.status === 'unmapped' ||
    input.mapping.status === 'rejected'
  ) {
    if (input.mapping.canonicalFoodId !== null) {
      errors.push('INVALID_SOURCE_MAPPING');
    } else {
      mapping = { status: input.mapping.status, canonicalFoodId: null };
    }
  } else {
    errors.push('INVALID_SOURCE_MAPPING');
  }

  if (errors.length > 0 || mapping === null) return failure(errors);

  return {
    ok: true,
    value: {
      recordId: input.recordId as string,
      sourceId: input.sourceId as ExternalFoodSourceId,
      sourceVersion: input.sourceVersion as string,
      sourceRecordId: input.sourceRecordId as string,
      originalName: input.originalName as string,
      licenceId: 'CC0-1.0',
      mapping,
    },
  };
}

export function validateNutritionProfile(
  input: unknown,
): CatalogueValidationResult<NutritionProfile> {
  const errors: CatalogueValidationErrorCode[] = [];
  if (!isRecord(input)) {
    return failure([
      'MISSING_PROFILE_ID',
      'MISSING_PROFILE_VERSION',
      'MISSING_CANONICAL_FOOD_ID',
      'INVALID_METADATA_ORIGIN',
      'INVALID_NUTRITION_BASIS',
      'INVALID_NUTRIENT_VALUES',
      'INVALID_PROFILE_STATUS',
    ]);
  }

  if (!isNonEmptyString(input.id)) errors.push('MISSING_PROFILE_ID');
  if (!isNonEmptyString(input.version)) errors.push('MISSING_PROFILE_VERSION');
  if (!isNonEmptyString(input.canonicalFoodId)) {
    errors.push('MISSING_CANONICAL_FOOD_ID');
  }

  let origin: ExternalMetadataOrigin | null = null;
  const originResult = validateMetadataOrigin(input.origin);
  if (!originResult.ok) {
    errors.push(...originResult.errors);
  } else if (originResult.value.kind !== 'external_source') {
    errors.push('INVALID_METADATA_ORIGIN');
  } else {
    origin = originResult.value;
  }

  let basis: NutritionBasis | null = null;
  if (
    !isRecord(input.basis) ||
    input.basis.quantity !== 100 ||
    !isMeasurementUnit(input.basis.unit)
  ) {
    errors.push('INVALID_NUTRITION_BASIS');
  } else {
    basis = { quantity: 100, unit: input.basis.unit as NutritionBasis['unit'] };
  }

  let normalizedValues: NutrientValues | null = null;
  if (!isRecord(input.values)) {
    errors.push('INVALID_NUTRIENT_VALUES');
  } else {
    for (const key of Object.keys(input.values)) {
      if (!NUTRIENT_CODE_SET.has(key)) {
        errors.push('UNKNOWN_NUTRIENT_CODE');
      }
    }

    const values: NutrientValues = {};
    for (const code of NUTRIENT_CODES) {
      const raw = input.values[code];
      if (raw === undefined || raw === null) {
        values[code as NutrientCode] = null;
      } else if (
        typeof raw !== 'number' ||
        !Number.isFinite(raw) ||
        raw < 0
      ) {
        errors.push('INVALID_NUTRIENT_AMOUNT');
      } else {
        values[code as NutrientCode] = raw;
      }
    }
    normalizedValues = values;
  }

  if (!PROFILE_STATUSES.includes(input.status as ProfileStatus)) {
    errors.push('INVALID_PROFILE_STATUS');
  }

  if (
    errors.length > 0 ||
    origin === null ||
    basis === null ||
    normalizedValues === null
  ) {
    return failure(errors);
  }

  return {
    ok: true,
    value: {
      id: input.id as string,
      version: input.version as string,
      canonicalFoodId: input.canonicalFoodId as string,
      origin,
      basis,
      values: normalizedValues,
      status: input.status as ProfileStatus,
    },
  };
}

export function validateFoodAlias(input: unknown): CatalogueValidationResult<FoodAlias> {
  const errors: CatalogueValidationErrorCode[] = [];
  if (!isRecord(input)) {
    return failure([
      'MISSING_ALIAS_ID',
      'MISSING_ALIAS_FOOD_ID',
      'MISSING_ALIAS_TEXT',
      'INVALID_METADATA_ORIGIN',
      'INVALID_ALIAS_STATUS',
    ]);
  }

  if (!isNonEmptyString(input.id)) errors.push('MISSING_ALIAS_ID');
  if (!isNonEmptyString(input.foodId)) errors.push('MISSING_ALIAS_FOOD_ID');
  if (!isNonEmptyString(input.text)) errors.push('MISSING_ALIAS_TEXT');

  let language: string | null | undefined;
  if (input.language === undefined || input.language === null) {
    language = null;
  } else if (!isNonEmptyString(input.language)) {
    errors.push('INVALID_ALIAS_LANGUAGE');
  } else {
    language = input.language;
  }

  let origin: MetadataOrigin | null = null;
  const originResult = validateMetadataOrigin(input.origin);
  if (!originResult.ok) {
    errors.push(...originResult.errors);
  } else {
    origin = originResult.value;
  }

  if (!ALIAS_STATUSES.includes(input.approvalStatus as AliasApprovalStatus)) {
    errors.push('INVALID_ALIAS_STATUS');
  }

  if (errors.length > 0 || origin === null || language === undefined) {
    return failure(errors);
  }

  return {
    ok: true,
    value: {
      id: input.id as string,
      foodId: input.foodId as string,
      text: input.text as string,
      language,
      origin,
      approvalStatus: input.approvalStatus as AliasApprovalStatus,
    },
  };
}

export function validateStandardPortion(
  input: unknown,
): CatalogueValidationResult<StandardPortion> {
  const errors: CatalogueValidationErrorCode[] = [];
  if (!isRecord(input)) {
    return failure([
      'MISSING_PORTION_ID',
      'MISSING_PORTION_FOOD_ID',
      'MISSING_PORTION_LABEL',
      'INVALID_PORTION_AMOUNT',
      'INVALID_PORTION_UNIT',
      'INVALID_METADATA_ORIGIN',
    ]);
  }

  if (!isNonEmptyString(input.id)) errors.push('MISSING_PORTION_ID');
  if (!isNonEmptyString(input.foodId)) errors.push('MISSING_PORTION_FOOD_ID');
  if (!isNonEmptyString(input.label)) errors.push('MISSING_PORTION_LABEL');

  let measurement: PortionMeasurement | null = null;
  if (!isRecord(input.measurement)) {
    errors.push('INVALID_PORTION_AMOUNT');
    errors.push('INVALID_PORTION_UNIT');
  } else {
    let amountValid = false;
    if (
      typeof input.measurement.amount === 'number' &&
      Number.isFinite(input.measurement.amount) &&
      input.measurement.amount > 0
    ) {
      amountValid = true;
    } else {
      errors.push('INVALID_PORTION_AMOUNT');
    }

    let unitValid = false;
    if (isMeasurementUnit(input.measurement.unit)) {
      unitValid = true;
    } else {
      errors.push('INVALID_PORTION_UNIT');
    }

    if (amountValid && unitValid) {
      measurement = {
        amount: input.measurement.amount as number,
        unit: input.measurement.unit as PortionMeasurement['unit'],
      };
    }
  }

  let origin: MetadataOrigin | null = null;
  const originResult = validateMetadataOrigin(input.origin);
  if (!originResult.ok) {
    errors.push(...originResult.errors);
  } else {
    origin = originResult.value;
  }

  if (errors.length > 0 || measurement === null || origin === null) {
    return failure(errors);
  }

  return {
    ok: true,
    value: {
      id: input.id as string,
      foodId: input.foodId as string,
      label: input.label as string,
      measurement,
      origin,
    },
  };
}
