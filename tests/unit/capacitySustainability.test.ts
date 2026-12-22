import { describe, expect, it } from 'vitest';

import { normalizeSustainableHoursToMinutes } from '@/services/capacity-evaluation/capacityNormalization';
import {
  applyAutomaticSustainability,
  buildCapacityAssessmentInput,
  calculateSustainableEstimate,
  PROTECTED_DISCRETIONARY_RESERVE_MINUTES,
} from '@/services/capacity/capacity.sustainability';
import { minutesToHoursLabel } from '@/services/capacity/capacity.time';
import type {
  AvailabilityAssessment,
  CapacityAssessmentInput,
  SustainableWorkload,
} from '@/services/capacity/capacity.types';

function availability(confirmedWeeklyMinutes: number | null): AvailabilityAssessment {
  return {
    calculatedWeeklyMinutes: confirmedWeeklyMinutes,
    confirmedWeeklyMinutes,
    isUserAdjusted: false,
    breakdown: null,
    notes: '',
  };
}

function assessmentInput(
  confirmedWeeklyMinutes: number | null,
  overrides: Partial<CapacityAssessmentInput> = {},
): CapacityAssessmentInput {
  return {
    status: 'completed',
    timezone: null,
    work_study_commitments: [],
    essential_responsibilities: [],
    sleep_recovery_energy: {
      sleepByDay: {} as CapacityAssessmentInput['sleep_recovery_energy']['sleepByDay'],
      recoveryMinutesPerDay: '60',
      recoveryActivities: '',
      energy: { morning: 'high', afternoon: 'medium', evening: 'variable', night: 'low' },
    },
    availability: availability(confirmedWeeklyMinutes),
    sustainable_workload: { additionalWeeklyHours: '', sustainabilityRating: 'sustainable' },
    multitasking_rating: 8,
    completed_at: '2026-12-12T12:10:24.974Z',
    ...overrides,
  };
}

