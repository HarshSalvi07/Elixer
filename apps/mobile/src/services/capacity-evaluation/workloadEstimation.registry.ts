import {
  POSTGRES_INTEGER_MAX,
  WorkloadEstimationError,
  type WorkloadEstimatorRule,
  type WorkloadInputKind,
  type WorkloadInputSpec,
} from './workloadEstimation.types';

const INPUT_KINDS = new Set<WorkloadInputKind>([
  'non_negative_integer',
  'non_negative_decimal',
  'boolean',
  'enum',
]);

function requireText(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new WorkloadEstimationError('INVALID_RULE', `Estimator ${field} must be non-empty text.`);
  }
  return value.trim();
}

function validateRange(spec: WorkloadInputSpec): void {
  for (const field of ['min', 'max'] as const) {
    const value = spec[field];
    if (value === undefined) continue;
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
      throw new WorkloadEstimationError(
        'INVALID_RULE',
        `Estimator input "${spec.key}" ${field} must be a non-negative finite number.`,
      );
    }
  }

  if (spec.min !== undefined && spec.max !== undefined && spec.min > spec.max) {
    throw new WorkloadEstimationError(
      'INVALID_RULE',
      `Estimator input "${spec.key}" min cannot exceed max.`,
    );
  }
}

function validateInputSpec(spec: WorkloadInputSpec): void {
  if (!spec || typeof spec !== 'object') {
    throw new WorkloadEstimationError('INVALID_RULE', 'Estimator input specification is invalid.');
  }

  requireText(spec.key, 'input key');
  requireText(spec.label, `input "${spec.key}" label`);

  if (!INPUT_KINDS.has(spec.kind)) {
    throw new WorkloadEstimationError(
      'INVALID_RULE',
      `Estimator input "${spec.key}" kind is invalid.`,
    );
  }

  validateRange(spec);

  if (spec.kind === 'enum') {
    if (!Array.isArray(spec.options) || spec.options.length === 0) {
      throw new WorkloadEstimationError(
        'INVALID_RULE',
        `Estimator input "${spec.key}" requires enum options.`,
      );
    }
    const seen = new Set<string>();
    for (const option of spec.options) {
      const text = requireText(option, `input "${spec.key}" option`);
      if (seen.has(text)) {
        throw new WorkloadEstimationError(
          'INVALID_RULE',
          `Estimator input "${spec.key}" has duplicate enum options.`,
        );
      }
      seen.add(text);
    }
  }
}

function validateRule(rule: WorkloadEstimatorRule): void {
  if (!rule || typeof rule !== 'object') {
    throw new WorkloadEstimationError('INVALID_RULE', 'Estimator rule is invalid.');
  }

  requireText(rule.key, 'key');
  requireText(rule.poiId, 'POI ID');
  requireText(rule.approvalRef, 'approval reference');
  requireText(rule.rationale, 'rationale');

  if (
    !Number.isSafeInteger(rule.version) ||
    rule.version < 1 ||
    rule.version > POSTGRES_INTEGER_MAX
  ) {
    throw new WorkloadEstimationError(
      'INVALID_RULE',
      `Estimator "${rule.key}" version must be a positive integer within PostgreSQL INTEGER range.`,
    );
  }

  if (rule.status !== 'approved' && rule.status !== 'retired') {
    throw new WorkloadEstimationError(
      'INVALID_RULE',
      `Estimator "${rule.key}" status is invalid.`,
    );
  }

  if (typeof rule.approvedAt !== 'string' || Number.isNaN(Date.parse(rule.approvedAt))) {
    throw new WorkloadEstimationError(
      'INVALID_RULE',
      `Estimator "${rule.key}" approval date must be a valid timestamp.`,
    );
  }

  if (!Array.isArray(rule.sourceRefs) || rule.sourceRefs.length === 0) {
    throw new WorkloadEstimationError(
      'INVALID_RULE',
      `Estimator "${rule.key}" requires at least one source reference.`,
    );
  }
  for (const sourceRef of rule.sourceRefs) {
    requireText(sourceRef, `estimator "${rule.key}" source reference`);
  }

  if (!Array.isArray(rule.requiredInputs)) {
    throw new WorkloadEstimationError(
      'INVALID_RULE',
      `Estimator "${rule.key}" required inputs must be an array.`,
    );
  }
  if (rule.optionalInputs !== undefined && !Array.isArray(rule.optionalInputs)) {
    throw new WorkloadEstimationError(
      'INVALID_RULE',
      `Estimator "${rule.key}" optional inputs must be an array.`,
    );
  }

  const seenInputKeys = new Set<string>();
  for (const spec of [...rule.requiredInputs, ...(rule.optionalInputs ?? [])]) {
    validateInputSpec(spec);
    const key = spec.key.trim();
    if (seenInputKeys.has(key)) {
      throw new WorkloadEstimationError(
        'INVALID_RULE',
        `Estimator "${rule.key}" declares input "${key}" more than once.`,
      );
    }
    seenInputKeys.add(key);
  }

  if (typeof rule.evaluate !== 'function') {
    throw new WorkloadEstimationError(
      'INVALID_RULE',
      `Estimator "${rule.key}" must provide an evaluation function.`,
    );
  }
}

export class WorkloadEstimatorRegistry {
  private rules: WorkloadEstimatorRule[] = [];

  constructor(initialRules: readonly WorkloadEstimatorRule[] = []) {
    for (const rule of initialRules) this.register(rule);
  }

  register(rule: WorkloadEstimatorRule): this {
    validateRule(rule);
    const key = rule.key.trim();

    if (
      this.rules.some(
        (existing) => existing.key.trim() === key && existing.version === rule.version,
      )
    ) {
      throw new WorkloadEstimationError(
        'DUPLICATE_RULE',
        `Estimator rule "${key}" version ${rule.version} is already registered.`,
      );
    }

    this.rules = [...this.rules, rule];
    return this;
  }

  list(): readonly WorkloadEstimatorRule[] {
    return [...this.rules];
  }
}

export const workloadEstimatorRegistry = new WorkloadEstimatorRegistry();
