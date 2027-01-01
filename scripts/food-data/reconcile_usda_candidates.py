"""Build a deterministic review inventory across USDA Foundation and SR Legacy candidates.

This script only proposes review groups. It never merges records, assigns
canonical food IDs, or opens publication gates.
"""

from __future__ import annotations

import argparse
import json
import math
import re
import unicodedata
from collections import defaultdict
from pathlib import Path
from typing import Any, Iterable, Mapping

from usda_nutrient_mapping import CANONICAL_NUTRIENT_CODES

ROOT = Path(__file__).resolve().parents[2]

FOUNDATION_SOURCE_ID = "usda_fdc_foundation"
SR_LEGACY_SOURCE_ID = "usda_fdc_sr_legacy"
SOURCE_IDS = (FOUNDATION_SOURCE_ID, SR_LEGACY_SOURCE_ID)
INVENTORY_VERSION = "3.0.0"
SCRIPT_NAME = "reconcile_usda_candidates.py"

FOUNDATION_CANDIDATES = ROOT / "data/processed/usda_foundation_candidates.jsonl"
SR_LEGACY_CANDIDATES = ROOT / "data/processed/usda_sr_legacy_candidates.jsonl"
FOUNDATION_REPORT = ROOT / "data/processed/usda_foundation_report.json"
SR_LEGACY_REPORT = ROOT / "data/processed/usda_sr_legacy_report.json"
OUTPUT = ROOT / "data/processed/usda_catalogue_reconciliation_inventory.json"
SUMMARY = ROOT / "data/processed/usda_catalogue_reconciliation_summary.md"

STOP_TOKENS = frozenset(
    {
        "or",
        "and",
        "the",
        "of",
        "a",
        "in",
        "to",
        "only",
    }
)

PREPARATION_TOKEN_STATES = {
    "raw": ("raw", "fresh", "unroasted"),
    "cooked": (
        "cooked",
        "boiled",
        "baked",
        "roasted",
        "broiled",
        "fried",
        "grilled",
        "steamed",
        "toasted",
        "heated",
        "braised",
        "stewed",
        "microwaved",
        "poached",
        "simmered",
        "reheated",
    ),
    "canned": ("canned",),
    "frozen": ("frozen",),
    "dried": ("dried", "dehydrated", "dry"),
    "pasteurized": ("pasteurized",),
    "processed": ("processed", "prepared"),
}

_NUTRIENT_ABSOLUTE_TOLERANCES = {
    "energy_kcal": 10.0,
    "protein": 1.5,
    "carbohydrate": 1.5,
    "fat": 1.5,
    "fibre": 1.5,
    "sugar": 1.5,
    "saturated_fat": 1.5,
    "sodium": 10.0,
}
_NUTRIENT_RELATIVE_TOLERANCE = 0.1
_OPTIONAL_NUTRIENT_CODES = ("fibre", "sugar", "saturated_fat", "sodium")
_JACCARD_THRESHOLD = 0.75


def normalize_name(name: Any) -> str:
    text = unicodedata.normalize("NFKD", str(name or ""))
    text = text.encode("ascii", "ignore").decode("ascii").lower()
    text = re.sub(r"[^a-z0-9]+", " ", text)
    return " ".join(text.split())


def _tokens(name: Any) -> tuple[str, ...]:
    normalized = normalize_name(name)
    return tuple(normalized.split()) if normalized else ()


def core_tokens(name: Any) -> tuple[str, ...]:
    return tuple(token for token in _tokens(name) if token not in STOP_TOKENS)


def _core_token_set(name: Any) -> frozenset[str]:
    return frozenset(core_tokens(name))


def _preparation_hints(name: Any) -> tuple[str, ...]:
    tokens = set(_tokens(name))
    hints = []
    for state, state_tokens in PREPARATION_TOKEN_STATES.items():
        if tokens.intersection(state_tokens):
            hints.append(state)
    return tuple(sorted(hints))


def _formulation_hints(name: Any) -> tuple[str, ...]:
    normalized = normalize_name(name)
    tokens = set(normalized.split())
    hints = []
    if "unsalted" in tokens or any(
        phrase in normalized for phrase in ("without salt", "no salt", "salt free")
    ):
        hints.append("unsalted")
    elif "salted" in tokens or "salt" in tokens or any(
        phrase in normalized for phrase in ("salt added", "with salt", "added salt")
    ):
        hints.append("salted")
    if "unfortified" in tokens or "not fortified" in normalized:
        hints.append("unfortified")
    elif "fortified" in tokens:
        hints.append("fortified")
    if "unsmoked" in tokens or "not smoked" in normalized or "without smoke" in normalized:
        hints.append("unsmoked")
    elif "smoked" in tokens or "smoke" in tokens:
        hints.append("smoked")
    if "reduced fat" in normalized or "low fat" in normalized:
        hints.append("reduced_fat")
    elif "full fat" in normalized:
        hints.append("full_fat")
    elif (
        "defatted" in tokens
        or "nonfat" in tokens
        or "non fat" in normalized
        or "fat free" in normalized
    ):
        hints.append("defatted_or_nonfat")
    return tuple(sorted(hints))


