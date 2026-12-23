import { describe, expect, it } from "vitest";
import { validateWorkloadInputSet } from "@/services/capacity-evaluation/workloadEstimationInputs";
import { reconcileWorkloadEstimation } from "@/services/capacity-evaluation/workloadEstimationReconciliation";
import {
  mapLegacyUserPoiWorkloadEstimateRow,
  mapUserPoiWorkloadEstimateLiveWrite,
  mapUserPoiWorkloadEstimatePersistenceRowToDomain,
  mapUserPoiWorkloadEstimateToPersistenceRow,
  mapWorkloadInputEntryToPersistenceRow,
  mapWorkloadInputPersistenceRowToValue,
  mapWorkloadSuggestionToPersistenceColumns,
} from "@/services/capacity-evaluation/workloadEstimationPersistence";
import type {
  LegacyUserPoiWorkloadEstimateRow,
  UserPoiWorkloadEstimateInsertRow,
  UserPoiWorkloadEstimatePersistenceRow,
  UserPoiWorkloadInputInsertRow,
  UserPoiWorkloadInputPersistenceRow,
  WorkloadCommitment,
  WorkloadCommitmentWrite,
  WorkloadInputEntry,
  WorkloadSuggestion,
} from "@/services/capacity-evaluation/workloadEstimationPersistence.types";
import type {
  WorkloadInputs,
  WorkloadInputSpec,
} from "@/services/capacity-evaluation/workloadEstimation.types";
import { POSTGRES_INTEGER_MAX } from "@/services/capacity-evaluation/workloadEstimation.types";

const POI_ID = "22222222-2222-4222-8222-222222222222";
const USER_ID = "33333333-3333-4333-8333-333333333333";
const EVALUATED_AT = "2026-12-14T12:00:00.000Z";
const UPDATED_AT = "2026-12-14T13:00:00.000Z";

const sessionsSpec: WorkloadInputSpec = {
  key: "sessionsPerWeek",
  label: "Sessions per week",
  kind: "non_negative_integer",
  min: 0,
};

const notesSpec: WorkloadInputSpec = {
  key: "optionalContext",
  label: "Optional context",
  kind: "enum",
  options: ["beginner", "experienced"],
};

function makeSuggestion(weeklyMinutes: number): WorkloadSuggestion {
  return {
    state: "suggestion_available",
    poiId: POI_ID,
    weeklyMinutes,
    confidence: "medium",
    explanation: "Approved rule suggestion.",
    inputsUsed: { sessionsPerWeek: 3, minutesPerSession: 30 },
    source: {
      kind: "approved_rule",
      key: "test.sessions",
      version: 1,
      approvalRef: "approval-ref",
      approvedAt: "2026-01-01T00:00:00.000Z",
      rationale: "Approved for testing.",
      sourceRefs: ["source-ref"],
    },
    estimatedAt: EVALUATED_AT,
  };
}

function makeDirectCommitment(weeklyMinutes: number): WorkloadCommitment {
  return {
    poiId: POI_ID,
    state: "confirmed",
    source: "direct_user_entry",
    weeklyMinutes,
    isUserAdjusted: true,
    confirmedAt: UPDATED_AT,
    createdAt: UPDATED_AT,
    updatedAt: UPDATED_AT,
  };
}

function makeDirectCommitmentWrite(
  weeklyMinutes: number,
): WorkloadCommitmentWrite {
  return {
    poiId: POI_ID,
    source: "direct_user_entry",
    weeklyMinutes,
    isUserAdjusted: true,
    confirmedAt: UPDATED_AT,
  };
}

function makeUserDerivedCommitment(weeklyMinutes: number): WorkloadCommitment {
  return {
    poiId: POI_ID,
    state: "confirmed",
    source: "user_derived",
    weeklyMinutes,
    isUserAdjusted: true,
    confirmedAt: UPDATED_AT,
    createdAt: UPDATED_AT,
    updatedAt: UPDATED_AT,
  };
}

function makeLegacyAdjustedCommitment(
  weeklyMinutes: number,
): WorkloadCommitment {
  return {
    poiId: POI_ID,
    state: "confirmed",
    source: "legacy_user_adjusted",
    weeklyMinutes,
    isUserAdjusted: true,
    confirmedAt: null,
    createdAt: UPDATED_AT,
    updatedAt: UPDATED_AT,
  };
}

function makeLegacyUnadjustedCommitment(
  weeklyMinutes: number,
): WorkloadCommitment {
  return {
    poiId: POI_ID,
    state: "confirmation_required",
    source: "legacy_unadjusted",
    weeklyMinutes,
    isUserAdjusted: false,
    confirmedAt: null,
    createdAt: UPDATED_AT,
    updatedAt: UPDATED_AT,
  };
}

