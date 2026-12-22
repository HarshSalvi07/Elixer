import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  rows: [] as Array<Record<string, unknown>>,
  filters: [] as Array<(row: Record<string, unknown>) => boolean>,
  upsertCalls: [] as Array<{ rows: Array<Record<string, unknown>>; options: unknown }>,
}));

vi.mock('@/lib/supabase/client', () => ({
  supabase: {
    from: (table: string) => {
      if (table !== 'user_poi_workload_inputs') {
        throw new Error(`Unexpected table ${table}`);
      }
      const filters: Array<(row: Record<string, unknown>) => boolean> = [];
      const chain = {
        select: () => chain,
        eq: (column: string, value: unknown) => {
          filters.push((row) => row[column] === value);
          return chain;
        },
        upsert: (
          rows: Array<Record<string, unknown>>,
          options: unknown,
        ) => {
          mocks.upsertCalls.push({ rows, options });
          return Promise.resolve({ error: null });
        },
        then: (
          onFulfilled?: (value: unknown) => unknown,
          onRejected?: (reason: unknown) => unknown,
        ) =>
          Promise.resolve({
            data: mocks.rows.filter((row) => filters.every((filter) => filter(row))),
            error: null,
          }).then(onFulfilled, onRejected),
      };
      return chain;
    },
  },
}));

import {
  getUserPoiWorkloadInputs,
  getUserPoiWorkloadSchedule,
  upsertUserPoiWorkloadInputs,
  upsertUserPoiWorkloadSchedule,
} from '@/services/capacity-evaluation/userPoiWorkloadInputs.service';
import {
  WORKLOAD_SCHEDULE_DAY_KEYS,
  WORKLOAD_SCHEDULE_MINUTES_KEY,
  type WorkloadScheduleDraft,
} from '@/services/capacity-evaluation/workloadScheduleEditing';

const NOW = '2026-12-14T14:00:00.000Z';
const DAYS = ['monday', 'wednesday', 'friday'] as const;

function makeRow(overrides: Record<string, unknown>) {
  return {
    user_id: 'user-1',
    poi_id: 'poi-diet',
    input_key: 'sessionsPerWeek',
    input_kind: 'non_negative_integer',
    value_text: null,
    value_number: 2,
    value_boolean: null,
    rule_key: null,
    rule_version: null,
    created_at: NOW,
    updated_at: NOW,
    ...overrides,
  };
}

function makeScheduleRows(minutes = 90) {
  return [
    makeRow({
      input_key: WORKLOAD_SCHEDULE_MINUTES_KEY,
      input_kind: 'non_negative_integer',
      value_number: minutes,
    }),
    ...Object.entries(WORKLOAD_SCHEDULE_DAY_KEYS).map(([day, key]) =>
      makeRow({
        input_key: key,
        input_kind: 'boolean',
        value_number: null,
        value_boolean: DAYS.includes(day as (typeof DAYS)[number]),
      }),
    ),
  ];
}

const schedule: WorkloadScheduleDraft = {
  minutesPerOccurrence: 90,
  days: ['monday', 'wednesday', 'friday'],
  touched: true,
};

describe('user POI workload input schedule persistence', () => {
  beforeEach(() => {
    mocks.rows = [makeRow({}), ...makeScheduleRows()];
    mocks.upsertCalls = [];
  });

  it('excludes reserved schedule rows from estimator-facing reads', async () => {
    const records = await getUserPoiWorkloadInputs('user-1', 'poi-diet');

    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      inputKey: 'sessionsPerWeek',
      value: 2,
    });
  });

  it('loads complete matching schedule metadata as an untouched draft', async () => {
    mocks.rows = [...makeScheduleRows(), makeRow({})];

    await expect(
      getUserPoiWorkloadSchedule({
        userId: 'user-1',
        poiId: 'poi-diet',
        expectedWeeklyMinutes: 270,
      }),
    ).resolves.toEqual({
      minutesPerOccurrence: 90,
      days: ['monday', 'wednesday', 'friday'],
      touched: false,
    });

    await expect(
      getUserPoiWorkloadSchedule({
        userId: 'user-1',
        poiId: 'poi-diet',
        expectedWeeklyMinutes: 271,
      }),
    ).resolves.toBeNull();
  });

  it('writes all eight reserved schedule rows in one upsert', async () => {
    await upsertUserPoiWorkloadSchedule({
      userId: 'user-1',
      poiId: 'poi-diet',
      schedule,
    });

    expect(mocks.upsertCalls).toHaveLength(1);
    expect(mocks.upsertCalls[0].rows).toHaveLength(8);
    expect(mocks.upsertCalls[0].options).toEqual({
      onConflict: 'user_id,poi_id,input_key',
    });
    expect(
      mocks.upsertCalls[0].rows.find(
        (row) => row.input_key === WORKLOAD_SCHEDULE_MINUTES_KEY,
      ),
    ).toMatchObject({
      value_number: 90,
      input_kind: 'non_negative_integer',
      rule_key: null,
      rule_version: null,
    });
    expect(
      mocks.upsertCalls[0].rows.filter(
        (row) => row.input_kind === 'boolean' && row.value_boolean === true,
      ),
    ).toHaveLength(3);
  });

  it('prevents estimator-facing writes from using reserved schedule keys', async () => {
    const entry = {
      poiId: 'poi-diet',
      inputKey: WORKLOAD_SCHEDULE_MINUTES_KEY,
      inputKind: 'non_negative_integer' as const,
      value: 90,
      ruleKey: null,
      ruleVersion: null,
      createdAt: null,
      updatedAt: null,
      spec: {
        key: WORKLOAD_SCHEDULE_MINUTES_KEY,
        label: 'Minutes',
        kind: 'non_negative_integer' as const,
        min: 0,
        max: 1440,
      },
    };

    await expect(
      upsertUserPoiWorkloadInputs({
        userId: 'user-1',
        poiId: 'poi-diet',
        entries: [entry],
      }),
    ).rejects.toThrow(/reserved/i);
    expect(mocks.upsertCalls).toEqual([]);
  });
});
