import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
}));

vi.mock('@/lib/supabase/client', () => ({
  supabase: { from: mocks.from },
}));

import {
  getCapacityEvaluationWorkspace,
  upsertCapacityEvaluationWorkspace,
} from '@/services/capacity-evaluation/capacityEvaluationWorkspace.service';
import type { CapacityEvaluationWorkspace } from '@/services/capacity-evaluation/capacityEvaluation.types';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const UPDATED_AT = '2026-12-14T13:00:00.000Z';

function makeWorkspaceInput(
  overrides: Partial<CapacityEvaluationWorkspace> = {},
): Omit<CapacityEvaluationWorkspace, 'user_id' | 'created_at' | 'updated_at'> {
  return {
    status: 'ready',
    capacity_assessment_updated_at: '2026-12-14T12:00:00.000Z',
    poi_selection_fingerprint: '{"v":2,"items":[]}',
    time_availability_minutes: 1200,
    sustainable_commitment_cap_minutes: 600,
    usable_capacity_minutes: 1200,
    spare_reserve_minutes: 840,
    effective_capacity_minutes: 360,
    recommended_poi_ids: ['poi-a'],
    user_selected_poi_ids: ['poi-a'],
    deferred_poi_ids: [],
    evaluation_result: { status: 'ready' },
    last_evaluated_at: UPDATED_AT,
    ...overrides,
  };
}

let capturedUpsert: Record<string, unknown> | null = null;
let upsertResult: { data: unknown; error: unknown };
let selectResult: { data: unknown; error: unknown };

function installSupabaseMock(): void {
  mocks.from.mockImplementation(() => {
    const chain: Record<string, unknown> = {};
    chain.select = vi.fn(() => chain);
    chain.eq = vi.fn(() => chain);
    chain.upsert = vi.fn((payload: Record<string, unknown>) => {
      capturedUpsert = payload;
      return chain;
    });
    chain.single = vi.fn(() => Promise.resolve(upsertResult));
    chain.maybeSingle = vi.fn(() => Promise.resolve(selectResult));
    return chain;
  });
}

function savedRow(input: Omit<CapacityEvaluationWorkspace, 'user_id' | 'created_at' | 'updated_at'>) {
  return {
    user_id: USER_ID,
    ...input,
    created_at: UPDATED_AT,
    updated_at: UPDATED_AT,
  };
}

describe('capacityEvaluationWorkspace.service automatic reserve validation', () => {
  beforeEach(() => {
    capturedUpsert = null;
    upsertResult = { data: null, error: null };
    selectResult = { data: null, error: null };
    mocks.from.mockReset();
    installSupabaseMock();
  });

  it('accepts automatic R and B for the confirmed availability T', async () => {
    const input = makeWorkspaceInput({
      time_availability_minutes: 1200,
      sustainable_commitment_cap_minutes: 600,
      usable_capacity_minutes: 1200,
      spare_reserve_minutes: 840,
      effective_capacity_minutes: 360,
    });
    upsertResult = { data: savedRow(input), error: null };

    const saved = await upsertCapacityEvaluationWorkspace(USER_ID, input);

    expect(saved.usable_capacity_minutes).toBe(1200);
    expect(saved.sustainable_commitment_cap_minutes).toBe(600);
    expect(saved.spare_reserve_minutes).toBe(840);
    expect(saved.effective_capacity_minutes).toBe(360);
    expect(capturedUpsert).toMatchObject({
      user_id: USER_ID,
      time_availability_minutes: 1200,
      sustainable_commitment_cap_minutes: 600,
      usable_capacity_minutes: 1200,
      spare_reserve_minutes: 840,
      effective_capacity_minutes: 360,
    });
  });

  it('rejects a workspace whose usable capacity does not equal confirmed availability T', async () => {
    const input = makeWorkspaceInput({
      time_availability_minutes: 1200,
      sustainable_commitment_cap_minutes: 600,
      usable_capacity_minutes: 600,
      spare_reserve_minutes: 840,
      effective_capacity_minutes: 360,
    });

    await expect(upsertCapacityEvaluationWorkspace(USER_ID, input)).rejects.toThrow(
      /usable_capacity_minutes must equal time_availability_minutes/,
    );
    expect(capturedUpsert).toBeNull();
  });

  it('rejects a manually overridden reserve instead of accepting R = 0 or a custom value', async () => {
    const input = makeWorkspaceInput({
      time_availability_minutes: 1200,
      sustainable_commitment_cap_minutes: 600,
      usable_capacity_minutes: 1200,
      spare_reserve_minutes: 60,
      effective_capacity_minutes: 1140,
    });

    await expect(upsertCapacityEvaluationWorkspace(USER_ID, input)).rejects.toThrow(
      /automatic protected reserve/,
    );
    expect(capturedUpsert).toBeNull();
  });

  it('rejects a workspace whose effective capacity does not equal T minus automatic R', async () => {
    const input = makeWorkspaceInput({
      time_availability_minutes: 1200,
      sustainable_commitment_cap_minutes: 600,
      usable_capacity_minutes: 1200,
      spare_reserve_minutes: 840,
      effective_capacity_minutes: 500,
    });

    await expect(upsertCapacityEvaluationWorkspace(USER_ID, input)).rejects.toThrow(
      /effective_capacity_minutes must equal usable_capacity_minutes minus spare_reserve_minutes/,
    );
    expect(capturedUpsert).toBeNull();
  });

  it('rejects R greater than T for T below the protected reserve', async () => {
    const input = makeWorkspaceInput({
      time_availability_minutes: 600,
      sustainable_commitment_cap_minutes: 0,
      usable_capacity_minutes: 600,
      spare_reserve_minutes: 840,
      effective_capacity_minutes: 0,
    });

    await expect(upsertCapacityEvaluationWorkspace(USER_ID, input)).rejects.toThrow(
      /spare_reserve_minutes/,
    );
    expect(capturedUpsert).toBeNull();
  });

  it('keeps historical workspace rows with legacy C = min(T, U) readable unchanged', async () => {
    const historical = {
      user_id: USER_ID,
      status: 'ready',
      capacity_assessment_updated_at: '2026-11-01T12:00:00.000Z',
      poi_selection_fingerprint: '{"v":2,"items":[]}',
      time_availability_minutes: 600,
      sustainable_commitment_cap_minutes: 120,
      usable_capacity_minutes: 120,
      spare_reserve_minutes: 0,
      effective_capacity_minutes: 120,
      recommended_poi_ids: ['poi-a'],
      user_selected_poi_ids: ['poi-a'],
      deferred_poi_ids: [],
      evaluation_result: { status: 'ready', trace: { limitingFactor: 'sustainable' } },
      last_evaluated_at: '2026-11-01T12:00:00.000Z',
      created_at: '2026-11-01T12:00:00.000Z',
      updated_at: '2026-11-01T12:00:00.000Z',
    };
    selectResult = { data: historical, error: null };

    const loaded = await getCapacityEvaluationWorkspace(USER_ID);

    expect(loaded).toEqual(historical);
    expect(loaded?.usable_capacity_minutes).toBe(120);
  });
});
