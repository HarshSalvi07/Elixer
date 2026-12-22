import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';

import { QuestionCard } from '@/components/onboarding/capacity/QuestionCard';
import { GradientButton } from '@/components/ui/GradientButton';
import { DurationWheelPicker } from '@/components/ui/WheelPicker';
import { DAY_SHORT_LABELS } from '@/components/onboarding/capacity/constants';
import { isOnboardingPreview, ONBOARDING_PREVIEW_BANNER } from '@/lib/onboarding-preview';
import { useAuth } from '@/providers/AuthProvider';
import { DAYS_OF_WEEK, type CapacityAssessment } from '@/services/capacity/capacity.types';
import {
  buildEditedUserPoiWorkloadEstimates,
} from '@/services/capacity-evaluation/userPoiWorkloadEstimateEditing';
import {
  getUserPoiWorkloadSchedule,
  upsertUserPoiWorkloadInputs,
  upsertUserPoiWorkloadSchedule,
} from '@/services/capacity-evaluation/userPoiWorkloadInputs.service';
import {
  formatWorkloadScheduleSummary,
  validateWorkloadScheduleDraft,
  type WorkloadScheduleDraft,
  type WorkloadScheduleDrafts,
} from '@/services/capacity-evaluation/workloadScheduleEditing';
import { getWorkloadEstimatorInputSpecs } from '@/services/capacity-evaluation/workloadEstimation.service';
import { formatHoursDuration, formatHoursInput, formatWeeklyHours } from '@/services/capacity-evaluation/workloadHours';
import { buildCapacityEvaluationPresentation } from '@/services/capacity-evaluation/capacityEvaluationPresentation';
import {
  confirmCapacityEvaluationWorkload,
  getCapacityEvaluationErrorMessage,
} from '@/services/capacity-evaluation/capacityEvaluationConfirmation';
import type {
  WorkloadInputEntry,
} from '@/services/capacity-evaluation/workloadEstimationPersistence.types';
import type {
  WorkloadInputSpec,
  WorkloadInputValue,
} from '@/services/capacity-evaluation/workloadEstimation.types';
import {
  buildCapacityApprovalContextKey,
  getCapacityApprovalSustainabilityState,
} from '@/services/capacity-evaluation/capacityEvaluationApprovalState';
import {
  loadActiveCapacityEvaluationApproval,
  loadCapacityEvaluationContext,
  prepareCapacityEvaluation,
  saveCapacityEvaluationWorkspaceState,
} from '@/services/capacity-evaluation/capacityEvaluationOrchestration.service';
import { runPhase4ApprovalTransition } from '@/services/capacity-evaluation/phase5Welcome';
import type {
  CapacityEvaluationApprovalSnapshot,
  CapacityEvaluationResult,
  CapacityEvaluationWorkspace,
  UserPoiWorkloadEstimateUpsertInput,
} from '@/services/capacity-evaluation/capacityEvaluation.types';
import type { UserPoiSelectionWithCatalogue } from '@/services/poi/poi.types';
import { useTheme } from '@/theme/ThemeProvider';

type HourDrafts = Record<string, string>;
type InputDrafts = Record<string, Record<string, string>>;

type PreparedState = {
  assessment: Pick<CapacityAssessment, 'updated_at' | 'availability' | 'sustainable_workload'>;
  provisionalSelections: UserPoiSelectionWithCatalogue[];
  estimates: UserPoiWorkloadEstimateUpsertInput[];
  evaluationResult: CapacityEvaluationResult;
  workspace: CapacityEvaluationWorkspace;
  effectiveCapacityMinutes: number | null;
  blockingReasons: string[];
};

function parseWholeMinutes(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const n = Number(trimmed);
  if (!Number.isInteger(n) || n < 0) return null;
  return n;
}

function selectionName(selection: UserPoiSelectionWithCatalogue): string {
  return selection.poi_catalogue?.name?.trim() || 'Selected growth area';
}

