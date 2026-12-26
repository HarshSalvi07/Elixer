import type { CapacityAssessment } from '@/services/capacity/capacity.types';
import type { UserPoiPriority, UserPoiStatus } from '@/services/poi/poi.types';
import type {
  WorkloadCommitment,
  WorkloadCommitmentWrite,
  WorkloadSuggestion,
} from './workloadEstimationPersistence.types';

export type { CapacityAssessment, UserPoiPriority, UserPoiStatus };

export type PoiWorkloadDefault = {
  poi_id: string;
  default_weekly_minutes: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type PoiWorkloadDefaultIssueReason =
  | 'MISSING_DEFAULT'
  | 'INACTIVE_DEFAULT'
  | 'INVALID_DEFAULT_MINUTES';

export type PoiWorkloadDefaultIssue = {
  poi_id: string;
  reason: PoiWorkloadDefaultIssueReason;
  message: string;
};

export type PoiWorkloadDefaultsValidation = {
  ok: boolean;
  defaultsByPoiId: Record<string, PoiWorkloadDefault>;
  issues: PoiWorkloadDefaultIssue[];
  missingPoiIds: string[];
};

export type UserPoiWorkloadEstimate = {
  user_id: string;
  poi_id: string;
  original_weekly_minutes: number;
  adjusted_weekly_minutes: number;
  is_user_adjusted: boolean;
  created_at: string;
  updated_at: string;
  suggestion: WorkloadSuggestion | null;
  commitment: WorkloadCommitment | null;
};

export type UserPoiWorkloadEstimateUpsertInput = {
  poi_id: string;
  original_weekly_minutes: number;
  adjusted_weekly_minutes: number;
  is_user_adjusted: boolean;
  commitment?: WorkloadCommitmentWrite | null;
  suggestion?: WorkloadSuggestion | null;
  // Read-only canonical commitment loaded from the row. UI uses this to show
  // confirmation state; writes must use `commitment`.
  existingCommitment?: WorkloadCommitment | null;
};

export type CapacityNormalizationErrorCode =
  | 'MISSING_CONFIRMED_AVAILABILITY'
  | 'INVALID_CONFIRMED_AVAILABILITY'
  | 'MISSING_SUSTAINABLE_HOURS'
  | 'INVALID_SUSTAINABLE_HOURS';

export type CapacityNormalizationField =
  | 'availability.confirmedWeeklyMinutes'
  | 'sustainable_workload.additionalWeeklyHours';

export type CapacityNormalizationError = {
  code: CapacityNormalizationErrorCode;
  field: CapacityNormalizationField;
  message: string;
};

// Dynamic evaluations emit only 'time'. 'sustainable' and 'equal' are legacy
// snapshot values retained so historical decisions remain readable.
export type CapacityLimitingFactor = 'time' | 'sustainable' | 'equal';

export type CapacityNormalizationResult = {
  ok: boolean;
  timeAvailabilityMinutes: number | null;
  sustainableCommitmentCapMinutes: number | null;
  usableCapacityMinutes: number | null;
  limitingFactor: CapacityLimitingFactor | null;
  errors: CapacityNormalizationError[];
};

export type PoiSelectionFingerprintSource = {
  poi_id: string;
  priority: UserPoiPriority;
  status: UserPoiStatus;
  baseline: string | null;
  target: string | null;
  updated_at: string;
};

export type PoiSelectionFingerprintScope = {
  includedStatuses: UserPoiStatus[];
};

export type PoiSelectionFingerprint = {
  fingerprint: string;
  includedPoiIds: string[];
  includedCount: number;
};

export type EvaluationCandidate = {
  poi_id: string;
  name: string;
  priority: UserPoiPriority;
  original_weekly_minutes: number;
  adjusted_weekly_minutes: number;
  is_user_adjusted: boolean;
  commitment_confirmed: boolean;
};

export type CapacityEvaluationInput = {
  candidates: EvaluationCandidate[];
  timeAvailabilityMinutes: number;
  sustainableCommitmentCapMinutes: number;
  usableCapacityMinutes: number;
  spareReserveMinutes: number;
  poiSelectionFingerprint: string;
  capacityAssessmentUpdatedAt: string;
};

export type EvaluationDecisionCode =
  | 'RECOMMENDED_BEST_COMBINATION'
  | 'DEFERRED_EXCEEDS_EFFECTIVE_CAPACITY_ALONE'
  | 'DEFERRED_PROTECTED_BY_SPARE_RESERVE'
  | 'DEFERRED_DOES_NOT_FIT_BEST_COMBINATION'
  | 'DEFERRED_NO_FEASIBLE_NONEMPTY_COMBINATION'
  | 'BLOCKED_MISSING_OR_INVALID_ESTIMATE';

export type EvaluationPoiDecisionKind = 'recommended' | 'deferred' | 'blocked';

export type EvaluationPoiDecision = {
  poi_id: string;
  name: string;
  priority: UserPoiPriority;
  original_weekly_minutes: number;
  adjusted_weekly_minutes: number;
  decision: EvaluationPoiDecisionKind;
  reasonCode: EvaluationDecisionCode;
  reasonMessage: string;
  shortfallMinutes: number | null;
};

export type EvaluatedCombination = {
  poiIds: string[];
  totalAdjustedMinutes: number;
  highCount: number;
  mediumCount: number;
  lowCount: number;
};

export type CapacityEvaluationTraceCandidate = {
  poi_id: string;
  name: string;
  priority: UserPoiPriority;
  original_weekly_minutes: number;
  adjusted_weekly_minutes: number;
};

export type CapacityEvaluationTrace = {
  timeAvailabilityMinutes: number;
  sustainableCommitmentCapMinutes: number;
  usableCapacityMinutes: number;
  spareReserveMinutes: number;
  effectiveCapacityMinutes: number;
  limitingFactor: CapacityLimitingFactor;
  selectedPoiCount: number;
  evaluatedCombinationCount: number;
  feasibleCombinationCount: number;
  bestCombination: EvaluatedCombination | null;
  recommendedWorkloadMinutes: number;
  remainingCapacityMinutes: number;
  candidates: CapacityEvaluationTraceCandidate[];
};

export type CapacityEvaluationStatus = 'draft' | 'blocked' | 'ready';

export type CapacityEvaluationResult = {
  status: Exclude<CapacityEvaluationStatus, 'draft'>;
  recommendedPoiIds: string[];
  deferredPoiIds: string[];
  userSelectablePoiIds: string[];
  decisions: EvaluationPoiDecision[];
  trace: CapacityEvaluationTrace | null;
  blockingErrors: string[];
};

export type CapacityEvaluationWorkspace = {
  user_id: string;
  status: CapacityEvaluationStatus;
  capacity_assessment_updated_at: string;
  poi_selection_fingerprint: string;
  time_availability_minutes: number;
  sustainable_commitment_cap_minutes: number;
  usable_capacity_minutes: number;
  spare_reserve_minutes: number;
  effective_capacity_minutes: number;
  recommended_poi_ids: string[];
  user_selected_poi_ids: string[];
  deferred_poi_ids: string[];
  evaluation_result: CapacityEvaluationResult | Record<string, unknown>;
  last_evaluated_at: string | null;
  created_at: string;
  updated_at: string;
};

export type CapacityEvaluationWorkspaceUpsertInput = Omit<
  CapacityEvaluationWorkspace,
  'user_id' | 'created_at' | 'updated_at'
>;

export type CapacityEvaluationStalenessReason =
  | 'MISSING_WORKSPACE'
  | 'ASSESSMENT_UPDATED_AT_MISMATCH'
  | 'POI_SELECTION_FINGERPRINT_MISMATCH';

export type CapacityEvaluationStaleness = {
  isStale: boolean;
  reasons: CapacityEvaluationStalenessReason[];
};

export type CapacityEvaluationApprovalSnapshot = {
  id: string;
  user_id: string;
  capacity_assessment_updated_at: string;
  poi_selection_fingerprint: string;
  time_availability_minutes: number;
  sustainable_commitment_cap_minutes: number;
  usable_capacity_minutes: number;
  spare_reserve_minutes: number;
  effective_capacity_minutes: number;
  recommended_poi_ids: string[];
  approved_poi_ids: string[];
  deferred_poi_ids: string[];
  decision_snapshot: Record<string, unknown>;
  is_active: boolean;
  approved_at: string;
  superseded_at: string | null;
  created_at: string;
};

export type ApproveCapacityEvaluationPayload = {
  capacity_assessment_updated_at: string;
  poi_selection_fingerprint: string;
  time_availability_minutes: number;
  sustainable_commitment_cap_minutes: number;
  usable_capacity_minutes: number;
  spare_reserve_minutes: number;
  effective_capacity_minutes: number;
  recommended_poi_ids: string[];
  approved_poi_ids: string[];
  deferred_poi_ids: string[];
  sustainability_acknowledged: boolean;
  decision_snapshot: Record<string, unknown>;
};
