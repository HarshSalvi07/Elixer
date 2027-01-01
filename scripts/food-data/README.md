# Diet POI USDA food-data scripts

## Scope

Shared USDA nutrient mapping and validation lives in `usda_nutrient_mapping.py`.
`extract_usda_sr_legacy.py` and `extract_usda_foundation.py` use it to produce
unreviewed candidate JSONL. `reconcile_usda_candidates.py` builds a
deterministic review inventory from those candidate files and reports.
`build_usda_reconciliation_review_queue.py` turns that audited inventory into a
deterministic human-review queue. These scripts propose review items only: they
never merge records, create aliases, assign canonical IDs, or publish
candidates.

Raw archives and extracted USDA files are preserved unchanged. Outputs contain
candidates only (`status: candidate_pending_review`, `mapping: unmapped`); they
do not open publication gates and do not imply product/legal sign-off. Source
policies remain `pending_product_signoff` in
`apps/mobile/src/services/food-catalogue/food-catalogue.constants.ts`.

## Dataset selection

- **Foundation:** select rows from `food.csv` where `data_type` equals
  `foundation_food`. Do not rely on `foundation_food.csv`, because valid
  Foundation records can be absent from that join table. Only nutrient and
  portion rows belonging to selected Foundation foods are validated/extracted.
- **SR Legacy:** select rows from `food.csv` where `data_type` equals
  `sr_legacy_food`.

## Canonical nutrient mapping

Canonical codes mirror `NutrientCode` in
`apps/mobile/src/services/food-catalogue/food-catalogue.types.ts`.

| Canonical code | USDA nutrient IDs, in priority order | Expected unit |
|---|---|---|
| `energy_kcal` (Foundation) | `2048`, `2047`, `1008` | `KCAL` |
| `energy_kcal` (SR Legacy) | `1008` | `KCAL` |
| `protein` | `1003` | `G` |
| `fat` | `1004` | `G` |
| `carbohydrate` | `1005` | `G` |
| `fibre` | `1079` | `G` |
| `sugar` | `1063`, then `2000` | `G` |
| `saturated_fat` | `1258` | `G` |
| `sodium` | `1093` | `MG` |

Each selected source ID must exist in `nutrient.csv` with an accepted source
name and the expected unit. Duplicate readings for one source nutrient and
negative or non-finite amounts raise `NutrientMappingError` from the shared
indexer. The Foundation extractor pre-validates mapped numeric values for
selected Foundation foods and rejects an affected food with
`reason: invalid_nutrient_value` and its `invalidNutrientIds`; invalid values on
other dataset rows are ignored. A missing nutrient is emitted as JSON `null`,
never `0`. Foundation foods missing any primary nutrient are rejected with
`reason: missing_primary_nutrients`; genuine explicit zero values are preserved.

Each candidate `values` entry has a matching `nutrientProvenance` entry with
the selected `sourceNutrientId`, `sourceNutrientName`, `sourceUnit`, and
`originalValue`, or `null` when the nutrient is unavailable.

## Portions and report accounting

Candidate portions are normalized from USDA portion rows using the catalogue
`measurement: {amount, unit: "g"}` shape. Portions with non-positive or
non-finite source amounts or gram weights are skipped. A food remains a
candidate even when all of its portion records are invalid.

Both extraction reports separate three portion counts:

- `totalCandidatePortions`: valid portions included on candidate foods.
- `rejectedPortions`: invalid portion records skipped during normalization.
- `validPortionsOmittedForRejectedFoods`: valid portions belonging to foods
  rejected for missing primary nutrients or invalid nutrient values.

Report construction validates `archiveSha256` and `extractionDate` with the
same shared rules used for candidate provenance, and rejects invalid metadata
with `NutrientMappingError`.

### Candidate portions vs `StandardPortion`

Candidate portions are unreviewed source data, not publication-ready
`StandardPortion` records. A candidate portion has:

- `sourcePortionId`
- `label`
- `measurement` (`{amount, unit: "g"}`)
- `sourceAmount` (nullable)
- `dataPoints` (nullable)

A full `StandardPortion` in
`apps/mobile/src/services/food-catalogue/food-catalogue.types.ts` requires
`id`, `foodId`, `label`, `measurement`, and `origin`, and must pass
`validateStandardPortion` in `food-catalogue.validation.ts`. Before catalogue
reconciliation, an adapter must add:

- a stable non-empty `id`
- the reviewed canonical `foodId` (never inferred by these scripts)
- an `ExternalMetadataOrigin` with `kind: "external_source"`, `sourceId`,
  `sourceVersion`, `sourceRecordId`, and `licenceId: "CC0-1.0"`

The adapter retains `label` and `measurement`. Source-only fields
(`sourcePortionId`, `sourceAmount`, `dataPoints`) are not part of
`StandardPortion`. This extraction layer does not implement that adapter,
canonical mapping, or publication.

## Candidate provenance

Every candidate includes:

- `recordId`, `sourceId`, `sourceVersion`, `sourceRecordId`
- `licenceId` (`CC0-1.0`) and USDA FoodData Central attribution text
- `archiveSha256` of the original zip archive
- `extractionDate`, `extractionScript`, and `extractionScriptVersion`
- unmapped review state, canonical `basis` (`{quantity: 100, unit: "g"}`), and canonical `values`

Both `archiveSha256` values must be lowercase 64-character SHA-256 hex, and
`extractionDate` must be a valid ISO date (`YYYY-MM-DD`); report construction
rejects malformed values as well as malformed candidate provenance.

## Catalogue reconciliation inventory

`reconcile_usda_candidates.py` reads the Foundation and SR Legacy candidate
JSONL files plus their extraction reports. It writes:

- `data/processed/usda_catalogue_reconciliation_inventory.json` — machine-readable inventory
- `data/processed/usda_catalogue_reconciliation_summary.md` — human-readable summary

Matching rules are deterministic, non-overlapping, and complete-link for
similarity clusters. Preparation and formulation compatibility requires
identical hint sets: an explicit hint versus an unspecified record, as well as
two different explicit hints, is treated as an ambiguous distinction and
excluded from likely-equivalent matching.

1. **Exact normalized-name matches** (`high` confidence): names are NFKD
   ASCII-folded, lowercased, and non-alphanumeric runs collapsed to spaces.
   Cross-source matches with identical normalized names are grouped. Records
   from the same source with the same normalized name remain separate records
   and are listed in `withinSourceDuplicates`.
2. **Core-token exact matches** (`medium` confidence): after exact matching,
   remaining records with the same non-empty set of core tokens are grouped.
   Only connector tokens (`or`, `and`, `the`, `of`, `a`, `in`, `to`, `only`)
   are discarded; preparation and formulation terms are never discarded.
   Groups with differing preparation or formulation hint sets are excluded.
3. **Core-token Jaccard >= 0.75** (`low` confidence): remaining compatible
   cross-source records are clustered deterministically with a complete-link
   rule, so every pair in a group must meet the similarity threshold and have
   identical preparation and formulation hint sets. Transitive-only pairs below
   the threshold are split.

All groups require manual review and carry a review category. Records with no
cross-source group are listed in `unmatchedRecords`. Every group includes
`matchEdges` with deterministic pairwise `recordIds` and `similarity` scores so
reviewers can see exactly why records were grouped.

Cross-source pairs that meet the core-token Jaccard threshold but fail
preparation or formulation compatibility are recorded separately in
`excludedPairs`. Each entry includes both source record references and source
IDs, original names, the similarity score, ordered `exclusionReasons`
(`preparation_state` and/or `formulation`), both records' preparation and
formulation hints, and relevant nutrient value/presence differences. Excluded
pairs are never match groups and do not merge, remove, or reassign records.
A record in an excluded pair may independently belong to another accepted
match group or remain unmatched.