function makeInputEntry(
  value: WorkloadInputEntry["value"],
  spec: WorkloadInputSpec = sessionsSpec,
): WorkloadInputEntry & {
  ruleKey: string;
  ruleVersion: number;
} {
  return {
    poiId: POI_ID,
    inputKey: spec.key,
    inputKind: spec.kind,
    spec,
    value,
    ruleKey: "test.sessions",
    ruleVersion: 1,
    createdAt: UPDATED_AT,
    updatedAt: UPDATED_AT,
  };
}

// Simulate the database applying DEFAULT NOW() to omitted insert timestamps.
function persistedInputRow(
  row: UserPoiWorkloadInputInsertRow,
): UserPoiWorkloadInputPersistenceRow {
  return {
    ...row,
    created_at: row.created_at ?? UPDATED_AT,
    updated_at: row.updated_at ?? UPDATED_AT,
  };
}

function persistedEstimateRow(
  row: UserPoiWorkloadEstimateInsertRow,
): UserPoiWorkloadEstimatePersistenceRow {
  return {
    ...row,
    created_at: row.created_at ?? UPDATED_AT,
    updated_at: row.updated_at ?? UPDATED_AT,
  };
}

describe("workload input validation", () => {
  it("distinguishes missing input from explicit zero", () => {
    const missing = validateWorkloadInputSet({
      values: {},
      requiredInputs: [sessionsSpec],
    });
    expect(missing.ok).toBe(false);
    expect(missing.missingInputKeys).toEqual(["sessionsPerWeek"]);
    expect(missing.values).not.toHaveProperty("sessionsPerWeek");

    const zero = validateWorkloadInputSet({
      values: { sessionsPerWeek: 0 },
      requiredInputs: [sessionsSpec],
    });
    expect(zero.ok).toBe(true);
    expect(zero.values.sessionsPerWeek).toBe(0);
    expect(zero.missingInputKeys).toEqual([]);
  });

  it("accepts valid numeric values and rejects invalid ones", () => {
    const valid = validateWorkloadInputSet({
      values: { sessionsPerWeek: 3 },
      requiredInputs: [sessionsSpec],
    });
    expect(valid.ok).toBe(true);

    for (const invalidValue of [
      -1,
      1.5,
      "3",
      Number.NaN,
      Number.POSITIVE_INFINITY,
    ]) {
      const result = validateWorkloadInputSet({
        values: { sessionsPerWeek: invalidValue },
        requiredInputs: [sessionsSpec],
      });
      expect(result.ok).toBe(false);
      expect(result.issues[0]?.code).toBe("INVALID_INPUT_VALUE");
    }
  });

  it("keeps optional inputs optional while validating them when supplied", () => {
    const absent = validateWorkloadInputSet({
      values: { sessionsPerWeek: 3 },
      requiredInputs: [sessionsSpec],
      optionalInputs: [notesSpec],
    });
    expect(absent.ok).toBe(true);
    expect(absent.values).not.toHaveProperty("optionalContext");

    const suppliedZero = validateWorkloadInputSet({
      values: { sessionsPerWeek: 3, optionalContext: "beginner" },
      requiredInputs: [sessionsSpec],
      optionalInputs: [notesSpec],
    });
    expect(suppliedZero.ok).toBe(true);
    expect(suppliedZero.values.optionalContext).toBe("beginner");

    const invalid = validateWorkloadInputSet({
      values: { sessionsPerWeek: 3, optionalContext: "unknown" },
      requiredInputs: [sessionsSpec],
      optionalInputs: [notesSpec],
    });
    expect(invalid.ok).toBe(false);
    expect(invalid.issues[0]?.code).toBe("INVALID_INPUT_VALUE");
  });
});

