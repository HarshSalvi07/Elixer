import type {
  CapacityEvaluationInput,
  CapacityEvaluationResult,
  CapacityEvaluationTrace,
  CapacityLimitingFactor,
  EvaluationCandidate,
  EvaluationPoiDecision,
  EvaluatedCombination,
} from '@/services/capacity-evaluation/capacityEvaluation.types';
import type { UserPoiPriority } from '@/services/poi/poi.types';
import { calculateProtectedReserveBudget } from '@/services/capacity/capacity.sustainability';
import { formatWeeklyHours } from '@/services/capacity-evaluation/workloadHours';

type NormalizedCandidate = EvaluationCandidate & {
  poi_id: string;
  name: string;
};

type CombinationScore = {
  totalAdjustedMinutes: number;
  highCount: number;
  mediumCount: number;
  lowCount: number;
  poiIds: string[];
};

function isFiniteNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function isValidPriority(value: unknown): value is UserPoiPriority {
  return value === 'low' || value === 'medium' || value === 'high';
}

function compareStringArrays(a: readonly string[], b: readonly string[]): number {
  const max = Math.max(a.length, b.length);
  for (let index = 0; index < max; index += 1) {
    const left = a[index];
    const right = b[index];
    if (left === undefined && right === undefined) return 0;
    if (left === undefined) return -1;
    if (right === undefined) return 1;
    if (left < right) return -1;
    if (left > right) return 1;
  }
  return 0;
}

function cloneCombination(combination: EvaluatedCombination): EvaluatedCombination {
  return {
    poiIds: [...combination.poiIds],
    totalAdjustedMinutes: combination.totalAdjustedMinutes,
    highCount: combination.highCount,
    mediumCount: combination.mediumCount,
    lowCount: combination.lowCount,
  };
}

function normalizeCandidate(candidate: EvaluationCandidate): NormalizedCandidate {
  return {
    ...candidate,
    poi_id: candidate.poi_id.trim(),
    name: candidate.name.trim(),
  };
}

function compareCandidatesDeterministically(
  a: NormalizedCandidate,
  b: NormalizedCandidate,
): number {
  if (a.poi_id < b.poi_id) return -1;
  if (a.poi_id > b.poi_id) return 1;
  return 0;
}

function buildTrace(input: {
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
  candidates: NormalizedCandidate[];
}): CapacityEvaluationTrace {
  const recommendedWorkloadMinutes = input.bestCombination?.totalAdjustedMinutes ?? 0;
  return {
    timeAvailabilityMinutes: input.timeAvailabilityMinutes,
    sustainableCommitmentCapMinutes: input.sustainableCommitmentCapMinutes,
    usableCapacityMinutes: input.usableCapacityMinutes,
    spareReserveMinutes: input.spareReserveMinutes,
    effectiveCapacityMinutes: input.effectiveCapacityMinutes,
    limitingFactor: input.limitingFactor,
    selectedPoiCount: input.selectedPoiCount,
    evaluatedCombinationCount: input.evaluatedCombinationCount,
    feasibleCombinationCount: input.feasibleCombinationCount,
    bestCombination: input.bestCombination ? cloneCombination(input.bestCombination) : null,
    recommendedWorkloadMinutes,
    remainingCapacityMinutes: input.effectiveCapacityMinutes - recommendedWorkloadMinutes,
    candidates: input.candidates.map((candidate) => ({
      poi_id: candidate.poi_id,
      name: candidate.name,
      priority: candidate.priority,
      original_weekly_minutes: candidate.original_weekly_minutes,
      adjusted_weekly_minutes: candidate.adjusted_weekly_minutes,
    })),
  };
}

function emptyBlockedResult(blockingErrors: string[]): CapacityEvaluationResult {
  return {
    status: 'blocked',
    recommendedPoiIds: [],
    deferredPoiIds: [],
    userSelectablePoiIds: [],
    decisions: [],
    trace: null,
    blockingErrors,
  };
}

