import type {
  WorkloadConfidence,
  WorkloadEstimationResult,
  WorkloadEstimationSuggestion,
  WorkloadInputKind,
  WorkloadInputSpec,
  WorkloadInputValue,
} from './workloadEstimation.types';

export type NonNullWorkloadInputValue = Exclude<WorkloadInputValue, null>;

export type WorkloadInputSnapshot = Record<string, NonNullWorkloadInputValue>;

// SQL requires rule_key and rule_version to be both null or both populated.
export type WorkloadInputRuleLink =
  | { ruleKey: string; ruleVersion: number }
  | { ruleKey: null; ruleVersion: null };

export type WorkloadInputRecord = {
  poiId: string;
  inputKey: string;
  inputKind: WorkloadInputKind;
  value: WorkloadInputValue;
  createdAt: string;
  updatedAt: string;
} & WorkloadInputRuleLink;

// An unpersisted draft has no timestamps. The insert mapper omits them so the
// database DEFAULT NOW() applies instead of writing NULL.
export type WorkloadInputDraft = Omit<
  WorkloadInputRecord,
  'createdAt' | 'updatedAt'
> & {
  createdAt: null;
  updatedAt: null;
};

export type WorkloadInputEntry = (WorkloadInputRecord | WorkloadInputDraft) & {
  spec: WorkloadInputSpec;
};

export type WorkloadSuggestion = WorkloadEstimationSuggestion;

export type WorkloadCommitmentSource =
  | 'direct_user_entry'
  | 'user_derived'
  | 'legacy_user_adjusted'
  | 'legacy_unadjusted';

export type WorkloadCommitmentState = 'confirmed' | 'confirmation_required';

type WorkloadCommitmentBase = {
  poiId: string;
  weeklyMinutes: number;
  createdAt: string | null;
  updatedAt: string | null;
};

// Direct and user-derived commitments are not legacy values, so SQL does not
// constrain isUserAdjusted or require a confirmation timestamp.
export type DirectWorkloadCommitment = WorkloadCommitmentBase & {
  state: 'confirmed';
  source: 'direct_user_entry' | 'user_derived';
  isUserAdjusted: boolean;
  confirmedAt: string | null;
};

// A legacy-adjusted value is inherently user-adjusted; SQL enforces this pairing.
export type LegacyAdjustedWorkloadCommitment = WorkloadCommitmentBase & {
  state: 'confirmed';
  source: 'legacy_user_adjusted';
  isUserAdjusted: true;
  confirmedAt: string | null;
};

// Confirming an unadjusted legacy value requires an explicit timestamp.
export type ConfirmedLegacyUnadjustedWorkloadCommitment = WorkloadCommitmentBase & {
  state: 'confirmed';
  source: 'legacy_unadjusted';
  isUserAdjusted: false;
  confirmedAt: string;
};

export type UnconfirmedLegacyWorkloadCommitment = WorkloadCommitmentBase & {
  state: 'confirmation_required';
  source: 'legacy_unadjusted';
  isUserAdjusted: false;
  confirmedAt: null;
};

export type ConfirmedWorkloadCommitment =
  | DirectWorkloadCommitment
  | LegacyAdjustedWorkloadCommitment
  | ConfirmedLegacyUnadjustedWorkloadCommitment;

export type WorkloadCommitment =
  | ConfirmedWorkloadCommitment
  | UnconfirmedLegacyWorkloadCommitment;

// Explicit user write payload. Legacy-only updates omit this entirely.
export type WorkloadCommitmentWrite = {
  poiId: string;
  weeklyMinutes: number;
} & (
  | {
      source: 'direct_user_entry' | 'user_derived';
      isUserAdjusted: boolean;
      confirmedAt: string;
    }
  | {
      source: 'legacy_unadjusted';
      isUserAdjusted: false;
      confirmedAt: string;
    }
  | {
      source: 'legacy_user_adjusted';
      isUserAdjusted: true;
      confirmedAt: null;
    }
);

// A confirmation is only meaningful with the timestamp it was recorded at.
export type WorkloadLegacyConfirmation =
  | { confirmed: true; confirmedAt: string }
  | { confirmed: false; confirmedAt: null };

export type WorkloadRecalculationFailure = {
  code: string;
  message: string;
};

export type WorkloadRecalculationOutcome =
  | { state: 'not_requested' }
  | { state: 'completed'; result: WorkloadEstimationResult }
  | { state: 'operational_failure'; failure: WorkloadRecalculationFailure };

export type WorkloadReconciliationResult = {
  suggestion: WorkloadSuggestion | null;
  commitment: WorkloadCommitment | null;
};