def _hint_sets(records: Iterable[Mapping[str, Any]], hint_fn: Any) -> set[frozenset[str]]:
    return {
        frozenset(hint_fn(record.get("originalName"))) for record in records
    }


def _hint_conflict(records: Iterable[Mapping[str, Any]], hint_fn: Any) -> list[str]:
    hint_sets = _hint_sets(records, hint_fn)
    if len(hint_sets) < 2:
        return []
    return sorted(set().union(*hint_sets))


def _preparation_and_formulation_compatible(
    left: Mapping[str, Any], right: Mapping[str, Any]
) -> bool:
    pair = (left, right)
    return not (
        _hint_conflict(pair, _preparation_hints)
        or _hint_conflict(pair, _formulation_hints)
    )


def _core_token_similarity(left: Mapping[str, Any], right: Mapping[str, Any]) -> float:
    left_tokens = _core_token_set(left.get("originalName"))
    right_tokens = _core_token_set(right.get("originalName"))
    union = left_tokens | right_tokens
    if not union:
        return 1.0
    return len(left_tokens & right_tokens) / len(union)


def infer_food_kind_hint(name: Any, category: Any) -> str | None:
    tokens = set(_tokens(name))
    normalized_category = normalize_name(category)
    if "babyfoods" in normalized_category or tokens.intersection(
        {"babyfood", "babyfoods", "infant", "formula"}
    ):
        return "baby_food"
    if "beverages" in normalized_category or tokens.intersection(
        {"beverage", "beverages", "drink", "drinks", "juice", "soda", "tea", "coffee"}
    ):
        return "beverage"
    if "fats and oils" in normalized_category or tokens.intersection(
        {"oil", "oils", "shortening", "lard", "margarine"}
    ):
        return "fat_or_oil"
    if "baked products" in normalized_category or tokens.intersection(
        {"bread", "breads", "cake", "cakes", "cookie", "cookies", "pie", "pies",
         "pastry", "pastries", "cracker", "crackers"}
    ):
        return "baked_product"
    if (
        "soups" in normalized_category
        or "meals" in normalized_category
        or "restaurant foods" in normalized_category
    ):
        return "composite_dish"
    if "spices and herbs" in normalized_category:
        return "seasoning"
    if "sweets" in normalized_category or "snacks" in normalized_category:
        return "snack_or_sweet"
    if "dairy and egg" in normalized_category:
        return "dairy_or_egg"
    if any(
        marker in normalized_category
        for marker in (
            "beef",
            "pork",
            "poultry",
            "lamb",
            "veal",
            "finfish",
            "shellfish",
            "sausages",
            "luncheon",
            "meat",
        )
    ):
        return "meat_or_seafood"
    if any(
        marker in normalized_category
        for marker in (
            "fruits",
            "vegetables",
            "legumes",
            "cereal grains",
            "nut and seed",
            "breakfast cereals",
        )
    ):
        return "plant_food"
    return None


def _matching_rules_documentation() -> dict[str, Any]:
    return {
        "nameNormalization": (
            "Unicode NFKD transliteration to ASCII, lowercase, non-alphanumeric "
            "runs collapsed to one space, trimmed."
        ),
        "exactMatch": (
            "Cross-source records with identical normalized names. Duplicate names "
            "within either source stay separate records in the same group."
        ),
        "likelyEquivalent": (
            "After exact groups, unassigned records with equal non-empty sorted "
            "core token sets and identical preparation/formulation hint sets "
            "(explicit vs unspecified is incompatible) form medium-confidence "
            "groups. Remaining records are clustered with deterministic greedy "
            "complete-link cross-source core-token Jaccard >= 0.75: every pair "
            "in a cluster must meet the threshold and have identical "
            "preparation/formulation hint sets. These low-confidence groups "
            "record every pairwise match edge and similarity."
        ),
        "excludedPairs": (
            "Cross-source pairs meeting the Jaccard threshold but with differing "
            "preparation or formulation hint sets (including explicit vs "
            "unspecified) are listed in excludedPairs with both source record "
            "references, original names, similarity, exclusion reasons, hints, "
            "and nutrient differences. They are never match groups. Each source "
            "record remains preserved and may independently belong to another "
            "accepted group or remain unmatched."
        ),
        "stopTokens": sorted(STOP_TOKENS),
        "formulationHints": {
            "states": [
                "salted",
                "unsalted",
                "fortified",
                "unfortified",
                "smoked",
                "unsmoked",
                "full_fat",
                "reduced_fat",
                "defatted_or_nonfat",
            ],
            "description": (
                "Explicit formulation distinctions inferred from source names. "
                "Differing hint sets, including explicit versus unspecified, "
                "exclude likely grouping and are reported through excludedPairs."
            ),
        },
        "pairwiseEdges": (
            "Every group includes matchEdges with all unordered record pairs "
            "and their six-decimal core-token Jaccard similarity."
        ),
        "jaccardThreshold": _JACCARD_THRESHOLD,
        "preparationHints": {
            state: sorted(tokens) for state, tokens in sorted(PREPARATION_TOKEN_STATES.items())
        },
        "foodKindHints": (
            "Heuristic review hints from source names and source categories; "
            "never assigned as canonical food kind."
        ),
        "nutrientConflictRules": {
            "relativeDifference": _NUTRIENT_RELATIVE_TOLERANCE,
            "absoluteToleranceByNutrient": {
                code: _NUTRIENT_ABSOLUTE_TOLERANCES[code]
                for code in CANONICAL_NUTRIENT_CODES
            },
            "description": (
                "Conflict when two or more non-null values differ by more than "
                "max(absolute tolerance, 10% of the maximum absolute value)."
            ),
        },
        "nutrientPresenceRule": (
            "For optional nutrients "
            + ", ".join(_OPTIONAL_NUTRIENT_CODES)
            + ", flag a conflict when some records have a numeric value and "
            "others have null or missing values."
        ),
        "reviewOnly": (
            "No automatic merge, canonical ID assignment, alias creation, or "
            "publication is performed."
        ),
    }