function validateInput(input: CapacityEvaluationInput): {
  errors: string[];
  candidates: NormalizedCandidate[];
  limitingFactor: CapacityLimitingFactor | null;
  effectiveCapacityMinutes: number | null;
} {
  const errors: string[] = [];

  const minuteFields: Array<[string, unknown]> = [
    ['timeAvailabilityMinutes (T)', input.timeAvailabilityMinutes],
    ['sustainableCommitmentCapMinutes (U)', input.sustainableCommitmentCapMinutes],
    ['usableCapacityMinutes (C)', input.usableCapacityMinutes],
    ['spareReserveMinutes (R)', input.spareReserveMinutes],
  ];

  for (const [label, value] of minuteFields) {
    if (!isFiniteNonNegativeInteger(value)) {
      errors.push(`${label} must be a whole number of minutes that is zero or greater.`);
    }
  }

  if (!input.poiSelectionFingerprint.trim()) {
    errors.push('poiSelectionFingerprint is required.');
  }

  if (!input.capacityAssessmentUpdatedAt.trim()) {
    errors.push('capacityAssessmentUpdatedAt is required.');
  }

  if (!Array.isArray(input.candidates)) {
    errors.push('candidates must be an array.');
    return { errors, candidates: [], limitingFactor: null, effectiveCapacityMinutes: null };
  }

  const candidates = input.candidates.map(normalizeCandidate);
  const seen = new Set<string>();

  candidates.forEach((candidate, index) => {
    const label = `Candidate ${index + 1}`;

    if (!candidate.poi_id) {
      errors.push(`${label} is missing a POI id.`);
    } else if (seen.has(candidate.poi_id)) {
      errors.push(`Duplicate candidate POI id: ${candidate.poi_id}.`);
    } else {
      seen.add(candidate.poi_id);
    }

    if (!candidate.name) {
      errors.push(`${label} (${candidate.poi_id || 'unknown POI'}) is missing a name.`);
    }

    if (!isValidPriority(candidate.priority)) {
      errors.push(
        `${label} (${candidate.poi_id || 'unknown POI'}) has an invalid priority.`,
      );
    }

    if (!isFiniteNonNegativeInteger(candidate.original_weekly_minutes)) {
      errors.push(
        `${label} (${candidate.poi_id || 'unknown POI'}) has an invalid original weekly workload.`,
      );
    }

    if (!isFiniteNonNegativeInteger(candidate.adjusted_weekly_minutes)) {
      errors.push(
        `${label} (${candidate.poi_id || 'unknown POI'}) has an invalid adjusted weekly workload.`,
      );
    }

    if (candidate.commitment_confirmed !== true) {
      errors.push(
        `${label} (${candidate.poi_id || 'unknown POI'}) requires an explicitly confirmed workload commitment.`,
      );
    }
  });

  const hasMinuteShapeErrors = minuteFields.some(([, value]) => !isFiniteNonNegativeInteger(value));
  if (hasMinuteShapeErrors) {
    return { errors, candidates, limitingFactor: null, effectiveCapacityMinutes: null };
  }

  const {
    timeAvailabilityMinutes,
    sustainableCommitmentCapMinutes,
    usableCapacityMinutes,
    spareReserveMinutes,
  } = input;

  if (usableCapacityMinutes !== timeAvailabilityMinutes) {
    errors.push(
      `usableCapacityMinutes (C) must equal confirmed availability T (${timeAvailabilityMinutes}).`,
    );
  }

  if (spareReserveMinutes > usableCapacityMinutes) {
    errors.push('spareReserveMinutes (R) cannot exceed confirmed availability (T).');
  }

  const expectedReserveMinutes =
    calculateProtectedReserveBudget(timeAvailabilityMinutes).reserveMinutes;
  if (spareReserveMinutes !== expectedReserveMinutes) {
    errors.push(
      `spareReserveMinutes (R) must equal the automatic protected reserve min(T, protected reserve) (${expectedReserveMinutes} minutes).`,
    );
  }

  const limitingFactor: CapacityLimitingFactor = 'time';
  const effectiveCapacityMinutes = usableCapacityMinutes - spareReserveMinutes;

  if (effectiveCapacityMinutes < 0) {
    errors.push('effectiveCapacityMinutes (B = T - R) cannot be negative.');
  }

  return { errors, candidates, limitingFactor, effectiveCapacityMinutes };
}

export function isCombinationFeasible(
  totalAdjustedMinutes: number,
  effectiveCapacityMinutes: number,
): boolean {
  if (!isFiniteNonNegativeInteger(totalAdjustedMinutes)) return false;
  if (!isFiniteNonNegativeInteger(effectiveCapacityMinutes)) return false;
  return totalAdjustedMinutes <= effectiveCapacityMinutes;
}

export type SustainabilityStatus = 'within_estimate' | 'needs_validation' | 'infeasible';

export function evaluateSustainabilityStatus(
  workloadMinutes: number,
  sustainableReferenceMinutes: number,
  availableBudgetMinutes: number,
): SustainabilityStatus {
  if (workloadMinutes > availableBudgetMinutes) return 'infeasible';
  if (workloadMinutes > sustainableReferenceMinutes) return 'needs_validation';
  return 'within_estimate';
}

