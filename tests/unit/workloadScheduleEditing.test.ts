import { describe, expect, it } from 'vitest';

import {
  MAX_WORKLOAD_SCHEDULE_MINUTES_PER_OCCURRENCE,
  WORKLOAD_SCHEDULE_DAY_KEYS,
  WORKLOAD_SCHEDULE_KEYS,
  WORKLOAD_SCHEDULE_MINUTES_KEY,
  buildWorkloadScheduleInputEntries,
  formatWorkloadScheduleSummary,
  isReservedWorkloadScheduleInputKey,
  parseStoredWorkloadSchedule,
  validateWorkloadScheduleDraft,
  type WorkloadScheduleDraft,
} from '@/services/capacity-evaluation/workloadScheduleEditing';
import { mapWorkloadInputEntryToPersistenceRow } from '@/services/capacity-evaluation/workloadEstimationPersistence';
import type { WorkloadInputRecord } from '@/services/capacity-evaluation/workloadEstimationPersistence.types';
import { buildEditedUserPoiWorkloadEstimates } from '@/services/capacity-evaluation/userPoiWorkloadEstimateEditing';
import type { UserPoiWorkloadEstimateUpsertInput } from '@/services/capacity-evaluation/capacityEvaluation.types';
import type { UserPoiSelectionWithCatalogue } from '@/services/poi/poi.types';

const NOW = '2026-12-14T14:00:00.000Z';

function makeSelection(poiId = 'poi-diet', name = 'Diet'): UserPoiSelectionWithCatalogue {
  return {
    id: `selection-${poiId}`,
    user_id: 'user-1',
    poi_id: poiId,
    baseline: null,
    target: null,
    priority: 'high',
    status: 'selected',
    created_at: NOW,
    updated_at: NOW,
    poi_catalogue: {
      id: poiId,
      name,
      description: '',
      category: 'test',
      is_active: true,
      created_at: NOW,
      updated_at: NOW,
    },
  };
}

function makeEstimate(
  poiId: string,
  minutes: number,
  overrides: Partial<UserPoiWorkloadEstimateUpsertInput> = {},
): UserPoiWorkloadEstimateUpsertInput {
  return {
    poi_id: poiId,
    original_weekly_minutes: minutes,
    adjusted_weekly_minutes: minutes,
    is_user_adjusted: false,
    suggestion: null,
    existingCommitment: null,
    ...overrides,
  };
}