export type UserPoiWorkloadInputPersistenceRow = {
  user_id: string;
  poi_id: string;
  input_key: string;
  input_kind: WorkloadInputKind;
  value_text: string | null;
  // NUMERIC: integer-kind values only, so reads stay JSON numbers within the
  // SQL-enforced safe-integer range. Decimal inputs use canonical value_text.
  value_number: number | null;
  value_boolean: boolean | null;
  rule_key: string | null;
  rule_version: number | null;
  created_at: string;
  updated_at: string;
};

// Insert payload: server-generated timestamps are omitted (DB DEFAULT NOW())
// instead of being written as NULL.
export type UserPoiWorkloadInputInsertRow = Omit<
  UserPoiWorkloadInputPersistenceRow,
  'created_at' | 'updated_at'
> & {
  created_at?: string;
  updated_at?: string;
};

/**
 * Canonical estimate persistence contract for the future migration.
 *
 * The legacy `original_weekly_minutes`, `adjusted_weekly_minutes`, and
 * `is_user_adjusted` columns keep their original meanings. They are never
 * treated as canonical suggestion or commitment provenance.
 *
 * Compatibility warning: evaluation and approval services currently read
 * `adjusted_weekly_minutes`. Canonical commitment persistence must not be
 * activated until those flows understand canonical commitments and legacy
 * confirmation. Unconfirmed legacy values must not be eligible for evaluation.
 */
export type UserPoiWorkloadEstimatePersistenceRow = {
  user_id: string;
  poi_id: string;
  original_weekly_minutes: number;
  adjusted_weekly_minutes: number;
  is_user_adjusted: boolean;
  suggestion_weekly_minutes: number | null;
  suggestion_rule_key: string | null;
  suggestion_rule_version: number | null;
  suggestion_source: 'approved_rule' | null;
  suggestion_confidence: WorkloadConfidence | null;
  suggestion_explanation: string | null;
  suggestion_inputs_snapshot: WorkloadInputSnapshot | null;
  suggestion_evaluated_at: string | null;
  suggestion_approval_ref: string | null;
  suggestion_approved_at: string | null;
  suggestion_rationale: string | null;
  suggestion_source_refs: string[] | null;
  commitment_weekly_minutes: number | null;
  commitment_source: WorkloadCommitmentSource | null;
  commitment_confirmed_at: string | null;
  legacy_confirmation_required: boolean;
  created_at: string;
  updated_at: string;
};

// Insert payload: server-generated timestamps are omitted (DB DEFAULT NOW())
// instead of being written as NULL.
export type UserPoiWorkloadEstimateInsertRow = Omit<
  UserPoiWorkloadEstimatePersistenceRow,
  'created_at' | 'updated_at'
> & {
  created_at?: string;
  updated_at?: string;
};

export type UserPoiWorkloadEstimateLegacyFields = {
  originalWeeklyMinutes: number;
  adjustedWeeklyMinutes: number;
  isUserAdjusted: boolean;
};

export type LegacyUserPoiWorkloadEstimateRow = {
  user_id: string;
  poi_id: string;
  original_weekly_minutes: number;
  adjusted_weekly_minutes: number;
  is_user_adjusted: boolean;
  created_at: string;
  updated_at: string;
};

export type UserPoiWorkloadEstimateDomain = {
  userId: string;
  poiId: string;
  suggestion: WorkloadSuggestion | null;
  commitment: WorkloadCommitment | null;
};

// Live writer row: legacy columns plus optional canonical commitment columns.
// Suggestion columns are deliberately absent so a partial upsert never clears
// estimator provenance.
export type UserPoiWorkloadEstimateLiveWriteRow = {
  user_id: string;
  poi_id: string;
  original_weekly_minutes: number;
  adjusted_weekly_minutes: number;
  is_user_adjusted: boolean;
  commitment_weekly_minutes?: number;
  commitment_source?: WorkloadCommitmentSource;
  commitment_confirmed_at?: string | null;
  legacy_confirmation_required?: boolean;
  updated_at?: string;
};

export type UserPoiWorkloadSuggestionColumns = Pick<
  UserPoiWorkloadEstimatePersistenceRow,
  | 'suggestion_weekly_minutes'
  | 'suggestion_rule_key'
  | 'suggestion_rule_version'
  | 'suggestion_source'
  | 'suggestion_confidence'
  | 'suggestion_explanation'
  | 'suggestion_inputs_snapshot'
  | 'suggestion_evaluated_at'
  | 'suggestion_approval_ref'
  | 'suggestion_approved_at'
  | 'suggestion_rationale'
  | 'suggestion_source_refs'
>;