describe("workload reconciliation", () => {
  it("replaces the suggestion when recalculation returns a valid new suggestion", () => {
    const result = reconcileWorkloadEstimation({
      currentSuggestion: makeSuggestion(60),
      existingCommitment: null,
      recalculation: { state: "completed", result: makeSuggestion(75) },
    });

    expect(result.suggestion?.weeklyMinutes).toBe(75);
    expect(result.commitment).toBeNull();
  });

  it("preserves a direct user commitment during suggestion recalculation", () => {
    const commitment = makeDirectCommitment(90);
    const result = reconcileWorkloadEstimation({
      currentSuggestion: makeSuggestion(60),
      existingCommitment: commitment,
      recalculation: { state: "completed", result: makeSuggestion(75) },
    });

    expect(result.suggestion?.weeklyMinutes).toBe(75);
    expect(result.commitment).toEqual(commitment);
  });

  it("keeps direct and user-derived commitments separate from suggestions", () => {
    const direct = reconcileWorkloadEstimation({
      currentSuggestion: makeSuggestion(60),
      existingCommitment: makeDirectCommitment(90),
    });
    expect(direct.suggestion?.weeklyMinutes).toBe(60);
    expect(direct.commitment?.weeklyMinutes).toBe(90);
    expect(direct.commitment?.source).toBe("direct_user_entry");

    const derived = reconcileWorkloadEstimation({
      currentSuggestion: makeSuggestion(60),
      existingCommitment: makeUserDerivedCommitment(45),
    });
    expect(derived.suggestion?.weeklyMinutes).toBe(60);
    expect(derived.commitment?.weeklyMinutes).toBe(45);
    expect(derived.commitment?.source).toBe("user_derived");
  });

  it("preserves explicit zero and never treats it as missing", () => {
    const zero = reconcileWorkloadEstimation({
      currentSuggestion: makeSuggestion(60),
      existingCommitment: makeDirectCommitment(0),
    });
    expect(zero.commitment?.weeklyMinutes).toBe(0);

    const missing = reconcileWorkloadEstimation({
      currentSuggestion: makeSuggestion(60),
      existingCommitment: null,
    });
    expect(missing.commitment).toBeNull();
  });

  it("preserves a legacy adjusted commitment", () => {
    const commitment = makeLegacyAdjustedCommitment(50);
    const result = reconcileWorkloadEstimation({
      currentSuggestion: null,
      existingCommitment: commitment,
      recalculation: { state: "completed", result: makeSuggestion(80) },
    });

    expect(result.commitment).toEqual(commitment);
  });

  it("keeps a legacy unadjusted value unconfirmed until explicit confirmation", () => {
    const commitment = makeLegacyUnadjustedCommitment(40);

    const before = reconcileWorkloadEstimation({
      currentSuggestion: null,
      existingCommitment: commitment,
      recalculation: { state: "completed", result: makeSuggestion(80) },
    });
    expect(before.commitment?.state).toBe("confirmation_required");
    expect(before.commitment?.source).toBe("legacy_unadjusted");

    const after = reconcileWorkloadEstimation({
      currentSuggestion: null,
      existingCommitment: commitment,
      recalculation: { state: "completed", result: makeSuggestion(80) },
      legacyConfirmation: { confirmed: true, confirmedAt: UPDATED_AT },
    });
    expect(after.commitment?.state).toBe("confirmed");
    expect(after.commitment?.source).toBe("legacy_unadjusted");
    expect(after.commitment?.weeklyMinutes).toBe(40);
    expect(after.commitment?.confirmedAt).toBe(UPDATED_AT);
  });

  it("clears the suggestion for definitive needs_input results", () => {
    const commitment = makeDirectCommitment(90);
    const result = reconcileWorkloadEstimation({
      currentSuggestion: makeSuggestion(60),
      existingCommitment: commitment,
      recalculation: {
        state: "completed",
        result: {
          state: "needs_input",
          poiId: POI_ID,
          missingInputKeys: ["sessionsPerWeek"],
          requiredInputs: [sessionsSpec],
          ruleKey: "test.sessions",
          ruleVersion: 1,
          explanation: "Missing session count.",
        },
      },
    });

    expect(result.suggestion).toBeNull();
    expect(result.commitment).toEqual(commitment);
  });

  it("clears the suggestion when recalculation has no defensible result", () => {
    const commitment = makeDirectCommitment(90);
    const result = reconcileWorkloadEstimation({
      currentSuggestion: makeSuggestion(60),
      existingCommitment: commitment,
      recalculation: {
        state: "completed",
        result: {
          state: "user_estimate_required",
          poiId: POI_ID,
          reason: "NO_APPROVED_RULE",
          explanation: "No approved rule.",
        },
      },
    });

    expect(result.suggestion).toBeNull();
    expect(result.commitment).toEqual(commitment);
  });

  it("preserves the previous suggestion on operational failure", () => {
    const suggestion = makeSuggestion(60);
    const commitment = makeDirectCommitment(90);
    const result = reconcileWorkloadEstimation({
      currentSuggestion: suggestion,
      existingCommitment: commitment,
      recalculation: {
        state: "operational_failure",
        failure: {
          code: "ESTIMATOR_UNAVAILABLE",
          message: "Temporary estimation service failure.",
        },
      },
    });

    expect(result.suggestion).toEqual(suggestion);
    expect(result.commitment).toEqual(commitment);
  });

  it("preserves the existing suggestion when no recalculation was requested", () => {
    const suggestion = makeSuggestion(60);
    const commitment = makeDirectCommitment(90);

    const omitted = reconcileWorkloadEstimation({
      currentSuggestion: suggestion,
      existingCommitment: commitment,
    });
    expect(omitted.suggestion).toEqual(suggestion);
    expect(omitted.commitment).toEqual(commitment);

    const explicit = reconcileWorkloadEstimation({
      currentSuggestion: suggestion,
      existingCommitment: commitment,
      recalculation: { state: "not_requested" },
    });
    expect(explicit.suggestion).toEqual(suggestion);
    expect(explicit.commitment).toEqual(commitment);
  });

  it("is deterministic and side-effect-free", () => {
    const commitment = makeLegacyUnadjustedCommitment(40);
    const params = {
      currentSuggestion: makeSuggestion(60),
      existingCommitment: commitment,
      recalculation: { state: "completed", result: makeSuggestion(70) },
      legacyConfirmation: { confirmed: true, confirmedAt: UPDATED_AT },
    } as const;

    const first = reconcileWorkloadEstimation(params);
    const second = reconcileWorkloadEstimation(params);

    expect(first).toEqual(second);
    expect(commitment.state).toBe("confirmation_required");
  });
});