Within-source duplicate groups also carry `reviewCategory:
within_source_duplicate_review`, `requiresManualReview: true`, and their own
`conflicts` summary, including duplicate groups with no cross-source match.

Accepted groups record heuristic review conflicts without resolving them.
Counts are reported in distinct summary categories, not pooled:

- **Accepted match-group conflicts** (`acceptedMatchGroupConflictsByType`,
  `acceptedMatchGroupsWithConflicts`, `acceptedMatchGroupRecordsWithConflicts`):
  preparation-state conflicts (incompatible preparation hints), formulation
  conflicts (salted/unsalted, fortified/unfortified, smoked/unsmoked, and
  fat-content distinctions), food kind conflicts, nutrient value conflicts, and
  optional nutrient presence conflicts within `matchGroups`.
- **Excluded-pair counts** (`excludedPairs`,
  `preparationConflictedExcludedPairs`,
  `formulationConflictedExcludedPairs`): cross-source candidate pairs rejected
  by preparation/formulation compatibility.
- **Within-source duplicate conflicts**: conflict details on each entry in
  `withinSourceDuplicates`, with `withinSourceDuplicateGroupsWithConflicts`
  counting duplicate groups that have conflicts.

Zero preparation/formulation conflict counts among accepted groups mean only
that compatible accepted groups have no such conflict; preparation-related
findings are reported in `excludedPairs` and must not be read as absent overall.

Accepted match groups use these heuristic conflict rules:

- **Preparation-state conflicts** when name tokens indicate incompatible
  preparation states.
- **Formulation conflicts** for explicit salted/unsalted,
  fortified/unfortified, smoked/unsmoked, and fat-content distinctions.
- **Food kind conflicts** when name/category hints suggest incompatible broad
  food kinds.
- **Nutrient value conflicts** when a canonical nutrient range exceeds
  `max(absolute tolerance, 10% of max absolute value)`: energy and sodium
  absolute tolerance is 10, other nutrients 1.5.
- **Nutrient presence conflicts** when an optional nutrient (fibre, sugar,
  saturated fat, sodium) is present for at least one record and missing for at
  least one other record in the same group.

The inventory preserves every original candidate object unchanged under
`sourceRecords`, keyed by `recordId`, including source identity, provenance,
nutrient values, and portions. Groups and unmatched entries reference those
record IDs. The output explicitly records `autoMergeApplied: false` and
`canonicalIdsAssigned: false`; it does not create canonical foods, aliases, or
open publication gates.

Run it from the repository root:

```bash
PYTHONDONTWRITEBYTECODE=1 python3 scripts/food-data/reconcile_usda_candidates.py
```

## Reconciliation review queue

`build_usda_reconciliation_review_queue.py` reads only the audited
`usda_catalogue_reconciliation_inventory.json` (inventory version `3.0.0`) and
writes:

- `data/processed/usda_catalogue_reconciliation_review_queue.json` — deterministic source-derived review items (queue version `2.0.0`, no embedded decisions)
- `data/processed/usda_catalogue_reconciliation_review_decisions.json` — reviewer-owned decision ledger (ledger version `1.0.0`)
- `data/processed/usda_catalogue_reconciliation_review_summary.md` — concise counts summary

One review item is generated for every accepted match group and every excluded
candidate pair. Each item preserves the inventory reference ID, review
category, confidence where applicable, original source record references, names
and source types, match edges with pairwise similarity scores, preparation and
formulation hints, nutrient conflict summaries, and exclusion reasons where
applicable. No item is automatically accepted as equivalent and no canonical
food ID is assigned.

