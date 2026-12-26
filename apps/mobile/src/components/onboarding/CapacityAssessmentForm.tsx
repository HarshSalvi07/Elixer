import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';

import { GradientButton } from '@/components/ui/GradientButton';
import { useAuth } from '@/providers/AuthProvider';
import { showAlert } from '@/lib/alerts';
import { isOnboardingPreview, ONBOARDING_PREVIEW_BANNER } from '@/lib/onboarding-preview';
import { getCapacityAssessment, upsertCapacityAssessment } from '@/services/capacity/capacity.service';
import { hasAvailabilityInputs, recalculateAvailabilityAfterUpstreamEdit, recalculateAvailabilityKeepingConfirmation } from '@/services/capacity/capacity.availability';
import { applyAutomaticSustainability, buildCapacityAssessmentInput, calculateSustainableEstimate } from '@/services/capacity/capacity.sustainability';
import { isValidTime, parseNonNegativeNumber } from '@/services/capacity/capacity.time';
import type {
  AvailabilityAssessment,
  CapacityAssessment,
  EssentialResponsibility,
  SleepRecoveryEnergy,
  SustainableWorkload,
  WorkStudyCommitment,
} from '@/services/capacity/capacity.types';
import { DAYS_OF_WEEK } from '@/services/capacity/capacity.types';
import { updateOnboardingStage } from '@/services/profile/profile.service';
import { useTheme } from '@/theme/ThemeProvider';

import { QuestionCard } from './capacity/QuestionCard';
import { WorkStudyQuestion } from './capacity/WorkStudyQuestion';
import { ResponsibilitiesQuestion } from './capacity/ResponsibilitiesQuestion';
import { SleepRecoveryEnergyQuestion } from './capacity/SleepRecoveryEnergyQuestion';
import { AvailableTimeQuestion } from './capacity/AvailableTimeQuestion';
import { SustainableWorkloadQuestion } from './capacity/SustainableWorkloadQuestion';
import { MultitaskingQuestion } from './capacity/MultitaskingQuestion';
import { emptySleepRecoveryEnergy } from './capacity/constants';

type Step = 1 | 2 | 3 | 4 | 5 | 6;

const STEP_TITLES: Record<Step, string> = {
  1: 'Work and study commitments',
  2: 'Essential responsibilities',
  3: 'Sleep, recovery and energy',
  4: 'Available time',
  5: 'Sustainable workload',
  6: 'Multitasking',
};

function defaultAvailability(): AvailabilityAssessment {
  return {
    calculatedWeeklyMinutes: null,
    confirmedWeeklyMinutes: null,
    isUserAdjusted: false,
    breakdown: null,
    notes: '',
  };
}

function defaultSustainable(): SustainableWorkload {
  return { additionalWeeklyHours: '', sustainabilityRating: '' };
}

function hasMeaningfulDraft(input: {
  workStudy: WorkStudyCommitment[];
  responsibilities: EssentialResponsibility[];
  hasNoResponsibilities: boolean;
  sleepRecovery: SleepRecoveryEnergy;
  availability: AvailabilityAssessment;
  sustainable: SustainableWorkload;
  multitasking: number | null;
}): boolean {
  return (
    input.workStudy.length > 0 ||
    input.responsibilities.length > 0 ||
    input.hasNoResponsibilities ||
    hasAvailabilityInputs(input.sleepRecovery.sleepByDay) ||
    input.sleepRecovery.recoveryMinutesPerDay.trim() !== '' ||
    input.sleepRecovery.recoveryActivities.trim() !== '' ||
    Object.values(input.sleepRecovery.energy).some((v) => v !== '') ||
    input.availability.confirmedWeeklyMinutes !== null ||
    input.sustainable.sustainabilityRating !== '' ||
    input.multitasking !== null
  );
}

