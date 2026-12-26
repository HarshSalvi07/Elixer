import { describe, expect, it } from 'vitest';
import {
  calculateUserDerivedWeeklyMinutes,
  estimatePoiWorkload,
  normalizeDirectWeeklyHoursToMinutes,
} from '@/services/capacity-evaluation/workloadEstimation.service';
import { WorkloadEstimatorRegistry } from '@/services/capacity-evaluation/workloadEstimation.registry';
import {
  WorkloadEstimationError,
  type WorkloadEstimatorRule,
} from '@/services/capacity-evaluation/workloadEstimation.types';

const POI_ID = '11111111-1111-4111-8111-111111111111';
const ESTIMATED_AT = '2026-12-14T12:00:00.000Z';

function createRule(overrides: Partial<WorkloadEstimatorRule> = {}): WorkloadEstimatorRule {
  return {
    key: 'test.sessions-per-week',
    version: 1,
    poiId: POI_ID,
    status: 'approved',
    approvalRef: 'test-only',
    approvedAt: '2026-01-01T00:00:00.000Z',
    rationale: 'Test-only rule used to verify the estimator contract.',
    sourceRefs: ['test-only'],
    requiredInputs: [
      {
        key: 'sessionsPerWeek',
        label: 'Sessions per week',
        kind: 'non_negative_integer',
      },
      {
        key: 'minutesPerSession',
        label: 'Minutes per session',
        kind: 'non_negative_integer',
      },
    ],
    evaluate: (inputs) => ({
      weeklyMinutes:
        (inputs.sessionsPerWeek as number) * (inputs.minutesPerSession as number),
      confidence: 'medium',
      explanation: 'Test-only deterministic calculation.',
      inputsUsed: ['sessionsPerWeek', 'minutesPerSession'],
    }),
    ...overrides,
  };
}

function estimateWithRule(
  rule: WorkloadEstimatorRule,
  inputs: Record<string, string | number | boolean | null>,
) {
  return estimatePoiWorkload({
    poiId: POI_ID,
    inputs,
    registry: new WorkloadEstimatorRegistry([rule]),
    estimatedAt: ESTIMATED_AT,
  });
}

function getError(fn: () => unknown): WorkloadEstimationError {
  try {
    fn();
  } catch (error) {
    if (error instanceof WorkloadEstimationError) return error;
    throw error;
  }
  throw new Error('Expected a WorkloadEstimationError.');
}

describe('workload estimator registry', () => {
  it('returns user_estimate_required when the registry is empty', () => {
    const result = estimatePoiWorkload({
      poiId: POI_ID,
      inputs: {},
      registry: new WorkloadEstimatorRegistry(),
    });

    expect(result.state).toBe('user_estimate_required');
    expect('weeklyMinutes' in result).toBe(false);
  });

  it('does not produce a suggestion from a retired rule', () => {
    const result = estimateWithRule(createRule({ status: 'retired' }), {
      sessionsPerWeek: 3,
      minutesPerSession: 30,
    });

    expect(result.state).toBe('user_estimate_required');
    if (result.state !== 'user_estimate_required') return;
    expect(result.reason).toBe('ONLY_RETIRED_RULE');
    expect('weeklyMinutes' in result).toBe(false);
  });

  it('does not infer a result from profile or priority inputs without an approved rule', () => {
    const result = estimatePoiWorkload({
      poiId: POI_ID,
      inputs: {
        age: 30,
        gender: 'prefer not to say',
        priority: 'high',
        energy: 'high',
      },
      registry: new WorkloadEstimatorRegistry(),
    });

    expect(result.state).toBe('user_estimate_required');
    expect('weeklyMinutes' in result).toBe(false);
  });
});