export function compareCombinations(
  a: EvaluatedCombination,
  b: EvaluatedCombination,
): number {
  if (a.highCount !== b.highCount) return a.highCount > b.highCount ? 1 : -1;
  if (a.mediumCount !== b.mediumCount) return a.mediumCount > b.mediumCount ? 1 : -1;
  if (a.lowCount !== b.lowCount) return a.lowCount > b.lowCount ? 1 : -1;
  if (a.totalAdjustedMinutes !== b.totalAdjustedMinutes) {
    return a.totalAdjustedMinutes < b.totalAdjustedMinutes ? 1 : -1;
  }

  // Deterministic tie-break: lexicographically smaller POI ID sequence wins.
  const idOrder = compareStringArrays(a.poiIds, b.poiIds);
  if (idOrder < 0) return 1;
  if (idOrder > 0) return -1;
  return 0;
}

function toEvaluatedCombination(score: CombinationScore): EvaluatedCombination {
  return {
    poiIds: [...score.poiIds],
    totalAdjustedMinutes: score.totalAdjustedMinutes,
    highCount: score.highCount,
    mediumCount: score.mediumCount,
    lowCount: score.lowCount,
  };
}

function evaluateAllSubsets(candidates: readonly NormalizedCandidate[]): {
  evaluatedCombinationCount: number;
  feasible: EvaluatedCombination[];
} {
  const feasible: EvaluatedCombination[] = [];
  let evaluatedCombinationCount = 0;

  // Exact enumeration of all subsets (including empty) via recursive DFS.
  // The empty subset is counted but excluded from recommendation candidates.
  const walk = (
    index: number,
    poiIds: string[],
    totalAdjustedMinutes: number,
    highCount: number,
    mediumCount: number,
    lowCount: number,
  ): void => {
    if (index === candidates.length) {
      evaluatedCombinationCount += 1;
      if (poiIds.length === 0) return;
      feasible.push({
        poiIds: [...poiIds],
        totalAdjustedMinutes,
        highCount,
        mediumCount,
        lowCount,
      });
      return;
    }

    // Exclude candidate
    walk(index + 1, poiIds, totalAdjustedMinutes, highCount, mediumCount, lowCount);

    // Include candidate
    const candidate = candidates[index];
    poiIds.push(candidate.poi_id);
    walk(
      index + 1,
      poiIds,
      totalAdjustedMinutes + candidate.adjusted_weekly_minutes,
      highCount + (candidate.priority === 'high' ? 1 : 0),
      mediumCount + (candidate.priority === 'medium' ? 1 : 0),
      lowCount + (candidate.priority === 'low' ? 1 : 0),
    );
    poiIds.pop();
  };

  walk(0, [], 0, 0, 0, 0);
  return { evaluatedCombinationCount, feasible };
}

function buildDeferredReason(input: {
  candidate: NormalizedCandidate;
  best: EvaluatedCombination | null;
  effectiveCapacityMinutes: number;
  usableCapacityMinutes: number;
  reserveMinutes: number;
}): Pick<EvaluationPoiDecision, 'reasonCode' | 'reasonMessage' | 'shortfallMinutes'> {
  const { candidate, best, effectiveCapacityMinutes, usableCapacityMinutes, reserveMinutes } = input;
  const adjusted = candidate.adjusted_weekly_minutes;

  if (adjusted > effectiveCapacityMinutes) {
    const exceedsCapacityEvenWithoutReserve = adjusted > usableCapacityMinutes;
    const reserveIsDecisive =
      !exceedsCapacityEvenWithoutReserve && reserveMinutes > 0 && adjusted <= usableCapacityMinutes;

    if (reserveIsDecisive) {
      return {
        reasonCode: 'DEFERRED_PROTECTED_BY_SPARE_RESERVE',
        reasonMessage:
          `Deferred because the selected reserve (${formatWeeklyHours(reserveMinutes)}) leaves ` +
          `${formatWeeklyHours(effectiveCapacityMinutes)} available; this POI needs ${formatWeeklyHours(adjusted)} ` +
          `and would fit within confirmed availability (${formatWeeklyHours(usableCapacityMinutes)}) without the reserve.`,
        shortfallMinutes: adjusted - effectiveCapacityMinutes,
      };
    }

    return {
      reasonCode: 'DEFERRED_EXCEEDS_EFFECTIVE_CAPACITY_ALONE',
      reasonMessage:
        `Deferred because this POI needs ${formatWeeklyHours(adjusted)} but only ` +
        `${formatWeeklyHours(effectiveCapacityMinutes)} is available after reserve.`,
      shortfallMinutes: adjusted - effectiveCapacityMinutes,
    };
  }

  // Candidate fits within B individually. If there is no feasible non-empty best,
  // keep a defensive fallback; in normal operation a solo-feasible candidate means
  // best is non-null.
  if (!best) {
    return {
      reasonCode: 'DEFERRED_NO_FEASIBLE_NONEMPTY_COMBINATION',
      reasonMessage:
        'Deferred because no non-empty POI combination fits the available POI workload budget.',
      shortfallMinutes: null,
    };
  }

  const combined = best.totalAdjustedMinutes + adjusted;
  return {
    reasonCode: 'DEFERRED_DOES_NOT_FIT_BEST_COMBINATION',
    reasonMessage:
      `Deferred because it fits alone (${formatWeeklyHours(adjusted)}) but not with the recommended ` +
      `combination (${formatWeeklyHours(best.totalAdjustedMinutes)} used, ${formatWeeklyHours(effectiveCapacityMinutes)} available).`,
    shortfallMinutes: combined > effectiveCapacityMinutes ? combined - effectiveCapacityMinutes : null,
  };
}

