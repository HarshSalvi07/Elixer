import { normalizeSustainableHoursToMinutes } from './capacityNormalization';
import { validateWorkloadInputSet } from './workloadEstimationInputs';
import {
  POSTGRES_INTEGER_MAX,
  WorkloadEstimationError,
  type UserDerivedWeeklyMinutesResult,
  type WorkloadConfidence,
  type WorkloadEstimationResult,
  type WorkloadEstimatorRule,
  type WorkloadInputSpec,
  type WorkloadInputs,
} from './workloadEstimation.types';
import {
  workloadEstimatorRegistry,
  type WorkloadEstimatorRegistry,
} from './workloadEstimation.registry';

const CONFIDENCE_VALUES = new Set<WorkloadConfidence>([
  'high',
  'medium',
  'low',
  'user_reported',
  'unknown',
]);

function invalidInput(message: string): WorkloadEstimationError {
  return new WorkloadEstimationError('INVALID_INPUTS', message);
}

function invalidRuleOutput(ruleKey: string, message: string): WorkloadEstimationError {
  return new WorkloadEstimationError(
    'INVALID_RULE_OUTPUT',
    `Estimator "${ruleKey}" ${message}`,
  );
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isMissing(value: unknown): boolean {
  return value === undefined || value === null;
}

function resolveRuleInputs(
  rule: WorkloadEstimatorRule,
  rawInputs: WorkloadInputs,
): { values: WorkloadInputs; missingRequiredKeys: string[] } {
  if (!isPlainRecord(rawInputs)) {
    throw invalidInput('Workload inputs must be an object.');
  }

  const validation = validateWorkloadInputSet({
    values: rawInputs,
    requiredInputs: rule.requiredInputs,
    optionalInputs: rule.optionalInputs,
  });

  const unknownIssue = validation.issues.find(
    (candidate) => candidate.code === 'UNKNOWN_INPUT',
  );
  if (unknownIssue) {
    throw new WorkloadEstimationError(
      'UNKNOWN_INPUT',
      `Unknown workload input "${unknownIssue.inputKey}" for estimator "${rule.key}".`,
    );
  }

  const invalidIssue = validation.issues.find(
    (candidate) => candidate.code === 'INVALID_INPUT_VALUE',
  );
  if (invalidIssue) {
    throw invalidInput(invalidIssue.message);
  }

  return {
    values: validation.values,
    missingRequiredKeys: validation.missingInputKeys,
  };
}

function compareRuleVersions(a: WorkloadEstimatorRule, b: WorkloadEstimatorRule): number {
  if (a.version !== b.version) return b.version - a.version;
  if (a.key < b.key) return -1;
  if (a.key > b.key) return 1;
  return 0;
}

function selectApprovedRule(
  registry: WorkloadEstimatorRegistry,
  poiId: string,
): { rule: WorkloadEstimatorRule | null; hasRetiredRule: boolean } {
  const rulesForPoi = registry.list().filter((rule) => rule.poiId.trim() === poiId);
  const approved = rulesForPoi
    .filter((rule) => rule.status === 'approved')
    .sort(compareRuleVersions);

  return {
    rule: approved[0] ?? null,
    hasRetiredRule: rulesForPoi.some((rule) => rule.status === 'retired'),
  };
}

export function getWorkloadEstimatorInputSpecs(
  poiId: string,
  registry: WorkloadEstimatorRegistry = workloadEstimatorRegistry,
): {
  ruleKey: string;
  ruleVersion: number;
  requiredInputs: readonly WorkloadInputSpec[];
  optionalInputs: readonly WorkloadInputSpec[];
} | null {
  const normalizedPoiId = poiId.trim();
  if (!normalizedPoiId) return null;
  const { rule } = selectApprovedRule(registry, normalizedPoiId);
  if (!rule) return null;
  return {
    ruleKey: rule.key,
    ruleVersion: rule.version,
    requiredInputs: rule.requiredInputs,
    optionalInputs: rule.optionalInputs ?? [],
  };
}

function readRuleEvaluation(
  rule: WorkloadEstimatorRule,
  inputs: WorkloadInputs,
): {
  weeklyMinutes: number;
  confidence: WorkloadConfidence;
  explanation: string;
  inputsUsed: WorkloadInputs;
} {
  const evaluation = rule.evaluate(Object.freeze({ ...inputs }));

  if (!isPlainRecord(evaluation)) {
    throw invalidRuleOutput(rule.key, 'returned an invalid evaluation.');
  }

  if (
    typeof evaluation.weeklyMinutes !== 'number' ||
    !Number.isSafeInteger(evaluation.weeklyMinutes) ||
    evaluation.weeklyMinutes < 0 ||
    evaluation.weeklyMinutes > POSTGRES_INTEGER_MAX
  ) {
    throw invalidRuleOutput(
      rule.key,
      'weeklyMinutes must be a non-negative integer within PostgreSQL INTEGER range.',
    );
  }

  if (
    typeof evaluation.confidence !== 'string' ||
    !CONFIDENCE_VALUES.has(evaluation.confidence as WorkloadConfidence)
  ) {
    throw invalidRuleOutput(rule.key, 'confidence is invalid.');
  }

  if (typeof evaluation.explanation !== 'string' || evaluation.explanation.trim() === '') {
    throw invalidRuleOutput(rule.key, 'explanation must be non-empty text.');
  }

  if (!Array.isArray(evaluation.inputsUsed)) {
    throw invalidRuleOutput(rule.key, 'inputsUsed must be an array.');
  }

  const used: WorkloadInputs = {};
  const seen = new Set<string>();
  for (const rawKey of evaluation.inputsUsed) {
    if (typeof rawKey !== 'string' || rawKey.trim() === '') {
      throw invalidRuleOutput(rule.key, 'inputsUsed contains an invalid key.');
    }
    const key = rawKey.trim();
    if (seen.has(key)) {
      throw invalidRuleOutput(rule.key, `inputsUsed contains duplicate key "${key}".`);
    }
    if (!Object.prototype.hasOwnProperty.call(inputs, key)) {
      throw invalidRuleOutput(rule.key, `inputsUsed references missing input "${key}".`);
    }
    seen.add(key);
    used[key] = inputs[key];
  }

  return {
    weeklyMinutes: evaluation.weeklyMinutes,
    confidence: evaluation.confidence as WorkloadConfidence,
    explanation: evaluation.explanation.trim(),
    inputsUsed: used,
  };
}

function normalizeEstimatedAt(value: string | undefined): string {
  if (value === undefined) return new Date().toISOString();
  if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) {
    throw invalidInput('estimatedAt must be a valid timestamp.');
  }
  return value;
}