def _numeric_value(value: Any) -> float | None:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    numeric = float(value)
    return numeric if math.isfinite(numeric) else None


def _group_conflicts(records: list[dict[str, Any]]) -> list[dict[str, Any]]:
    record_ids = sorted(record["recordId"] for record in records)
    conflicts: list[dict[str, Any]] = []

    preparation_hints = _hint_conflict(records, _preparation_hints)
    if preparation_hints:
        conflicts.append(
            {
                "type": "preparation_state",
                "hints": preparation_hints,
                "recordIds": record_ids,
            }
        )

    formulation_hints = _hint_conflict(records, _formulation_hints)
    if formulation_hints:
        conflicts.append(
            {
                "type": "formulation",
                "hints": formulation_hints,
                "recordIds": record_ids,
            }
        )

    food_kind_hints = {
        infer_food_kind_hint(record.get("originalName"), record.get("sourceCategory"))
        for record in records
    }
    non_empty_food_kinds = {item for item in food_kind_hints if item is not None}
    if len(non_empty_food_kinds) >= 2:
        conflicts.append(
            {
                "type": "food_kind",
                "hints": sorted(non_empty_food_kinds),
                "recordIds": record_ids,
            }
        )

    for code in CANONICAL_NUTRIENT_CODES:
        values: list[float] = []
        nutrient_record_ids: list[str] = []
        for record in records:
            value = _numeric_value((record.get("values") or {}).get(code))
            if value is not None:
                values.append(value)
                nutrient_record_ids.append(record["recordId"])
        if len(values) < 2:
            continue
        minimum = min(values)
        maximum = max(values)
        tolerance = max(
            _NUTRIENT_ABSOLUTE_TOLERANCES[code],
            _NUTRIENT_RELATIVE_TOLERANCE * max(abs(minimum), abs(maximum)),
        )
        if maximum - minimum > tolerance:
            conflicts.append(
                {
                    "type": "nutrient_values",
                    "nutrientCode": code,
                    "minimum": minimum,
                    "maximum": maximum,
                    "recordIds": sorted(nutrient_record_ids),
                }
            )

    for code in _OPTIONAL_NUTRIENT_CODES:
        present_ids: list[str] = []
        missing_ids: list[str] = []
        for record in records:
            value = _numeric_value((record.get("values") or {}).get(code))
            if value is None:
                missing_ids.append(record["recordId"])
            else:
                present_ids.append(record["recordId"])
        if present_ids and missing_ids:
            conflicts.append(
                {
                    "type": "nutrient_presence",
                    "nutrientCode": code,
                    "presentRecordIds": sorted(present_ids),
                    "missingRecordIds": sorted(missing_ids),
                }
            )

    return conflicts


def _within_source_duplicates_for_group(
    records: list[dict[str, Any]],
) -> dict[str, list[str]]:
    result: dict[str, list[str]] = {}
    for source_id, key in (
        (FOUNDATION_SOURCE_ID, "foundationRecordIds"),
        (SR_LEGACY_SOURCE_ID, "srLegacyRecordIds"),
    ):
        by_name: dict[str, list[str]] = defaultdict(list)
        for record in records:
            if record["sourceId"] != source_id:
                continue
            normalized = normalize_name(record.get("originalName"))
            if normalized:
                by_name[normalized].append(record["recordId"])
        duplicate_ids = [
            record_id
            for name in sorted(by_name)
            if len(by_name[name]) > 1
            for record_id in sorted(by_name[name])
        ]
        result[key] = duplicate_ids
    return result