describe("legacy estimate mapping", () => {
  function makeLegacyRow(
    isUserAdjusted: boolean,
  ): LegacyUserPoiWorkloadEstimateRow {
    return {
      user_id: USER_ID,
      poi_id: POI_ID,
      original_weekly_minutes: 60,
      adjusted_weekly_minutes: 45,
      is_user_adjusted: isUserAdjusted,
      created_at: UPDATED_AT,
      updated_at: UPDATED_AT,
    };
  }

  it("preserves a legacy adjusted value as a confirmed user commitment", () => {
    const mapped = mapLegacyUserPoiWorkloadEstimateRow(makeLegacyRow(true));

    expect(mapped.suggestion).toBeNull();
    expect(mapped.commitment).toMatchObject({
      state: "confirmed",
      source: "legacy_user_adjusted",
      weeklyMinutes: 45,
      isUserAdjusted: true,
    });
  });

  it("requires confirmation for a legacy unadjusted value instead of inferring it", () => {
    const mapped = mapLegacyUserPoiWorkloadEstimateRow(makeLegacyRow(false));

    expect(mapped.suggestion).toBeNull();
    expect(mapped.commitment).toMatchObject({
      state: "confirmation_required",
      source: "legacy_unadjusted",
      weeklyMinutes: 45,
      isUserAdjusted: false,
      confirmedAt: null,
    });
  });
});

