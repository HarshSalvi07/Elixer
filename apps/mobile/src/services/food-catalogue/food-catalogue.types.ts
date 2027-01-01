export type FoodCategory =
  | 'grains_and_pasta'
  | 'vegetables'
  | 'fruits'
  | 'legumes_and_pulses'
  | 'nuts_and_seeds'
  | 'dairy_and_alternatives'
  | 'meat_poultry_and_fish'
  | 'eggs'
  | 'fats_and_oils'
  | 'beverages'
  | 'sweets_and_snacks'
  | 'mixed_dishes'
  | 'other';

export type FoodKind = 'raw' | 'cooked' | 'composite' | 'packaged';

export type FoodPreparationState = 'raw' | 'cooked' | 'processed' | 'packaged';

export type CanonicalFoodStatus = 'draft' | 'approved' | 'deprecated';

export type CanonicalFood = {
  id: string;
  displayName: string;
  category: FoodCategory;
  foodKind: FoodKind;
  preparationState: FoodPreparationState;
  status: CanonicalFoodStatus;
};

export type ExternalFoodSourceId = 'usda_fdc_foundation' | 'usda_fdc_sr_legacy';

export type FoodSourceId = ExternalFoodSourceId | 'elixer_authored';

export type LicenceId = 'CC0-1.0' | 'ELIXER-INTERNAL';

export type SourceAcceptanceStatus = 'pending_product_signoff' | 'accepted' | 'blocked';

export type SourceLicencePolicy = {
  sourceId: FoodSourceId;
  licenceId: LicenceId;
  acceptanceStatus: SourceAcceptanceStatus;
  attributionText: string;
};

export type ExternalSourceMapping =
  | { status: 'unmapped'; canonicalFoodId: null }
  | { status: 'mapped'; canonicalFoodId: string }
  | { status: 'rejected'; canonicalFoodId: null };

export type ExternalSourceRecord = {
  recordId: string;
  sourceId: ExternalFoodSourceId;
  sourceVersion: string;
  sourceRecordId: string;
  originalName: string;
  licenceId: 'CC0-1.0';
  mapping: ExternalSourceMapping;
};

export type MeasurementUnit = 'g' | 'ml';

export type NutritionBasis = {
  quantity: 100;
  unit: MeasurementUnit;
};

export type PortionMeasurement = {
  amount: number;
  unit: MeasurementUnit;
};

export type NutrientCode =
  | 'energy_kcal'
  | 'protein'
  | 'carbohydrate'
  | 'fat'
  | 'fibre'
  | 'sugar'
  | 'saturated_fat'
  | 'sodium';

export type NutrientGroup = 'primary' | 'advanced';

export type NutrientUnit = 'kcal' | 'g' | 'mg';

export type NutrientDefinition = {
  code: NutrientCode;
  displayName: string;
  unit: NutrientUnit;
  group: NutrientGroup;
};

export type NutrientValues = Partial<Record<NutrientCode, number | null>>;

export type ExternalMetadataOrigin = {
  kind: 'external_source';
  sourceId: ExternalFoodSourceId;
  sourceVersion: string;
  sourceRecordId: string;
  licenceId: 'CC0-1.0';
};

export type ElixerMetadataOrigin = {
  kind: 'elixer_authored';
  authoredVersion: string;
  licenceId: 'ELIXER-INTERNAL';
};

export type MetadataOrigin = ExternalMetadataOrigin | ElixerMetadataOrigin;

export type ProfileStatus = 'draft' | 'approved' | 'rejected';

export type NutritionProfile = {
  id: string;
  version: string;
  canonicalFoodId: string;
  origin: ExternalMetadataOrigin;
  basis: NutritionBasis;
  values: NutrientValues;
  status: ProfileStatus;
};

export type AliasApprovalStatus = 'pending' | 'approved' | 'rejected';

export type FoodAlias = {
  id: string;
  foodId: string;
  text: string;
  language: string | null;
  origin: MetadataOrigin;
  approvalStatus: AliasApprovalStatus;
};

export type StandardPortion = {
  id: string;
  foodId: string;
  label: string;
  measurement: PortionMeasurement;
  origin: MetadataOrigin;
};