def _build_group(
    records: list[dict[str, Any]],
    *,
    match_type: str,
    rule: str,
    confidence: str,
    review_category: str,
) -> dict[str, Any]:
    records = sorted(records, key=lambda record: record["recordId"])
    normalized_names = sorted(
        {
            normalize_name(record.get("originalName"))
            for record in records
            if normalize_name(record.get("originalName"))
        }
    )
    foundation_ids = sorted(
        record["recordId"]
        for record in records
        if record["sourceId"] == FOUNDATION_SOURCE_ID
    )
    sr_ids = sorted(
        record["recordId"]
        for record in records
        if record["sourceId"] == SR_LEGACY_SOURCE_ID
    )
    match_edges = []
    for left_index, left_record in enumerate(records):
        for right_record in records[left_index + 1 :]:
            match_edges.append(
                {
                    "recordIds": [
                        left_record["recordId"],
                        right_record["recordId"],
                    ],
                    "similarity": round(
                        _core_token_similarity(left_record, right_record), 6
                    ),
                }
            )
    return {
        "matchType": match_type,
        "matchRule": rule,
        "confidence": confidence,
        "reviewCategory": review_category,
        "requiresManualReview": True,
        "normalizedNames": normalized_names,
        "foundationRecordIds": foundation_ids,
        "srLegacyRecordIds": sr_ids,
        "recordIds": sorted(record["recordId"] for record in records),
        "withinSourceDuplicates": _within_source_duplicates_for_group(records),
        "conflicts": _group_conflicts(records),
        "matchEdges": match_edges,
    }