describe('approved rule evaluation', () => {
  it('returns needs_input when a required input is missing', () => {
    const result = estimateWithRule(createRule(), { sessionsPerWeek: 2 });

    expect(result.state).toBe('needs_input');
    if (result.state !== 'needs_input') return;
    expect(result.missingInputKeys).toEqual(['minutesPerSession']);
  });

  it('treats null as missing rather than zero', () => {
    const result = estimateWithRule(createRule(), {
      sessionsPerWeek: null,
      minutesPerSession: 30,
    });

    expect(result.state).toBe('needs_input');
    if (result.state !== 'needs_input') return;
    expect(result.missingInputKeys).toEqual(['sessionsPerWeek']);
  });

  it('keeps explicit zero distinct from missing information', () => {
    const result = estimateWithRule(createRule(), {
      sessionsPerWeek: 0,
      minutesPerSession: 30,
    });

    expect(result.state).toBe('suggestion_available');
    if (result.state !== 'suggestion_available') return;
    expect(result.weeklyMinutes).toBe(0);
    expect(result.inputsUsed).toEqual({ sessionsPerWeek: 0, minutesPerSession: 30 });
  });

  it('returns a deterministic suggestion with exact source and input provenance', () => {
    const rule = createRule();
    const first = estimateWithRule(rule, { sessionsPerWeek: 3, minutesPerSession: 30 });
    const second = estimateWithRule(rule, { sessionsPerWeek: 3, minutesPerSession: 30 });

    expect(first).toEqual(second);
    expect(first.state).toBe('suggestion_available');
    if (first.state !== 'suggestion_available') return;
    expect(first.weeklyMinutes).toBe(90);
    expect(first.confidence).toBe('medium');
    expect(first.inputsUsed).toEqual({ sessionsPerWeek: 3, minutesPerSession: 30 });
    expect(first.source).toMatchObject({
      kind: 'approved_rule',
      key: rule.key,
      version: rule.version,
      approvalRef: rule.approvalRef,
      approvedAt: rule.approvedAt,
    });
    expect(first.estimatedAt).toBe(ESTIMATED_AT);
  });

  it('rejects unknown input keys', () => {
    const error = getError(() =>
      estimateWithRule(createRule(), {
        sessionsPerWeek: 2,
        minutesPerSession: 30,
        priority: 'high',
      }),
    );

    expect(error.code).toBe('UNKNOWN_INPUT');
  });

  it('rejects invalid, negative, NaN, Infinity, and out-of-range inputs', () => {
    const rule = createRule({
      requiredInputs: [
        {
          key: 'sessionsPerWeek',
          label: 'Sessions per week',
          kind: 'non_negative_integer',
          min: 0,
          max: 14,
        },
      ],
      evaluate: (inputs) => ({
        weeklyMinutes: inputs.sessionsPerWeek as number,
        confidence: 'low',
        explanation: 'Test-only identity rule.',
        inputsUsed: ['sessionsPerWeek'],
      }),
    });

    for (const value of ['3', -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 15]) {
      const error = getError(() => estimateWithRule(rule, { sessionsPerWeek: value }));
      expect(error.code).toBe('INVALID_INPUTS');
    }
  });

  it('rejects unsafe or invalid evaluator output', () => {
    const unsafeRule = createRule({
      evaluate: () => ({
        weeklyMinutes: Number.MAX_SAFE_INTEGER + 1,
        confidence: 'low',
        explanation: 'Test-only unsafe output.',
        inputsUsed: [],
      }),
    });
    const fractionalRule = createRule({
      evaluate: () => ({
        weeklyMinutes: 10.5,
        confidence: 'low',
        explanation: 'Test-only fractional output.',
        inputsUsed: [],
      }),
    });

    expect(
      getError(() =>
        estimateWithRule(unsafeRule, { sessionsPerWeek: 1, minutesPerSession: 1 }),
      ).code,
    ).toBe('INVALID_RULE_OUTPUT');
    expect(
      getError(() =>
        estimateWithRule(fractionalRule, { sessionsPerWeek: 1, minutesPerSession: 1 }),
      ).code,
    ).toBe('INVALID_RULE_OUTPUT');
  });
});

describe('user-derived calculation', () => {
  it('uses exactly the supplied sessions and minutes', () => {
    const result = calculateUserDerivedWeeklyMinutes({
      sessionsPerWeek: 3,
      minutesPerSession: 45,
    });

    expect(result.state).toBe('suggestion_available');
    if (result.state !== 'suggestion_available') return;
    expect(result.weeklyMinutes).toBe(135);
    expect(result.label).toBe('Derived from your answers');
    expect(result.source).toEqual({ kind: 'user_derived' });
    expect(result.confidence).toBe('user_reported');
    expect(result.inputsUsed).toEqual({ sessionsPerWeek: 3, minutesPerSession: 45 });
  });

  it('requires both values and preserves explicit zero', () => {
    const missing = calculateUserDerivedWeeklyMinutes({ sessionsPerWeek: 2 });
    expect(missing.state).toBe('needs_input');
    if (missing.state !== 'needs_input') return;
    expect(missing.missingInputs).toEqual(['minutesPerSession']);

    const zero = calculateUserDerivedWeeklyMinutes({
      sessionsPerWeek: 0,
      minutesPerSession: 45,
    });
    expect(zero.state).toBe('suggestion_available');
    if (zero.state !== 'suggestion_available') return;
    expect(zero.weeklyMinutes).toBe(0);
  });

  it('rejects invalid, negative, non-finite, fractional, and unsafe results', () => {
    const invalidCases = [
      () => calculateUserDerivedWeeklyMinutes({ sessionsPerWeek: -1, minutesPerSession: 30 }),
      () => calculateUserDerivedWeeklyMinutes({ sessionsPerWeek: 2, minutesPerSession: Number.NaN }),
      () =>
        calculateUserDerivedWeeklyMinutes({
          sessionsPerWeek: 2,
          minutesPerSession: Number.POSITIVE_INFINITY,
        }),
      () => calculateUserDerivedWeeklyMinutes({ sessionsPerWeek: 1.5, minutesPerSession: 1 }),
      () =>
        calculateUserDerivedWeeklyMinutes({
          sessionsPerWeek: Number.MAX_SAFE_INTEGER,
          minutesPerSession: 2,
        }),
    ];

    for (const invalidCase of invalidCases) {
      expect(getError(invalidCase).code).toBe('INVALID_INPUTS');
    }
  });
});

describe('direct weekly-hours conversion', () => {
  it('matches the existing parse and Math.round(hours * 60) convention', () => {
    const cases = ['0', '0.5', '1.5', '.5', '+2', '1e1', '168'];
    for (const hours of cases) {
      expect(normalizeDirectWeeklyHoursToMinutes(hours)).toBe(
        Math.round(Number(hours) * 60),
      );
    }
  });

  it('rejects empty, negative, non-finite, and unsafe values', () => {
    for (const hours of ['', '  ', '-1', 'not-a-number', 'Infinity', '1e309']) {
      expect(normalizeDirectWeeklyHoursToMinutes(hours)).toBeNull();
    }
  });
});