function validateStep(
  step: Step,
  state: {
    workStudy: WorkStudyCommitment[];
    responsibilities: EssentialResponsibility[];
    hasNoResponsibilities: boolean;
    sleepRecovery: SleepRecoveryEnergy;
    availability: AvailabilityAssessment;
    sustainable: SustainableWorkload;
    multitasking: number | null;
  },
): string | null {
  if (step === 1) {
    for (const c of state.workStudy) {
      if (c.mode === 'fixed') {
        const enabled = c.daySchedules.filter((d) => d.enabled);
        if (enabled.length === 0) return `Select at least one day for ${c.type} commitment${c.label ? ` "${c.label}"` : ''}, or remove it.`;
        for (const d of enabled) {
          if (!isValidTime(d.startTime) || !isValidTime(d.endTime)) {
            return `Choose start and end times for ${c.label || c.type} on ${d.day}.`;
          }
          const [sh, sm] = d.startTime.split(':').map(Number);
          const [eh, em] = d.endTime.split(':').map(Number);
          const startMinutes = sh * 60 + sm;
          const endMinutes = eh * 60 + em;
          if (!d.isOvernight) {
            if (endMinutes <= startMinutes) {
              return `End time must be after start time for ${c.label || c.type} on ${d.day}, or mark it as overnight.`;
            }
          } else {
            if (endMinutes >= startMinutes) {
              return `Overnight end time must be earlier than start time (next day) for ${c.label || c.type} on ${d.day}.`;
            }
          }
        }
      } else if (c.variableMinutesPerOccurrence !== undefined) {
        const mins = parseNonNegativeNumber(c.variableMinutesPerOccurrence);
        if (mins === null) {
          return `Choose time per occurrence for variable ${c.type} commitment${c.label ? ` "${c.label}"` : ''}.`;
        }
        if (mins > 24 * 60) return 'Variable time per occurrence must be 24 hours or less.';
        if (c.variableKnownDays.length === 0) {
          return `Select at least one day for variable ${c.type} commitment${c.label ? ` "${c.label}"` : ''}.`;
        }
      } else {
        const hours = parseNonNegativeNumber(c.variableWeeklyHours);
        const hasKnownDays = c.variableKnownDays.length > 0;
        const hasNote = c.variableKnownTimesNote.trim().length > 0;
        if (hours === null && !hasKnownDays && !hasNote) {
          return `For variable ${c.type} commitment${c.label ? ` "${c.label}"` : ''}, add approximate weekly hours or known days/times.`;
        }
        if (hours !== null && hours > 168) return 'Variable weekly hours must be 168 or less.';
      }
    }
  }

  if (step === 2) {
    if (!state.hasNoResponsibilities && state.responsibilities.length === 0) {
      return 'Add at least one responsibility, or select "I do not have recurring responsibilities outside work/study".';
    }
    if (!state.hasNoResponsibilities) {
      for (const r of state.responsibilities) {
        const mins = parseNonNegativeNumber(r.approximateMinutesPerOccurrence);
        if (mins === null || mins <= 0) return 'Choose how long each responsibility usually takes.';
        if (r.frequency === 'custom' && r.days.length === 0) return 'Select at least one day for custom-frequency responsibilities.';
      }
    }
  }

  if (step === 3) {
    for (const day of DAYS_OF_WEEK) {
      const s = state.sleepRecovery.sleepByDay[day];
      if (!s || !isValidTime(s.bedtime) || !isValidTime(s.wakeTime)) {
        return `Choose a bedtime and wake-up time for ${day}.`;
      }
    }
    const recovery = state.sleepRecovery.recoveryMinutesPerDay.trim();
    if (recovery) {
      const mins = parseNonNegativeNumber(recovery);
      if (mins === null || mins > 24 * 60) return 'Recovery time per day must be between 0 and 24 hours.';
    }
    const energyValues = Object.values(state.sleepRecovery.energy);
    if (energyValues.some((v) => !v)) return 'Select an energy level for morning, afternoon, evening and night.';
  }

  if (step === 4) {
    if (state.availability.confirmedWeeklyMinutes === null) {
      return 'Available time has not been calculated yet. Review your earlier answers and try again.';
    }
    if (state.availability.confirmedWeeklyMinutes < 0 || state.availability.confirmedWeeklyMinutes > 168 * 60) {
      return 'Available time must be between 0 and 168 hours per week.';
    }
  }

  if (step === 5) {
    const estimate = calculateSustainableEstimate(state.availability.confirmedWeeklyMinutes);
    if (!estimate.ok) return estimate.message;
    if (!state.sustainable.sustainabilityRating) return 'Select how sustainable this feels.';
  }

  if (step === 6) {
    if (state.multitasking === null || state.multitasking < 1 || state.multitasking > 10) {
      return 'Select a multitasking rating from 1 to 10.';
    }
  }

  return null;
}

