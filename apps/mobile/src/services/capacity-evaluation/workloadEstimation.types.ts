// PostgreSQL INTEGER upper bound. Canonical weekly minutes and rule versions
// are persisted as INTEGER, so TypeScript validators must cap at the same max.
export const POSTGRES_INTEGER_MAX = 2_147_483_647;

export type WorkloadInputValue = string | number | boolean | null;

export type WorkloadInputs = Record<string, WorkloadInputValue>;

export type WorkloadInputKind =
  | 'non_negative_integer'
  | 'non_negative_decimal'
  | 'boolean'
  | 'enum';

export type WorkloadInputSpec = {
  key: string;
  label: string;
  kind: WorkloadInputKind;
  unit?: string;
  min?: number;
  max?: number;
  options?: readonly string[];
  help?: string;
};

export type WorkloadConfidence = 'high' | 'medium' | 'low' | 'user_reported' | 'unknown';

export type WorkloadEstimationState =
  | 'suggestion_available'
  | 'needs_input'
  | 'user_estimate_required';

export type WorkloadEstimatorStatus = 'approved' | 'retired';

export type WorkloadEstimatorEvaluation = {
  weeklyMinutes: number;
  confidence: WorkloadConfidence;
  explanation: string;
  inputsUsed: readonly string[];
};

export type WorkloadEstimatorRule = {
  key: string;
  version: number;
  poiId: string;
  status: WorkloadEstimatorStatus;
  approvalRef: string;
  approvedAt: string;
  rationale: string;
  sourceRefs: readonly string[];
  requiredInputs: readonly WorkloadInputSpec[];
  optionalInputs?: readonly WorkloadInputSpec[];
  evaluate: (inputs: Readonly<WorkloadInputs>) => WorkloadEstimatorEvaluation;
};

export type WorkloadSuggestionSource = {
  kind: 'approved_rule';
  key: string;
  version: number;
  approvalRef: string;
  approvedAt: string;
  rationale: string;
  sourceRefs: readonly string[];
};

export type WorkloadEstimationSuggestion = {
  state: 'suggestion_available';
  poiId: string;
  weeklyMinutes: number;
  confidence: WorkloadConfidence;
  explanation: string;
  inputsUsed: WorkloadInputs;
  source: WorkloadSuggestionSource;
  estimatedAt: string;
};

export type WorkloadEstimationNeedsInput = {
  state: 'needs_input';
  poiId: string;
  missingInputKeys: string[];
  requiredInputs: readonly WorkloadInputSpec[];
  ruleKey: string;
  ruleVersion: number;
  explanation: string;
};

export type WorkloadEstimationUserEstimateRequired = {
  state: 'user_estimate_required';
  poiId: string;
  reason: 'NO_APPROVED_RULE' | 'ONLY_RETIRED_RULE';
  explanation: string;
};

export type WorkloadEstimationResult =
  | WorkloadEstimationSuggestion
  | WorkloadEstimationNeedsInput
  | WorkloadEstimationUserEstimateRequired;

export type UserDerivedWeeklyMinutesSuggestion = {
  state: 'suggestion_available';
  source: { kind: 'user_derived' };
  label: 'Derived from your answers';
  weeklyMinutes: number;
  confidence: 'user_reported';
  explanation: string;
  inputsUsed: {
    sessionsPerWeek: number;
    minutesPerSession: number;
  };
};

export type UserDerivedWeeklyMinutesNeedsInput = {
  state: 'needs_input';
  missingInputs: Array<'sessionsPerWeek' | 'minutesPerSession'>;
  explanation: string;
};

export type UserDerivedWeeklyMinutesResult =
  | UserDerivedWeeklyMinutesSuggestion
  | UserDerivedWeeklyMinutesNeedsInput;

export type WorkloadEstimationErrorCode =
  | 'INVALID_RULE'
  | 'DUPLICATE_RULE'
  | 'INVALID_INPUTS'
  | 'UNKNOWN_INPUT'
  | 'INVALID_RULE_OUTPUT';

export class WorkloadEstimationError extends Error {
  readonly code: WorkloadEstimationErrorCode;

  constructor(code: WorkloadEstimationErrorCode, message: string) {
    super(message);
    this.name = 'WorkloadEstimationError';
    this.code = code;
  }
}
