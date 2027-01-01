import {
  DEFAULT_SOURCE_LICENCE_POLICIES,
  FOOD_CATEGORY_SET,
} from './food-catalogue.constants';
import { evaluateFoodPublication } from './food-catalogue.publication';
import type {
  CatalogueSearchEntry,
  CatalogueSearchIndex,
  CatalogueSearchItem,
  CatalogueSearchOptions,
  CatalogueSearchPage,
  CatalogueSearchParams,
  CatalogueSearchSource,
  SearchableTerm,
} from './food-catalogue.types';

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

type IndexedFood = {
  foodKey: string;
  food: CatalogueSearchItem['food'];
  sources: CatalogueSearchItem['sources'];
  terms: Map<string, SearchableTerm>;
};

function compareStrings(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(',')}]`;
  }
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => compareStrings(left, right))
      .map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`);
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value);
}

function normalizeSearchText(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function compareSources(left: CatalogueSearchSource, right: CatalogueSearchSource): number {
  return (
    compareStrings(left.sourceRecord.recordId, right.sourceRecord.recordId) ||
    compareStrings(left.profile.id, right.profile.id) ||
    compareStrings(canonicalJson(left), canonicalJson(right))
  );
}

function compareTerms(left: SearchableTerm, right: SearchableTerm): number {
  if (left.kind !== right.kind) {
    return left.kind === 'canonical_name' ? -1 : 1;
  }
  return (
    compareStrings(normalizeSearchText(left.text), normalizeSearchText(right.text)) ||
    compareStrings(left.aliasId ?? '', right.aliasId ?? '') ||
    compareStrings(left.text, right.text)
  );
}

function termKey(term: SearchableTerm): string {
  return `${term.kind}\u0000${normalizeSearchText(term.text)}`;
}

function matchScore(term: string, query: string): number | null {
  if (term === query) return 0;
  if (term.startsWith(query)) return 1;
  if (term.includes(query)) return 2;
  return null;
}

export function buildFoodCatalogueSearchIndex(
  entries: readonly CatalogueSearchEntry[],
  options: CatalogueSearchOptions = {},
): CatalogueSearchIndex {
  const policies = options.policies ?? DEFAULT_SOURCE_LICENCE_POLICIES;
  const indexed: Array<{
    foodKey: string;
    food: CatalogueSearchItem['food'];
    source: CatalogueSearchSource;
    terms: SearchableTerm[];
  }> = [];

  for (const entry of entries) {
    if (entry.published !== true) continue;
    const result = evaluateFoodPublication(entry, policies);
    if (!result.ok) continue;
    const published = result.value;
    indexed.push({
      foodKey: canonicalJson(published.food),
      food: published.food,
      source: {
        sourceRecord: entry.sourceRecord,
        profile: published.profile,
        standardPortions: published.standardPortions,
        sourcePolicy: published.sourcePolicy,
        attributionText: published.attributionText,
      },
      terms: published.searchableTerms,
    });
  }

  // Sort before grouping so conflicting food identities with the same id resolve
  // to the same representative regardless of input order.
  indexed.sort(
    (left, right) =>
      compareStrings(left.food.id, right.food.id) ||
      compareStrings(left.foodKey, right.foodKey) ||
      compareStrings(
        left.source.sourceRecord.recordId,
        right.source.sourceRecord.recordId,
      ) ||
      compareStrings(left.source.profile.id, right.source.profile.id) ||
      compareStrings(canonicalJson(left), canonicalJson(right)),
  );

  const byId = new Map<string, IndexedFood>();
  for (const entry of indexed) {
    const existing = byId.get(entry.food.id);
    if (existing && existing.foodKey !== entry.foodKey) continue;
    const group =
      existing ??
      ({
        foodKey: entry.foodKey,
        food: entry.food,
        sources: [],
        terms: new Map<string, SearchableTerm>(),
      } satisfies IndexedFood);
    group.sources.push(entry.source);
    for (const term of entry.terms) {
      const key = termKey(term);
      if (!group.terms.has(key)) group.terms.set(key, term);
    }
    if (!existing) byId.set(entry.food.id, group);
  }

  const items: CatalogueSearchItem[] = [];
  const itemById = new Map<string, CatalogueSearchItem>();
  for (const foodId of [...byId.keys()].sort(compareStrings)) {
    const group = byId.get(foodId)!;
    group.sources.sort(compareSources);
    const item: CatalogueSearchItem = {
      food: group.food,
      sources: group.sources,
      searchableTerms: [...group.terms.values()].sort(compareTerms),
    };
    items.push(item);
    itemById.set(item.food.id, item);
  }

  return { items, byId: itemById };
}

export function searchFoodCatalogue(
  index: CatalogueSearchIndex,
  params: CatalogueSearchParams = {},
): CatalogueSearchPage {
  const limit = params.limit ?? DEFAULT_LIMIT;
  const offset = params.offset ?? 0;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    throw new RangeError(`limit must be an integer between 1 and ${MAX_LIMIT}`);
  }
  if (!Number.isInteger(offset) || offset < 0) {
    throw new RangeError('offset must be a non-negative integer');
  }

  const category = params.category;
  if (category !== undefined && !FOOD_CATEGORY_SET.has(category)) {
    return {
      items: [],
      total: 0,
      limit,
      offset,
      hasMore: false,
      nextOffset: null,
    };
  }

  const query = normalizeSearchText(params.query ?? '');
  const matches: Array<{ item: CatalogueSearchItem; score: number }> = [];

  for (const item of index.items) {
    if (category !== undefined && item.food.category !== category) continue;
    let score = 0;
    if (query !== '') {
      let best: number | null = null;
      for (const term of item.searchableTerms) {
        const termScore = matchScore(normalizeSearchText(term.text), query);
        if (termScore !== null && (best === null || termScore < best)) {
          best = termScore;
        }
      }
      if (best === null) continue;
      score = best;
    }
    matches.push({ item, score });
  }

  matches.sort(
    (left, right) =>
      left.score - right.score ||
      compareStrings(
        normalizeSearchText(left.item.food.displayName),
        normalizeSearchText(right.item.food.displayName),
      ) ||
      compareStrings(left.item.food.id, right.item.food.id),
  );

  const total = matches.length;
  const pageItems = matches.slice(offset, offset + limit).map((match) => match.item);
  const hasMore = offset + pageItems.length < total;
  return {
    items: pageItems,
    total,
    limit,
    offset,
    hasMore,
    nextOffset: hasMore ? offset + pageItems.length : null,
  };
}

export function getFoodCatalogueItem(
  index: CatalogueSearchIndex,
  canonicalFoodId: string,
): CatalogueSearchItem | null {
  if (typeof canonicalFoodId !== 'string' || canonicalFoodId.trim().length === 0) {
    return null;
  }
  return index.byId.get(canonicalFoodId) ?? null;
}