def build_inventory(
    foundation_candidates: Iterable[Mapping[str, Any]],
    sr_legacy_candidates: Iterable[Mapping[str, Any]],
    *,
    foundation_report: Mapping[str, Any],
    sr_legacy_report: Mapping[str, Any],
) -> dict[str, Any]:
    candidates = list(foundation_candidates) + list(sr_legacy_candidates)
    records_by_id: dict[str, dict[str, Any]] = {}
    for candidate in candidates:
        record = dict(candidate)
        source_id = record.get("sourceId")
        if source_id not in SOURCE_IDS:
            raise ValueError(f"Unsupported source ID: {source_id}")
        record_id = record.get("recordId")
        if not isinstance(record_id, str) or not record_id:
            raise ValueError("Missing recordId")
        if record_id in records_by_id:
            raise ValueError(f"Duplicate recordId: {record_id}")
        records_by_id[record_id] = record

    records = [records_by_id[record_id] for record_id in sorted(records_by_id)]
    by_source = {
        source_id: [
            record for record in records if record["sourceId"] == source_id
        ]
        for source_id in SOURCE_IDS
    }

    groups: list[dict[str, Any]] = []
    assigned: set[str] = set()

    exact_by_name: dict[str, dict[str, list[dict[str, Any]]]] = defaultdict(
        lambda: {FOUNDATION_SOURCE_ID: [], SR_LEGACY_SOURCE_ID: []}
    )
    for record in records:
        normalized = normalize_name(record.get("originalName"))
        if normalized:
            exact_by_name[normalized][record["sourceId"]].append(record)
    for normalized in sorted(exact_by_name):
        sources = exact_by_name[normalized]
        if not sources[FOUNDATION_SOURCE_ID] or not sources[SR_LEGACY_SOURCE_ID]:
            continue
        group_records = sources[FOUNDATION_SOURCE_ID] + sources[SR_LEGACY_SOURCE_ID]
        groups.append(
            _build_group(
                group_records,
                match_type="exact_normalized_name",
                rule="normalized_name_exact",
                confidence="high",
                review_category="exact_name_match_review",
            )
        )
        assigned.update(record["recordId"] for record in group_records)

    core_groups: dict[tuple[str, ...], list[dict[str, Any]]] = defaultdict(list)
    for record in records:
        if record["recordId"] in assigned:
            continue
        key = core_tokens(record.get("originalName"))
        if key:
            core_groups[key].append(record)
    for key in sorted(core_groups):
        group_records = sorted(core_groups[key], key=lambda record: record["recordId"])
        source_ids = {record["sourceId"] for record in group_records}
        if source_ids != set(SOURCE_IDS):
            continue
        if any(
            not _preparation_and_formulation_compatible(left, right)
            for left_index, left in enumerate(group_records)
            for right in group_records[left_index + 1 :]
        ):
            continue
        groups.append(
            _build_group(
                group_records,
                match_type="likely_equivalent",
                rule="core_token_exact",
                confidence="medium",
                review_category="likely_equivalent_review",
            )
        )
        assigned.update(record["recordId"] for record in group_records)

    remaining = [record for record in records if record["recordId"] not in assigned]
    remaining_foundation = [
        record for record in remaining if record["sourceId"] == FOUNDATION_SOURCE_ID
    ]
    remaining_sr = [
        record for record in remaining if record["sourceId"] == SR_LEGACY_SOURCE_ID
    ]

    def pair_eligible(left: Mapping[str, Any], right: Mapping[str, Any]) -> bool:
        return (
            _preparation_and_formulation_compatible(left, right)
            and _core_token_similarity(left, right) >= _JACCARD_THRESHOLD
        )

    jaccard_edges: list[tuple[float, str, str]] = []
    for foundation_record in remaining_foundation:
        for sr_record in remaining_sr:
            if not _preparation_and_formulation_compatible(
                foundation_record, sr_record
            ):
                continue
            similarity = _core_token_similarity(foundation_record, sr_record)
            if similarity >= _JACCARD_THRESHOLD:
                jaccard_edges.append(
                    (
                        similarity,
                        foundation_record["recordId"],
                        sr_record["recordId"],
                    )
                )
    jaccard_edges.sort(key=lambda edge: (-edge[0], edge[1], edge[2]))

    clusters_by_id: dict[int, set[str]] = {}
    cluster_of: dict[str, int] = {}
    next_cluster_id = 0

    def cluster_is_valid(record_ids: set[str]) -> bool:
        cluster_records = [records_by_id[record_id] for record_id in sorted(record_ids)]
        return all(
            pair_eligible(left, right)
            for left_index, left in enumerate(cluster_records)
            for right in cluster_records[left_index + 1 :]
        )

    for _similarity, left_id, right_id in jaccard_edges:
        left_cluster = cluster_of.get(left_id)
        right_cluster = cluster_of.get(right_id)
        if left_cluster is None and right_cluster is None:
            cluster_id = next_cluster_id
            next_cluster_id += 1
            clusters_by_id[cluster_id] = {left_id, right_id}
            cluster_of[left_id] = cluster_id
            cluster_of[right_id] = cluster_id
        elif left_cluster is not None and right_cluster is None:
            candidate = clusters_by_id[left_cluster] | {right_id}
            if cluster_is_valid(candidate):
                clusters_by_id[left_cluster] = candidate
                cluster_of[right_id] = left_cluster
        elif left_cluster is None and right_cluster is not None:
            candidate = clusters_by_id[right_cluster] | {left_id}
            if cluster_is_valid(candidate):
                clusters_by_id[right_cluster] = candidate
                cluster_of[left_id] = right_cluster
        elif left_cluster != right_cluster:
            candidate = clusters_by_id[left_cluster] | clusters_by_id[right_cluster]
            if cluster_is_valid(candidate):
                clusters_by_id[left_cluster] = candidate
                for record_id in candidate:
                    cluster_of[record_id] = left_cluster
                del clusters_by_id[right_cluster]

    for cluster in sorted(
        (sorted(members) for members in clusters_by_id.values()),
        key=lambda members: members,
    ):
        group_records = [records_by_id[record_id] for record_id in cluster]
        if len({record["sourceId"] for record in group_records}) != len(SOURCE_IDS):
            continue
        groups.append(
            _build_group(
                group_records,
                match_type="likely_equivalent",
                rule="core_token_jaccard_0_75",
                confidence="low",
                review_category="likely_equivalent_review",
            )
        )
        assigned.update(cluster)

    groups.sort(
        key=lambda group: (
            0 if group["matchType"] == "exact_normalized_name" else 1,
            group["normalizedNames"],
            group["recordIds"],
        )
    )
    exact_counter = 0
    likely_counter = 0
    for group in groups:
        if group["matchType"] == "exact_normalized_name":
            exact_counter += 1
            group["groupId"] = f"exact-{exact_counter:04d}"
        else:
            likely_counter += 1
            group["groupId"] = f"likely-{likely_counter:04d}"
        group["recordIds"] = sorted(group["recordIds"])
        ordered = {
            "groupId": group["groupId"],
            **{key: value for key, value in group.items() if key != "groupId"},
        }
        group.clear()
        group.update(ordered)

    excluded_pair_candidates: list[tuple[float, str, str]] = []
    for foundation_record in by_source[FOUNDATION_SOURCE_ID]:
        for sr_record in by_source[SR_LEGACY_SOURCE_ID]:
            similarity = _core_token_similarity(foundation_record, sr_record)
            if similarity < _JACCARD_THRESHOLD:
                continue
            if _preparation_and_formulation_compatible(
                foundation_record, sr_record
            ):
                continue
            excluded_pair_candidates.append(
                (
                    similarity,
                    foundation_record["recordId"],
                    sr_record["recordId"],
                )
            )
    excluded_pair_candidates.sort(
        key=lambda candidate: (-candidate[0], candidate[1], candidate[2])
    )
    excluded_pairs: list[dict[str, Any]] = []
    for index, (similarity, foundation_id, sr_legacy_id) in enumerate(
        excluded_pair_candidates, start=1
    ):
        foundation_record = records_by_id[foundation_id]
        sr_record = records_by_id[sr_legacy_id]
        pair = (foundation_record, sr_record)
        exclusion_reasons = []
        if _hint_conflict(pair, _preparation_hints):
            exclusion_reasons.append("preparation_state")
        if _hint_conflict(pair, _formulation_hints):
            exclusion_reasons.append("formulation")
        nutrient_conflicts = [
            conflict
            for conflict in _group_conflicts([foundation_record, sr_record])
            if conflict["type"] in ("nutrient_values", "nutrient_presence")
        ]
        excluded_pairs.append(
            {
                "excludedPairId": f"excluded-{index:04d}",
                "foundationRecordId": foundation_record["recordId"],
                "foundationSourceId": foundation_record["sourceId"],
                "foundationSourceRecordId": foundation_record["sourceRecordId"],
                "srLegacyRecordId": sr_record["recordId"],
                "srLegacySourceId": sr_record["sourceId"],
                "srLegacySourceRecordId": sr_record["sourceRecordId"],
                "recordIds": sorted(
                    [foundation_record["recordId"], sr_record["recordId"]]
                ),
                "foundationOriginalName": foundation_record["originalName"],
                "srLegacyOriginalName": sr_record["originalName"],
                "similarity": round(similarity, 6),
                "exclusionReasons": exclusion_reasons,
                "preparationHints": {
                    "foundation": list(
                        _preparation_hints(foundation_record.get("originalName"))
                    ),
                    "srLegacy": list(
                        _preparation_hints(sr_record.get("originalName"))
                    ),
                },
                "formulationHints": {
                    "foundation": list(
                        _formulation_hints(foundation_record.get("originalName"))
                    ),
                    "srLegacy": list(
                        _formulation_hints(sr_record.get("originalName"))
                    ),
                },
                "nutrientConflicts": nutrient_conflicts,
            }
        )

    unmatched_records = [
        {
            "recordId": record["recordId"],
            "sourceId": record["sourceId"],
            "sourceRecordId": record["sourceRecordId"],
            "originalName": record["originalName"],
            "normalizedName": normalize_name(record["originalName"]),
        }
        for record in records
        if record["recordId"] not in assigned
    ]

    within_source_duplicates: list[dict[str, Any]] = []
    for source_id in SOURCE_IDS:
        by_name: dict[str, list[str]] = defaultdict(list)
        for record in by_source[source_id]:
            normalized = normalize_name(record.get("originalName"))
            if normalized:
                by_name[normalized].append(record["recordId"])
        for normalized in sorted(by_name):
            record_ids = sorted(by_name[normalized])
            if len(record_ids) > 1:
                duplicate_records = [
                    records_by_id[record_id] for record_id in record_ids
                ]
                within_source_duplicates.append(
                    {
                        "sourceId": source_id,
                        "normalizedName": normalized,
                        "reviewCategory": "within_source_duplicate_review",
                        "requiresManualReview": True,
                        "recordIds": record_ids,
                        "conflicts": _group_conflicts(duplicate_records),
                    }
                )

    exact_groups = [
        group for group in groups if group["matchType"] == "exact_normalized_name"
    ]
    likely_groups = [
        group for group in groups if group["matchType"] == "likely_equivalent"
    ]
    conflicts_by_type = {
        "preparation_state": 0,
        "formulation": 0,
        "food_kind": 0,
        "nutrient_values": 0,
        "nutrient_presence": 0,
    }
    conflicted_group_record_ids: set[str] = set()
    for group in groups:
        if group["conflicts"]:
            conflicted_group_record_ids.update(group["recordIds"])
        for conflict in group["conflicts"]:
            conflicts_by_type[conflict["type"]] += 1

    confidence_counts = {
        confidence: sum(
            1 for group in groups if group["confidence"] == confidence
        )
        for confidence in ("high", "medium", "low")
    }

    summary = {
        "totalSourceRecords": len(records),
        "foundationRecords": len(by_source[FOUNDATION_SOURCE_ID]),
        "srLegacyRecords": len(by_source[SR_LEGACY_SOURCE_ID]),
        "matchGroups": len(groups),
        "confidenceCounts": confidence_counts,
        "exactNameMatchGroups": len(exact_groups),
        "exactNameMatchedFoundationRecords": sum(
            len(group["foundationRecordIds"]) for group in exact_groups
        ),
        "exactNameMatchedSrLegacyRecords": sum(
            len(group["srLegacyRecordIds"]) for group in exact_groups
        ),
        "likelyEquivalentGroups": len(likely_groups),
        "likelyEquivalentFoundationRecords": sum(
            len(group["foundationRecordIds"]) for group in likely_groups
        ),
        "likelyEquivalentSrLegacyRecords": sum(
            len(group["srLegacyRecordIds"]) for group in likely_groups
        ),
        "unmatchedRecords": len(unmatched_records),
        "withinSourceDuplicateGroups": len(within_source_duplicates),
        "withinSourceDuplicateGroupsWithConflicts": sum(
            bool(group["conflicts"]) for group in within_source_duplicates
        ),
        "acceptedMatchGroupsWithConflicts": sum(
            bool(group["conflicts"]) for group in groups
        ),
        "acceptedMatchGroupRecordsWithConflicts": len(conflicted_group_record_ids),
        "acceptedMatchGroupConflictsByType": conflicts_by_type,
        "excludedPairs": len(excluded_pairs),
        "preparationConflictedExcludedPairs": sum(
            "preparation_state" in pair["exclusionReasons"]
            for pair in excluded_pairs
        ),
        "formulationConflictedExcludedPairs": sum(
            "formulation" in pair["exclusionReasons"] for pair in excluded_pairs
        ),
    }

    return {
        "inventoryVersion": INVENTORY_VERSION,
        "script": SCRIPT_NAME,
        "autoMergeApplied": False,
        "canonicalIdsAssigned": False,
        "matchingRules": _matching_rules_documentation(),
        "sourceReports": {
            FOUNDATION_SOURCE_ID: foundation_report,
            SR_LEGACY_SOURCE_ID: sr_legacy_report,
        },
        "summary": summary,
        "sourceRecords": {
            record_id: records_by_id[record_id] for record_id in sorted(records_by_id)
        },
        "matchGroups": groups,
        "excludedPairs": excluded_pairs,
        "withinSourceDuplicates": within_source_duplicates,
        "unmatchedRecords": unmatched_records,
    }


