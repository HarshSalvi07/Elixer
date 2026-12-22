import { validateWorkloadInputValue } from './workloadEstimationInputs';
import { POSTGRES_INTEGER_MAX } from './workloadEstimation.types';
import type {
  WorkloadConfidence,
  WorkloadInputKind,
  WorkloadInputValue,
  WorkloadInputs,
} from './workloadEstimation.types';
import type {
  LegacyUserPoiWorkloadEstimateRow,
  UserPoiWorkloadEstimateDomain,
  UserPoiWorkloadEstimateInsertRow,
  UserPoiWorkloadEstimateLegacyFields,
  UserPoiWorkloadEstimateLiveWriteRow,
  UserPoiWorkloadEstimatePersistenceRow,
  UserPoiWorkloadInputInsertRow,
  UserPoiWorkloadInputPersistenceRow,
  UserPoiWorkloadSuggestionColumns,
  WorkloadCommitment,
  WorkloadCommitmentSource,
  WorkloadCommitmentWrite,
  WorkloadInputEntry,
  WorkloadInputRecord,
  WorkloadInputRuleLink,
  WorkloadInputSnapshot,
  WorkloadSuggestion,
} from './workloadEstimationPersistence.types';

const INPUT_KINDS = new Set<WorkloadInputKind>([
  'non_negative_integer',
  'non_negative_decimal',
  'boolean',
  'enum',
]);

const CONFIDENCE_VALUES = new Set<WorkloadConfidence>([
  'high',
  'medium',
  'low',
  'user_reported',
  'unknown',
]);

const COMMITMENT_SOURCES = new Set<WorkloadCommitmentSource>([
  'direct_user_entry',
  'user_derived',
  'legacy_user_adjusted',
  'legacy_unadjusted',
]);

export class WorkloadPersistenceMappingError extends Error {
  readonly field: string;

  constructor(field: string, message: string) {
    super(message);
    this.name = 'WorkloadPersistenceMappingError';
    this.field = field;
  }
}

function fail(field: string, message: string): never {
  throw new WorkloadPersistenceMappingError(field, message);
}

function requireText(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    fail(field, `${field} must be non-empty text.`);
  }
  return value.trim();
}

function requireNullableTimestamp(value: string | null, field: string): string | null {
  if (value === null) return null;
  if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) {
    fail(field, `${field} must be a valid timestamp or null.`);
  }
  return value;
}

function requireTimestamp(value: string | null, field: string): string {
  const timestamp = requireNullableTimestamp(value, field);
  if (timestamp === null) fail(field, `${field} is required.`);
  return timestamp;
}

function requirePositiveInteger(value: unknown, field: string): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > POSTGRES_INTEGER_MAX
  ) {
    fail(field, `${field} must be a positive integer within PostgreSQL INTEGER range.`);
  }
  return value;
}

function requireWeeklyMinutes(value: unknown, field: string): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < 0 ||
    value > POSTGRES_INTEGER_MAX
  ) {
    fail(field, `${field} must be a non-negative integer within PostgreSQL INTEGER range.`);
  }
  return value;
}

// Input values persist in NUMERIC, not INTEGER, so only the JS safe-integer
// bound applies (mirrors workloadEstimationInputs.ts).
function requireSafeInputNumber(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    fail(field, `${field} must be a non-negative safe integer.`);
  }
  return value;
}