export type CatalogueValidationErrorCode =
  | 'MISSING_FOOD_ID'
  | 'MISSING_DISPLAY_NAME'
  | 'INVALID_CATEGORY'
  | 'INVALID_FOOD_KIND'
  | 'INVALID_PREPARATION_STATE'
  | 'INVALID_FOOD_STATUS'
  | 'INVALID_SOURCE_ID'
  | 'INVALID_LICENCE_ID'
  | 'MISSING_SOURCE_VERSION'
  | 'MISSING_SOURCE_RECORD_ID'
  | 'MISSING_RECORD_ID'
  | 'MISSING_ORIGINAL_NAME'
  | 'INVALID_SOURCE_MAPPING'
  | 'MISSING_CANONICAL_FOOD_ID'
  | 'INVALID_POLICY_ACCEPTANCE_STATUS'
  | 'INVALID_ATTRIBUTION_TEXT'
  | 'INVALID_METADATA_ORIGIN'
  | 'MISSING_PROFILE_ID'
  | 'MISSING_PROFILE_VERSION'
  | 'INVALID_NUTRITION_BASIS'
  | 'INVALID_NUTRIENT_VALUES'
  | 'UNKNOWN_NUTRIENT_CODE'
  | 'INVALID_NUTRIENT_AMOUNT'
  | 'INVALID_PROFILE_STATUS'
  | 'MISSING_ALIAS_ID'
  | 'MISSING_ALIAS_FOOD_ID'
  | 'MISSING_ALIAS_TEXT'
  | 'INVALID_ALIAS_LANGUAGE'
  | 'INVALID_ALIAS_STATUS'
  | 'MISSING_PORTION_ID'
  | 'MISSING_PORTION_FOOD_ID'
  | 'MISSING_PORTION_LABEL'
  | 'INVALID_PORTION_AMOUNT'
  | 'INVALID_PORTION_UNIT';

export type CatalogueValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; errors: CatalogueValidationErrorCode[] };

export type SearchableTerm = {
  kind: 'canonical_name' | 'approved_alias';
  text: string;
  aliasId?: string;
  language?: string | null;
};

export type CataloguePublicationCandidate = {
  food: CanonicalFood;
  sourceRecord: ExternalSourceRecord;
  profile: NutritionProfile;
  aliases?: readonly FoodAlias[];
  standardPortions?: readonly StandardPortion[];
};

export type PublishableFood = {
  food: CanonicalFood;
  profile: NutritionProfile;
  sourcePolicy: SourceLicencePolicy;
  attributionText: string;
  searchableTerms: SearchableTerm[];
  standardPortions: StandardPortion[];
};

export type CatalogueSearchEntry = CataloguePublicationCandidate & {
  published: boolean;
};

export type CatalogueSearchSource = {
  sourceRecord: ExternalSourceRecord;
  profile: NutritionProfile;
  standardPortions: StandardPortion[];
  sourcePolicy: SourceLicencePolicy;
  attributionText: string;
};

export type CatalogueSearchItem = {
  food: CanonicalFood;
  sources: CatalogueSearchSource[];
  searchableTerms: SearchableTerm[];
};

export type CatalogueSearchIndex = {
  items: CatalogueSearchItem[];
  byId: ReadonlyMap<string, CatalogueSearchItem>;
};

export type CatalogueSearchOptions = {
  policies?: readonly SourceLicencePolicy[];
};

export type CatalogueSearchParams = {
  query?: string;
  category?: FoodCategory;
  limit?: number;
  offset?: number;
};

export type CatalogueSearchPage = {
  items: CatalogueSearchItem[];
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
  nextOffset: number | null;
};

export type CataloguePublicationErrorCode =
  | 'INVALID_CANONICAL_FOOD'
  | 'FOOD_NOT_APPROVED'
  | 'INVALID_SOURCE_RECORD'
  | 'SOURCE_RECORD_NOT_MAPPED'
  | 'INVALID_NUTRITION_PROFILE'
  | 'PROFILE_NOT_APPROVED'
  | 'PROFILE_FOOD_MISMATCH'
  | 'PROFILE_SOURCE_MISMATCH'
  | 'INCOMPLETE_PRIMARY_NUTRIENTS'
  | 'SOURCE_POLICY_NOT_FOUND'
  | 'LICENCE_MISMATCH'
  | 'SOURCE_NOT_APPROVED'
  | 'INVALID_STANDARD_PORTION'
  | 'STANDARD_PORTION_FOOD_MISMATCH'
  | 'STANDARD_PORTION_UNIT_MISMATCH';

export type CataloguePublicationResult =
  | { ok: true; value: PublishableFood }
  | { ok: false; errors: CataloguePublicationErrorCode[] };
