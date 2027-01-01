import {
  DEFAULT_SOURCE_LICENCE_POLICIES,
  PRIMARY_NUTRIENT_CODES,
} from './food-catalogue.constants';
import type {
  CataloguePublicationCandidate,
  CataloguePublicationErrorCode,
  CataloguePublicationResult,
  MetadataOrigin,
  SearchableTerm,
  SourceLicencePolicy,
  StandardPortion,
} from './food-catalogue.types';
import {
  validateCanonicalFood,
  validateExternalSourceRecord,
  validateFoodAlias,
  validateNutritionProfile,
  validateStandardPortion,
} from './food-catalogue.validation';

function isOriginApproved(
  origin: MetadataOrigin,
  policies: readonly SourceLicencePolicy[],
): boolean {
  const sourceId =
    origin.kind === 'elixer_authored' ? 'elixer_authored' : origin.sourceId;
  const policy = policies.find((candidate) => candidate.sourceId === sourceId);
  return (
    policy !== undefined &&
    policy.licenceId === origin.licenceId &&
    policy.acceptanceStatus === 'accepted'
  );
}

export function isAliasSearchable(
  alias: unknown,
  policies: readonly SourceLicencePolicy[] = DEFAULT_SOURCE_LICENCE_POLICIES,
): boolean {
  const result = validateFoodAlias(alias);
  if (!result.ok) return false;
  if (result.value.approvalStatus !== 'approved') return false;
  return isOriginApproved(result.value.origin, policies);
}

export function evaluateFoodPublication(
  candidate: CataloguePublicationCandidate,
  policies: readonly SourceLicencePolicy[] = DEFAULT_SOURCE_LICENCE_POLICIES,
): CataloguePublicationResult {
  const errors: CataloguePublicationErrorCode[] = [];
  const addError = (error: CataloguePublicationErrorCode) => {
    if (!errors.includes(error)) errors.push(error);
  };

  const foodResult = validateCanonicalFood(candidate.food);
  if (!foodResult.ok) {
    addError('INVALID_CANONICAL_FOOD');
  } else if (foodResult.value.status !== 'approved') {
    addError('FOOD_NOT_APPROVED');
  }

  const recordResult = validateExternalSourceRecord(candidate.sourceRecord);
  if (!recordResult.ok) {
    addError('INVALID_SOURCE_RECORD');
  } else if (
    foodResult.ok &&
    (recordResult.value.mapping.status !== 'mapped' ||
      recordResult.value.mapping.canonicalFoodId !== foodResult.value.id)
  ) {
    addError('SOURCE_RECORD_NOT_MAPPED');
  }

  const profileResult = validateNutritionProfile(candidate.profile);
  let approvedSourcePolicy: SourceLicencePolicy | null = null;
  if (!profileResult.ok) {
    addError('INVALID_NUTRITION_PROFILE');
  } else {
    const profile = profileResult.value;

    if (profile.status !== 'approved') {
      addError('PROFILE_NOT_APPROVED');
    }

    if (foodResult.ok && profile.canonicalFoodId !== foodResult.value.id) {
      addError('PROFILE_FOOD_MISMATCH');
    }

    if (
      recordResult.ok &&
      (profile.origin.sourceId !== recordResult.value.sourceId ||
        profile.origin.sourceVersion !== recordResult.value.sourceVersion ||
        profile.origin.sourceRecordId !== recordResult.value.sourceRecordId ||
        profile.origin.licenceId !== recordResult.value.licenceId)
    ) {
      addError('PROFILE_SOURCE_MISMATCH');
    }

    const hasCompletePrimaryCore = PRIMARY_NUTRIENT_CODES.every((code) => {
      const value = profile.values[code];
      return typeof value === 'number' && Number.isFinite(value) && value >= 0;
    });
    if (!hasCompletePrimaryCore) {
      addError('INCOMPLETE_PRIMARY_NUTRIENTS');
    }

    const policy = policies.find(
      (item) => item.sourceId === profile.origin.sourceId,
    );
    if (policy === undefined) {
      addError('SOURCE_POLICY_NOT_FOUND');
    } else if (policy.licenceId !== profile.origin.licenceId) {
      addError('LICENCE_MISMATCH');
    } else if (policy.acceptanceStatus !== 'accepted') {
      addError('SOURCE_NOT_APPROVED');
    } else {
      approvedSourcePolicy = policy;
    }
  }

  const standardPortions: StandardPortion[] = [];
  for (const candidatePortion of candidate.standardPortions ?? []) {
    const portionResult = validateStandardPortion(candidatePortion);
    if (!portionResult.ok) {
      addError('INVALID_STANDARD_PORTION');
      continue;
    }

    if (foodResult.ok && portionResult.value.foodId !== foodResult.value.id) {
      addError('STANDARD_PORTION_FOOD_MISMATCH');
      continue;
    }

    if (
      profileResult.ok &&
      portionResult.value.measurement.unit !== profileResult.value.basis.unit
    ) {
      addError('STANDARD_PORTION_UNIT_MISMATCH');
      continue;
    }

    standardPortions.push(portionResult.value);
  }

  if (
    errors.length > 0 ||
    !foodResult.ok ||
    !profileResult.ok ||
    approvedSourcePolicy === null
  ) {
    return { ok: false, errors };
  }

  const searchableTerms: SearchableTerm[] = [
    { kind: 'canonical_name', text: foodResult.value.displayName },
  ];
  for (const candidateAlias of candidate.aliases ?? []) {
    const aliasResult = validateFoodAlias(candidateAlias);
    if (!aliasResult.ok) continue;
    if (aliasResult.value.foodId !== foodResult.value.id) continue;
    if (!isAliasSearchable(aliasResult.value, policies)) continue;

    searchableTerms.push({
      kind: 'approved_alias',
      aliasId: aliasResult.value.id,
      text: aliasResult.value.text,
      language: aliasResult.value.language,
    });
  }

  return {
    ok: true,
    value: {
      food: foodResult.value,
      profile: profileResult.value,
      sourcePolicy: approvedSourcePolicy,
      attributionText: approvedSourcePolicy.attributionText,
      searchableTerms,
      standardPortions,
    },
  };
}