export function estimatePoiWorkload(params: {
  poiId: string;
  inputs?: WorkloadInputs;
  registry?: WorkloadEstimatorRegistry;
  estimatedAt?: string;
}): WorkloadEstimationResult {
  if (typeof params.poiId !== 'string' || params.poiId.trim() === '') {
    throw invalidInput('POI ID is required for workload estimation.');
  }

  const poiId = params.poiId.trim();
  const registry = params.registry ?? workloadEstimatorRegistry;
  const selection = selectApprovedRule(registry, poiId);

  if (!selection.rule) {
    return {
      state: 'user_estimate_required',
      poiId,
      reason: selection.hasRetiredRule ? 'ONLY_RETIRED_RULE' : 'NO_APPROVED_RULE',
      explanation: selection.hasRetiredRule
        ? 'No current approved estimation rule is available for this POI.'
        : 'No approved estimation rule exists for this POI.',
    };
  }

  const rule = selection.rule;
  const resolved = resolveRuleInputs(rule, params.inputs ?? {});

  if (resolved.missingRequiredKeys.length > 0) {
    return {
      state: 'needs_input',
      poiId,
      missingInputKeys: resolved.missingRequiredKeys,
      requiredInputs: rule.requiredInputs,
      ruleKey: rule.key,
      ruleVersion: rule.version,
      explanation: 'More information is required before this POI can be estimated.',
    };
  }

  const evaluation = readRuleEvaluation(rule, resolved.values);

  return {
    state: 'suggestion_available',
    poiId,
    weeklyMinutes: evaluation.weeklyMinutes,
    confidence: evaluation.confidence,
    explanation: evaluation.explanation,
    inputsUsed: evaluation.inputsUsed,
    source: {
      kind: 'approved_rule',
      key: rule.key,
      version: rule.version,
      approvalRef: rule.approvalRef,
      approvedAt: rule.approvedAt,
      rationale: rule.rationale,
      sourceRefs: [...rule.sourceRefs],
    },
    estimatedAt: normalizeEstimatedAt(params.estimatedAt),
  };
}

function validateUserDerivedNumber(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw invalidInput(`${field} must be a non-negative finite number.`);
  }
  return value;
}

export function calculateUserDerivedWeeklyMinutes(params: {
  sessionsPerWeek?: unknown;
  minutesPerSession?: unknown;
}): UserDerivedWeeklyMinutesResult {
  const missingInputs: Array<'sessionsPerWeek' | 'minutesPerSession'> = [];
  if (isMissing(params.sessionsPerWeek)) missingInputs.push('sessionsPerWeek');
  if (isMissing(params.minutesPerSession)) missingInputs.push('minutesPerSession');

  const sessionsPerWeek = isMissing(params.sessionsPerWeek)
    ? null
    : validateUserDerivedNumber(params.sessionsPerWeek, 'sessionsPerWeek');
  const minutesPerSession = isMissing(params.minutesPerSession)
    ? null
    : validateUserDerivedNumber(params.minutesPerSession, 'minutesPerSession');

  if (missingInputs.length > 0) {
    return {
      state: 'needs_input',
      missingInputs,
      explanation: 'Sessions per week and minutes per session are both required.',
    };
  }

  const weeklyMinutes = (sessionsPerWeek as number) * (minutesPerSession as number);
  if (
    !Number.isSafeInteger(weeklyMinutes) ||
    weeklyMinutes < 0 ||
    weeklyMinutes > POSTGRES_INTEGER_MAX
  ) {
    throw invalidInput(
      'The user-derived calculation must produce a non-negative whole number of weekly minutes within PostgreSQL INTEGER range.',
    );
  }

  return {
    state: 'suggestion_available',
    source: { kind: 'user_derived' },
    label: 'Derived from your answers',
    weeklyMinutes,
    confidence: 'user_reported',
    explanation: `${sessionsPerWeek} sessions/week × ${minutesPerSession} minutes/session = ${weeklyMinutes} weekly minutes.`,
    inputsUsed: {
      sessionsPerWeek: sessionsPerWeek as number,
      minutesPerSession: minutesPerSession as number,
    },
  };
}

export function normalizeDirectWeeklyHoursToMinutes(value: string): number | null {
  return normalizeSustainableHoursToMinutes(value);
}