describe("persistence mappings", () => {
  it("maps input rows with explicit null fields for missing values", () => {
    const row = mapWorkloadInputEntryToPersistenceRow({
      userId: USER_ID,
      entry: makeInputEntry(null),
    });

    expect(row).toMatchObject({
      user_id: USER_ID,
      poi_id: POI_ID,
      input_key: "sessionsPerWeek",
      input_kind: "non_negative_integer",
      value_text: null,
      value_number: null,
      value_boolean: null,
      rule_key: "test.sessions",
      rule_version: 1,
    });
    expect(
      mapWorkloadInputPersistenceRowToValue(persistedInputRow(row)).value,
    ).toBeNull();
  });

  it("preserves explicit zero and round-trips input values", () => {
    const row = mapWorkloadInputEntryToPersistenceRow({
      userId: USER_ID,
      entry: makeInputEntry(0),
    });

    expect(row.value_number).toBe(0);
    expect(row.value_text).toBeNull();
    expect(row.value_boolean).toBeNull();
    expect(
      mapWorkloadInputPersistenceRowToValue(persistedInputRow(row)).value,
    ).toBe(0);
  });

  it("maps an empty canonical estimate while preserving non-null legacy columns", () => {
    const row = mapUserPoiWorkloadEstimateToPersistenceRow({
      userId: USER_ID,
      poiId: POI_ID,
      legacy: {
        originalWeeklyMinutes: 30,
        adjustedWeeklyMinutes: 20,
        isUserAdjusted: true,
      },
      suggestion: null,
      commitment: null,
      createdAt: UPDATED_AT,
      updatedAt: UPDATED_AT,
    });

    expect(row).toMatchObject({
      user_id: USER_ID,
      poi_id: POI_ID,
      original_weekly_minutes: 30,
      adjusted_weekly_minutes: 20,
      is_user_adjusted: true,
      suggestion_weekly_minutes: null,
      suggestion_rule_key: null,
      suggestion_rule_version: null,
      suggestion_source: null,
      suggestion_confidence: null,
      suggestion_explanation: null,
      suggestion_inputs_snapshot: null,
      suggestion_evaluated_at: null,
      suggestion_approval_ref: null,
      suggestion_approved_at: null,
      suggestion_rationale: null,
      suggestion_source_refs: null,
      commitment_weekly_minutes: null,
      commitment_source: null,
      commitment_confirmed_at: null,
      legacy_confirmation_required: false,
    });
  });

  it("keeps legacy columns separate from canonical suggestion and commitment fields", () => {
    const suggestion = makeSuggestion(60);
    const commitment = makeDirectCommitment(90);
    const row = mapUserPoiWorkloadEstimateToPersistenceRow({
      userId: USER_ID,
      poiId: POI_ID,
      legacy: {
        originalWeeklyMinutes: 10,
        adjustedWeeklyMinutes: 20,
        isUserAdjusted: true,
      },
      suggestion,
      commitment,
      createdAt: UPDATED_AT,
      updatedAt: UPDATED_AT,
    });

    expect(row.original_weekly_minutes).toBe(10);
    expect(row.adjusted_weekly_minutes).toBe(20);
    expect(row.suggestion_weekly_minutes).toBe(60);
    expect(row.commitment_weekly_minutes).toBe(90);
    expect(row.suggestion_rule_key).toBe("test.sessions");
    expect(row.suggestion_inputs_snapshot).toEqual(suggestion.inputsUsed);
    expect(row.commitment_source).toBe("direct_user_entry");

    const mapped = mapUserPoiWorkloadEstimatePersistenceRowToDomain(
      persistedEstimateRow(row),
    );
    expect(mapped.suggestion).toEqual(suggestion);
    expect(mapped.commitment).toEqual(commitment);
  });

  it("never fabricates a suggestion from legacy original minutes", () => {
    const row = mapUserPoiWorkloadEstimateToPersistenceRow({
      userId: USER_ID,
      poiId: POI_ID,
      legacy: {
        originalWeeklyMinutes: 60,
        adjustedWeeklyMinutes: 45,
        isUserAdjusted: true,
      },
      suggestion: null,
      commitment: null,
      createdAt: UPDATED_AT,
      updatedAt: UPDATED_AT,
    });

    expect(row.original_weekly_minutes).toBe(60);
    expect(row.suggestion_weekly_minutes).toBeNull();

    const mapped = mapUserPoiWorkloadEstimatePersistenceRowToDomain(
      persistedEstimateRow(row),
    );
    expect(mapped.suggestion).toBeNull();
    expect(mapped.commitment).toMatchObject({
      state: "confirmed",
      source: "legacy_user_adjusted",
      weeklyMinutes: 45,
    });
  });

  it("maps a legacy unadjusted row to a confirmation-required commitment", () => {
    const row = mapUserPoiWorkloadEstimateToPersistenceRow({
      userId: USER_ID,
      poiId: POI_ID,
      legacy: {
        originalWeeklyMinutes: 60,
        adjustedWeeklyMinutes: 45,
        isUserAdjusted: false,
      },
      suggestion: null,
      commitment: null,
      createdAt: UPDATED_AT,
      updatedAt: UPDATED_AT,
    });

    const mapped = mapUserPoiWorkloadEstimatePersistenceRowToDomain(
      persistedEstimateRow(row),
    );
    expect(mapped.suggestion).toBeNull();
    expect(mapped.commitment).toMatchObject({
      state: "confirmation_required",
      source: "legacy_unadjusted",
      weeklyMinutes: 45,
      isUserAdjusted: false,
      confirmedAt: null,
    });
  });

  it("persists a canonical legacy-unadjusted commitment as explicitly unconfirmed", () => {
    const row = mapUserPoiWorkloadEstimateToPersistenceRow({
      userId: USER_ID,
      poiId: POI_ID,
      legacy: {
        originalWeeklyMinutes: 30,
        adjustedWeeklyMinutes: 20,
        isUserAdjusted: false,
      },
      suggestion: null,
      commitment: makeLegacyUnadjustedCommitment(0),
      createdAt: UPDATED_AT,
      updatedAt: UPDATED_AT,
    });

    expect(row.adjusted_weekly_minutes).toBe(20);
    expect(row.commitment_weekly_minutes).toBe(0);
    expect(row.legacy_confirmation_required).toBe(true);
    expect(row.commitment_confirmed_at).toBeNull();

    const mapped = mapUserPoiWorkloadEstimatePersistenceRowToDomain(
      persistedEstimateRow(row),
    );
    expect(mapped.commitment).toMatchObject({
      state: "confirmation_required",
      source: "legacy_unadjusted",
      weeklyMinutes: 0,
    });
  });

  it("rejects canonical minutes above the PostgreSQL INTEGER range", () => {
    expect(() =>
      mapUserPoiWorkloadEstimateToPersistenceRow({
        userId: USER_ID,
        poiId: POI_ID,
        legacy: {
          originalWeeklyMinutes: 30,
          adjustedWeeklyMinutes: 20,
          isUserAdjusted: true,
        },
        suggestion: makeSuggestion(2_147_483_648),
        commitment: null,
        createdAt: UPDATED_AT,
        updatedAt: UPDATED_AT,
      }),
    ).toThrow(/INTEGER range/);
  });

  it("omits server-generated timestamps instead of writing null", () => {
    const entry = { ...makeInputEntry(3), createdAt: null, updatedAt: null };
    const inputRow = mapWorkloadInputEntryToPersistenceRow({
      userId: USER_ID,
      entry,
    });
    expect(inputRow).not.toHaveProperty("created_at");
    expect(inputRow).not.toHaveProperty("updated_at");

    const estimateRow = mapUserPoiWorkloadEstimateToPersistenceRow({
      userId: USER_ID,
      poiId: POI_ID,
      legacy: {
        originalWeeklyMinutes: 30,
        adjustedWeeklyMinutes: 20,
        isUserAdjusted: false,
      },
      suggestion: null,
      commitment: null,
      createdAt: null,
      updatedAt: null,
    });
    expect(estimateRow).not.toHaveProperty("created_at");
    expect(estimateRow).not.toHaveProperty("updated_at");
  });

  it("rejects non-finite input snapshot values instead of serializing json null", () => {
    expect(() =>
      mapUserPoiWorkloadEstimateToPersistenceRow({
        userId: USER_ID,
        poiId: POI_ID,
        legacy: {
          originalWeeklyMinutes: 30,
          adjustedWeeklyMinutes: 20,
          isUserAdjusted: true,
        },
        suggestion: {
          ...makeSuggestion(60),
          inputsUsed: { sessionsPerWeek: Number.NaN },
        },
        commitment: null,
        createdAt: UPDATED_AT,
        updatedAt: UPDATED_AT,
      }),
    ).toThrow(/finite/);
  });

  it("rejects a partially paired rule reference", () => {
    const row = mapWorkloadInputEntryToPersistenceRow({
      userId: USER_ID,
      entry: makeInputEntry(3),
    });
    expect(() =>
      mapWorkloadInputPersistenceRowToValue(
        persistedInputRow({
          ...row,
          rule_version: null,
        }),
      ),
    ).toThrow(/both be set or both be null/);
  });

  it("bounds canonical decimal text length", () => {
    const decimalSpec: WorkloadInputSpec = {
      key: "hoursPerWeek",
      label: "Hours per week",
      kind: "non_negative_decimal",
    };
    const tooLong = `1${"0".repeat(1000)}`;
    const result = validateWorkloadInputSet({
      values: { hoursPerWeek: tooLong },
      requiredInputs: [decimalSpec],
    });
    expect(result.ok).toBe(false);
    expect(result.issues[0]?.message).toMatch(/at most 1000 characters/);
  });

  it("maps every valid commitment state to a SQL-valid row", () => {
    const confirmedLegacyUnadjusted: WorkloadCommitment = {
      poiId: POI_ID,
      state: "confirmed",
      source: "legacy_unadjusted",
      weeklyMinutes: 30,
      isUserAdjusted: false,
      confirmedAt: UPDATED_AT,
      createdAt: UPDATED_AT,
      updatedAt: UPDATED_AT,
    };
    const states: Array<{
      commitment: WorkloadCommitment;
      isUserAdjusted: boolean;
    }> = [
      { commitment: makeDirectCommitment(30), isUserAdjusted: false },
      { commitment: makeUserDerivedCommitment(30), isUserAdjusted: false },
      { commitment: makeLegacyAdjustedCommitment(30), isUserAdjusted: true },
      { commitment: confirmedLegacyUnadjusted, isUserAdjusted: false },
      { commitment: makeLegacyUnadjustedCommitment(30), isUserAdjusted: false },
    ];

    for (const { commitment, isUserAdjusted } of states) {
      const row = mapUserPoiWorkloadEstimateToPersistenceRow({
        userId: USER_ID,
        poiId: POI_ID,
        legacy: {
          originalWeeklyMinutes: 60,
          adjustedWeeklyMinutes: 45,
          isUserAdjusted,
        },
        suggestion: null,
        commitment,
        createdAt: UPDATED_AT,
        updatedAt: UPDATED_AT,
      });

      expect(row.commitment_weekly_minutes).toBe(30);
      expect(row.commitment_source).toBe(commitment.source);
      expect(row.legacy_confirmation_required).toBe(
        commitment.state === "confirmation_required",
      );
      expect(row.commitment_confirmed_at).toBe(commitment.confirmedAt);

      const mapped = mapUserPoiWorkloadEstimatePersistenceRowToDomain(
        persistedEstimateRow(row),
      );
      expect(mapped.commitment).toMatchObject({
        state: commitment.state,
        source: commitment.source,
        weeklyMinutes: 30,
        confirmedAt: commitment.confirmedAt,
      });
    }
  });

  it("rejects commitment states that SQL would refuse", () => {
    const base = {
      userId: USER_ID,
      poiId: POI_ID,
      suggestion: null,
      createdAt: UPDATED_AT,
      updatedAt: UPDATED_AT,
    };
    const legacy = {
      originalWeeklyMinutes: 60,
      adjustedWeeklyMinutes: 45,
      isUserAdjusted: false,
    };

    expect(() =>
      mapUserPoiWorkloadEstimateToPersistenceRow({
        ...base,
        legacy,
        commitment: {
          ...makeLegacyUnadjustedCommitment(30),
          state: "confirmed",
          confirmedAt: null,
        } as unknown as WorkloadCommitment,
      }),
    ).toThrow(/confirmedAt/);

    expect(() =>
      mapUserPoiWorkloadEstimateToPersistenceRow({
        ...base,
        legacy: { ...legacy, isUserAdjusted: true },
        commitment: {
          ...makeLegacyAdjustedCommitment(30),
          isUserAdjusted: false,
        } as unknown as WorkloadCommitment,
      }),
    ).toThrow(/isUserAdjusted/);

    expect(() =>
      mapUserPoiWorkloadEstimateToPersistenceRow({
        ...base,
        legacy: { ...legacy, isUserAdjusted: true },
        commitment: makeLegacyUnadjustedCommitment(30),
      }),
    ).toThrow(/is_user_adjusted/);
  });

  it("bounds input rule versions to the PostgreSQL INTEGER range", () => {
    for (const version of [1, POSTGRES_INTEGER_MAX]) {
      const row = mapWorkloadInputEntryToPersistenceRow({
        userId: USER_ID,
        entry: { ...makeInputEntry(3), ruleVersion: version },
      });
      expect(row.rule_version).toBe(version);
    }

    for (const version of [
      0,
      -1,
      1.5,
      POSTGRES_INTEGER_MAX + 1,
      Number.MAX_SAFE_INTEGER + 1,
      Number.NaN,
      Number.POSITIVE_INFINITY,
    ]) {
      expect(() =>
        mapWorkloadInputEntryToPersistenceRow({
          userId: USER_ID,
          entry: { ...makeInputEntry(3), ruleVersion: version },
        }),
      ).toThrow(/INTEGER range/);
    }
  });

  it("rejects non-primitive snapshot values", () => {
    const invalidValues: unknown[] = [
      null,
      undefined,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      [],
      {},
      () => undefined,
      Symbol("bad"),
      1n,
    ];

    for (const invalid of invalidValues) {
      expect(() =>
        mapUserPoiWorkloadEstimateToPersistenceRow({
          userId: USER_ID,
          poiId: POI_ID,
          legacy: {
            originalWeeklyMinutes: 30,
            adjustedWeeklyMinutes: 20,
            isUserAdjusted: true,
          },
          suggestion: {
            ...makeSuggestion(60),
            inputsUsed: {
              sessionsPerWeek: invalid,
            } as unknown as WorkloadInputs,
          },
          commitment: null,
          createdAt: UPDATED_AT,
          updatedAt: UPDATED_AT,
        }),
      ).toThrow(/inputsUsed value/);
    }
  });

  it("writes legacy-only live rows without canonical commitment columns", () => {
    const row = mapUserPoiWorkloadEstimateLiveWrite({
      userId: USER_ID,
      poiId: POI_ID,
      legacy: {
        originalWeeklyMinutes: 30,
        adjustedWeeklyMinutes: 30,
        isUserAdjusted: false,
      },
      commitment: null,
    });

    expect(row).toMatchObject({
      user_id: USER_ID,
      poi_id: POI_ID,
      original_weekly_minutes: 30,
      adjusted_weekly_minutes: 30,
      is_user_adjusted: false,
    });
    expect(row).not.toHaveProperty("commitment_weekly_minutes");
    expect(row).not.toHaveProperty("commitment_source");
    expect(row).not.toHaveProperty("commitment_confirmed_at");
    expect(row).not.toHaveProperty("legacy_confirmation_required");
  });

  it("writes a mirrored canonical commitment for an explicit live action", () => {
    const row = mapUserPoiWorkloadEstimateLiveWrite({
      userId: USER_ID,
      poiId: POI_ID,
      legacy: {
        originalWeeklyMinutes: 30,
        adjustedWeeklyMinutes: 45,
        isUserAdjusted: true,
      },
      commitment: makeDirectCommitmentWrite(45),
      updatedAt: UPDATED_AT,
    });

    expect(row).toMatchObject({
      commitment_weekly_minutes: 45,
      commitment_source: "direct_user_entry",
      legacy_confirmation_required: false,
      adjusted_weekly_minutes: 45,
      updated_at: UPDATED_AT,
    });
    expect(row.commitment_confirmed_at).toEqual(expect.any(String));
  });

  it("rejects a canonical commitment that does not mirror the adjusted value", () => {
    expect(() =>
      mapUserPoiWorkloadEstimateLiveWrite({
        userId: USER_ID,
        poiId: POI_ID,
        legacy: {
          originalWeeklyMinutes: 30,
          adjustedWeeklyMinutes: 40,
          isUserAdjusted: true,
        },
        commitment: makeDirectCommitmentWrite(45),
      }),
    ).toThrow(/mirror|adjusted/i);
  });

  it("writes suggestion columns without commitment columns", () => {
    const columns = mapWorkloadSuggestionToPersistenceColumns({
      userId: USER_ID,
      poiId: POI_ID,
      legacy: {
        originalWeeklyMinutes: 30,
        adjustedWeeklyMinutes: 20,
        isUserAdjusted: true,
      },
      suggestion: makeSuggestion(60),
    });

    expect(columns.suggestion_weekly_minutes).toBe(60);
    expect(columns).not.toHaveProperty("commitment_weekly_minutes");
    expect(columns).not.toHaveProperty("commitment_source");
    expect(columns).not.toHaveProperty("legacy_confirmation_required");
  });

  it("maps the migration 011 historical adjusted backfill as confirmed legacy_user_adjusted", () => {
    const base = mapUserPoiWorkloadEstimateToPersistenceRow({
      userId: USER_ID,
      poiId: POI_ID,
      legacy: {
        originalWeeklyMinutes: 30,
        adjustedWeeklyMinutes: 20,
        isUserAdjusted: true,
      },
      suggestion: null,
      commitment: null,
      createdAt: UPDATED_AT,
      updatedAt: UPDATED_AT,
    });
    const row: UserPoiWorkloadEstimatePersistenceRow = {
      ...persistedEstimateRow(base),
      commitment_weekly_minutes: base.adjusted_weekly_minutes,
      commitment_source: "legacy_user_adjusted",
      commitment_confirmed_at: null,
      legacy_confirmation_required: false,
    };

    const domain = mapUserPoiWorkloadEstimatePersistenceRowToDomain(row);

    expect(domain.commitment).toMatchObject({
      state: "confirmed",
      source: "legacy_user_adjusted",
      weeklyMinutes: 20,
      isUserAdjusted: true,
      confirmedAt: null,
    });
  });

  it("keeps the migration 011 historical unadjusted row unconfirmed", () => {
    const base = mapUserPoiWorkloadEstimateToPersistenceRow({
      userId: USER_ID,
      poiId: POI_ID,
      legacy: {
        originalWeeklyMinutes: 30,
        adjustedWeeklyMinutes: 30,
        isUserAdjusted: false,
      },
      suggestion: null,
      commitment: null,
      createdAt: UPDATED_AT,
      updatedAt: UPDATED_AT,
    });
    const row = persistedEstimateRow(base);

    expect(row.commitment_weekly_minutes).toBeNull();
    expect(row.commitment_source).toBeNull();
    expect(row.legacy_confirmation_required).toBe(true);

    expect(
      mapUserPoiWorkloadEstimatePersistenceRowToDomain(row).commitment,
    ).toMatchObject({
      state: "confirmation_required",
      source: "legacy_unadjusted",
      weeklyMinutes: 30,
      isUserAdjusted: false,
      confirmedAt: null,
    });
  });
});