def _conflict_labels(conflicts: list[dict[str, Any]]) -> str:
    if not conflicts:
        return "none"
    labels = []
    for conflict in conflicts:
        if conflict["type"] in ("nutrient_values", "nutrient_presence"):
            labels.append(f"{conflict['type']}:{conflict['nutrientCode']}")
        else:
            labels.append(conflict["type"])
    return ", ".join(labels)


def render_summary_markdown(inventory: Mapping[str, Any]) -> str:
    summary = inventory["summary"]
    lines = [
        "# USDA Catalogue Reconciliation Summary",
        "",
        "No automatic merge is applied: all groups are review proposals only. "
        "No canonical food IDs are assigned and publication gates remain closed.",
        "",
        f"- Inventory version: `{inventory['inventoryVersion']}`",
        f"- Script: `{inventory['script']}`",
        f"- Auto-merge applied: `{inventory['autoMergeApplied']}`",
        f"- Canonical IDs assigned: `{inventory['canonicalIdsAssigned']}`",
        "",
        "## Counts",
        "",
        "| Metric | Count |",
        "|---|---:|",
        f"| Total source records | {summary['totalSourceRecords']} |",
        f"| Foundation records | {summary['foundationRecords']} |",
        f"| SR Legacy records | {summary['srLegacyRecords']} |",
        f"| Match groups | {summary['matchGroups']} |",
        f"| High-confidence groups | {summary['confidenceCounts']['high']} |",
        f"| Medium-confidence groups | {summary['confidenceCounts']['medium']} |",
        f"| Low-confidence groups | {summary['confidenceCounts']['low']} |",
        f"| Exact normalized-name groups | {summary['exactNameMatchGroups']} |",
        f"| Exact matched Foundation records | {summary['exactNameMatchedFoundationRecords']} |",
        f"| Exact matched SR Legacy records | {summary['exactNameMatchedSrLegacyRecords']} |",
        f"| Likely equivalent groups | {summary['likelyEquivalentGroups']} |",
        f"| Likely Foundation records | {summary['likelyEquivalentFoundationRecords']} |",
        f"| Likely SR Legacy records | {summary['likelyEquivalentSrLegacyRecords']} |",
        f"| Unmatched records | {summary['unmatchedRecords']} |",
        f"| Within-source duplicate groups | {summary['withinSourceDuplicateGroups']} |",
        f"| Within-source duplicate groups with conflicts | {summary['withinSourceDuplicateGroupsWithConflicts']} |",
        f"| Accepted match groups with conflicts | {summary['acceptedMatchGroupsWithConflicts']} |",
        f"| Accepted match-group records with conflicts | {summary['acceptedMatchGroupRecordsWithConflicts']} |",
        f"| Excluded candidate pairs | {summary['excludedPairs']} |",
        f"| Preparation-conflicted excluded pairs | {summary['preparationConflictedExcludedPairs']} |",
        f"| Formulation-conflicted excluded pairs | {summary['formulationConflictedExcludedPairs']} |",
        "",
        "## Matching rules",
        "",
        f"- Name normalization: {inventory['matchingRules']['nameNormalization']}",
        f"- Exact matches: {inventory['matchingRules']['exactMatch']}",
        f"- Likely equivalents: {inventory['matchingRules']['likelyEquivalent']}",
        f"- Excluded candidate pairs: {inventory['matchingRules']['excludedPairs']}",
        f"- Core-token Jaccard threshold: `{inventory['matchingRules']['jaccardThreshold']}`",
        f"- Pairwise edges: {inventory['matchingRules']['pairwiseEdges']}",
        f"- Nutrient conflict rule: {inventory['matchingRules']['nutrientConflictRules']['description']}",
        f"- Nutrient presence rule: {inventory['matchingRules']['nutrientPresenceRule']}",
        "- Conflicts are heuristic review flags only; they never assign canonical preparation state, food kind, or nutrient values.",
        "",
        "## Accepted match-group conflict counts",
        "",
        "These counts cover accepted `matchGroups` only. Within-source duplicate "
        "group conflicts and excluded-pair conflicts are reported separately. "
        "Zero preparation/formulation conflict counts here cannot be interpreted "
        "as zero detected preparation/formulation conflicts overall.",
        "",
        "| Conflict type | Count |",
        "|---|---:|",
        f"| `preparation_state` | {summary['acceptedMatchGroupConflictsByType']['preparation_state']} |",
        f"| `formulation` | {summary['acceptedMatchGroupConflictsByType']['formulation']} |",
        f"| `food_kind` | {summary['acceptedMatchGroupConflictsByType']['food_kind']} |",
        f"| `nutrient_values` | {summary['acceptedMatchGroupConflictsByType']['nutrient_values']} |",
        f"| `nutrient_presence` | {summary['acceptedMatchGroupConflictsByType']['nutrient_presence']} |",
        "",
        "## Excluded-pair review counts",
        "",
        "Excluded candidate pairs meet the core-token similarity threshold but are "
        "not accepted match groups because preparation or formulation hints differ, "
        "including explicit-versus-unspecified distinctions. Excluded-pair conflicts "
        "are not counted in accepted match-group conflict counts and do not merge or "
        "remove source records.",
        "",
        "| Metric | Count |",
        "|---|---:|",
        f"| Excluded candidate pairs | {summary['excludedPairs']} |",
        f"| Preparation-conflicted excluded pairs | {summary['preparationConflictedExcludedPairs']} |",
        f"| Formulation-conflicted excluded pairs | {summary['formulationConflictedExcludedPairs']} |",
        "",
        "| Excluded pair | Similarity | Foundation record | SR Legacy record | Foundation name | SR Legacy name | Exclusion reasons | Nutrient conflicts |",
        "|---|---:|---|---|---|---|---|---|",
    ]
    for pair in inventory["excludedPairs"]:
        lines.append(
            f"| `{pair['excludedPairId']}` | {pair['similarity']} | "
            f"`{pair['foundationRecordId']}` | `{pair['srLegacyRecordId']}` | "
            f"{pair['foundationOriginalName']} | {pair['srLegacyOriginalName']} | "
            f"{', '.join(pair['exclusionReasons'])} | "
            f"{_conflict_labels(pair['nutrientConflicts'])} |"
        )
    lines.extend(
        [
            "",
            "## Match groups",
            "",
            "| Group | Match type | Rule | Confidence | Foundation records | SR Legacy records | Normalized names | Conflicts |",
            "|---|---|---|---|---:|---:|---|---|",
        ]
    )
    for group in inventory["matchGroups"]:
        names = "; ".join(group["normalizedNames"])
        lines.append(
            f"| `{group['groupId']}` | `{group['matchType']}` | "
            f"`{group['matchRule']}` | `{group['confidence']}` | "
            f"{len(group['foundationRecordIds'])} | {len(group['srLegacyRecordIds'])} | "
            f"{names} | {_conflict_labels(group['conflicts'])} |"
        )
    lines.extend(
        [
            "",
            "## Review boundary",
            "",
            "- `matchGroups` and `unmatchedRecords` reference full original candidate objects under `sourceRecords`.",
            "- Each match group records pairwise `matchEdges` with similarity scores so reviewers can inspect why records were clustered.",
            "- `excludedPairs` records cross-source pairs rejected for differing preparation or formulation hints; each source record remains preserved and may independently belong to another accepted group or remain unmatched.",
            "- Candidate identities, provenance, nutrient values, and portions are retained unchanged.",
            "- No records were merged, no aliases were created, and no publication gates were opened.",
            "",
        ]
    )
    return "\n".join(lines)


