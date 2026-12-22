export const PHASE5_WELCOME_ROUTE = '/(onboarding)/welcome' as const;
export const PHASE5_DASHBOARD_ROUTE = '/(tabs)' as const;
export const PHASE5_CAPACITY_ASSESSMENT_ROUTE = '/(onboarding)/capacity-assessment' as const;
export const PHASE5_CAPACITY_EVALUATION_ROUTE = '/(onboarding)/capacity-evaluation' as const;

export type RemainingCapacityCategoryKey =
  | 'room_to_explore'
  | 'good_position_to_grow'
  | 'grow_thoughtfully'
  | 'protect_current_balance';

export type RemainingCapacityCategory = {
  key: RemainingCapacityCategoryKey;
  label: string;
  message: string;
};

export type RemainingCapacityPresentation =
  | {
      state: 'within';
      remainingMinutes: number;
      remainingText: string;
      percentage: number;
      percentageText: string;
      category: RemainingCapacityCategory;
    }
  | {
      state: 'over_capacity';
      overageMinutes: number;
      overageText: string;
      title: string;
      message: string;
    }
  | {
      state: 'no_sustainable_capacity';
      approvedPoiWorkloadMinutes: number;
      overageMinutes: number;
      overageText: string | null;
      warningText: string | null;
      title: string;
      message: string;
    };

export type Phase5WelcomeSummary = {
  weeklyAvailableMinutes: number;
  sustainableWeeklyMinutes: number;
  approvedPoiWorkloadMinutes: number;
  weeklyAvailableText: string;
  sustainableWeeklyText: string;
  approvedPoiWorkloadText: string;
  remaining: RemainingCapacityPresentation;
};

export type Phase5WelcomeBuildResult =
  | { ok: true; summary: Phase5WelcomeSummary }
  | { ok: false; error: string };

export type Phase5WelcomeInput = {
  calculatedAvailableMinutes: number;
  sustainableWeeklyMinutes: number;
  approvedPoiWorkloadMinutes: number;
};

const CATEGORIES: Record<RemainingCapacityCategoryKey, RemainingCapacityCategory> = {
  room_to_explore: {
    key: 'room_to_explore',
    label: 'Room to Explore',
    message:
      'You have considerable sustainable capacity remaining. You may consider adding new POIs or investing more time in your existing ones.',
  },
  good_position_to_grow: {
    key: 'good_position_to_grow',
    label: 'Good Position to Grow',
    message:
      'You have room to explore additional growth opportunities while maintaining your current commitments.',
  },
  grow_thoughtfully: {
    key: 'grow_thoughtfully',
    label: 'Grow Thoughtfully',
    message:
      'Your current commitments deserve priority. Small increases may be possible, but consider your capacity carefully before adding new POIs.',
  },
  protect_current_balance: {
    key: 'protect_current_balance',
    label: 'Protect Your Current Balance',
    message:
      "You're approaching your sustainable limit. Focus on your existing POIs rather than adding more commitments.",
  },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function isUniqueStringArray(value: unknown): value is string[] {
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) return false;
  return new Set(value).size === value.length;
}

function sameIdSet(left: string[], right: readonly string[]): boolean {
  if (!isUniqueStringArray(right) || left.length !== right.length) return false;
  const rightSet = new Set(right);
  return left.every((id) => rightSet.has(id));
}

export function formatPhase5Duration(minutes: number): string {
  const safe = Number.isFinite(minutes) ? Math.max(0, Math.round(minutes)) : 0;
  const hours = Math.floor(safe / 60);
  const remainingMinutes = safe % 60;

  if (hours === 0) return `${remainingMinutes} min`;
  if (remainingMinutes === 0) return `${hours} hr`;
  return `${hours} hr ${remainingMinutes} min`;
}

function categoryForRemaining(remainingMinutes: number, sustainableMinutes: number): RemainingCapacityCategory {
  if (remainingMinutes * 4 >= sustainableMinutes * 3) {
    return CATEGORIES.room_to_explore;
  }
  if (remainingMinutes * 2 >= sustainableMinutes) {
    return CATEGORIES.good_position_to_grow;
  }
  if (remainingMinutes * 4 >= sustainableMinutes) {
    return CATEGORIES.grow_thoughtfully;
  }
  return CATEGORIES.protect_current_balance;
}