export function evaluateCapacityCombinations(
  input: CapacityEvaluationInput,
): CapacityEvaluationResult {
  const validation = validateInput(input);
  if (validation.errors.length > 0 || validation.limitingFactor === null || validation.effectiveCapacityMinutes === null) {
    return emptyBlockedResult(
      validation.errors.length > 0
        ? validation.errors
        : ['Capacity evaluation input is invalid.'],
    );
  }

  const candidates = [...validation.candidates].sort(compareCandidatesDeterministically);
  const {
    timeAvailabilityMinutes,
    sustainableCommitmentCapMinutes,
    usableCapacityMinutes,
    spareReserveMinutes,
  } = input;
  const effectiveCapacityMinutes = validation.effectiveCapacityMinutes;
  const limitingFactor = validation.limitingFactor;

  const subsetResult = evaluateAllSubsets(candidates);
  const feasibleCombinations = subsetResult.feasible.filter((combination) =>
    isCombinationFeasible(combination.totalAdjustedMinutes, effectiveCapacityMinutes),
  );

  let best: EvaluatedCombination | null = null;
  for (const combination of feasibleCombinations) {
    if (!best || compareCombinations(combination, best) > 0) {
      best = toEvaluatedCombination(combination);
    }
  }

  const recommendedPoiIdSet = new Set(best?.poiIds ?? []);
  const noFeasibleNonEmpty = best === null;

  const decisions: EvaluationPoiDecision[] = candidates.map((candidate) => {
    if (recommendedPoiIdSet.has(candidate.poi_id)) {
      return {
        poi_id: candidate.poi_id,
        name: candidate.name,
        priority: candidate.priority,
        original_weekly_minutes: candidate.original_weekly_minutes,
        adjusted_weekly_minutes: candidate.adjusted_weekly_minutes,
        decision: 'recommended',
        reasonCode: 'RECOMMENDED_BEST_COMBINATION',
        reasonMessage:
          `Recommended in the best feasible combination (${formatWeeklyHours(best?.totalAdjustedMinutes ?? 0)} of ` +
          `${formatWeeklyHours(effectiveCapacityMinutes)} available after reserve).`,
        shortfallMinutes: null,
      };
    }

    const reason = buildDeferredReason({
      candidate,
      best,
      effectiveCapacityMinutes,
      usableCapacityMinutes,
      reserveMinutes: spareReserveMinutes,
    });

    return {
      poi_id: candidate.poi_id,
      name: candidate.name,
      priority: candidate.priority,
      original_weekly_minutes: candidate.original_weekly_minutes,
      adjusted_weekly_minutes: candidate.adjusted_weekly_minutes,
      decision: 'deferred',
      reasonCode: reason.reasonCode,
      reasonMessage: reason.reasonMessage,
      shortfallMinutes: reason.shortfallMinutes,
    };
  });

  const recommendedPoiIds = best?.poiIds ?? [];
  const deferredPoiIds = candidates
    .map((candidate) => candidate.poi_id)
    .filter((poiId) => !recommendedPoiIdSet.has(poiId));

  const trace = buildTrace({
    timeAvailabilityMinutes,
    sustainableCommitmentCapMinutes,
    usableCapacityMinutes,
    spareReserveMinutes,
    effectiveCapacityMinutes,
    limitingFactor,
    selectedPoiCount: candidates.length,
    evaluatedCombinationCount: subsetResult.evaluatedCombinationCount,
    feasibleCombinationCount: feasibleCombinations.length,
    bestCombination: best,
    candidates,
  });

  if (noFeasibleNonEmpty) {
    const blockingErrors =
      candidates.length === 0
        ? ['No POIs were selected for evaluation.']
        : ['No non-empty POI combination fits within the available POI workload budget.'];

    // Ensure deferred reasons are present and no empty recommendation is marked ready.
    return {
      status: 'blocked',
      recommendedPoiIds: [],
      deferredPoiIds,
      userSelectablePoiIds: [],
      decisions,
      trace,
      blockingErrors,
    };
  }

  return {
    status: 'ready',
    recommendedPoiIds,
    deferredPoiIds,
    userSelectablePoiIds: [...recommendedPoiIds],
    decisions,
    trace,
    blockingErrors: [],
  };
}
