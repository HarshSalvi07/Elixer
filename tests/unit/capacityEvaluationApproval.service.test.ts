import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
}));

vi.mock('@/lib/supabase/client', () => ({
  supabase: { from: mocks.from },
}));

import { getActiveCapacityEvaluationApproval } from '@/services/capacity-evaluation/capacityEvaluationApproval.service';

const USER_ID = '11111111-1111-4111-8111-111111111111';

describe('capacityEvaluationApproval.service historical compatibility', () => {
  beforeEach(() => {
    mocks.from.mockReset();
  });

  it('reads a historical approval snapshot with legacy capacity and limiting factor intact', async () => {
    const historical = {
      id: '22222222-2222-4222-8222-222222222222',
      user_id: USER_ID,
      capacity_assessment_updated_at: '2026-11-01T12:00:00.000Z',
      poi_selection_fingerprint: '{"v":1,"items":[]}',
      time_availability_minutes: 600,
      sustainable_commitment_cap_minutes: 120,
      usable_capacity_minutes: 120,
      spare_reserve_minutes: 0,
      effective_capacity_minutes: 120,
      recommended_poi_ids: ['poi-a'],
      approved_poi_ids: ['poi-a'],
      deferred_poi_ids: [],
      decision_snapshot: {
        kind: 'phase4_capacity_evaluation_approval',
        capacity: { limiting_factor: 'sustainable' },
      },
      is_active: true,
      approved_at: '2026-11-01T12:00:00.000Z',
      superseded_at: null,
      created_at: '2026-11-01T12:00:00.000Z',
    };
    const chain: Record<string, unknown> = {};
    chain.select = vi.fn(() => chain);
    chain.eq = vi.fn(() => chain);
    chain.maybeSingle = vi.fn(() => Promise.resolve({ data: historical, error: null }));
    mocks.from.mockReturnValue(chain);

    const loaded = await getActiveCapacityEvaluationApproval(USER_ID);

    expect(loaded).toEqual(historical);
    expect(loaded?.usable_capacity_minutes).toBe(120);
    expect(
      (loaded?.decision_snapshot.capacity as Record<string, unknown>).limiting_factor,
    ).toBe('sustainable');
  });
});
