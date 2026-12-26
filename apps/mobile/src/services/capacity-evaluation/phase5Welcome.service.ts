import { getCapacityAssessment } from '@/services/capacity/capacity.service';
import { normalizeSustainableHoursToMinutes } from '@/services/capacity-evaluation/capacityNormalization';
import { getActiveCapacityEvaluationApproval } from '@/services/capacity-evaluation/capacityEvaluationApproval.service';
import { buildPoiSelectionFingerprint } from '@/services/capacity-evaluation/poiSelectionFingerprint';
import { getUserPOISelections } from '@/services/poi/poi.service';
import { getUserProfile, updateOnboardingStage } from '@/services/profile/profile.service';
import {
  PHASE5_CAPACITY_ASSESSMENT_ROUTE,
  PHASE5_CAPACITY_EVALUATION_ROUTE,
  PHASE5_DASHBOARD_ROUTE,
  buildPhase5WelcomeSummary,
  parseAuthoritativeApprovedWorkload,
  type Phase5WelcomeSummary,
} from '@/services/capacity-evaluation/phase5Welcome';

export type Phase5WelcomeRedirectHref =
  | typeof PHASE5_CAPACITY_ASSESSMENT_ROUTE
  | typeof PHASE5_CAPACITY_EVALUATION_ROUTE
  | typeof PHASE5_DASHBOARD_ROUTE;

export type Phase5WelcomeLoadResult =
  | { kind: 'ready'; summary: Phase5WelcomeSummary }
  | { kind: 'redirect'; href: Phase5WelcomeRedirectHref }
  | { kind: 'error'; message: string };

const VERIFY_ERROR_MESSAGE =
  'We could not verify your saved starting position. Please check your connection and try again.';

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

export async function loadPhase5Welcome(userId: string): Promise<Phase5WelcomeLoadResult> {
  const normalizedUserId = userId.trim();
  if (!normalizedUserId) {
    return { kind: 'error', message: VERIFY_ERROR_MESSAGE };
  }

  try {
    const [profile, assessment, poiSelections, approval] = await Promise.all([
      getUserProfile(normalizedUserId),
      getCapacityAssessment(normalizedUserId),
      getUserPOISelections(normalizedUserId),
      getActiveCapacityEvaluationApproval(normalizedUserId),
    ]);

    if (!assessment || assessment.status !== 'completed') {
      return { kind: 'redirect', href: PHASE5_CAPACITY_ASSESSMENT_ROUTE };
    }

    if (!approval || !approval.is_active) {
      return { kind: 'redirect', href: PHASE5_CAPACITY_EVALUATION_ROUTE };
    }

    const currentFingerprint = buildPoiSelectionFingerprint(poiSelections).fingerprint;
    if (
      approval.capacity_assessment_updated_at !== assessment.updated_at ||
      approval.poi_selection_fingerprint !== currentFingerprint
    ) {
      return { kind: 'redirect', href: PHASE5_CAPACITY_EVALUATION_ROUTE };
    }

    const calculatedAvailableMinutes = assessment.availability?.calculatedWeeklyMinutes;
    const confirmedWeeklyMinutes = assessment.availability?.confirmedWeeklyMinutes;
    const rawSustainableHours = assessment.sustainable_workload?.additionalWeeklyHours;

    if (
      !isNonNegativeInteger(calculatedAvailableMinutes) ||
      !isNonNegativeInteger(confirmedWeeklyMinutes) ||
      typeof rawSustainableHours !== 'string' ||
      rawSustainableHours.trim() === ''
    ) {
      return { kind: 'error', message: VERIFY_ERROR_MESSAGE };
    }

    const sustainableWeeklyMinutes = normalizeSustainableHoursToMinutes(rawSustainableHours);
    if (!isNonNegativeInteger(sustainableWeeklyMinutes)) {
      return { kind: 'error', message: VERIFY_ERROR_MESSAGE };
    }

    if (
      !isNonNegativeInteger(approval.time_availability_minutes) ||
      !isNonNegativeInteger(approval.sustainable_commitment_cap_minutes) ||
      !Array.isArray(approval.approved_poi_ids) ||
      approval.time_availability_minutes !== confirmedWeeklyMinutes ||
      approval.sustainable_commitment_cap_minutes !== sustainableWeeklyMinutes
    ) {
      return { kind: 'error', message: VERIFY_ERROR_MESSAGE };
    }

    const authoritativeWorkload = parseAuthoritativeApprovedWorkload(
      approval.decision_snapshot,
      approval.approved_poi_ids,
    );
    if (
      !authoritativeWorkload ||
      authoritativeWorkload.timeAvailabilityMinutes !== approval.time_availability_minutes ||
      authoritativeWorkload.sustainableCommitmentCapMinutes !==
        approval.sustainable_commitment_cap_minutes
    ) {
      return { kind: 'error', message: VERIFY_ERROR_MESSAGE };
    }

    const built = buildPhase5WelcomeSummary({
      calculatedAvailableMinutes,
      sustainableWeeklyMinutes,
      approvedPoiWorkloadMinutes: authoritativeWorkload.approvedWorkloadMinutes,
    });
    if (!built.ok) {
      return { kind: 'error', message: VERIFY_ERROR_MESSAGE };
    }

    if ((profile?.completed_stage ?? 0) >= 4) {
      return { kind: 'redirect', href: PHASE5_DASHBOARD_ROUTE };
    }

    return { kind: 'ready', summary: built.summary };
  } catch {
    return { kind: 'error', message: VERIFY_ERROR_MESSAGE };
  }
}

const completionInFlight = new Map<string, Promise<void>>();

export function completePhase5Welcome(userId: string): Promise<void> {
  const normalizedUserId = userId.trim();
  if (!normalizedUserId) {
    return Promise.reject(new Error('User id is required to complete onboarding.'));
  }

  const existing = completionInFlight.get(normalizedUserId);
  if (existing) return existing;

  let attempt!: Promise<void>;
  attempt = updateOnboardingStage(normalizedUserId, 4).finally(() => {
    if (completionInFlight.get(normalizedUserId) === attempt) {
      completionInFlight.delete(normalizedUserId);
    }
  });
  completionInFlight.set(normalizedUserId, attempt);
  return attempt;
}