describe('automatic Phase 3 sustainability', () => {
  it('uses the approved 840-minute protected discretionary reserve', () => {
    expect(PROTECTED_DISCRETIONARY_RESERVE_MINUTES).toBe(840);
  });

  it.each([
    [0, 0],
    [839, 0],
    [840, 0],
    [841, 1],
  ])('calculates T=%i as U=%i', (confirmed, expected) => {
    const result = calculateSustainableEstimate(confirmed);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.confirmedAvailableMinutes).toBe(confirmed);
    expect(result.sustainableMinutes).toBe(expected);
  });

  it('calculates the documented 4,525-minute example as 3,685 minutes (61h 25m)', () => {
    const result = calculateSustainableEstimate(4525);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.sustainableMinutes).toBe(3685);
    expect(minutesToHoursLabel(result.sustainableMinutes)).toBe('61h 25m');
    expect(normalizeSustainableHoursToMinutes(result.additionalWeeklyHours)).toBe(3685);
  });

  it.each([
    ['missing', null],
    ['undefined', undefined],
    ['negative', -1],
    ['fractional', 4525.5],
    ['NaN', Number.NaN],
    ['positive infinity', Number.POSITIVE_INFINITY],
    ['string', '4525'],
  ])('rejects %s confirmed availability', (_label, input) => {
    const result = calculateSustainableEstimate(input);

    expect(result.ok).toBe(false);
  });

  it('round-trips every valid weekly minute value through the stored hours field', () => {
    for (let confirmed = 0; confirmed <= 7 * 24 * 60; confirmed += 1) {
      const result = calculateSustainableEstimate(confirmed);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(normalizeSustainableHoursToMinutes(result.additionalWeeklyHours)).toBe(
        result.sustainableMinutes,
      );
    }
  });

  it('recalculates automatically when confirmed availability changes', () => {
    const original = applyAutomaticSustainability(assessmentInput(4525));
    const updated = applyAutomaticSustainability({
      ...original,
      availability: availability(2000),
    });

    expect(normalizeSustainableHoursToMinutes(original.sustainable_workload.additionalWeeklyHours)).toBe(
      3685,
    );
    expect(normalizeSustainableHoursToMinutes(updated.sustainable_workload.additionalWeeklyHours)).toBe(
      1160,
    );
  });

  it('leaves energy patterns, multitasking and sustainability ratings out of U', () => {
    const baseline = applyAutomaticSustainability(assessmentInput(4525));
    const changedEnergy = applyAutomaticSustainability(
      assessmentInput(4525, {
        sleep_recovery_energy: {
          ...assessmentInput(4525).sleep_recovery_energy,
          energy: { morning: 'low', afternoon: 'fatigued', evening: 'low', night: 'variable' },
        },
        multitasking_rating: 1,
        sustainable_workload: {
          additionalWeeklyHours: '999',
          sustainabilityRating: 'not_sustainable',
        },
      }),
    );

    expect(changedEnergy.sustainable_workload.additionalWeeklyHours).toBe(
      baseline.sustainable_workload.additionalWeeklyHours,
    );
    expect(changedEnergy.sustainable_workload.sustainabilityRating).toBe('not_sustainable');
    expect(changedEnergy.multitasking_rating).toBe(1);
    expect(changedEnergy.sleep_recovery_energy.energy.morning).toBe('low');
  });

  it('preserves the assessment structure while replacing a stale manual hour value', () => {
    const current = assessmentInput(4525, {
      sustainable_workload: {
        additionalWeeklyHours: '7',
        sustainabilityRating: 'sustainable',
      } satisfies SustainableWorkload,
    });

    const updated = applyAutomaticSustainability(current);

    expect(updated.status).toBe('completed');
    expect(updated.completed_at).toBe(current.completed_at);
    expect(updated.availability).toBe(current.availability);
    expect(updated.sustainable_workload.sustainabilityRating).toBe('sustainable');
    expect(normalizeSustainableHoursToMinutes(updated.sustainable_workload.additionalWeeklyHours)).toBe(
      3685,
    );
  });

  it('preserves the existing timezone when saving a completed assessment', () => {
    const existing = assessmentInput(4525, { timezone: 'Asia/Kolkata' });

    const payload = buildCapacityAssessmentInput({
      timezone: existing.timezone,
      workStudy: existing.work_study_commitments,
      responsibilities: existing.essential_responsibilities,
      sleepRecovery: existing.sleep_recovery_energy,
      availability: existing.availability,
      sustainable: existing.sustainable_workload,
      multitasking: existing.multitasking_rating,
    });
    const completedSave = {
      ...payload,
      status: 'completed' as const,
      completed_at: existing.completed_at,
    };

    expect(completedSave.timezone).toBe('Asia/Kolkata');
    expect(completedSave.availability).toBe(existing.availability);
    expect(completedSave.sustainable_workload.sustainabilityRating).toBe('sustainable');
    expect(
      normalizeSustainableHoursToMinutes(completedSave.sustainable_workload.additionalWeeklyHours),
    ).toBe(3685);
  });

  it('keeps timezone null when the existing assessment has no timezone', () => {
    const existing = assessmentInput(4525, { timezone: null });

    const payload = buildCapacityAssessmentInput({
      timezone: existing.timezone,
      workStudy: existing.work_study_commitments,
      responsibilities: existing.essential_responsibilities,
      sleepRecovery: existing.sleep_recovery_energy,
      availability: existing.availability,
      sustainable: existing.sustainable_workload,
      multitasking: existing.multitasking_rating,
    });

    expect(payload.timezone).toBeNull();
  });

  it('clears the calculated hour field when availability is invalid', () => {
    const updated = applyAutomaticSustainability(
      assessmentInput(4525, {
        availability: availability(null),
        sustainable_workload: {
          additionalWeeklyHours: '7',
          sustainabilityRating: 'sustainable',
        },
      }),
    );

    expect(updated.sustainable_workload).toEqual({
      additionalWeeklyHours: '',
      sustainabilityRating: 'sustainable',
    });
  });
});