function makeRecord(
  inputKey: string,
  inputKind: WorkloadInputRecord['inputKind'],
  value: WorkloadInputRecord['value'],
): WorkloadInputRecord {
  return {
    poiId: 'poi-diet',
    inputKey,
    inputKind,
    value,
    ruleKey: null,
    ruleVersion: null,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function makeStoredRecords(overrides: Partial<Record<string, WorkloadInputRecord['value']>> = {}) {
  const days = ['monday', 'wednesday', 'friday'] as const;
  const records = [
    makeRecord(
      WORKLOAD_SCHEDULE_MINUTES_KEY,
      'non_negative_integer',
      overrides[WORKLOAD_SCHEDULE_MINUTES_KEY] ?? 90,
    ),
    ...Object.entries(WORKLOAD_SCHEDULE_DAY_KEYS).map(([day, key]) =>
      makeRecord(key, 'boolean', overrides[key] ?? days.includes(day as (typeof days)[number])),
    ),
  ];
  return records;
}

describe('Phase 4 workload schedule editing', () => {
  it('preserves blank versus explicit zero and requires a day', () => {
    expect(
      validateWorkloadScheduleDraft({
        minutesPerOccurrence: null,
        days: ['monday'],
        touched: true,
      }),
    ).toMatchObject({ ok: false });

    expect(
      validateWorkloadScheduleDraft({
        minutesPerOccurrence: 0,
        days: [],
        touched: true,
      }),
    ).toMatchObject({ ok: false });

    expect(
      validateWorkloadScheduleDraft({
        minutesPerOccurrence: 0,
        days: ['monday'],
        touched: true,
      }),
    ).toMatchObject({
      ok: true,
      minutesPerOccurrence: 0,
      weeklyMinutes: 0,
    });
  });

  it('derives weekly minutes from minutes per occurrence and unique selected days', () => {
    expect(
      validateWorkloadScheduleDraft({
        minutesPerOccurrence: 90,
        days: ['friday', 'monday', 'wednesday', 'monday'],
        touched: true,
      }),
    ).toEqual({
      ok: true,
      minutesPerOccurrence: 90,
      days: ['monday', 'wednesday', 'friday'],
      weeklyMinutes: 270,
    });

    expect(
      validateWorkloadScheduleDraft({
        minutesPerOccurrence: MAX_WORKLOAD_SCHEDULE_MINUTES_PER_OCCURRENCE,
        days: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
        touched: true,
      }),
    ).toMatchObject({ ok: true, weeklyMinutes: 10080 });
  });

  it('rejects invalid durations', () => {
    for (const minutesPerOccurrence of [-1, 1441, 1.5, Number.NaN]) {
      expect(
        validateWorkloadScheduleDraft({
          minutesPerOccurrence,
          days: ['monday'],
          touched: true,
        }),
      ).toMatchObject({ ok: false });
    }
  });

  it('formats readable summaries without changing the stored values', () => {
    expect(
      formatWorkloadScheduleSummary({
        minutesPerOccurrence: 90,
        days: ['monday', 'wednesday', 'friday'],
        touched: true,
      }),
    ).toBe('1 hr 30 min × Mon, Wed, Fri = 4 hr 30 min per week');

    expect(
      formatWorkloadScheduleSummary({
        minutesPerOccurrence: 0,
        days: ['monday'],
        touched: true,
      }),
    ).toBe('0 min × Mon = 0 min per week');

    expect(
      formatWorkloadScheduleSummary({
        minutesPerOccurrence: null,
        days: ['monday'],
        touched: true,
      }),
    ).toBeNull();
  });

  it('builds all eight reserved rows and maps them to integer and boolean columns', () => {
    const entries = buildWorkloadScheduleInputEntries({
      poiId: 'poi-diet',
      schedule: {
        minutesPerOccurrence: 90,
        days: ['monday', 'wednesday', 'friday'],
        touched: true,
      },
    });

    expect(entries).toHaveLength(8);
    expect(entries.map((entry) => entry.inputKey)).toEqual([...WORKLOAD_SCHEDULE_KEYS]);
    expect(entries.every((entry) => entry.ruleKey === null && entry.ruleVersion === null)).toBe(true);
    expect(isReservedWorkloadScheduleInputKey(WORKLOAD_SCHEDULE_MINUTES_KEY)).toBe(true);
    expect(isReservedWorkloadScheduleInputKey('sessionsPerWeek')).toBe(false);

    const rows = entries.map((entry) =>
      mapWorkloadInputEntryToPersistenceRow({
        userId: 'user-1',
        entry: { ...entry, poiId: 'poi-diet' },
      }),
    );
    expect(rows[0]).toMatchObject({
      input_key: WORKLOAD_SCHEDULE_MINUTES_KEY,
      input_kind: 'non_negative_integer',
      value_number: 90,
      value_boolean: null,
      rule_key: null,
      rule_version: null,
    });
    expect(rows.slice(1)).toHaveLength(7);
    expect(rows.slice(1).every((row) => row.input_kind === 'boolean' && row.rule_key === null)).toBe(
      true,
    );
    expect(rows.slice(1).filter((row) => row.value_boolean === true)).toHaveLength(3);
  });

  it('rejects invalid schedules before building persistence rows', () => {
    expect(() =>
      buildWorkloadScheduleInputEntries({
        poiId: 'poi-diet',
        schedule: {
          minutesPerOccurrence: null,
          days: ['monday'],
          touched: true,
        },
      }),
    ).toThrow();
  });

  it('parses only complete schedule metadata that matches the saved weekly estimate', () => {
    const parsed = parseStoredWorkloadSchedule({
      records: makeStoredRecords(),
      expectedWeeklyMinutes: 270,
    });

    expect(parsed).toEqual({
      minutesPerOccurrence: 90,
      days: ['monday', 'wednesday', 'friday'],
      touched: false,
    });

    expect(
      parseStoredWorkloadSchedule({
        records: makeStoredRecords(),
        expectedWeeklyMinutes: 271,
      }),
    ).toBeNull();
  });

  it('rejects partial, invalid, or zero-day schedule metadata instead of inferring a legacy schedule', () => {
    const complete = makeStoredRecords();

    expect(
      parseStoredWorkloadSchedule({
        records: complete.slice(0, 7),
        expectedWeeklyMinutes: 270,
      }),
    ).toBeNull();

    expect(
      parseStoredWorkloadSchedule({
        records: complete.map((record) =>
          record.inputKey === WORKLOAD_SCHEDULE_MINUTES_KEY
            ? { ...record, inputKind: 'boolean' as const }
            : record,
        ),
        expectedWeeklyMinutes: 270,
      }),
    ).toBeNull();

    expect(
      parseStoredWorkloadSchedule({
        records: makeStoredRecords({
          [WORKLOAD_SCHEDULE_MINUTES_KEY]: 1441,
        }),
        expectedWeeklyMinutes: 1441,
      }),
    ).toBeNull();

    expect(
      parseStoredWorkloadSchedule({
        records: makeStoredRecords({
          [WORKLOAD_SCHEDULE_DAY_KEYS.monday]: false,
          [WORKLOAD_SCHEDULE_DAY_KEYS.wednesday]: false,
          [WORKLOAD_SCHEDULE_DAY_KEYS.friday]: false,
        }),
        expectedWeeklyMinutes: 0,
      }),
    ).toBeNull();

    expect(
      parseStoredWorkloadSchedule({
        records: [
          ...complete,
          makeRecord('__schedule.unknown', 'boolean', true),
        ],
        expectedWeeklyMinutes: 270,
      }),
    ).toBeNull();
  });

  it('ignores unrelated estimator inputs while parsing reserved schedule rows', () => {
    const parsed = parseStoredWorkloadSchedule({
      records: [
        ...makeStoredRecords(),
        makeRecord('sessionsPerWeek', 'non_negative_integer', 2),
      ],
      expectedWeeklyMinutes: 270,
    });

    expect(parsed).toMatchObject({
      minutesPerOccurrence: 90,
      days: ['monday', 'wednesday', 'friday'],
      touched: false,
    });
  });

  it('overrides legacy hour drafts with a touched weekly schedule', () => {
    const edited = buildEditedUserPoiWorkloadEstimates({
      provisionalSelections: [makeSelection()],
      estimates: [makeEstimate('poi-diet', 180)],
      hourDrafts: { 'poi-diet': '3' },
      scheduleDrafts: {
        'poi-diet': {
          minutesPerOccurrence: 90,
          days: ['monday', 'wednesday', 'friday'],
          touched: true,
        },
      },
      confirmedAt: NOW,
    });

    expect(edited.error).toBeNull();
    expect(edited.estimates[0]).toMatchObject({
      original_weekly_minutes: 180,
      adjusted_weekly_minutes: 270,
      is_user_adjusted: true,
      commitment: {
        source: 'direct_user_entry',
        weeklyMinutes: 270,
        isUserAdjusted: true,
      },
    });
  });

  it('creates a new direct schedule commitment including an explicit zero', () => {
    const positive = buildEditedUserPoiWorkloadEstimates({
      provisionalSelections: [makeSelection()],
      estimates: [],
      hourDrafts: {},
      scheduleDrafts: {
        'poi-diet': {
          minutesPerOccurrence: 90,
          days: ['monday', 'wednesday', 'friday'],
          touched: true,
        },
      },
      confirmedAt: NOW,
    });
    expect(positive.error).toBeNull();
    expect(positive.estimates[0]).toMatchObject({
      original_weekly_minutes: 270,
      adjusted_weekly_minutes: 270,
      is_user_adjusted: false,
      commitment: {
        source: 'direct_user_entry',
        weeklyMinutes: 270,
        isUserAdjusted: false,
      },
    });

    const zero = buildEditedUserPoiWorkloadEstimates({
      provisionalSelections: [makeSelection()],
      estimates: [],
      hourDrafts: {},
      scheduleDrafts: {
        'poi-diet': {
          minutesPerOccurrence: 0,
          days: ['monday'],
          touched: true,
        },
      },
      confirmedAt: NOW,
    });
    expect(zero.error).toBeNull();
    expect(zero.estimates[0]).toMatchObject({
      original_weekly_minutes: 0,
      adjusted_weekly_minutes: 0,
    });
  });

  it('rejects an incomplete touched schedule before building estimates', () => {
    const invalidSchedules: WorkloadScheduleDraft[] = [
      { minutesPerOccurrence: null, days: ['monday'], touched: true },
      { minutesPerOccurrence: 90, days: [], touched: true },
    ];
    for (const schedule of invalidSchedules) {
      const edited = buildEditedUserPoiWorkloadEstimates({
        provisionalSelections: [makeSelection()],
        estimates: [makeEstimate('poi-diet', 180)],
        hourDrafts: { 'poi-diet': '3' },
        scheduleDrafts: { 'poi-diet': schedule },
        confirmedAt: NOW,
      });
      expect(edited.estimates).toEqual([]);
      expect(edited.error).toMatch(/Diet|day|duration/i);
    }
  });

  it('keeps legacy estimates without schedule metadata usable from hour drafts', () => {
    const edited = buildEditedUserPoiWorkloadEstimates({
      provisionalSelections: [makeSelection()],
      estimates: [makeEstimate('poi-diet', 180)],
      hourDrafts: { 'poi-diet': '3' },
      scheduleDrafts: {},
      confirmedAt: NOW,
    });

    expect(edited.error).toBeNull();
    expect(edited.estimates[0]).toMatchObject({
      original_weekly_minutes: 180,
      adjusted_weekly_minutes: 180,
      is_user_adjusted: false,
      commitment: {
        source: 'legacy_unadjusted',
        weeklyMinutes: 180,
        isUserAdjusted: false,
      },
    });
  });
});
