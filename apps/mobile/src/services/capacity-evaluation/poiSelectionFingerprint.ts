import type {
  PoiSelectionFingerprint,
  PoiSelectionFingerprintScope,
  PoiSelectionFingerprintSource,
  UserPoiStatus,
} from '@/services/capacity-evaluation/capacityEvaluation.types';

export const POI_SELECTION_FINGERPRINT_VERSION = 2 as const;

// Phase 2 provisional selections are currently created as 'selected' (schema default),
// while live data may also contain legacy/active provisional rows. Evaluation scope
// includes both and excludes paused/completed so stale detection tracks provisional inputs.
export const DEFAULT_PROVISIONAL_POI_SELECTION_STATUSES: readonly UserPoiStatus[] = [
  'selected',
  'active',
];

const EXCLUDED_POI_SELECTION_STATUSES = new Set<UserPoiStatus>(['paused', 'completed']);

type FingerprintPayloadItem = {
  poi_id: string;
  priority: PoiSelectionFingerprintSource['priority'];
  status: UserPoiStatus;
  baseline: string | null;
  target: string | null;
  updated_at: string;
};

function normalizeStatuses(statuses: readonly UserPoiStatus[]): UserPoiStatus[] {
  const seen = new Set<UserPoiStatus>();
  const normalized: UserPoiStatus[] = [];

  for (const status of statuses) {
    if (seen.has(status)) continue;
    if (EXCLUDED_POI_SELECTION_STATUSES.has(status)) continue;
    seen.add(status);
    normalized.push(status);
  }

  return normalized.sort();
}

function normalizeUpdatedAt(value: string): string {
  const timestamp = Date.parse(value);
  if (Number.isNaN(timestamp)) {
    throw new Error('POI selection updated_at must be a valid ISO-8601 timestamp.');
  }

  return new Date(timestamp).toISOString();
}

function normalizeSource(
  selection: PoiSelectionFingerprintSource,
): FingerprintPayloadItem {
  return {
    poi_id: selection.poi_id.trim(),
    priority: selection.priority,
    status: selection.status,
    baseline: selection.baseline ?? null,
    target: selection.target ?? null,
    updated_at: normalizeUpdatedAt(selection.updated_at),
  };
}

export function buildPoiSelectionFingerprint(
  selections: readonly PoiSelectionFingerprintSource[],
  scope?: PoiSelectionFingerprintScope,
): PoiSelectionFingerprint {
  const includedStatuses = normalizeStatuses(
    scope?.includedStatuses ?? DEFAULT_PROVISIONAL_POI_SELECTION_STATUSES,
  );
  const includedStatusSet = new Set<UserPoiStatus>(includedStatuses);

  const items: FingerprintPayloadItem[] = selections
    .map(normalizeSource)
    .filter((item) => item.poi_id.length > 0)
    .filter((item) => includedStatusSet.has(item.status))
    .sort((a, b) => {
      if (a.poi_id < b.poi_id) return -1;
      if (a.poi_id > b.poi_id) return 1;
      return 0;
    });

  return {
    fingerprint: JSON.stringify({
      v: POI_SELECTION_FINGERPRINT_VERSION,
      includedStatuses,
      items,
    }),
    includedPoiIds: items.map((item) => item.poi_id),
    includedCount: items.length,
  };
}

export function isPoiSelectionFingerprintStale(
  currentFingerprint: string,
  storedFingerprint: string,
): boolean {
  return currentFingerprint !== storedFingerprint;
}