function requireRulePair(
  key: string | null,
  version: number | null,
  fieldPrefix: string,
): void {
  if (key === null && version === null) return;
  if (key === null || version === null) {
    fail(fieldPrefix, `${fieldPrefix} rule key and version must both be set or both be null.`);
  }
  requireText(key, `${fieldPrefix}_key`);
  requirePositiveInteger(version, `${fieldPrefix}_version`);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toInputSnapshot(inputs: WorkloadInputs): WorkloadInputSnapshot {
  if (!isPlainRecord(inputs)) {
    fail('inputsUsed', 'inputsUsed must be an object.');
  }

  const snapshot: WorkloadInputSnapshot = {};
  for (const [key, value] of Object.entries(inputs)) {
    if (key.trim() === '') fail('inputsUsed', 'inputsUsed keys must be non-empty.');
    if (value === null) {
      fail('inputsUsed', `inputsUsed value for "${key}" must be present.`);
    }
    const valueType = typeof value;
    if (valueType !== 'string' && valueType !== 'number' && valueType !== 'boolean') {
      fail(
        'inputsUsed',
        `inputsUsed value for "${key}" must be a string, finite number, or boolean.`,
      );
    }
    // NaN/Infinity would serialize as JSON null in JSONB. Reject them here.
    if (valueType === 'number' && !Number.isFinite(value)) {
      fail('inputsUsed', `inputsUsed value for "${key}" must be finite.`);
    }
    snapshot[key] = value;
  }
  return snapshot;
}

function requireSuggestion(suggestion: WorkloadSuggestion, poiId: string): void {
  if (suggestion.poiId.trim() !== poiId) {
    fail('suggestion.poiId', 'Suggestion POI ID must match the estimate POI ID.');
  }
  requireWeeklyMinutes(suggestion.weeklyMinutes, 'suggestion.weeklyMinutes');
  if (!CONFIDENCE_VALUES.has(suggestion.confidence)) {
    fail('suggestion.confidence', 'Suggestion confidence is invalid.');
  }
  requireText(suggestion.explanation, 'suggestion.explanation');
  requireText(suggestion.source.key, 'suggestion.source.key');
  requirePositiveInteger(suggestion.source.version, 'suggestion.source.version');
  requireText(suggestion.source.approvalRef, 'suggestion.source.approvalRef');
  requireTimestamp(suggestion.source.approvedAt, 'suggestion.source.approvedAt');
  requireText(suggestion.source.rationale, 'suggestion.source.rationale');
  if (!Array.isArray(suggestion.source.sourceRefs) || suggestion.source.sourceRefs.length === 0) {
    fail('suggestion.source.sourceRefs', 'Suggestion source references are required.');
  }
  for (const ref of suggestion.source.sourceRefs) {
    requireText(ref, 'suggestion.source.sourceRefs');
  }
  requireTimestamp(suggestion.estimatedAt, 'suggestion.estimatedAt');
  toInputSnapshot(suggestion.inputsUsed);
}

function requireCommitment(commitment: WorkloadCommitment, poiId: string): void {
  if (commitment.poiId.trim() !== poiId) {
    fail('commitment.poiId', 'Commitment POI ID must match the estimate POI ID.');
  }
  requireWeeklyMinutes(commitment.weeklyMinutes, 'commitment.weeklyMinutes');
  if (!COMMITMENT_SOURCES.has(commitment.source)) {
    fail('commitment.source', 'Commitment source is invalid.');
  }
  if (typeof commitment.isUserAdjusted !== 'boolean') {
    fail('commitment.isUserAdjusted', 'Commitment isUserAdjusted must be true or false.');
  }
  requireNullableTimestamp(commitment.confirmedAt, 'commitment.confirmedAt');
  requireNullableTimestamp(commitment.createdAt, 'commitment.createdAt');
  requireNullableTimestamp(commitment.updatedAt, 'commitment.updatedAt');

  // Legacy provenance must agree with the legacy adjustment flag.
  if (commitment.source === 'legacy_user_adjusted' && commitment.isUserAdjusted !== true) {
    fail(
      'commitment.isUserAdjusted',
      'A legacy_user_adjusted commitment requires isUserAdjusted = true.',
    );
  }
  if (commitment.source === 'legacy_unadjusted' && commitment.isUserAdjusted !== false) {
    fail(
      'commitment.isUserAdjusted',
      'A legacy_unadjusted commitment requires isUserAdjusted = false.',
    );
  }

  if (commitment.state === 'confirmation_required') {
    if (commitment.source !== 'legacy_unadjusted' || commitment.isUserAdjusted) {
      fail(
        'commitment.state',
        'Only an unadjusted legacy commitment may require confirmation.',
      );
    }
    if (commitment.confirmedAt !== null) {
      fail('commitment.confirmedAt', 'An unconfirmed commitment cannot have a confirmedAt value.');
    }
  } else if (commitment.source === 'legacy_unadjusted' && commitment.confirmedAt === null) {
    fail(
      'commitment.confirmedAt',
      'A confirmed legacy_unadjusted commitment requires a confirmedAt timestamp.',
    );
  }
}

function readInputValue(
  kind: WorkloadInputKind,
  row: UserPoiWorkloadInputPersistenceRow,
): WorkloadInputValue {
  const columnCount = [row.value_text, row.value_number, row.value_boolean].filter(
    (value) => value !== null,
  ).length;

  if (columnCount === 0) return null;
  if (columnCount > 1) {
    fail('input_value', 'Workload input row must use exactly one value column.');
  }

  switch (kind) {
    case 'non_negative_integer':
      return requireSafeInputNumber(row.value_number, 'value_number');
    case 'non_negative_decimal':
      if (typeof row.value_text !== 'string') {
        fail('value_text', 'Decimal workload input must use value_text.');
      }
      return row.value_text;
    case 'boolean':
      if (typeof row.value_boolean !== 'boolean') {
        fail('value_boolean', 'Boolean workload input must use value_boolean.');
      }
      return row.value_boolean;
    case 'enum':
      if (typeof row.value_text !== 'string' || row.value_text.trim() === '') {
        fail('value_text', 'Enum workload input must use non-empty value_text.');
      }
      return row.value_text;
    default: {
      const unreachableKind: never = kind;
      return fail('input_kind', `Unsupported workload input kind "${String(unreachableKind)}".`);
    }
  }
}

function hasSuggestionProvenance(row: UserPoiWorkloadEstimatePersistenceRow): boolean {
  return [
    row.suggestion_rule_key,
    row.suggestion_rule_version,
    row.suggestion_source,
    row.suggestion_confidence,
    row.suggestion_explanation,
    row.suggestion_inputs_snapshot,
    row.suggestion_evaluated_at,
    row.suggestion_approval_ref,
    row.suggestion_approved_at,
    row.suggestion_rationale,
    row.suggestion_source_refs,
  ].some((value) => value !== null);
}

function hasCommitmentProvenance(row: UserPoiWorkloadEstimatePersistenceRow): boolean {
  // legacy_confirmation_required is derived for legacy-only rows; it is not
  // canonical provenance and must not suppress the legacy fallback below.
  return row.commitment_source !== null || row.commitment_confirmed_at !== null;
}

export function mapWorkloadInputEntryToPersistenceRow(params: {
  userId: string;
  entry: WorkloadInputEntry;
}): UserPoiWorkloadInputInsertRow {
  const userId = requireText(params.userId, 'user_id');
  const entry = params.entry;
  const poiId = requireText(entry.poiId, 'poi_id');
  const inputKey = requireText(entry.inputKey, 'input_key');

  if (!INPUT_KINDS.has(entry.inputKind)) {
    fail('input_kind', 'Workload input kind is invalid.');
  }
  if (entry.spec.key.trim() !== inputKey || entry.spec.kind !== entry.inputKind) {
    fail('input_key', 'Workload input entry does not match its validation specification.');
  }

  requireRulePair(entry.ruleKey, entry.ruleVersion, 'rule');

  let valueText: string | null = null;
  let valueNumber: number | null = null;
  let valueBoolean: boolean | null = null;

  if (entry.value !== null) {
    const validation = validateWorkloadInputValue(entry.spec, entry.value);
    if (!validation.ok) fail('input_value', validation.issue.message);

    switch (entry.inputKind) {
      case 'non_negative_integer':
        valueNumber = validation.value as number;
        break;
      case 'non_negative_decimal':
      case 'enum':
        valueText = validation.value as string;
        break;
      case 'boolean':
        valueBoolean = validation.value as boolean;
        break;
    }
  }

  const row: UserPoiWorkloadInputInsertRow = {
    user_id: userId,
    poi_id: poiId,
    input_key: inputKey,
    input_kind: entry.inputKind,
    value_text: valueText,
    value_number: valueNumber,
    value_boolean: valueBoolean,
    rule_key: entry.ruleKey === null ? null : entry.ruleKey.trim(),
    rule_version: entry.ruleVersion,
  };
  // Omit when null so the DB DEFAULT NOW() applies; never insert NULL.
  if (entry.createdAt !== null) {
    row.created_at = requireTimestamp(entry.createdAt, 'created_at');
  }
  if (entry.updatedAt !== null) {
    row.updated_at = requireTimestamp(entry.updatedAt, 'updated_at');
  }
  return row;
}

export function mapWorkloadInputPersistenceRowToValue(
  row: UserPoiWorkloadInputPersistenceRow,
): WorkloadInputRecord {
  if (!INPUT_KINDS.has(row.input_kind)) {
    fail('input_kind', 'Workload input kind is invalid.');
  }
  requireRulePair(row.rule_key, row.rule_version, 'rule');

  const ruleLink: WorkloadInputRuleLink =
    row.rule_key === null
      ? { ruleKey: null, ruleVersion: null }
      : {
          ruleKey: requireText(row.rule_key, 'rule_key'),
          ruleVersion: requirePositiveInteger(row.rule_version, 'rule_version'),
        };

  return {
    poiId: requireText(row.poi_id, 'poi_id'),
    inputKey: requireText(row.input_key, 'input_key'),
    inputKind: row.input_kind,
    value: readInputValue(row.input_kind, row),
    ...ruleLink,
    createdAt: requireTimestamp(row.created_at, 'created_at'),
    updatedAt: requireTimestamp(row.updated_at, 'updated_at'),
  };
}

export function mapUserPoiWorkloadEstimateToPersistenceRow(params: {
  userId: string;
  poiId: string;
  legacy: UserPoiWorkloadEstimateLegacyFields;
  suggestion: WorkloadSuggestion | null;
  commitment: WorkloadCommitment | null;
  createdAt: string | null;
  updatedAt: string | null;
}): UserPoiWorkloadEstimateInsertRow {
  const userId = requireText(params.userId, 'user_id');
  const poiId = requireText(params.poiId, 'poi_id');
  const originalWeeklyMinutes = requireWeeklyMinutes(
    params.legacy.originalWeeklyMinutes,
    'original_weekly_minutes',
  );
  const adjustedWeeklyMinutes = requireWeeklyMinutes(
    params.legacy.adjustedWeeklyMinutes,
    'adjusted_weekly_minutes',
  );
  if (typeof params.legacy.isUserAdjusted !== 'boolean') {
    fail('is_user_adjusted', 'is_user_adjusted must be true or false.');
  }

  if (params.suggestion) requireSuggestion(params.suggestion, poiId);
  if (params.commitment) {
    requireCommitment(params.commitment, poiId);
    const source = params.commitment.source;
    if (
      (source === 'legacy_user_adjusted' || source === 'legacy_unadjusted') &&
      params.legacy.isUserAdjusted !== (source === 'legacy_user_adjusted')
    ) {
      fail(
        'is_user_adjusted',
        'Legacy commitment source must agree with is_user_adjusted.',
      );
    }
  }

  const row: UserPoiWorkloadEstimateInsertRow = {
    user_id: userId,
    poi_id: poiId,
    original_weekly_minutes: originalWeeklyMinutes,
    adjusted_weekly_minutes: adjustedWeeklyMinutes,
    is_user_adjusted: params.legacy.isUserAdjusted,
    suggestion_weekly_minutes: params.suggestion?.weeklyMinutes ?? null,
    suggestion_rule_key: params.suggestion?.source.key ?? null,
    suggestion_rule_version: params.suggestion?.source.version ?? null,
    suggestion_source: params.suggestion?.source.kind ?? null,
    suggestion_confidence: params.suggestion?.confidence ?? null,
    suggestion_explanation: params.suggestion?.explanation ?? null,
    suggestion_inputs_snapshot: params.suggestion
      ? toInputSnapshot(params.suggestion.inputsUsed)
      : null,
    suggestion_evaluated_at: params.suggestion?.estimatedAt ?? null,
    suggestion_approval_ref: params.suggestion?.source.approvalRef ?? null,
    suggestion_approved_at: params.suggestion?.source.approvedAt ?? null,
    suggestion_rationale: params.suggestion?.source.rationale ?? null,
    suggestion_source_refs: params.suggestion ? [...params.suggestion.source.sourceRefs] : null,
    commitment_weekly_minutes: params.commitment?.weeklyMinutes ?? null,
    commitment_source: params.commitment?.source ?? null,
    commitment_confirmed_at:
      params.commitment?.state === 'confirmed'
        ? params.commitment.confirmedAt
        : null,
    legacy_confirmation_required: params.commitment
      ? params.commitment.state === 'confirmation_required'
      : !params.legacy.isUserAdjusted,
  };
  // Omit when null so the DB DEFAULT NOW() applies; never insert NULL.
  if (params.createdAt !== null) {
    row.created_at = requireTimestamp(params.createdAt, 'created_at');
  }
  if (params.updatedAt !== null) {
    row.updated_at = requireTimestamp(params.updatedAt, 'updated_at');
  }
  return row;
}

export function mapUserPoiWorkloadEstimatePersistenceRowToDomain(
  row: UserPoiWorkloadEstimatePersistenceRow,
): UserPoiWorkloadEstimateDomain {
  const userId = requireText(row.user_id, 'user_id');
  const poiId = requireText(row.poi_id, 'poi_id');
  requireNullableTimestamp(row.created_at, 'created_at');
  requireNullableTimestamp(row.updated_at, 'updated_at');

  let suggestion: WorkloadSuggestion | null = null;
  if (row.suggestion_weekly_minutes === null) {
    if (hasSuggestionProvenance(row)) {
      fail(
        'suggestion_weekly_minutes',
        'Suggestion provenance cannot exist without canonical suggestion weekly minutes.',
      );
    }
  } else {
    const weeklyMinutes = requireWeeklyMinutes(
      row.suggestion_weekly_minutes,
      'suggestion_weekly_minutes',
    );
    if (row.suggestion_source !== 'approved_rule') {
      fail('suggestion_source', 'Suggestion source must be approved_rule.');
    }
    if (!row.suggestion_confidence || !CONFIDENCE_VALUES.has(row.suggestion_confidence)) {
      fail('suggestion_confidence', 'Suggestion confidence is invalid.');
    }
    if (!row.suggestion_inputs_snapshot) {
      fail('suggestion_inputs_snapshot', 'Suggestion input snapshot is required.');
    }

    suggestion = {
      state: 'suggestion_available',
      poiId,
      weeklyMinutes,
      confidence: row.suggestion_confidence,
      explanation: requireText(row.suggestion_explanation, 'suggestion_explanation'),
      inputsUsed: { ...row.suggestion_inputs_snapshot },
      source: {
        kind: 'approved_rule',
        key: requireText(row.suggestion_rule_key, 'suggestion_rule_key'),
        version: requirePositiveInteger(
          row.suggestion_rule_version,
          'suggestion_rule_version',
        ),
        approvalRef: requireText(row.suggestion_approval_ref, 'suggestion_approval_ref'),
        approvedAt: requireTimestamp(row.suggestion_approved_at, 'suggestion_approved_at'),
        rationale: requireText(row.suggestion_rationale, 'suggestion_rationale'),
        sourceRefs: (() => {
          if (!Array.isArray(row.suggestion_source_refs)) {
            fail('suggestion_source_refs', 'Suggestion source references are required.');
          }
          return row.suggestion_source_refs.map((ref) =>
            requireText(ref, 'suggestion_source_refs'),
          );
        })(),
      },
      estimatedAt: requireTimestamp(
        row.suggestion_evaluated_at,
        'suggestion_evaluated_at',
      ),
    };
  }

  if (typeof row.is_user_adjusted !== 'boolean') {
    fail('is_user_adjusted', 'is_user_adjusted must be true or false.');
  }

  let commitment: WorkloadCommitment | null = null;
  if (row.commitment_weekly_minutes === null) {
    if (hasCommitmentProvenance(row)) {
      fail(
        'commitment_weekly_minutes',
        'Commitment provenance cannot exist without canonical commitment weekly minutes.',
      );
    }

    // Compatibility fallback for rows without canonical commitment columns:
    // is_user_adjusted = TRUE is the established confirmed legacy_user_adjusted
    // value; FALSE is an unconfirmed legacy_unadjusted value and remains
    // ineligible for evaluation until explicit confirmation.
    const legacyWeeklyMinutes = requireWeeklyMinutes(
      row.adjusted_weekly_minutes,
      'adjusted_weekly_minutes',
    );
    const createdAt = requireNullableTimestamp(row.created_at, 'created_at');
    const updatedAt = requireNullableTimestamp(row.updated_at, 'updated_at');

    commitment = row.is_user_adjusted
      ? {
          poiId,
          state: 'confirmed',
          source: 'legacy_user_adjusted',
          weeklyMinutes: legacyWeeklyMinutes,
          isUserAdjusted: true,
          confirmedAt: null,
          createdAt,
          updatedAt,
        }
      : {
          poiId,
          state: 'confirmation_required',
          source: 'legacy_unadjusted',
          weeklyMinutes: legacyWeeklyMinutes,
          isUserAdjusted: false,
          confirmedAt: null,
          createdAt,
          updatedAt,
        };
  } else {
    const weeklyMinutes = requireWeeklyMinutes(
      row.commitment_weekly_minutes,
      'commitment_weekly_minutes',
    );
    if (!row.commitment_source || !COMMITMENT_SOURCES.has(row.commitment_source)) {
      fail('commitment_source', 'Commitment source is required and must be valid.');
    }

    if (row.legacy_confirmation_required) {
      if (row.commitment_source !== 'legacy_unadjusted') {
        fail(
          'legacy_confirmation_required',
          'Only an unadjusted legacy commitment may require confirmation.',
        );
      }
      if (row.is_user_adjusted) {
        fail(
          'is_user_adjusted',
          'A confirmation-required commitment requires is_user_adjusted = false.',
        );
      }
      if (row.commitment_confirmed_at !== null) {
        fail(
          'commitment_confirmed_at',
          'An unconfirmed commitment cannot have a confirmed timestamp.',
        );
      }
      commitment = {
        poiId,
        state: 'confirmation_required',
        source: 'legacy_unadjusted',
        weeklyMinutes,
        isUserAdjusted: false,
        confirmedAt: null,
        createdAt: requireNullableTimestamp(row.created_at, 'created_at'),
        updatedAt: requireNullableTimestamp(row.updated_at, 'updated_at'),
      };
    } else if (row.commitment_source === 'legacy_unadjusted') {
      // The flag is cleared, so SQL requires an explicit confirmation timestamp
      // and an unadjusted legacy row.
      if (row.is_user_adjusted) {
        fail(
          'is_user_adjusted',
          'A legacy_unadjusted commitment requires is_user_adjusted = false.',
        );
      }
      commitment = {
        poiId,
        state: 'confirmed',
        source: 'legacy_unadjusted',
        weeklyMinutes,
        isUserAdjusted: false,
        confirmedAt: requireTimestamp(
          row.commitment_confirmed_at,
          'commitment_confirmed_at',
        ),
        createdAt: requireNullableTimestamp(row.created_at, 'created_at'),
        updatedAt: requireNullableTimestamp(row.updated_at, 'updated_at'),
      };
    } else if (row.commitment_source === 'legacy_user_adjusted') {
      if (!row.is_user_adjusted) {
        fail(
          'is_user_adjusted',
          'A legacy_user_adjusted commitment requires is_user_adjusted = true.',
        );
      }
      commitment = {
        poiId,
        state: 'confirmed',
        source: 'legacy_user_adjusted',
        weeklyMinutes,
        isUserAdjusted: true,
        confirmedAt: requireNullableTimestamp(
          row.commitment_confirmed_at,
          'commitment_confirmed_at',
        ),
        createdAt: requireNullableTimestamp(row.created_at, 'created_at'),
        updatedAt: requireNullableTimestamp(row.updated_at, 'updated_at'),
      };
    } else {
      commitment = {
        poiId,
        state: 'confirmed',
        source: row.commitment_source,
        weeklyMinutes,
        isUserAdjusted: row.is_user_adjusted,
        confirmedAt: requireNullableTimestamp(
          row.commitment_confirmed_at,
          'commitment_confirmed_at',
        ),
        createdAt: requireNullableTimestamp(row.created_at, 'created_at'),
        updatedAt: requireNullableTimestamp(row.updated_at, 'updated_at'),
      };
    }
  }

  return { userId, poiId, suggestion, commitment };
}

export function mapLegacyUserPoiWorkloadEstimateRow(
  row: LegacyUserPoiWorkloadEstimateRow,
): UserPoiWorkloadEstimateDomain {
  const userId = requireText(row.user_id, 'user_id');
  const poiId = requireText(row.poi_id, 'poi_id');
  requireWeeklyMinutes(row.original_weekly_minutes, 'original_weekly_minutes');
  const adjustedWeeklyMinutes = requireWeeklyMinutes(
    row.adjusted_weekly_minutes,
    'adjusted_weekly_minutes',
  );
  if (typeof row.is_user_adjusted !== 'boolean') {
    fail('is_user_adjusted', 'is_user_adjusted must be true or false.');
  }
  const createdAt = requireTimestamp(row.created_at, 'created_at');
  const updatedAt = requireTimestamp(row.updated_at, 'updated_at');

  return {
    userId,
    poiId,
    suggestion: null,
    commitment: row.is_user_adjusted
      ? {
          poiId,
          state: 'confirmed',
          source: 'legacy_user_adjusted',
          weeklyMinutes: adjustedWeeklyMinutes,
          isUserAdjusted: true,
          confirmedAt: null,
          createdAt,
          updatedAt,
        }
      : {
          poiId,
          state: 'confirmation_required',
          source: 'legacy_unadjusted',
          weeklyMinutes: adjustedWeeklyMinutes,
          isUserAdjusted: false,
          confirmedAt: null,
          createdAt,
          updatedAt,
        },
  };
}

export function mapUserPoiWorkloadEstimateLiveWrite(params: {
  userId: string;
  poiId: string;
  legacy: UserPoiWorkloadEstimateLegacyFields;
  commitment: WorkloadCommitmentWrite | null;
  updatedAt?: string | null;
}): UserPoiWorkloadEstimateLiveWriteRow {
  const userId = requireText(params.userId, 'user_id');
  const poiId = requireText(params.poiId, 'poi_id');
  const original = requireWeeklyMinutes(
    params.legacy.originalWeeklyMinutes,
    'original_weekly_minutes',
  );
  const adjusted = requireWeeklyMinutes(
    params.legacy.adjustedWeeklyMinutes,
    'adjusted_weekly_minutes',
  );
  if (typeof params.legacy.isUserAdjusted !== 'boolean') {
    fail('is_user_adjusted', 'is_user_adjusted must be true or false.');
  }

  const row: UserPoiWorkloadEstimateLiveWriteRow = {
    user_id: userId,
    poi_id: poiId,
    original_weekly_minutes: original,
    adjusted_weekly_minutes: adjusted,
    is_user_adjusted: params.legacy.isUserAdjusted,
  };

  if (params.updatedAt !== undefined && params.updatedAt !== null) {
    row.updated_at = requireTimestamp(params.updatedAt, 'updated_at');
  }

  if (params.commitment === null) {
    return row;
  }

  if (params.commitment.poiId !== poiId) {
    fail('commitment.poiId', 'Commitment POI must match the estimate POI.');
  }
  const minutes = requireWeeklyMinutes(
    params.commitment.weeklyMinutes,
    'commitment_weekly_minutes',
  );
  if (minutes !== adjusted) {
    fail(
      'commitment_weekly_minutes',
      'Canonical commitment minutes must equal adjusted_weekly_minutes.',
    );
  }

  if (params.commitment.source === 'legacy_user_adjusted') {
    if (!params.commitment.isUserAdjusted) {
      fail('commitment_source', 'legacy_user_adjusted requires is_user_adjusted = true.');
    }
    if (params.commitment.confirmedAt !== null) {
      fail('commitment_confirmed_at', 'legacy_user_adjusted must not have a confirmation timestamp.');
    }
  } else if (params.commitment.source === 'legacy_unadjusted') {
    if (params.commitment.isUserAdjusted) {
      fail('commitment_source', 'legacy_unadjusted requires is_user_adjusted = false.');
    }
    requireTimestamp(params.commitment.confirmedAt, 'commitment_confirmed_at');
  } else {
    requireTimestamp(params.commitment.confirmedAt, 'commitment_confirmed_at');
  }

  row.commitment_weekly_minutes = minutes;
  row.commitment_source = params.commitment.source;
  row.commitment_confirmed_at = params.commitment.confirmedAt;
  row.legacy_confirmation_required = false;
  return row;
}

export function mapWorkloadSuggestionToPersistenceColumns(params: {
  userId: string;
  poiId: string;
  legacy: UserPoiWorkloadEstimateLegacyFields;
  suggestion: WorkloadSuggestion | null;
}): UserPoiWorkloadSuggestionColumns {
  const row = mapUserPoiWorkloadEstimateToPersistenceRow({
    userId: params.userId,
    poiId: params.poiId,
    legacy: params.legacy,
    suggestion: params.suggestion,
    commitment: null,
    createdAt: null,
    updatedAt: null,
  });

  return {
    suggestion_weekly_minutes: row.suggestion_weekly_minutes,
    suggestion_rule_key: row.suggestion_rule_key,
    suggestion_rule_version: row.suggestion_rule_version,
    suggestion_source: row.suggestion_source,
    suggestion_confidence: row.suggestion_confidence,
    suggestion_explanation: row.suggestion_explanation,
    suggestion_inputs_snapshot: row.suggestion_inputs_snapshot,
    suggestion_evaluated_at: row.suggestion_evaluated_at,
    suggestion_approval_ref: row.suggestion_approval_ref,
    suggestion_approved_at: row.suggestion_approved_at,
    suggestion_rationale: row.suggestion_rationale,
    suggestion_source_refs: row.suggestion_source_refs,
  };
}
