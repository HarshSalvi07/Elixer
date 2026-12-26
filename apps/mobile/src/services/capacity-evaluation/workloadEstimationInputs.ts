import type {
  WorkloadInputSpec,
  WorkloadInputValue,
} from './workloadEstimation.types';
import type {
  NonNullWorkloadInputValue,
  WorkloadInputSnapshot,
} from './workloadEstimationPersistence.types';

const CANONICAL_NON_NEGATIVE_DECIMAL = /^(0|[1-9]\d*)(\.\d+)?$/;
const MAX_CANONICAL_DECIMAL_LENGTH = 1000;

export type WorkloadInputIssueCode =
  | 'UNKNOWN_INPUT'
  | 'MISSING_REQUIRED_INPUT'
  | 'INVALID_INPUT_VALUE';

export type WorkloadInputIssue = {
  inputKey: string;
  code: WorkloadInputIssueCode;
  message: string;
};

export type WorkloadInputSetValidationResult = {
  ok: boolean;
  values: WorkloadInputSnapshot;
  missingInputKeys: string[];
  issues: WorkloadInputIssue[];
};

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isMissing(value: unknown): boolean {
  return value === undefined || value === null;
}

function issue(
  inputKey: string,
  code: WorkloadInputIssueCode,
  message: string,
): WorkloadInputIssue {
  return { inputKey, code, message };
}

export function validateWorkloadInputValue(
  spec: WorkloadInputSpec,
  value: WorkloadInputValue,
): { ok: true; value: NonNullWorkloadInputValue } | { ok: false; issue: WorkloadInputIssue } {
  switch (spec.kind) {
    case 'non_negative_integer': {
      if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
        return {
          ok: false,
          issue: issue(
            spec.key,
            'INVALID_INPUT_VALUE',
            `Workload input "${spec.key}" must be a non-negative whole number.`,
          ),
        };
      }
      if (spec.min !== undefined && value < spec.min) {
        return {
          ok: false,
          issue: issue(
            spec.key,
            'INVALID_INPUT_VALUE',
            `Workload input "${spec.key}" must be at least ${spec.min}.`,
          ),
        };
      }
      if (spec.max !== undefined && value > spec.max) {
        return {
          ok: false,
          issue: issue(
            spec.key,
            'INVALID_INPUT_VALUE',
            `Workload input "${spec.key}" must be at most ${spec.max}.`,
          ),
        };
      }
      return { ok: true, value };
    }
    case 'non_negative_decimal': {
      if (typeof value !== 'string' || !CANONICAL_NON_NEGATIVE_DECIMAL.test(value)) {
        return {
          ok: false,
          issue: issue(
            spec.key,
            'INVALID_INPUT_VALUE',
            `Workload input "${spec.key}" must be a canonical non-negative decimal string.`,
          ),
        };
      }
      if (value.length > MAX_CANONICAL_DECIMAL_LENGTH) {
        return {
          ok: false,
          issue: issue(
            spec.key,
            'INVALID_INPUT_VALUE',
            `Workload input "${spec.key}" must be at most ${MAX_CANONICAL_DECIMAL_LENGTH} characters.`,
          ),
        };
      }
      const numericValue = Number(value);
      if (!Number.isFinite(numericValue)) {
        return {
          ok: false,
          issue: issue(
            spec.key,
            'INVALID_INPUT_VALUE',
            `Workload input "${spec.key}" must be finite.`,
          ),
        };
      }
      if (spec.min !== undefined && numericValue < spec.min) {
        return {
          ok: false,
          issue: issue(
            spec.key,
            'INVALID_INPUT_VALUE',
            `Workload input "${spec.key}" must be at least ${spec.min}.`,
          ),
        };
      }
      if (spec.max !== undefined && numericValue > spec.max) {
        return {
          ok: false,
          issue: issue(
            spec.key,
            'INVALID_INPUT_VALUE',
            `Workload input "${spec.key}" must be at most ${spec.max}.`,
          ),
        };
      }
      return { ok: true, value };
    }
    case 'boolean': {
      if (typeof value !== 'boolean') {
        return {
          ok: false,
          issue: issue(
            spec.key,
            'INVALID_INPUT_VALUE',
            `Workload input "${spec.key}" must be true or false.`,
          ),
        };
      }
      return { ok: true, value };
    }
    case 'enum': {
      if (typeof value !== 'string' || !(spec.options ?? []).includes(value)) {
        return {
          ok: false,
          issue: issue(
            spec.key,
            'INVALID_INPUT_VALUE',
            `Workload input "${spec.key}" must be one of the declared options.`,
          ),
        };
      }
      return { ok: true, value };
    }
    default: {
      const unreachableKind: never = spec.kind;
      return {
        ok: false,
        issue: issue(
          spec.key,
          'INVALID_INPUT_VALUE',
          `Unsupported estimator input kind "${String(unreachableKind)}".`,
        ),
      };
    }
  }
}

export function validateWorkloadInputSet(params: {
  values: Readonly<Record<string, unknown>>;
  requiredInputs: readonly WorkloadInputSpec[];
  optionalInputs?: readonly WorkloadInputSpec[];
}): WorkloadInputSetValidationResult {
  if (!isPlainRecord(params.values)) {
    return {
      ok: false,
      values: {},
      missingInputKeys: [],
      issues: [
        issue('', 'INVALID_INPUT_VALUE', 'Workload inputs must be an object.'),
      ],
    };
  }

  const specs = [...params.requiredInputs, ...(params.optionalInputs ?? [])];
  const specsByKey = new Map<string, { spec: WorkloadInputSpec; required: boolean }>();

  for (const spec of params.requiredInputs) {
    specsByKey.set(spec.key.trim(), { spec, required: true });
  }
  for (const spec of params.optionalInputs ?? []) {
    specsByKey.set(spec.key.trim(), { spec, required: false });
  }

  const issues: WorkloadInputIssue[] = [];
  const values: WorkloadInputSnapshot = {};
  const missingInputKeys: string[] = [];

  for (const key of Object.keys(params.values)) {
    if (!specsByKey.has(key)) {
      issues.push(
        issue(key, 'UNKNOWN_INPUT', `Unknown workload input "${key}".`),
      );
    }
  }

  for (const spec of specs) {
    const key = spec.key.trim();
    const entry = specsByKey.get(key);
    if (!entry) continue;

    const hasValue = Object.prototype.hasOwnProperty.call(params.values, key);
    const rawValue = hasValue ? params.values[key] : undefined;

    if (isMissing(rawValue)) {
      if (entry.required) {
        missingInputKeys.push(key);
        issues.push(
          issue(
            key,
            'MISSING_REQUIRED_INPUT',
            `Workload input "${key}" is required.`,
          ),
        );
      }
      continue;
    }

    const result = validateWorkloadInputValue(spec, rawValue as WorkloadInputValue);
    if (result.ok) {
      values[key] = result.value;
    } else {
      issues.push(result.issue);
    }
  }

  return {
    ok: issues.length === 0,
    values,
    missingInputKeys,
    issues,
  };
}