export function buildPhase5WelcomeSummary(
  input: Phase5WelcomeInput | null | undefined,
): Phase5WelcomeBuildResult {
  if (
    !input ||
    !isNonNegativeInteger(input.calculatedAvailableMinutes) ||
    !isNonNegativeInteger(input.sustainableWeeklyMinutes) ||
    !isNonNegativeInteger(input.approvedPoiWorkloadMinutes)
  ) {
    return {
      ok: false,
      error: 'Saved capacity information is incomplete or invalid.',
    };
  }

  const sustainable = input.sustainableWeeklyMinutes;
  const approved = input.approvedPoiWorkloadMinutes;
  let remaining: RemainingCapacityPresentation;

  if (sustainable === 0) {
    const overage = approved;
    remaining = {
      state: 'no_sustainable_capacity',
      approvedPoiWorkloadMinutes: approved,
      overageMinutes: overage,
      overageText: overage > 0 ? formatPhase5Duration(overage) : null,
      warningText:
        overage > 0
          ? `Your approved workload is above that sustainable baseline by ${formatPhase5Duration(overage)}.`
          : null,
      title: 'No Additional Sustainable Capacity',
      message: 'No additional sustainable weekly capacity is currently available.',
    };
  } else if (approved > sustainable) {
    const overage = approved - sustainable;
    remaining = {
      state: 'over_capacity',
      overageMinutes: overage,
      overageText: formatPhase5Duration(overage),
      title: 'Above Sustainable Capacity',
      message:
        'Your approved workload is higher than your saved sustainable weekly capacity. Focus on your current commitments and review your capacity before adding more.',
    };
  } else {
    const remainingMinutes = sustainable - approved;
    const percentage = (remainingMinutes / sustainable) * 100;
    remaining = {
      state: 'within',
      remainingMinutes,
      remainingText: formatPhase5Duration(remainingMinutes),
      percentage,
      percentageText: `${Math.round(percentage)}%`,
      category: categoryForRemaining(remainingMinutes, sustainable),
    };
  }

  return {
    ok: true,
    summary: {
      weeklyAvailableMinutes: input.calculatedAvailableMinutes,
      sustainableWeeklyMinutes: sustainable,
      approvedPoiWorkloadMinutes: approved,
      weeklyAvailableText: formatPhase5Duration(input.calculatedAvailableMinutes),
      sustainableWeeklyText: formatPhase5Duration(sustainable),
      approvedPoiWorkloadText: formatPhase5Duration(approved),
      remaining,
    },
  };
}

export type AuthoritativeApprovedWorkload = {
  approvedWorkloadMinutes: number;
  timeAvailabilityMinutes: number;
  sustainableCommitmentCapMinutes: number;
};

export function parseAuthoritativeApprovedWorkload(
  decisionSnapshot: unknown,
  approvedPoiIds: readonly string[],
): AuthoritativeApprovedWorkload | null {
  if (!isRecord(decisionSnapshot)) return null;
  if (decisionSnapshot.kind !== 'phase4_capacity_evaluation_approval') return null;
  if (decisionSnapshot.version !== 1) return null;
  if (!isNonNegativeInteger(decisionSnapshot.approved_workload_minutes)) return null;

  const snapshotApprovedIds = decisionSnapshot.approved_poi_ids;
  if (!isUniqueStringArray(snapshotApprovedIds)) return null;
  if (!sameIdSet(snapshotApprovedIds, approvedPoiIds)) return null;

  const capacity = decisionSnapshot.capacity;
  if (!isRecord(capacity)) return null;
  if (!isNonNegativeInteger(capacity.time_availability_minutes)) return null;
  if (!isNonNegativeInteger(capacity.sustainable_commitment_cap_minutes)) return null;

  return {
    approvedWorkloadMinutes: decisionSnapshot.approved_workload_minutes,
    timeAvailabilityMinutes: capacity.time_availability_minutes,
    sustainableCommitmentCapMinutes: capacity.sustainable_commitment_cap_minutes,
  };
}

export type ApprovedUserRoute = typeof PHASE5_WELCOME_ROUTE | typeof PHASE5_DASHBOARD_ROUTE;
export type OnboardingRootRoute =
  | ApprovedUserRoute
  | typeof PHASE5_CAPACITY_ASSESSMENT_ROUTE
  | typeof PHASE5_CAPACITY_EVALUATION_ROUTE
  | '/(onboarding)/poi-selection'
  | '/(onboarding)/personal-foundation';

export type SavedOnboardingRouteState = {
  assessmentStatus: 'completed' | 'draft' | null;
  completedStage: number;
  hasCurrentApproval: boolean;
  hasPoiSelections: boolean;
};

export function resolveApprovedUserRoute(completedStage: number | null | undefined): ApprovedUserRoute {
  return (completedStage ?? 0) >= 4 ? PHASE5_DASHBOARD_ROUTE : PHASE5_WELCOME_ROUTE;
}

export function resolveOnboardingRootRoute(input: SavedOnboardingRouteState): OnboardingRootRoute {
  if (input.assessmentStatus === 'completed') {
    if (!input.hasCurrentApproval) return PHASE5_CAPACITY_EVALUATION_ROUTE;
    return resolveApprovedUserRoute(input.completedStage);
  }

  if (input.assessmentStatus === 'draft') {
    return PHASE5_CAPACITY_ASSESSMENT_ROUTE;
  }

  if (input.completedStage >= 2) {
    return PHASE5_CAPACITY_ASSESSMENT_ROUTE;
  }
  if (input.completedStage >= 1) {
    return input.hasPoiSelections
      ? PHASE5_CAPACITY_ASSESSMENT_ROUTE
      : '/(onboarding)/poi-selection';
  }
  return '/(onboarding)/personal-foundation';
}

export function resolvePhase4PostApprovalRoute(
  previewMode: boolean,
): typeof PHASE5_WELCOME_ROUTE | null {
  return previewMode ? null : PHASE5_WELCOME_ROUTE;
}

export async function runPhase4ApprovalTransition<T>(params: {
  previewMode: boolean;
  approval: () => Promise<T>;
  navigate: (href: typeof PHASE5_WELCOME_ROUTE) => void;
}): Promise<T> {
  const result = await params.approval();
  const route = resolvePhase4PostApprovalRoute(params.previewMode);
  if (route) {
    params.navigate(route);
  }
  return result;
}

export async function runPhase5CompletionTransition(params: {
  completion: () => Promise<void>;
  navigate: (href: typeof PHASE5_DASHBOARD_ROUTE) => void;
}): Promise<void> {
  await params.completion();
  params.navigate(PHASE5_DASHBOARD_ROUTE);
}