def write_inventory(
    inventory: Mapping[str, Any],
    output_path: Path,
    summary_path: Path,
) -> None:
    output_path.parent.mkdir(parents=True, exist_ok=True)
    with open(output_path, "w", encoding="utf-8") as file:
        json.dump(inventory, file, indent=2, ensure_ascii=False)
        file.write("\n")
    summary_path.parent.mkdir(parents=True, exist_ok=True)
    summary_path.write_text(render_summary_markdown(inventory), encoding="utf-8")


def read_jsonl(path: Path) -> list[dict[str, Any]]:
    rows = []
    with open(path, encoding="utf-8") as file:
        for line in file:
            if line.strip():
                rows.append(json.loads(line))
    return rows


def read_json(path: Path) -> dict[str, Any]:
    with open(path, encoding="utf-8") as file:
        return json.load(file)


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Build a deterministic USDA candidate reconciliation inventory."
    )
    parser.add_argument("--foundation-candidates", type=Path, default=FOUNDATION_CANDIDATES)
    parser.add_argument("--sr-legacy-candidates", type=Path, default=SR_LEGACY_CANDIDATES)
    parser.add_argument("--foundation-report", type=Path, default=FOUNDATION_REPORT)
    parser.add_argument("--sr-legacy-report", type=Path, default=SR_LEGACY_REPORT)
    parser.add_argument("--output", type=Path, default=OUTPUT)
    parser.add_argument("--summary", type=Path, default=SUMMARY)
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> dict[str, Any]:
    args = parse_args(argv)
    inventory = build_inventory(
        read_jsonl(args.foundation_candidates),
        read_jsonl(args.sr_legacy_candidates),
        foundation_report=read_json(args.foundation_report),
        sr_legacy_report=read_json(args.sr_legacy_report),
    )
    write_inventory(inventory, args.output, args.summary)
    print(json.dumps(inventory["summary"], indent=2))
    return inventory["summary"]


if __name__ == "__main__":
    main()