export function CapacityEvaluationForm() {
  const { colors, spacing, radius, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const params = useLocalSearchParams<{ preview?: string }>();
  const previewMode = isOnboardingPreview(params.preview);
  const { user, loading: authLoading } = useAuth();
  const userId = user?.id;

  const [isLoading, setIsLoading] = useState(true);
  const [isWorking, setIsWorking] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [prepared, setPrepared] = useState<PreparedState | null>(null);
  const [hourDrafts, setHourDrafts] = useState<HourDrafts>({});
  const [scheduleDrafts, setScheduleDrafts] = useState<WorkloadScheduleDrafts>({});
  const [inputDrafts, setInputDrafts] = useState<InputDrafts>({});
  const [adjustingPoiIds, setAdjustingPoiIds] = useState<Record<string, true>>({});
  const [approvalSnapshot, setApprovalSnapshot] = useState<CapacityEvaluationApprovalSnapshot | null>(null);
  const [acknowledgedApprovalContextKey, setAcknowledgedApprovalContextKey] = useState<string | null>(null);
  const [hasConfirmedCurrentDraft, setHasConfirmedCurrentDraft] = useState(false);

  const workingRef = useRef(false);

  const load = async () => {
    if (!userId) {
      setError('Your session has expired. Please sign in again.');
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setError('');
    setNotice('');
    try {
      const [context, activeApproval] = await Promise.all([
        loadCapacityEvaluationContext({ userId }),
        loadActiveCapacityEvaluationApproval({ userId }),
      ]);

      setApprovalSnapshot(activeApproval);

      if (!context.assessment) {
        setPrepared(null);
        setError('Your capacity assessment is missing. Complete the capacity assessment before confirming your workload.');
        return;
      }

      const preparedEval = prepareCapacityEvaluation({
        assessment: context.assessment,
        provisionalSelections: context.provisionalSelections,
        estimates: context.initializedEstimates,
      });

      const existingByPoiId = new Map(
        context.existingEstimates.map((estimate) => [estimate.poi_id, estimate]),
      );
      const loadedScheduleDrafts: WorkloadScheduleDrafts = {};
      await Promise.all(
        context.provisionalSelections.map(async (selection) => {
          const existing = existingByPoiId.get(selection.poi_id);
          if (!existing) return;
          try {
            const schedule = await getUserPoiWorkloadSchedule({
              userId,
              poiId: selection.poi_id,
              expectedWeeklyMinutes: existing.adjusted_weekly_minutes,
            });
            if (schedule) loadedScheduleDrafts[selection.poi_id] = schedule;
          } catch (scheduleError) {
            console.warn('Capacity evaluation schedule load error:', scheduleError);
          }
        }),
      );

      const workspace = previewMode
        ? {
            user_id: userId,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            ...preparedEval.workspaceInput,
          }
        : (
            await saveCapacityEvaluationWorkspaceState({
              userId,
              workspaceInput: preparedEval.workspaceInput,
              missingEstimatesToPersist: context.missingEstimateInputs,
            })
          ).workspace;

      setPrepared({
        assessment: context.assessment,
        provisionalSelections: context.provisionalSelections,
        estimates: context.initializedEstimates,
        evaluationResult: preparedEval.evaluationResult,
        workspace,
        effectiveCapacityMinutes: preparedEval.effectiveCapacityMinutes,
        blockingReasons: preparedEval.blockingReasons,
      });
      setHourDrafts(
        context.initializedEstimates.reduce<HourDrafts>((acc, estimate) => {
          acc[estimate.poi_id] = formatHoursInput(estimate.adjusted_weekly_minutes);
          return acc;
        }, {}),
      );
      setScheduleDrafts(loadedScheduleDrafts);
      setInputDrafts({});
      setAdjustingPoiIds({});
      setAcknowledgedApprovalContextKey(null);
      setHasConfirmedCurrentDraft(false);
      if (context.staleness.isStale) {
        setNotice('A previous evaluation was out of date. We prepared a fresh evaluation from your current information.');
      }
    } catch (e) {
      console.error('Capacity evaluation load error:', e);
      setError('We could not load your capacity evaluation. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (authLoading) return;
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, userId]);

  const draftBuild = useMemo(() => {
    if (!prepared) {
      return { estimates: [] as UserPoiWorkloadEstimateUpsertInput[], error: null as string | null };
    }
    return buildEditedUserPoiWorkloadEstimates({
      provisionalSelections: prepared.provisionalSelections,
      estimates: prepared.estimates,
      hourDrafts,
      scheduleDrafts,
      confirmedAt: new Date().toISOString(),
    });
  }, [prepared, hourDrafts, scheduleDrafts]);

  const preview = useMemo(() => {
    if (!prepared || draftBuild.error) return null;
    return prepareCapacityEvaluation({
      assessment: prepared.assessment,
      provisionalSelections: prepared.provisionalSelections,
      estimates: draftBuild.estimates,
    });
  }, [prepared, draftBuild]);

  const presentation = useMemo(
    () =>
      buildCapacityEvaluationPresentation({
        provisionalSelections: prepared?.provisionalSelections ?? [],
        estimates: draftBuild.error ? (prepared?.estimates ?? []) : draftBuild.estimates,
        hourDrafts,
        scheduleDrafts,
        workspace: prepared?.workspace ?? null,
        evaluationResult: preview?.evaluationResult ?? null,
      }),
    [prepared, draftBuild, hourDrafts, scheduleDrafts, preview],
  );

  const approvedPoiIds = useMemo(
    () =>
      preview?.status === 'ready' && preview.evaluationResult.status === 'ready'
        ? preview.evaluationResult.recommendedPoiIds
        : [],
    [preview],
  );

  const approvedWorkloadMinutes = useMemo(() => {
    if (approvedPoiIds.length === 0) return 0;
    const estimatesByPoiId = new Map(
      draftBuild.estimates.map((estimate) => [estimate.poi_id, estimate.adjusted_weekly_minutes]),
    );
    return approvedPoiIds.reduce(
      (total, poiId) => total + (estimatesByPoiId.get(poiId) ?? 0),
      0,
    );
  }, [approvedPoiIds, draftBuild]);

  const effectiveCapacity = prepared?.workspace.effective_capacity_minutes ?? null;
  const sustainableReference = prepared?.workspace.sustainable_commitment_cap_minutes ?? null;

  const approvalContextKey = useMemo(
    () =>
      buildCapacityApprovalContextKey({
        approvedPoiIds,
        approvedWorkloadMinutes,
        availableBudgetMinutes: effectiveCapacity,
        sustainableReferenceMinutes: sustainableReference,
        spareReserveMinutes: prepared?.workspace.spare_reserve_minutes ?? null,
        workspaceStatus: prepared?.workspace.status ?? null,
        workspaceUpdatedAt: prepared?.workspace.updated_at ?? null,
        evaluationStatus:
          preview?.evaluationResult.status ?? prepared?.evaluationResult.status ?? null,
        recommendedPoiIds:
          preview?.evaluationResult.recommendedPoiIds ??
          prepared?.evaluationResult.recommendedPoiIds ??
          [],
      }),
    [
      approvedPoiIds,
      approvedWorkloadMinutes,
      effectiveCapacity,
      sustainableReference,
      prepared,
      preview,
    ],
  );

  const sustainabilityAcknowledged =
    acknowledgedApprovalContextKey === approvalContextKey;
  const {
    withinBudget: approvedWithinCapacity,
    acknowledgementRequired,
    acknowledgementSatisfied,
  } = getCapacityApprovalSustainabilityState({
    approvedWorkloadMinutes,
    availableBudgetMinutes: effectiveCapacity,
    sustainableReferenceMinutes: sustainableReference,
    acknowledged: sustainabilityAcknowledged,
  });

  useEffect(() => {
    setAcknowledgedApprovalContextKey(null);
  }, [approvalContextKey]);

  const canConfirm =
    !previewMode &&
    !!prepared &&
    !isWorking &&
    !hasConfirmedCurrentDraft &&
    !draftBuild.error &&
    prepared.provisionalSelections.length > 0 &&
    preview?.status === 'ready' &&
    preview.evaluationResult.status === 'ready' &&
    preview.evaluationResult.recommendedPoiIds.length > 0 &&
    approvedWithinCapacity &&
    acknowledgementSatisfied;

  const clearFeedback = () => {
    if (error) setError('');
    if (notice) setNotice('');
  };

  const updateScheduleDraft = (
    poiId: string,
    updater: (current: WorkloadScheduleDraft) => WorkloadScheduleDraft,
  ) => {
    clearFeedback();
    setHasConfirmedCurrentDraft(false);
    setScheduleDrafts((current) => {
      const existing = current[poiId] ?? {
        minutesPerOccurrence: null,
        days: [],
        touched: false,
      };
      return {
        ...current,
        [poiId]: { ...updater(existing), touched: true },
      };
    });
  };

  const setScheduleMinutes = (poiId: string, rawValue: string) => {
    const parsed = parseWholeMinutes(rawValue);
    if (parsed === null || parsed > 24 * 60) return;
    updateScheduleDraft(poiId, (current) => ({
      ...current,
      minutesPerOccurrence: parsed,
    }));
  };

  const toggleScheduleDay = (poiId: string, day: (typeof DAYS_OF_WEEK)[number]) => {
    updateScheduleDraft(poiId, (current) => ({
      ...current,
      days: current.days.includes(day)
        ? current.days.filter((item) => item !== day)
        : [...current.days, day],
    }));
  };

  const setInputDraft = (poiId: string, key: string, value: string) => {
    clearFeedback();
    setHasConfirmedCurrentDraft(false);
    setInputDrafts((current) => ({
      ...current,
      [poiId]: { ...(current[poiId] ?? {}), [key]: value },
    }));
  };

  const toggleAdjustingEstimate = (poiId: string) => {
    clearFeedback();
    setHasConfirmedCurrentDraft(false);
    setAdjustingPoiIds((current) => {
      const next = { ...current };
      if (next[poiId]) delete next[poiId];
      else next[poiId] = true;
      return next;
    });
  };

  const inputValue = (spec: WorkloadInputSpec, raw: string): WorkloadInputValue => {
    const value = raw.trim();
    if (spec.kind === 'non_negative_integer') {
      const parsed = parseWholeMinutes(value);
      if (parsed === null) throw new Error(`Enter a whole number for ${spec.label}.`);
      return parsed;
    }
    if (spec.kind === 'non_negative_decimal') {
      if (!/^(0|[1-9]\d*)(\.\d+)?$/.test(value)) {
        throw new Error(`Enter a non-negative decimal for ${spec.label}.`);
      }
      return value;
    }
    if (spec.kind === 'boolean') {
      if (value !== 'true' && value !== 'false') throw new Error(`Choose true or false for ${spec.label}.`);
      return value === 'true';
    }
    if (!value) throw new Error(`Enter ${spec.label}.`);
    return value;
  };

  const persistInputs = async (poiId: string) => {
    if (!userId) throw new Error('Your session has expired. Please sign in again.');
    const specs = getWorkloadEstimatorInputSpecs(poiId);
    if (!specs) return;

    const drafts = inputDrafts[poiId] ?? {};
    const entries: WorkloadInputEntry[] = [];
    for (const spec of [...specs.requiredInputs, ...specs.optionalInputs]) {
      const raw = drafts[spec.key] ?? '';
      if (!raw.trim()) continue;
      entries.push({
        poiId,
        inputKey: spec.key,
        inputKind: spec.kind,
        value: inputValue(spec, raw),
        ruleKey: specs.ruleKey,
        ruleVersion: specs.ruleVersion,
        createdAt: null,
        updatedAt: null,
        spec,
      });
    }

    if (entries.length > 0) {
      await upsertUserPoiWorkloadInputs({ userId, poiId, entries });
    }
  };

  const persistSchedule = async (poiId: string, schedule: WorkloadScheduleDraft) => {
    if (!userId) throw new Error('Your session has expired. Please sign in again.');
    await upsertUserPoiWorkloadSchedule({ userId, poiId, schedule });
  };

  const submitConfirmation = async () => {
    if (!userId || !prepared || workingRef.current) return;
    if (previewMode) {
      setError('This preview is read-only. Changes are not saved.');
      return;
    }
    if (!canConfirm) return;

    workingRef.current = true;
    setIsWorking(true);
    setError('');
    setNotice('');
    try {
      const result = await runPhase4ApprovalTransition({
        previewMode,
        approval: () =>
          confirmCapacityEvaluationWorkload({
            userId,
            assessment: prepared.assessment,
            provisionalSelections: prepared.provisionalSelections,
            existingEstimates: prepared.estimates,
            hourDrafts,
            scheduleDrafts,
            persistScheduleForPoi: persistSchedule,
            persistInputsForPoi: persistInputs,
            sustainabilityAcknowledged,
          }),
        navigate: (href) => router.replace(href as never),
      });

      setPrepared({
        ...prepared,
        estimates: result.estimates,
        evaluationResult: result.evaluationResult,
        workspace: result.workspace,
        effectiveCapacityMinutes: result.effectiveCapacityMinutes,
        blockingReasons: result.blockingReasons,
      });
      setApprovalSnapshot(result.snapshot);
      setHourDrafts(
        result.estimates.reduce<HourDrafts>((acc, estimate) => {
          acc[estimate.poi_id] = formatHoursInput(estimate.adjusted_weekly_minutes);
          return acc;
        }, {}),
      );
      setScheduleDrafts((current) =>
        Object.keys(current).reduce<WorkloadScheduleDrafts>((next, poiId) => {
          next[poiId] = { ...current[poiId], touched: false };
          return next;
        }, {}),
      );
      setInputDrafts({});
      setAdjustingPoiIds({});
      setHasConfirmedCurrentDraft(true);
      setNotice('Your weekly workload was confirmed and saved.');
    } catch (e) {
      console.error('Capacity evaluation confirmation error:', e);
      setError(
        getCapacityEvaluationErrorMessage(
          e,
          'We could not confirm your weekly workload. Please try again.',
        ),
      );
    } finally {
      workingRef.current = false;
      setIsWorking(false);
    }
  };

  const confirmWorkload = () => {
    if (!canConfirm || workingRef.current) return;

    const { includedPoiNames, deferredPoiNames } = presentation.summary;
    const planText =
      deferredPoiNames.length > 0
        ? `Included: ${includedPoiNames.join(', ')}\nDeferred for now: ${deferredPoiNames.join(', ')}`
        : 'All selected growth areas are included.';
    Alert.alert(
      'Confirm your weekly workload?',
      `${planText}\n\nThis saves your weekly commitments and an approval snapshot. It does not change your selected growth areas.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Confirm', style: 'default', onPress: () => void submitConfirmation() },
      ],
    );
  };

  if (isLoading) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator color={colors.primary} />
        <Text style={{ color: colors.textSecondary, marginTop: spacing.md }}>
          Loading your weekly capacity...
        </Text>
      </View>
    );
  }

  const selectionNameById = new Map(
    (prepared?.provisionalSelections ?? []).map((selection) => [
      selection.poi_id,
      selectionName(selection),
    ]),
  );
  const snapshotName = (poiId: string) =>
    selectionNameById.get(poiId) ?? 'Selected growth area';

  let confirmHint = 'Review your weekly hours above. You can confirm once every selected area has an estimate.';
  if (previewMode) {
    confirmHint = 'This preview is read-only. Changes are not saved.';
  } else if (prepared?.provisionalSelections.length === 0) {
    confirmHint = 'Add at least one growth area before confirming your workload.';
  } else if (draftBuild.error) {
    confirmHint = draftBuild.error;
  } else if (presentation.summary.fit === 'incomplete') {
    confirmHint = presentation.summary.fitMessage;
  } else if (!preview || preview.status !== 'ready') {
    confirmHint = presentation.summary.fitMessage;
  } else if (acknowledgementRequired && !sustainabilityAcknowledged) {
    confirmHint = 'Confirm the acknowledgement above to continue.';
  } else if (hasConfirmedCurrentDraft) {
    confirmHint = 'This workload is confirmed. Adjust your hours or details to make another change.';
  } else if (presentation.summary.deferredPoiNames.length > 0) {
    confirmHint = `Elixer will approve ${presentation.summary.includedPoiNames.join(', ')} and defer ${presentation.summary.deferredPoiNames.join(', ')}.`;
  } else {
    confirmHint = 'All selected growth areas are included in this plan.';
  }

  const summary = presentation.summary;
  const fitColor =
    summary.fit === 'fits'
      ? colors.success
      : summary.fit === 'incomplete'
        ? colors.warning
        : colors.error;

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <KeyboardAwareScrollView
        enableOnAndroid
        extraScrollHeight={30}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          padding: spacing['2xl'],
          paddingTop: spacing['3xl'],
          paddingBottom: spacing['5xl'] + Math.max(insets.bottom, spacing['5xl']) + spacing['3xl'],
        }}
      >
        {previewMode ? (
          <View
            style={{
              backgroundColor: colors.surfaceSecondary,
              borderColor: colors.warning,
              borderWidth: 1,
              borderRadius: radius.md,
              padding: spacing.md,
              marginBottom: spacing.lg,
            }}
          >
            <Text style={{ color: colors.warning, fontWeight: '700' }}>{ONBOARDING_PREVIEW_BANNER}</Text>
          </View>
        ) : null}

        <Text style={{ color: colors.text, fontSize: typography.fontSize['3xl'], lineHeight: typography.lineHeight['3xl'], fontWeight: '700' }}>
          Confirm your weekly workload
        </Text>
        <Text style={{ color: colors.textSecondary, fontSize: typography.fontSize.md, lineHeight: typography.lineHeight.md, marginTop: spacing.sm }}>
          Elixer estimates what your selected growth areas need when it has enough information. Review your weekly commitments and confirm your plan once.
        </Text>

        {__DEV__ === true ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/(onboarding)/capacity-assessment?preview=1' as never)}
            style={({ pressed }) => [
              styles.devPreviewButton,
              {
                borderColor: colors.border,
                borderRadius: radius.md,
                backgroundColor: colors.surfaceSecondary,
                opacity: pressed ? 0.7 : 1,
              },
            ]}
          >
            <Text style={{ color: colors.text, fontWeight: '600', textAlign: 'center' }}>
              Preview Phase 3 — Capacity Assessment
            </Text>
          </Pressable>
        ) : null}

        {error ? (
          <View style={{ backgroundColor: colors.surface, borderColor: colors.error, borderWidth: 1, borderRadius: radius.md, padding: spacing.md, marginTop: spacing.lg }}>
            <Text style={{ color: colors.error, fontSize: typography.fontSize.sm }}>{error}</Text>
          </View>
        ) : null}

        {notice ? (
          <View style={{ backgroundColor: colors.surface, borderColor: colors.success, borderWidth: 1, borderRadius: radius.md, padding: spacing.md, marginTop: spacing.lg }}>
            <Text style={{ color: colors.success, fontSize: typography.fontSize.sm }}>{notice}</Text>
          </View>
        ) : null}

        <View style={{ marginTop: spacing.xl }}>
          <QuestionCard
            title="Your weekly capacity"
            description="Here is how your available time, protected time and selected commitments fit together."
          >
            <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.xs }]}>
              <MetricRow label="Available each week" value={summary.availableTimeText} colors={colors} />
              <MetricRow label="Sustainable workload estimate" value={summary.sustainableWorkloadText} colors={colors} />
              <MetricRow label="Protected time" value={summary.protectedReserveText} colors={colors} />
              <Text style={{ color: colors.textMuted, fontSize: typography.fontSize.xs, lineHeight: typography.lineHeight.xs, marginBottom: spacing.xs }}>
                {summary.protectedReserveNote}
              </Text>
              <MetricRow label="Available for selected goals" value={summary.availableForGoalsText} colors={colors} highlight />
              <MetricRow label="Combined weekly workload" value={summary.combinedWorkloadText} colors={colors} highlight />

              <View style={{ marginTop: spacing.md, padding: spacing.md, borderWidth: 1, borderColor: fitColor, borderRadius: radius.md, gap: spacing.xs }}>
                <Text style={{ color: fitColor, fontWeight: '700', fontSize: typography.fontSize.sm }}>
                  {summary.fitTitle}
                </Text>
                <Text style={{ color: colors.textSecondary, fontSize: typography.fontSize.sm, lineHeight: typography.lineHeight.sm }}>
                  {summary.fitMessage}
                </Text>
                {summary.includedPoiNames.length > 0 &&
                (summary.fit === 'over_capacity' || summary.deferredPoiNames.length > 0) ? (
                  <View style={{ marginTop: spacing.xs, gap: 2 }}>
                    <Text style={{ color: colors.text, fontSize: typography.fontSize.sm }}>
                      Starting plan: {summary.includedPoiNames.join(', ')}
                    </Text>
                    <Text style={{ color: colors.textSecondary, fontSize: typography.fontSize.sm }}>
                      Deferred for now: {summary.deferredPoiNames.join(', ') || 'None'}
                    </Text>
                  </View>
                ) : null}
              </View>
            </View>
          </QuestionCard>
        </View>

        <QuestionCard
          title="Your selected growth areas"
          description="Elixer estimates workload when it has enough information. Adjust the time per occurrence and days only where you disagree or no estimate is available."
        >
          {presentation.pois.length === 0 ? (
            <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.lg, padding: spacing.lg }]}>
              <Text style={{ color: colors.textSecondary }}>
                No selected growth areas yet. Add at least one growth area to continue.
              </Text>
            </View>
          ) : (
            <View style={{ gap: spacing.md }}>
              {presentation.pois.map((poi) => {
                const inputSpecs = getWorkloadEstimatorInputSpecs(poi.poiId);
                const scheduleDraft = scheduleDrafts[poi.poiId];
                const scheduleSummary = scheduleDraft
                  ? formatWorkloadScheduleSummary(scheduleDraft)
                  : null;
                const isScheduleEditorOpen = adjustingPoiIds[poi.poiId] === true;
                const hasLegacyEstimate =
                  !scheduleDraft && poi.estimateMinutes !== null;
                const scheduleSummaryText = scheduleDraft
                  ? scheduleSummary ?? 'Complete your schedule to see weekly hours.'
                  : hasLegacyEstimate
                    ? `Weekly commitment: ${formatWeeklyHours(poi.estimateMinutes)}`
                    : 'No weekly schedule set yet.';

                return (
                  <View
                    key={poi.poiId}
                    style={{
                      backgroundColor: colors.surface,
                      borderColor: colors.border,
                      borderWidth: 1,
                      borderRadius: radius.lg,
                      padding: spacing.lg,
                      gap: spacing.sm,
                    }}
                  >
                    <View style={styles.rowBetween}>
                      <Text style={{ color: colors.text, fontWeight: '700', flex: 1 }}>{poi.name}</Text>
                      <StatusPill label={poi.priorityLabel} tone="neutral" colors={colors} />
                    </View>

                    <View style={styles.rowWrap}>
                      <StatusPill
                        label={poi.sourceLabel}
                        tone={
                          poi.source === 'elixer'
                            ? 'success'
                            : poi.source === 'user'
                              ? 'neutral'
                              : 'warning'
                        }
                        colors={colors}
                      />
                      {poi.decisionLabel ? (
                        <StatusPill
                          label={poi.decisionLabel}
                          tone={poi.decisionTone}
                          colors={colors}
                        />
                      ) : null}
                    </View>

                    <Text style={{ color: colors.textSecondary, fontSize: typography.fontSize.sm, lineHeight: typography.lineHeight.sm }}>
                      {poi.helperText}
                    </Text>
                    {poi.originalText ? (
                      <Text style={{ color: colors.textMuted, fontSize: typography.fontSize.sm }}>
                        {poi.originalText}
                      </Text>
                    ) : null}
                    {poi.errorText ? (
                      <Text style={{ color: colors.error, fontSize: typography.fontSize.sm }}>
                        {poi.errorText}
                      </Text>
                    ) : null}

                    {inputSpecs ? (
                      <View style={{ gap: spacing.sm }}>
                        {[...inputSpecs.requiredInputs, ...inputSpecs.optionalInputs].map((spec) => (
                          <View key={spec.key}>
                            <Text style={{ color: colors.text, fontSize: typography.fontSize.sm, fontWeight: '600', marginBottom: spacing.xs }}>
                              {spec.label}{spec.unit ? ` (${spec.unit})` : ''}
                            </Text>
                            {spec.help ? (
                              <Text style={{ color: colors.textMuted, fontSize: typography.fontSize.xs, marginBottom: spacing.xs }}>
                                {spec.help}
                              </Text>
                            ) : null}
                            {spec.kind === 'boolean' ? (
                              <View style={styles.rowWrap}>
                                {['true', 'false'].map((option) => {
                                  const selected = (inputDrafts[poi.poiId]?.[spec.key] ?? '') === option;
                                  return (
                                    <Pressable
                                      key={option}
                                      onPress={() => setInputDraft(poi.poiId, spec.key, option)}
                                      disabled={isWorking}
                                      style={[styles.secondaryButton, {
                                        borderColor: selected ? colors.primary : colors.border,
                                        backgroundColor: selected ? colors.surfaceSecondary : 'transparent',
                                        borderRadius: radius.md,
                                        paddingHorizontal: spacing.md,
                                        paddingVertical: spacing.sm,
                                      }]}
                                    >
                                      <Text style={{ color: colors.text, fontSize: typography.fontSize.sm }}>
                                        {option === 'true' ? 'Yes' : 'No'}
                                      </Text>
                                    </Pressable>
                                  );
                                })}
                              </View>
                            ) : (
                              <TextInput
                                value={inputDrafts[poi.poiId]?.[spec.key] ?? ''}
                                onChangeText={(value) => setInputDraft(poi.poiId, spec.key, value)}
                                editable={!isWorking}
                                keyboardType={spec.kind === 'non_negative_integer' || spec.kind === 'non_negative_decimal' ? 'decimal-pad' : 'default'}
                                style={{
                                  borderWidth: 1,
                                  borderColor: colors.border,
                                  borderRadius: radius.md,
                                  paddingHorizontal: spacing.md,
                                  paddingVertical: spacing.sm,
                                  color: colors.text,
                                  backgroundColor: colors.surfaceSecondary,
                                }}
                                placeholder="Enter a value"
                                placeholderTextColor={colors.textMuted}
                              />
                            )}
                          </View>
                        ))}
                      </View>
                    ) : null}

                    <View style={{ gap: spacing.sm, marginTop: spacing.xs }}>
                      <View style={styles.rowBetween}>
                        <Text style={{ color: colors.text, fontSize: typography.fontSize.sm, flex: 1 }}>
                          {scheduleSummaryText}
                        </Text>
                        <Pressable
                          onPress={() => toggleAdjustingEstimate(poi.poiId)}
                          disabled={isWorking}
                          accessibilityRole="button"
                          style={[styles.secondaryButton, {
                            borderColor: colors.primary,
                            borderRadius: radius.md,
                            paddingHorizontal: spacing.md,
                            paddingVertical: spacing.xs,
                            opacity: isWorking ? 0.7 : 1,
                          }]}
                        >
                          <Text style={{ color: colors.primary, fontWeight: '600', fontSize: typography.fontSize.sm }}>
                            {isScheduleEditorOpen
                              ? 'Done'
                              : scheduleDraft
                                ? 'Edit schedule'
                                : hasLegacyEstimate
                                  ? 'Adjust schedule'
                                  : 'Set schedule'}
                          </Text>
                        </Pressable>
                      </View>

                      {isScheduleEditorOpen ? (
                        <View style={{ gap: spacing.sm }}>
                          <Text style={{ color: colors.text, fontSize: typography.fontSize.sm, fontWeight: '600' }}>
                            Time per occurrence
                          </Text>
                          <DurationWheelPicker
                            value={
                              scheduleDraft?.minutesPerOccurrence == null
                                ? ''
                                : String(scheduleDraft.minutesPerOccurrence)
                            }
                            onChange={(value) => setScheduleMinutes(poi.poiId, value)}
                            disabled={isWorking}
                          />
                          <Text style={{ color: colors.text, fontSize: typography.fontSize.sm, fontWeight: '600' }}>
                            Days each week
                          </Text>
                          <View style={styles.rowWrap}>
                            {DAYS_OF_WEEK.map((day) => {
                              const selected = scheduleDraft?.days.includes(day) ?? false;
                              return (
                                <Pressable
                                  key={day}
                                  onPress={() => toggleScheduleDay(poi.poiId, day)}
                                  disabled={isWorking}
                                  accessibilityRole="button"
                                  accessibilityState={{ selected }}
                                  style={[
                                    styles.secondaryButton,
                                    {
                                      borderColor: selected ? colors.primary : colors.border,
                                      backgroundColor: selected ? colors.primary : 'transparent',
                                      borderRadius: radius.full,
                                      paddingHorizontal: spacing.md,
                                      paddingVertical: spacing.xs,
                                      opacity: isWorking ? 0.7 : 1,
                                    },
                                  ]}
                                >
                                  <Text style={{
                                    color: selected ? colors.textOnPrimary : colors.text,
                                    fontSize: typography.fontSize.xs,
                                    fontWeight: '600',
                                  }}>
                                    {DAY_SHORT_LABELS[day]}
                                  </Text>
                                </Pressable>
                              );
                            })}
                          </View>
                          <Text style={{ color: colors.textMuted, fontSize: typography.fontSize.xs }}>
                            Weekly total updates automatically for the selected days.
                          </Text>
                        </View>
                      ) : null}
                    </View>
                  </View>
                );
              })}
            </View>
          )}
        </QuestionCard>

        <QuestionCard
          title="Confirm your plan"
          description="One final step saves your weekly commitments and records an approval snapshot without changing your selected growth areas."
        >
          <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.sm }]}>
            {acknowledgementRequired ? (
              <View style={{ padding: spacing.md, borderWidth: 1, borderColor: colors.warning, borderRadius: radius.md, backgroundColor: colors.surface }}>
                <Text style={{ color: colors.warning, fontSize: typography.fontSize.sm, lineHeight: typography.lineHeight.sm }}>
                  This plan is above the sustainable workload you initially estimated by {formatHoursDuration(Math.max(0, approvedWorkloadMinutes - (sustainableReference ?? 0)))}. Your original estimate will not be changed.
                </Text>
                <Pressable
                  onPress={() =>
                    setAcknowledgedApprovalContextKey((current) =>
                      current === approvalContextKey ? null : approvalContextKey,
                    )
                  }
                  style={[styles.checkboxRow, { marginTop: spacing.sm }]}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: sustainabilityAcknowledged }}
                >
                  <View style={{ width: 20, height: 20, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.warning, alignItems: 'center', justifyContent: 'center' }}>
                    <Text style={{ color: colors.warning, fontWeight: '700' }}>{sustainabilityAcknowledged ? '✓' : ''}</Text>
                  </View>
                  <Text style={{ color: colors.text, flex: 1, fontSize: typography.fontSize.sm }}>
                    I acknowledge this plan is above my sustainable workload estimate.
                  </Text>
                </Pressable>
              </View>
            ) : null}

            <GradientButton
              title={isWorking ? 'Confirming...' : hasConfirmedCurrentDraft ? 'Workload confirmed' : 'Confirm workload'}
              onPress={confirmWorkload}
              disabled={!canConfirm || isWorking}
              loading={isWorking}
            />
            <Text style={{ color: colors.textMuted, fontSize: typography.fontSize.xs, lineHeight: typography.lineHeight.xs }}>
              {confirmHint}
            </Text>
            <Text style={{ color: colors.textMuted, fontSize: typography.fontSize.xs, lineHeight: typography.lineHeight.xs }}>
              Confirming saves an approval snapshot and continues to your Welcome summary. It does not change your selected growth areas.
            </Text>
          </View>
        </QuestionCard>

        {approvalSnapshot ? (
          <QuestionCard
            title="Confirmed plan"
            description="Your saved approval snapshot."
          >
            <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.success, borderWidth: 1, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.sm }]}>
              <Text style={{ color: colors.text, fontSize: typography.fontSize.sm }}>
                Confirmed at: {new Date(approvalSnapshot.approved_at).toLocaleString()}
              </Text>
              <Text style={{ color: colors.text, fontWeight: '700' }}>Included</Text>
              {approvalSnapshot.approved_poi_ids.length === 0 ? (
                <Text style={{ color: colors.textSecondary }}>None</Text>
              ) : (
                approvalSnapshot.approved_poi_ids.map((poiId) => (
                  <Text key={poiId} style={{ color: colors.textSecondary }}>- {snapshotName(poiId)}</Text>
                ))
              )}
              <Text style={{ color: colors.text, fontWeight: '700', marginTop: spacing.sm }}>Deferred for now</Text>
              {approvalSnapshot.deferred_poi_ids.length === 0 ? (
                <Text style={{ color: colors.textSecondary }}>None</Text>
              ) : (
                approvalSnapshot.deferred_poi_ids.map((poiId) => (
                  <Text key={poiId} style={{ color: colors.textSecondary }}>- {snapshotName(poiId)}</Text>
                ))
              )}
            </View>
          </QuestionCard>
        ) : null}
      </KeyboardAwareScrollView>
    </View>
  );
}

function MetricRow({
  label,
  value,
  colors,
  highlight,
}: {
  label: string;
  value: string;
  colors: ReturnType<typeof useTheme>['colors'];
  highlight?: boolean;
}) {
  return (
    <View style={styles.metricRow}>
      <Text style={{ color: colors.textSecondary, flex: 1 }}>{label}</Text>
      <Text style={{ color: highlight ? colors.primary : colors.text, fontWeight: highlight ? '700' : '600' }}>{value}</Text>
    </View>
  );
}

function StatusPill({
  label,
  tone,
  colors,
}: {
  label: string;
  tone: 'success' | 'warning' | 'error' | 'neutral';
  colors: ReturnType<typeof useTheme>['colors'];
}) {
  const toneColor =
    tone === 'success' ? colors.success : tone === 'warning' ? colors.warning : tone === 'error' ? colors.error : colors.textSecondary;
  return (
    <View style={{ borderWidth: 1, borderColor: toneColor, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 }}>
      <Text style={{ color: toneColor, fontSize: 11, fontWeight: '700' }}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  devPreviewButton: {
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginTop: 16,
  },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  card: { borderWidth: 1 },
  metricRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 4 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rowWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  checkboxRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 },
  secondaryButton: { borderWidth: 1 },
});