Generated review items never contain reviewer decisions; queue metadata points
to the separate ledger via `decisionLedger` (`version`, `path`). Reviewer
decisions live in the ledger's `reviewDecisions` list, each linked to its
`reviewItemId`, reference ID, and sorted source record IDs. Allowed
`decisionStatus` values are `pending` (default), `accept_equivalent`,
`reject_equivalence`, and `defer`. Invalid statuses and duplicate decisions for
the same `reviewItemId` are rejected. Reviewer fields (`reviewer`, `reviewedAt`,
`rationale`) are preserved when present.

On regeneration, existing valid decisions whose `reviewCategory`, `referenceId`,
and `recordIds` still match the current review item are preserved verbatim.
Genuinely new items are initialized as `pending` with empty reviewer fields.
Decisions whose review item disappeared or whose identity changed are retained
under `staleDecisionReferences` with `reviewItemId`, `reason`,
`mismatchedFields`, and the original `decision`; they are never applied,
overwritten, or reinterpreted and are carried forward idempotently. If the
separate decisions file does not exist but an older generated queue output
contains embedded `reviewDecisions`, those legacy decisions are migrated once
into the separate ledger. The original inventory and candidate files are
read-only inputs and are never modified.

Optional CLI paths are `--inventory`, `--output`, `--decisions`, and `--summary`.
Run it from the repository root:

```bash
PYTHONDONTWRITEBYTECODE=1 python3 scripts/food-data/build_usda_reconciliation_review_queue.py
```

### Manage review decisions

`manage_usda_reconciliation_review_decisions.py` is a local reviewer CLI that
validates item IDs against the generated queue and updates only the separate
decision ledger using deterministic, atomic writes. It never modifies the
queue, audited inventory, or candidate files. Allowed statuses are `pending`,
`accept_equivalent`, `reject_equivalence`, and `defer`; `--notes` maps to the
ledger `rationale` field.

```bash
# List all items, or filter by review/queue category and decision status
PYTHONDONTWRITEBYTECODE=1 python3 scripts/food-data/manage_usda_reconciliation_review_decisions.py list
PYTHONDONTWRITEBYTECODE=1 python3 scripts/food-data/manage_usda_reconciliation_review_decisions.py list \
  --category exact_name_match_review --status pending

# Record a reviewer decision and optional note without touching unrelated metadata
PYTHONDONTWRITEBYTECODE=1 python3 scripts/food-data/manage_usda_reconciliation_review_decisions.py set \
  accepted-match-group:exact-0001 --status accept_equivalent \
  --reviewer "reviewer-name" --notes "Source names and nutrients align"

# Read-only counts by review/queue category and decision status
PYTHONDONTWRITEBYTECODE=1 python3 scripts/food-data/manage_usda_reconciliation_review_decisions.py summary
```

Optional paths are `--queue` and `--decisions`; `set` also accepts
`--reviewed-at` for deterministic timestamps. Unknown items, invalid statuses,
duplicate decision IDs, and malformed ledger data are rejected without changing
the ledger, and reviewer decisions never create automatic equivalences or
canonical IDs.

### Exact-name review reports

`build_usda_exact_name_review_reports.py` reads only the generated review queue,
separate decisions ledger, and audited reconciliation inventory. It writes
deterministic Markdown batches for `exact_name_match_review` items only (94
items currently, 10 per batch) to
`data/processed/usda_exact_name_review_reports/batch-01.md` through
`batch-10.md`.

Each item preserves its stable review item ID and shows the current reviewer
decision, reviewer, timestamp, and rationale alongside both source records:
original names, source IDs/types/datasets, preparation and formulation hints,
canonical nutrient values, portions, nutrient conflicts, and an explicit
missing-versus-zero section (`missing (null)` for absent values, `0.0` for
genuine zero). Reports are read-only: generating them never modifies the queue,
ledger, audited inventory, candidate files, or source records, and they never
approve matches, assign canonical IDs, create aliases, merge records, or
publish data.

Optional CLI paths are `--queue`, `--decisions`, `--inventory`, and
`--output-dir`:

```bash
PYTHONDONTWRITEBYTECODE=1 python3 scripts/food-data/build_usda_exact_name_review_reports.py
```

### Canonical catalogue builder

`build_usda_canonical_catalogue.py` reads the audited reconciliation inventory,
generated review queue, and separate decisions ledger. It converts only current,
valid `accept_equivalent` decisions for accepted equivalence groups into
canonical catalogue records. Pending, rejected, deferred, stale, mismatched,
and excluded items are reported in the summary counts but never published.

Generated IDs are deterministic from sorted member record IDs and do not depend
on execution order. Every linked Foundation and SR Legacy source record is
preserved with its original ID, dataset version, provenance, archive checksum,
nutrient values, and portions. Nutrient values keep `null` as missing and `0.0`
as a reported zero; profiles are never averaged or merged. Generated records
are `draft`, source mappings are auditable through equivalence mappings, and
publication remains disabled (`publicationEnabled: false`) while source licence
policies remain `pending_product_signoff`. The builder never modifies the
inventory, queue, decision ledger, or candidate source files.

Optional CLI paths are `--inventory`, `--queue`, `--decisions`, `--output`, and
`--summary`. Defaults write:

- `data/processed/usda_canonical_catalogue.json`
- `data/processed/usda_canonical_catalogue_summary.md`

```bash
PYTHONDONTWRITEBYTECODE=1 python3 scripts/food-data/build_usda_canonical_catalogue.py
```

### Limited USDA test-catalogue exporter

`export_usda_test_catalogue.py` is prepared for a limited four-food internal
test scope (`exact-0001`, `exact-0002`, `exact-0003`, `exact-0015`) using
isolated test artifacts under `data/processed/usda_test_catalogue/`.
`test_publication_signoff.json` records the genuine internal approval for
`internal development and physical-device testing only` by `Dev-H` in the role
`Elixer Product Owner`, with the actual timezone-qualified approval timestamp,
requested review-item scope, CC0 Foundation/SR Legacy source basis, explicit
not-production/not-clinically-validated caveats, and exact SHA-256 hashes for
the isolated queue, ledger, source inventory, and canonical catalogue.

The exporter refuses pending approval and rejects missing, role-only, or
placeholder identities; missing, placeholder, or predetermined timestamps;
missing or placeholder roles; hash mismatch; unapproved foods; invalid
profiles; non-USDA/incorrect attribution (must identify USDA FoodData Central);
and unexpected catalogue counts without writing output. Approval is not
production or clinical approval.

The committed generated app module
`apps/mobile/src/services/food-catalogue/food-catalogue.published.generated.ts`
exports only the signed four-food test scope: 8 source entries, 8 source-
specific profiles, and 10 portions. Default source policies remain
`pending_product_signoff`; the Diet route passes the explicit signed policies,
and the runtime publication evaluator remains enforced for every entry. The
live review ledger, original queue, inventory, and canonical catalogue are
never modified.

```bash
PYTHONDONTWRITEBYTECODE=1 python3 scripts/food-data/export_usda_test_catalogue.py
```

## Run extraction

From the repository root:

```bash
PYTHONDONTWRITEBYTECODE=1 python3 scripts/food-data/extract_usda_foundation.py \
  --extraction-date 2026-12-26
PYTHONDONTWRITEBYTECODE=1 python3 scripts/food-data/extract_usda_sr_legacy.py \
  --extraction-date 2026-12-26
```

Foundation writes `data/processed/usda_foundation_candidates.jsonl` and
`data/processed/usda_foundation_report.json`; SR Legacy writes its matching
`usda_sr_legacy_*` files. The Foundation script reads the existing extracted
CSV directory and never extracts or modifies the archive. Passing an explicit
`--extraction-date` keeps output byte-reproducible for a given archive and
source extraction.

## Tests

```bash
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s tests/food-data -p 'test_*.py' -v
```