function assessmentToState(assessment: CapacityAssessment) {
  const sleepRecovery = assessment.sleep_recovery_energy as SleepRecoveryEnergy;
  const availability = assessment.availability as AvailabilityAssessment;
  const sustainable = assessment.sustainable_workload as SustainableWorkload;
  return {
    workStudy: (assessment.work_study_commitments ?? []) as WorkStudyCommitment[],
    responsibilities: (assessment.essential_responsibilities ?? []) as EssentialResponsibility[],
    hasNoResponsibilities: (assessment.essential_responsibilities ?? []).length === 0,
    sleepRecovery: {
      ...emptySleepRecoveryEnergy(),
      ...sleepRecovery,
      sleepByDay: { ...emptySleepRecoveryEnergy().sleepByDay, ...(sleepRecovery?.sleepByDay ?? {}) },
      energy: { ...emptySleepRecoveryEnergy().energy, ...(sleepRecovery?.energy ?? {}) },
    },
    availability: { ...defaultAvailability(), ...availability },
    sustainable: { ...defaultSustainable(), ...sustainable },
    multitasking: assessment.multitasking_rating ?? null,
  };
}

export function CapacityAssessmentForm() {
  const { colors, spacing, radius, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const params = useLocalSearchParams<{ preview?: string }>();
  const previewMode = isOnboardingPreview(params.preview);
  const { user, loading: authLoading } = useAuth();
  const userId = user?.id;

  const [step, setStep] = useState<Step>(1);
  const [isLoading, setIsLoading] = useState(true);
  const [isSavingDraft, setIsSavingDraft] = useState(false);
  const [isCompleting, setIsCompleting] = useState(false);
  const [error, setError] = useState('');
  const [loadedStatus, setLoadedStatus] = useState<CapacityAssessment['status'] | null>(null);
  const [loadedCompletedAt, setLoadedCompletedAt] = useState<string | null>(null);
  const [loadedTimezone, setLoadedTimezone] = useState<string | null>(null);

  const [workStudy, setWorkStudy] = useState<WorkStudyCommitment[]>([]);
  const [responsibilities, setResponsibilities] = useState<EssentialResponsibility[]>([]);
  const [hasNoResponsibilities, setHasNoResponsibilities] = useState(false);
  const [sleepRecovery, setSleepRecovery] = useState<SleepRecoveryEnergy>(emptySleepRecoveryEnergy());
  const [availability, setAvailability] = useState<AvailabilityAssessment>(defaultAvailability());
  const [sustainable, setSustainable] = useState<SustainableWorkload>(defaultSustainable());
  const [multitasking, setMultitasking] = useState<number | null>(null);
  const [upstreamChanged, setUpstreamChanged] = useState(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (authLoading) return;
      if (!userId) {
        if (active) {
          setError('Your session has expired. Please sign in again.');
          setIsLoading(false);
        }
        return;
      }
      try {
        const existing = await getCapacityAssessment(userId);
        if (!active) return;
        if (existing) {
          const hydrated = assessmentToState(existing);
          setWorkStudy(hydrated.workStudy);
          setResponsibilities(hydrated.responsibilities);
          setHasNoResponsibilities((existing.essential_responsibilities ?? []).length === 0);
          setSleepRecovery(hydrated.sleepRecovery);
          setAvailability(hydrated.availability);
          setSustainable(hydrated.sustainable);
          setMultitasking(hydrated.multitasking);
          setLoadedStatus(existing.status);
          setLoadedCompletedAt(existing.completed_at ?? null);
          setLoadedTimezone(existing.timezone ?? null);
          setUpstreamChanged(false);
        }
      } catch (e) {
        console.error('Capacity assessment load error:', e);
        if (active) setError('We could not load your assessment. Please try again.');
      } finally {
        if (active) setIsLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [authLoading, userId]);

  const canGoBack = step > 1;
  const canGoNext = step < 6;

  const currentPayload = useMemo(
    () =>
      buildCapacityAssessmentInput({
        timezone: loadedTimezone,
        workStudy,
        responsibilities: hasNoResponsibilities ? [] : responsibilities,
        sleepRecovery,
        availability,
        sustainable,
        multitasking,
      }),
    [
      loadedTimezone,
      workStudy,
      responsibilities,
      hasNoResponsibilities,
      sleepRecovery,
      availability,
      sustainable,
      multitasking,
    ],
  );

  const recalculateAvailabilityForState = (
    previous: AvailabilityAssessment,
    refreshConfirmation: boolean,
  ) => {
    const currentResponsibilities = hasNoResponsibilities ? [] : responsibilities;
    return refreshConfirmation
      ? recalculateAvailabilityAfterUpstreamEdit(previous, workStudy, currentResponsibilities, sleepRecovery)
      : recalculateAvailabilityKeepingConfirmation(previous, workStudy, currentResponsibilities, sleepRecovery);
  };

  const changeWorkStudy = (next: WorkStudyCommitment[]) => {
    setWorkStudy(next);
    setUpstreamChanged(true);
  };

  const changeResponsibilities = (next: EssentialResponsibility[]) => {
    setResponsibilities(next);
    setUpstreamChanged(true);
  };

  const changeHasNoResponsibilities = (next: boolean) => {
    setHasNoResponsibilities(next);
    setUpstreamChanged(true);
  };

  const changeSleepRecovery = (next: SleepRecoveryEnergy) => {
    setSleepRecovery(next);
    setUpstreamChanged(true);
  };

  const buildPayload = (nextAvailability: AvailabilityAssessment) =>
    applyAutomaticSustainability({
      ...currentPayload,
      availability: nextAvailability,
    });

  const sustainabilityEstimate = calculateSustainableEstimate(availability.confirmedWeeklyMinutes);
  const sustainableForDisplay = {
    ...sustainable,
    additionalWeeklyHours: sustainabilityEstimate.ok ? sustainabilityEstimate.additionalWeeklyHours : '',
  };

  const saveDraftRecord = async (nextAvailability: AvailabilityAssessment) => {
    if (!userId) return;
    await upsertCapacityAssessment(userId, {
      ...buildPayload(nextAvailability),
      status: 'draft',
      completed_at: null,
    });
    setLoadedStatus('draft');
    setLoadedCompletedAt(null);
  };

  const saveCompletedRecord = async (nextAvailability: AvailabilityAssessment) => {
    if (!userId) return;
    const completedAt = loadedCompletedAt ?? new Date().toISOString();
    await upsertCapacityAssessment(userId, {
      ...buildPayload(nextAvailability),
      status: 'completed',
      completed_at: completedAt,
    });
    setLoadedStatus('completed');
    setLoadedCompletedAt(completedAt);
  };

  const saveDraft = async () => {
    if (!userId || isSavingDraft || isCompleting) return;
    setError('');
    if (!hasMeaningfulDraft({ workStudy, responsibilities, hasNoResponsibilities, sleepRecovery, availability, sustainable, multitasking })) {
      setError('Add some information before saving a draft.');
      return;
    }

    if (previewMode) {
      setError('Dev preview is read-only. Changes are not saved.');
      return;
    }

    const persistDraft = async () => {
      setIsSavingDraft(true);
      try {
        const hasAvailability = hasAvailabilityInputs(sleepRecovery.sleepByDay);
        const nextAvailability = hasAvailability
          ? recalculateAvailabilityForState(availability, upstreamChanged)
          : availability;
        setAvailability(nextAvailability);
        if (hasAvailability) setUpstreamChanged(false);
        await saveDraftRecord(nextAvailability);
        showAlert('Draft saved', 'Your assessment draft has been saved. You can resume later.');
      } catch (e) {
        console.error('Capacity draft save error:', e);
        setError('We could not save your draft. Please try again.');
      } finally {
        setIsSavingDraft(false);
      }
    };

    if (loadedStatus === 'completed') {
      showAlert(
        'Save as draft?',
        'This will mark your assessment as incomplete. Elixer will not treat it as completed until you complete it again.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Save as draft', style: 'destructive', onPress: () => void persistDraft() },
        ],
      );
      return;
    }

    await persistDraft();
  };

  const goNext = () => {
    const validationError = validateStep(step, { workStudy, responsibilities, hasNoResponsibilities, sleepRecovery, availability, sustainable, multitasking });
    if (validationError) {
      setError(validationError);
      return;
    }
    setError('');
    if (step === 3) {
      // Auto-calculate when leaving sleep/recovery step.
      setAvailability((prev) => recalculateAvailabilityForState(prev, upstreamChanged));
      if (upstreamChanged) setUpstreamChanged(false);
    }
    if (canGoNext) setStep((s) => (s + 1) as Step);
  };

  const goBack = () => {
    setError('');
    if (canGoBack) setStep((s) => (s - 1) as Step);
  };

  const completeAssessment = async () => {
    if (!userId || isSavingDraft || isCompleting) return;
    const finalAvailability = recalculateAvailabilityForState(availability, upstreamChanged);
    for (const s of [1, 2, 3, 4, 5, 6] as Step[]) {
      const validationError = validateStep(s, {
        workStudy,
        responsibilities,
        hasNoResponsibilities,
        sleepRecovery,
        availability: finalAvailability,
        sustainable,
        multitasking,
      });
      if (validationError) {
        setError(validationError);
        setStep(s);
        return;
      }
    }
    setError('');
    if (previewMode) {
      setError('Dev preview is read-only. Changes are not saved.');
      return;
    }
    setIsCompleting(true);
    try {
      setAvailability(finalAvailability);
      setUpstreamChanged(false);
      await saveCompletedRecord(finalAvailability);
      await updateOnboardingStage(userId, 3);
      router.replace('/(onboarding)/capacity-evaluation' as unknown as Parameters<typeof router.replace>[0]);
    } catch (e) {
      console.error('Capacity assessment complete error:', e);
      setError('We could not save your completed assessment. Please try again.');
    } finally {
      setIsCompleting(false);
    }
  };

  if (isLoading) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator color={colors.primary} />
        <Text style={{ color: colors.textSecondary, marginTop: spacing.md }}>Loading assessment...</Text>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <KeyboardAwareScrollView
        enableOnAndroid
        extraScrollHeight={30}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          padding: spacing['2xl'],
          paddingTop: spacing['3xl'],
          paddingBottom:
            spacing['5xl'] +
            Math.max(insets.bottom, spacing['5xl']) +
            spacing['3xl'],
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
            <Text style={{ color: colors.warning, fontWeight: '700' }}>
              {ONBOARDING_PREVIEW_BANNER}
            </Text>
          </View>
        ) : null}
        <Text style={{ color: colors.text, fontSize: typography.fontSize['3xl'], lineHeight: typography.lineHeight['3xl'], fontWeight: '700' }}>
          Capacity Assessment
        </Text>
        <Text style={{ color: colors.textSecondary, fontSize: typography.fontSize.md, lineHeight: typography.lineHeight.md, marginTop: spacing.sm }}>
          Help Elixer understand your real weekly patterns so it can plan personal development realistically.
        </Text>
        <Text style={{ color: colors.primary, fontSize: typography.fontSize.sm, fontWeight: '700', marginTop: spacing.lg, marginBottom: spacing.lg }}>
          Question {step} of 6
        </Text>

        {step === 1 ? (
          <QuestionCard
            title={STEP_TITLES[1]}
            description="What does your typical work/study schedule look like across the week? Add fixed or variable commitments, apply them to multiple days, and customise each day independently."
          >
            <WorkStudyQuestion value={workStudy} onChange={changeWorkStudy} />
          </QuestionCard>
        ) : null}

        {step === 2 ? (
          <QuestionCard
            title={STEP_TITLES[2]}
            description="What recurring responsibilities do you handle outside work/study? Include household, family, caregiving, commuting or other responsibilities."
          >
            <ResponsibilitiesQuestion
              value={responsibilities}
              hasNone={hasNoResponsibilities}
              onChange={changeResponsibilities}
              onHasNoneChange={changeHasNoResponsibilities}
            />
          </QuestionCard>
        ) : null}

        {step === 3 ? (
          <QuestionCard
            title={STEP_TITLES[3]}
            description="What does your typical sleep and recovery schedule look like across the week? Sleep and recovery are protected time."
          >
            <SleepRecoveryEnergyQuestion value={sleepRecovery} onChange={changeSleepRecovery} />
          </QuestionCard>
        ) : null}

        {step === 4 ? (
          <QuestionCard
            title={STEP_TITLES[4]}
            description="How much genuinely usable free time do you have in a typical week? Elixer calculates it from your earlier answers."
          >
            <AvailableTimeQuestion value={availability} />
          </QuestionCard>
        ) : null}

        {step === 5 ? (
          <QuestionCard
            title={STEP_TITLES[5]}
            description="Review your automatically calculated sustainable additional workload. It is based only on your confirmed available time."
          >
            <SustainableWorkloadQuestion
              value={sustainableForDisplay}
              sustainableMinutes={sustainabilityEstimate.ok ? sustainabilityEstimate.sustainableMinutes : null}
              onChange={setSustainable}
            />
          </QuestionCard>
        ) : null}

        {step === 6 ? (
          <QuestionCard
            title={STEP_TITLES[6]}
            description="On a scale of 1–10, how well do you perform when handling multiple tasks or responsibilities in real life?"
          >
            <MultitaskingQuestion value={multitasking} onChange={(v) => setMultitasking(v)} />
          </QuestionCard>
        ) : null}

        {error ? (
          <View style={{ backgroundColor: colors.surface, borderColor: colors.error, borderWidth: 1, borderRadius: radius.md, padding: spacing.md, marginBottom: spacing.lg }}>
            <Text style={{ color: colors.error, fontSize: typography.fontSize.sm }}>{error}</Text>
          </View>
        ) : null}

        <View style={{ gap: spacing.md }}>
          <View style={styles.navRow}>
            <Pressable
              onPress={goBack}
              disabled={!canGoBack || isSavingDraft || isCompleting}
              style={[styles.secondaryButton, { borderColor: colors.border, borderRadius: radius.lg, padding: spacing.lg, opacity: !canGoBack ? 0.5 : 1 }]}
            >
              <Text style={{ color: colors.text, fontWeight: '600', textAlign: 'center' }}>Back</Text>
            </Pressable>

            {canGoNext ? (
              <Pressable
                onPress={goNext}
                disabled={isSavingDraft || isCompleting}
                style={[styles.secondaryButton, { borderColor: colors.primary, borderRadius: radius.lg, padding: spacing.lg }]}
              >
                <Text style={{ color: colors.primary, fontWeight: '700', textAlign: 'center' }}>Next</Text>
              </Pressable>
            ) : (
              <View style={{ flex: 1 }} />
            )}
          </View>

          <Pressable
            onPress={() => void saveDraft()}
            disabled={isSavingDraft || isCompleting}
            style={[styles.secondaryButton, { borderColor: colors.border, borderRadius: radius.lg, padding: spacing.lg, opacity: isSavingDraft ? 0.7 : 1 }]}
          >
            {isSavingDraft ? <ActivityIndicator color={colors.primary} /> : <Text style={{ color: colors.text, fontWeight: '600', textAlign: 'center' }}>{loadedStatus === 'completed' ? 'Save as draft (mark incomplete)' : 'Save draft'}</Text>}
          </Pressable>
          {loadedStatus === 'completed' ? (
            <Text style={{ color: colors.textSecondary, fontSize: typography.fontSize.xs, lineHeight: typography.lineHeight.xs }}>
              Saving as draft will mark this assessment incomplete until you complete it again.
            </Text>
          ) : null}

          {step === 6 ? (
            <GradientButton title={isCompleting ? 'Saving...' : loadedStatus === 'completed' ? 'Save completed assessment' : 'Complete assessment'} onPress={() => void completeAssessment()} disabled={isCompleting || isSavingDraft} loading={isCompleting} />
          ) : null}
        </View>
      </KeyboardAwareScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  navRow: { flexDirection: 'row', gap: 12 },
  secondaryButton: { flex: 1, borderWidth: 1 },
});
