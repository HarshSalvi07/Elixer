"""Build a deterministic canonical catalogue from explicitly approved USDA groups.

Reads the audited reconciliation inventory, generated review queue, and separate
reviewer-owned decision ledger. Only current, valid ``accept_equivalent``
decisions for accepted equivalence groups become canonical records. Source
records, nutrient values, and portions remain source-specific.
"""

from __future__ import annotations

import argparse
import copy
import hashlib
import json
import math
import re
import sys
from pathlib import Path
from typing import Any, Mapping

from manage_usda_reconciliation_review_decisions import (
    validate_ledger,
    write_json_atomic,
)
from reconcile_usda_candidates import (
    _preparation_hints,
    infer_food_kind_hint,
)
from usda_nutrient_mapping import (
    CANONICAL_NUTRIENT_CODES,
    LICENCE_ID,
    PRIMARY_NUTRIENT_CODES,
    USDA_FDC_ATTRIBUTION_TEXT,
    validate_archive_sha256,
    validate_extraction_date,
)

ROOT = Path(__file__).resolve().parents[2]

SOURCE_INVENTORY = ROOT / "data/processed/usda_catalogue_reconciliation_inventory.json"
SOURCE_QUEUE = ROOT / "data/processed/usda_catalogue_reconciliation_review_queue.json"
DECISIONS_LEDGER = (
    ROOT / "data/processed/usda_catalogue_reconciliation_review_decisions.json"
)
OUTPUT = ROOT / "data/processed/usda_canonical_catalogue.json"
SUMMARY = ROOT / "data/processed/usda_canonical_catalogue_summary.md"

SCRIPT_NAME = "build_usda_canonical_catalogue.py"
CANONICAL_CATALOGUE_VERSION = "1.0.0"
SUPPORTED_INVENTORY_VERSION = "3.0.0"
PROFILE_VERSION = "1.0.0"
PROFILE_STATUS = "draft"

FOOD_CATEGORIES = (
    "grains_and_pasta",
    "vegetables",
    "fruits",
    "legumes_and_pulses",
    "nuts_and_seeds",
    "dairy_and_alternatives",
    "meat_poultry_and_fish",
    "eggs",
    "fats_and_oils",
    "beverages",
    "sweets_and_snacks",
    "mixed_dishes",
    "other",
)
FOOD_KINDS = ("raw", "cooked", "composite", "packaged")
FOOD_PREPARATION_STATES = ("raw", "cooked", "processed", "packaged")
CANONICAL_FOOD_STATUSES = ("draft", "approved", "deprecated")
PROFILE_STATUSES = ("draft", "approved", "rejected")
EXTERNAL_SOURCE_IDS = ("usda_fdc_foundation", "usda_fdc_sr_legacy")
MEASUREMENT_UNITS = ("g", "ml")
DECISION_STATUSES = (
    "pending",
    "accept_equivalent",
    "reject_equivalence",
    "defer",
)
SOURCE_LICENCE_POLICIES = [
    {
        "sourceId": source_id,
        "licenceId": LICENCE_ID,
        "acceptanceStatus": "pending_product_signoff",
        "attributionText": USDA_FDC_ATTRIBUTION_TEXT,
    }
    for source_id in EXTERNAL_SOURCE_IDS
]
_SHA256_PATTERN = re.compile(r"^[0-9a-f]{64}$")

_CATEGORY_BY_SOURCE_CATEGORY = {
    "American Indian/Alaska Native Foods": "mixed_dishes",
    "Baby Foods": "other",
    "Baked Products": "grains_and_pasta",
    "Beef Products": "meat_poultry_and_fish",
    "Beverages": "beverages",
    "Breakfast Cereals": "grains_and_pasta",
    "Cereal Grains and Pasta": "grains_and_pasta",
    "Dairy and Egg Products": "dairy_and_alternatives",
    "Fast Foods": "mixed_dishes",
    "Fats and Oils": "fats_and_oils",
    "Finfish and Shellfish Products": "meat_poultry_and_fish",
    "Fruits and Fruit Juices": "fruits",
    "Lamb, Veal, and Game Products": "meat_poultry_and_fish",
    "Legumes and Legume Products": "legumes_and_pulses",
    "Meals, Entrees, and Side Dishes": "mixed_dishes",
    "Nut and Seed Products": "nuts_and_seeds",
    "Pork Products": "meat_poultry_and_fish",
    "Poultry Products": "meat_poultry_and_fish",
    "Restaurant Foods": "mixed_dishes",
    "Sausages and Luncheon Meats": "meat_poultry_and_fish",
    "Snacks": "sweets_and_snacks",
    "Soups, Sauces, and Gravies": "mixed_dishes",
    "Spices and Herbs": "other",
    "Sweets": "sweets_and_snacks",
    "Vegetables and Vegetable Products": "vegetables",
}


def _require(condition: bool, message: str) -> None:
    if not condition:
        raise ValueError(message)


def _sha256_file(path: Path) -> str:
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def _load_json(path: Path) -> Any:
    return json.loads(Path(path).read_text(encoding="utf-8"))


def _is_number(value: Any) -> bool:
    return (
        isinstance(value, (int, float))
        and not isinstance(value, bool)
        and math.isfinite(float(value))
    )


def _is_non_empty_string(value: Any) -> bool:
    return isinstance(value, str) and bool(value.strip())


def _display_number(value: Any) -> str:
    if value is None:
        return "missing (null)"
    if _is_number(value):
        return str(float(value))
    return str(value)


def _validate_origin(origin: Any, context: str) -> None:
    _require(isinstance(origin, Mapping), f"Invalid {context} origin")
    _require(
        origin.get("kind") == "external_source",
        f"Invalid {context} origin kind",
    )
    _require(
        origin.get("sourceId") in EXTERNAL_SOURCE_IDS,
        f"Invalid {context} origin sourceId",
    )
    _require(
        _is_non_empty_string(origin.get("sourceVersion")),
        f"Invalid {context} origin sourceVersion",
    )
    _require(
        _is_non_empty_string(origin.get("sourceRecordId")),
        f"Invalid {context} origin sourceRecordId",
    )
    _require(
        origin.get("licenceId") == LICENCE_ID,
        f"Invalid {context} origin licenceId",
    )


def _validate_source_provenance(
    record: Mapping[str, Any],
    record_id: str,
    source_reports: Mapping[str, Any],
) -> None:
    provenance = record.get("provenance")
    _require(
        isinstance(provenance, Mapping),
        f"Missing provenance for source record {record_id}",
    )
    source_id = record.get("sourceId")
    _require(
        source_id in EXTERNAL_SOURCE_IDS,
        f"Invalid sourceId for source record {record_id}",
    )
    _require(
        provenance.get("sourceId") == source_id,
        f"Invalid provenance sourceId for source record {record_id}",
    )
    _require(
        _is_non_empty_string(provenance.get("sourceDataset")),
        f"Invalid provenance sourceDataset for source record {record_id}",
    )
    _require(
        provenance.get("sourceVersion") == record.get("sourceVersion"),
        f"Invalid provenance sourceVersion for source record {record_id}",
    )
    _require(
        provenance.get("licenceId") == LICENCE_ID,
        f"Invalid provenance licenceId for source record {record_id}",
    )
    _require(
        _is_non_empty_string(provenance.get("attributionText")),
        f"Invalid provenance attributionText for source record {record_id}",
    )
    _require(
        provenance.get("sourceFoodId") == record.get("sourceRecordId"),
        f"Invalid provenance sourceFoodId for source record {record_id}",
    )
    try:
        validate_archive_sha256(provenance.get("archiveSha256"))
    except ValueError as error:
        raise ValueError(
            f"Invalid provenance archiveSha256 for source record {record_id}: {error}"
        ) from error
    try:
        validate_extraction_date(provenance.get("extractionDate"))
    except ValueError as error:
        raise ValueError(
            f"Invalid provenance extractionDate for source record {record_id}: {error}"
        ) from error
    _require(
        _is_non_empty_string(provenance.get("extractionScript")),
        f"Invalid provenance extractionScript for source record {record_id}",
    )
    _require(
        _is_non_empty_string(provenance.get("extractionScriptVersion")),
        f"Invalid provenance extractionScriptVersion for source record {record_id}",
    )

    report = source_reports.get(source_id)
    _require(
        isinstance(report, Mapping),
        f"Missing source report for source record {record_id}",
    )
    _require(
        report.get("archiveSha256") == provenance.get("archiveSha256"),
        f"Mismatched provenance archiveSha256 for source record {record_id}",
    )
    _require(
        report.get("sourceVersion") == record.get("sourceVersion"),
        f"Mismatched sourceVersion for source record {record_id}",
    )
    _require(
        report.get("licenceId") == LICENCE_ID,
        f"Invalid source report licenceId for source record {record_id}",
    )


def _validate_source_record(
    record_id: str,
    record: Any,
    source_reports: Mapping[str, Any],
) -> None:
    _require(isinstance(record, Mapping), f"Malformed source record: {record_id}")
    _require(
        record.get("recordId") == record_id,
        f"Source record key mismatch: {record_id}",
    )
    for field in ("sourceVersion", "sourceRecordId", "originalName"):
        _require(
            _is_non_empty_string(record.get(field)),
            f"Missing {field} for source record {record_id}",
        )
    source_id = record.get("sourceId")
    _require(
        source_id in EXTERNAL_SOURCE_IDS,
        f"Unsupported sourceId for source record {record_id}",
    )
    _require(
        record.get("licenceId") == LICENCE_ID,
        f"Invalid licenceId for source record {record_id}",
    )
    _validate_source_provenance(record, record_id, source_reports)

    basis = record.get("basis")
    _require(
        isinstance(basis, Mapping)
        and basis.get("quantity") == 100
        and basis.get("unit") in MEASUREMENT_UNITS,
        f"Invalid basis for source record {record_id}",
    )
    values = record.get("values")
    _require(
        isinstance(values, Mapping),
        f"Missing nutrient values for source record {record_id}",
    )
    unknown = sorted(set(values) - set(CANONICAL_NUTRIENT_CODES))
    _require(
        not unknown,
        f"Unknown nutrient codes for source record {record_id}: {unknown}",
    )
    for code, value in values.items():
        if value is not None and (not _is_number(value) or float(value) < 0):
            raise ValueError(
                f"Invalid nutrient value for source record {record_id}: {code}"
            )

    nutrient_provenance = record.get("nutrientProvenance")
    _require(
        isinstance(nutrient_provenance, Mapping),
        f"Missing nutrientProvenance for source record {record_id}",
    )
    unknown_provenance = sorted(
        set(nutrient_provenance) - set(CANONICAL_NUTRIENT_CODES)
    )
    _require(
        not unknown_provenance,
        f"Unknown nutrientProvenance codes for source record {record_id}: "
        f"{unknown_provenance}",
    )
    for code, value in values.items():
        detail = nutrient_provenance.get(code)
        if value is None:
            _require(
                detail is None or isinstance(detail, Mapping),
                f"Invalid nutrientProvenance for source record {record_id}: {code}",
            )
        else:
            _require(
                isinstance(detail, Mapping),
                f"Missing nutrientProvenance for source record {record_id}: {code}",
            )

    portions = record.get("portions")
    _require(
        isinstance(portions, list),
        f"Missing portions list for source record {record_id}",
    )
    seen_portion_ids: set[str] = set()
    for index, portion in enumerate(portions):
        _require(
            isinstance(portion, Mapping),
            f"Malformed portion {index} for source record {record_id}",
        )
        source_portion_id = portion.get("sourcePortionId")
        _require(
            (
                isinstance(source_portion_id, (str, int))
                and not isinstance(source_portion_id, bool)
                and bool(str(source_portion_id).strip())
            ),
            f"Missing sourcePortionId in portion {index} for source record {record_id}",
        )
        _require(
            str(source_portion_id) not in seen_portion_ids,
            f"Duplicate sourcePortionId for source record {record_id}: "
            f"{source_portion_id}",
        )
        seen_portion_ids.add(str(source_portion_id))
        _require(
            _is_non_empty_string(portion.get("label")),
            f"Missing portion label for source record {record_id}",
        )
        measurement = portion.get("measurement")
        _require(
            isinstance(measurement, Mapping)
            and _is_number(measurement.get("amount"))
            and float(measurement["amount"]) > 0
            and measurement.get("unit") in MEASUREMENT_UNITS,
            f"Invalid portion measurement for source record {record_id}",
        )
        source_amount = portion.get("sourceAmount")
        _require(
            source_amount is None
            or (_is_number(source_amount) and float(source_amount) >= 0),
            f"Invalid portion sourceAmount for source record {record_id}",
        )
        data_points = portion.get("dataPoints")
        _require(
            data_points is None
            or (
                isinstance(data_points, int)
                and not isinstance(data_points, bool)
                and data_points >= 0
            ),
            f"Invalid portion dataPoints for source record {record_id}",
        )


def _validate_inventory_and_queue(
    inventory: Any, queue: Any
) -> tuple[Mapping[str, Any], Mapping[str, Any], dict[str, Mapping[str, Any]], dict[str, Mapping[str, Any]]]:
    _require(isinstance(inventory, Mapping), "Malformed source inventory: expected object")
    _require(isinstance(queue, Mapping), "Malformed generated queue: expected object")
    _require(
        inventory.get("inventoryVersion") == SUPPORTED_INVENTORY_VERSION,
        f"Unsupported inventory version: {inventory.get('inventoryVersion')!r}",
    )
    source_records = inventory.get("sourceRecords")
    source_reports = inventory.get("sourceReports")
    match_groups = inventory.get("matchGroups")
    excluded_pairs = inventory.get("excludedPairs")
    _require(isinstance(source_records, Mapping), "Missing sourceRecords map")
    _require(isinstance(source_reports, Mapping), "Missing sourceReports map")
    _require(isinstance(match_groups, list), "Missing matchGroups list")
    _require(isinstance(excluded_pairs, list), "Missing excludedPairs list")

    groups_by_id: dict[str, Mapping[str, Any]] = {}
    for index, group in enumerate(match_groups):
        _require(isinstance(group, Mapping), f"Malformed match group at index {index}")
        group_id = group.get("groupId")
        _require(
            _is_non_empty_string(group_id),
            f"Missing match group ID at index {index}",
        )
        _require(group_id not in groups_by_id, f"Duplicate match group ID: {group_id}")
        groups_by_id[group_id] = group
    pairs_by_id: dict[str, Mapping[str, Any]] = {}
    for index, pair in enumerate(excluded_pairs):
        _require(isinstance(pair, Mapping), f"Malformed excluded pair at index {index}")
        pair_id = pair.get("excludedPairId")
        _require(
            _is_non_empty_string(pair_id),
            f"Missing excluded pair ID at index {index}",
        )
        _require(pair_id not in pairs_by_id, f"Duplicate excluded pair ID: {pair_id}")
        pairs_by_id[pair_id] = pair

    review_items = queue.get("reviewItems")
    _require(isinstance(review_items, list), "Malformed generated queue: reviewItems must be a list")
    for item in review_items:
        _require(isinstance(item, Mapping), "Malformed generated queue item")
        queue_category = item.get("queueCategory")
        reference_id = item.get("referenceId")
        record_ids = item.get("recordIds")
        _require(
            isinstance(record_ids, list)
            and all(_is_non_empty_string(record_id) for record_id in record_ids),
            f"Invalid recordIds for review item {item.get('reviewItemId')}",
        )
        if queue_category == "accepted_match_group":
            group = groups_by_id.get(reference_id)
            _require(
                group is not None,
                f"Unknown match group reference: {reference_id}",
            )
            _require(
                group.get("recordIds") == record_ids,
                f"Review item recordIds do not match match group: {reference_id}",
            )
        elif queue_category == "excluded_candidate_pair":
            pair = pairs_by_id.get(reference_id)
            _require(
                pair is not None,
                f"Unknown excluded pair reference: {reference_id}",
            )
            _require(
                pair.get("recordIds") == record_ids,
                f"Review item recordIds do not match excluded pair: {reference_id}",
            )
        else:
            raise ValueError(
                f"Unsupported queue category for review item "
                f"{item.get('reviewItemId')}: {queue_category!r}"
            )
    return inventory, queue, groups_by_id, pairs_by_id


def _stable_food_id(record_ids: list[str]) -> str:
    payload = "\n".join(sorted(record_ids)).encode("utf-8")
    digest = hashlib.sha256(payload).hexdigest()[:24]
    return f"canonical-food:{digest}"


def _validated_inventory_record_sets(
    inventory: Mapping[str, Any],
) -> dict[str, set[str] | dict[str, set[str]]]:
    source_records = inventory["sourceRecords"]
    known_ids = set(source_records)
    unmatched_entries = inventory.get("unmatchedRecords")
    _require(
        isinstance(unmatched_entries, list),
        "Missing unmatchedRecords list",
    )
    unmatched_ids: set[str] = set()
    for entry in unmatched_entries:
        _require(isinstance(entry, Mapping), "Malformed unmatched record")
        record_id = entry.get("recordId")
        _require(
            _is_non_empty_string(record_id) and record_id in known_ids,
            f"Unknown unmatched record: {record_id!r}",
        )
        _require(
            record_id not in unmatched_ids,
            f"Duplicate unmatched record: {record_id}",
        )
        unmatched_ids.add(record_id)

    def group_ids(groups: Any, context: str) -> dict[str, set[str]]:
        _require(isinstance(groups, list), f"Missing {context} list")
        result: dict[str, set[str]] = {}
        for index, group in enumerate(groups):
            _require(isinstance(group, Mapping), f"Malformed {context} group")
            ids = group.get("recordIds")
            _require(
                isinstance(ids, list)
                and all(_is_non_empty_string(record_id) for record_id in ids),
                f"Malformed {context} recordIds",
            )
            group_id = (
                group.get("groupId")
                or group.get("excludedPairId")
                or f"{context}:{index}"
            )
            _require(_is_non_empty_string(group_id), f"Missing {context} ID")
            _require(group_id not in result, f"Duplicate {context} ID: {group_id}")
            for record_id in ids:
                _require(
                    record_id in known_ids,
                    f"Unknown {context} record: {record_id}",
                )
            result[str(group_id)] = set(ids)
        return result

    groups_by_review_category = {
        "exact_name_match_review": set(),
        "likely_equivalent_review": set(),
    }
    for group in inventory["matchGroups"]:
        category = group.get("reviewCategory")
        if category in groups_by_review_category:
            groups_by_review_category[category].update(group["recordIds"])
    return {
        "known": known_ids,
        "unmatched": unmatched_ids,
        "exact": groups_by_review_category["exact_name_match_review"],
        "likely": groups_by_review_category["likely_equivalent_review"],
        "excluded": set().union(
            *group_ids(inventory.get("excludedPairs"), "excluded pair").values()
        ) if inventory.get("excludedPairs") else set(),
        "duplicates": set().union(
            *group_ids(
                inventory.get("withinSourceDuplicates"),
                "within-source duplicate",
            ).values()
        ) if inventory.get("withinSourceDuplicates") else set(),
    }


def _has_complete_primary_nutrients(record: Mapping[str, Any]) -> bool:
    values = record.get("values")
    if not isinstance(values, Mapping):
        return False
    for code in PRIMARY_NUTRIENT_CODES:
        value = values.get(code)
        if value is None or not _is_number(value) or float(value) < 0:
            return False
    return True


def standalone_eligible_record_ids(inventory: Mapping[str, Any]) -> list[str]:
    """Return sorted standalone records safe to expose without equivalence review.

    Only unmatched records that are not preparation/formulation conflict pairs,
    not within-source duplicates, and have complete numeric primary nutrients
    are eligible. Pending equivalence decisions are never included.
    """
    sets = _validated_inventory_record_sets(inventory)
    source_records = inventory["sourceRecords"]
    candidate_ids = (
        sets["unmatched"] - sets["excluded"] - sets["duplicates"]
    )
    eligible = [
        record_id
        for record_id in candidate_ids
        if _has_complete_primary_nutrients(source_records[record_id])
    ]
    return sorted(eligible)


_EXPANSION_CATEGORY_PRIORITY = (
    "meat_poultry_and_fish",
    "vegetables",
    "fruits",
    "grains_and_pasta",
    "dairy_and_alternatives",
    "legumes_and_pulses",
    "nuts_and_seeds",
    "eggs",
    "fats_and_oils",
    "beverages",
    "sweets_and_snacks",
    "mixed_dishes",
    "other",
)


def classify_usda_catalogue_expansion(
    inventory: Mapping[str, Any],
    foundation_report: Mapping[str, Any] | None = None,
    sr_legacy_report: Mapping[str, Any] | None = None,
) -> dict[str, Any]:
    """Classify every extracted USDA record into expansion decision buckets."""
    sets = _validated_inventory_record_sets(inventory)
    source_records = inventory["sourceRecords"]
    known = sets["known"]
    rejected_payloads: list[Mapping[str, Any]] = []
    for report in (foundation_report, sr_legacy_report):
        if isinstance(report, Mapping):
            rejected = report.get("rejectedRecords") or []
            if isinstance(rejected, list):
                rejected_payloads.extend(rejected)
    rejected_ids = {
        item.get("recordId") or item.get("sourceRecordId")
        for item in rejected_payloads
        if isinstance(item, Mapping)
    }
    rejected_ids = {
        str(value) for value in rejected_ids if _is_non_empty_string(value)
    }

    invalid_primary = {
        record_id
        for record_id in known
        if not _has_complete_primary_nutrients(source_records[record_id])
    }
    remaining = set(known)
    category_e = remaining & invalid_primary
    remaining -= category_e
    category_d = remaining & sets["excluded"]
    remaining -= category_d
    category_b = remaining & sets["exact"]
    remaining -= category_b
    category_c = remaining & sets["likely"]
    remaining -= category_c
    category_f = remaining & sets["duplicates"]
    remaining -= category_f
    category_a = remaining & sets["unmatched"]
    remaining -= category_a
    # Any record not covered by existing review structures is unsafe to publish.
    category_f |= remaining

    by_source = lambda record_ids: {
        source_id: sum(
            1
            for record_id in record_ids
            if source_records[record_id]["sourceId"] == source_id
        )
        for source_id in EXTERNAL_SOURCE_IDS
    }
    by_category = lambda record_ids: {
        category: sorted(
            record_id
            for record_id in record_ids
            if _category_for_record(source_records[record_id]) == category
        )
        for category in FOOD_CATEGORIES
    }
    a_by_category = by_category(category_a)
    priority_rank = {
        category: index for index, category in enumerate(_EXPANSION_CATEGORY_PRIORITY)
    }
    optional_missing = {
        record_id
        for record_id in category_a
        if any(
            source_records[record_id]["values"].get(code) is None
            for code in CANONICAL_NUTRIENT_CODES
        )
    }
    no_portions = {
        record_id
        for record_id in category_a
        if not source_records[record_id].get("portions")
    }
    non_empty_categories = [
        category
        for category in _EXPANSION_CATEGORY_PRIORITY
        if a_by_category.get(category)
    ]
    priority_ordered = sorted(
        category_a,
        key=lambda record_id: (
            priority_rank.get(_category_for_record(source_records[record_id]), 99),
            not bool(source_records[record_id].get("portions")),
            source_records[record_id]["originalName"].casefold(),
            record_id,
        ),
    )
    return {
        "classificationVersion": "1.0.0",
        "inventoryVersion": inventory.get("inventoryVersion"),
        "extractedSourceRecords": len(known) + len(rejected_ids - known),
        "rejectedAtExtraction": {
            "count": len(rejected_ids),
            "recordIds": sorted(rejected_ids),
        },
        "summary": {
            "A_standaloneEligible": len(category_a),
            "B_exactNameEquivalenceCandidates": len(category_b),
            "C_likelyEquivalentCandidates": len(category_c),
            "D_preparationOrFormulationConflicts": len(category_d),
            "E_incompleteOrInvalidNutrition": len(category_e)
            + len(rejected_ids - known),
            "F_cannotPublishForOtherReason": len(category_f),
            "totalInventoryRecords": len(known),
            "extractedSourceRecords": len(known) + len(rejected_ids - known),
            "standaloneWithOptionalNutrientMissing": len(optional_missing),
            "standaloneWithoutStandardPortions": len(no_portions),
            "exactNameEquivalenceRecordsTotal": len(sets["exact"]),
        },
        "rawSetCounts": {
            "unmatchedRecords": len(sets["unmatched"]),
            "exactNameGroups": len(sets["exact"]),
            "likelyEquivalentRecords": len(sets["likely"]),
            "excludedPairRecords": len(sets["excluded"]),
            "withinSourceDuplicateRecords": len(sets["duplicates"]),
            "rejectedAtExtraction": len(rejected_ids - known),
        },
        "countsBySource": {
            "A": by_source(category_a),
            "B": by_source(category_b),
            "C": by_source(category_c),
            "D": by_source(category_d),
            "E_inventory": by_source(category_e),
            "F": by_source(category_f),
        },
        "standaloneByCategory": {
            category: len(ids) for category, ids in a_by_category.items()
        },
        "standalonePriorityCategories": non_empty_categories,
        "priorityOrderedStandaloneRecordIds": priority_ordered,
        "eligibleStandaloneRecordIds": sorted(category_a),
        "categories": {
            "A_standaloneEligible": sorted(category_a),
            "B_exactNameEquivalenceCandidates": sorted(category_b),
            "C_likelyEquivalentCandidates": sorted(category_c),
            "D_preparationOrFormulationConflicts": sorted(category_d),
            "E_incompleteOrInvalidNutrition": sorted(
                category_e | (rejected_ids - known)
            ),
            "F_cannotPublishForOtherReason": sorted(category_f),
        },
    }


def _category_for_record(record: Mapping[str, Any]) -> str:
    source_category = record.get("sourceCategory")
    category = _CATEGORY_BY_SOURCE_CATEGORY.get(source_category, "other")
    name = str(record.get("originalName", "")).lower()
    if source_category == "Dairy and Egg Products" and "egg" in name:
        return "eggs"
    return category


def _derive_food_fields(records: list[Mapping[str, Any]]) -> dict[str, str]:
    sorted_records = sorted(records, key=lambda record: record["recordId"])
    display_name = sorted(
        (record["originalName"], record["recordId"]) for record in records
    )[0][0]

    categories = [_category_for_record(record) for record in sorted_records]
    category = categories[0] if categories else "other"

    preparation_hints: set[str] = set()
    kind_hints: set[str] = set()
    for record in sorted_records:
        preparation_hints.update(_preparation_hints(record.get("originalName")))
        hint = infer_food_kind_hint(
            record.get("originalName"), record.get("sourceCategory")
        )
        if hint is not None:
            kind_hints.add(hint)

    if "raw" in preparation_hints:
        preparation_state = "raw"
    elif "cooked" in preparation_hints:
        preparation_state = "cooked"
    elif preparation_hints & {
        "processed",
        "canned",
        "frozen",
        "dried",
        "pasteurized",
    }:
        preparation_state = "processed"
    else:
        combined = " ".join(
            f"{record.get('originalName', '')} {record.get('sourceCategory', '')}"
            for record in sorted_records
        ).lower()
        packaged_terms = (
            "commercially prepared",
            "packaged",
            "instant",
            "ready-to-eat",
            "beverage",
            "snack",
            "cereal",
            "bread",
            "cheese",
            "yogurt",
            "milk",
        )
        preparation_state = (
            "packaged" if any(term in combined for term in packaged_terms) else "processed"
        )

    if preparation_state == "raw":
        food_kind = "raw"
    elif preparation_state == "cooked":
        food_kind = "cooked"
    elif preparation_state == "packaged":
        food_kind = "packaged"
    elif kind_hints & {
        "baked_product",
        "composite_dish",
        "seasoning",
        "snack_or_sweet",
    }:
        food_kind = "composite"
    else:
        food_kind = "packaged"

    return {
        "displayName": display_name,
        "category": category if category in FOOD_CATEGORIES else "other",
        "foodKind": food_kind if food_kind in FOOD_KINDS else "packaged",
        "preparationState": (
            preparation_state
            if preparation_state in FOOD_PREPARATION_STATES
            else "processed"
        ),
    }


def _external_origin(record: Mapping[str, Any]) -> dict[str, Any]:
    return {
        "kind": "external_source",
        "sourceId": record["sourceId"],
        "sourceVersion": record["sourceVersion"],
        "sourceRecordId": record["sourceRecordId"],
        "licenceId": record["licenceId"],
    }


def _profile_for_record(record: Mapping[str, Any], food_id: str) -> dict[str, Any]:
    values = {
        code: record.get("values", {}).get(code)
        for code in CANONICAL_NUTRIENT_CODES
    }
    return {
        "id": f"nutrition-profile:{food_id}:{record['recordId']}",
        "version": PROFILE_VERSION,
        "canonicalFoodId": food_id,
        "origin": _external_origin(record),
        "basis": copy.deepcopy(record["basis"]),
        "values": values,
        "status": PROFILE_STATUS,
    }


def _portions_for_record(record: Mapping[str, Any], food_id: str) -> list[dict[str, Any]]:
    origin = _external_origin(record)
    portions = []
    for portion in record.get("portions", []):
        portions.append(
            {
                "id": (
                    f"standard-portion:{food_id}:{record['recordId']}:"
                    f"{portion['sourcePortionId']}"
                ),
                "foodId": food_id,
                "label": portion["label"],
                "measurement": copy.deepcopy(portion["measurement"]),
                "origin": copy.deepcopy(origin),
            }
        )
    return portions


def _validate_stale_references(stale_references: Any) -> list[dict[str, Any]]:
    _require(
        isinstance(stale_references, list),
        "Malformed decision ledger: staleDecisionReferences must be a list",
    )
    validated = []
    for index, stale in enumerate(stale_references):
        _require(
            isinstance(stale, Mapping),
            f"Malformed stale decision reference at index {index}",
        )
        _require(
            _is_non_empty_string(stale.get("reviewItemId")),
            f"Malformed stale decision reference at index {index}: missing reviewItemId",
        )
        if "decision" in stale:
            _require(
                isinstance(stale["decision"], Mapping),
                f"Malformed stale decision reference at index {index}: invalid decision",
            )
        validated.append(copy.deepcopy(dict(stale)))
    return validated


def _summarize(
    queue: Mapping[str, Any],
    decisions_by_id: Mapping[str, Mapping[str, Any]],
    stale_references: list[Mapping[str, Any]],
    canonical_foods: list[Mapping[str, Any]],
    source_records: list[Mapping[str, Any]],
    profiles: list[Mapping[str, Any]],
    portions: list[Mapping[str, Any]],
    mappings: list[Mapping[str, Any]],
) -> dict[str, Any]:
    status_counts = {status: 0 for status in DECISION_STATUSES}
    outcomes = {
        "approved": 0,
        "pending": 0,
        "rejected": 0,
        "deferred": 0,
        "stale": len(stale_references),
        "excluded": 0,
    }
    for item in queue["reviewItems"]:
        decision = decisions_by_id[item["reviewItemId"]]
        status = decision["decisionStatus"]
        status_counts[status] += 1
        if item.get("queueCategory") == "excluded_candidate_pair":
            outcomes["excluded"] += 1
        elif status == "accept_equivalent":
            outcomes["approved"] += 1
        elif status == "pending":
            outcomes["pending"] += 1
        elif status == "reject_equivalence":
            outcomes["rejected"] += 1
        elif status == "defer":
            outcomes["deferred"] += 1

    mapped_by_source: dict[str, int] = {source_id: 0 for source_id in EXTERNAL_SOURCE_IDS}
    for record in source_records:
        mapped_by_source[record["sourceId"]] = (
            mapped_by_source.get(record["sourceId"], 0) + 1
        )

    return {
        "reviewItems": len(queue["reviewItems"]),
        "approvedEquivalenceGroups": len(mappings),
        "canonicalFoods": len(canonical_foods),
        "mappedSourceRecords": len(source_records),
        "mappedSourceRecordsBySourceId": mapped_by_source,
        "nutritionProfiles": len(profiles),
        "standardPortions": len(portions),
        "decisionStatusCounts": status_counts,
        "decisionOutcomeCounts": outcomes,
        "staleDecisionReferences": len(stale_references),
        "excludedCandidatePairs": outcomes["excluded"],
    }


def build_canonical_catalogue(
    inventory: Mapping[str, Any],
    queue: Mapping[str, Any],
    ledger: Mapping[str, Any],
    *,
    input_hashes: Mapping[str, str] | None = None,
    include_standalone: bool = False,
    standalone_record_ids: list[str] | None = None,
) -> dict[str, Any]:
    inventory, queue, groups_by_id, _pairs_by_id = _validate_inventory_and_queue(
        inventory, queue
    )
    validate_ledger(ledger, queue)
    stale_references = _validate_stale_references(
        ledger.get("staleDecisionReferences", [])
    )
    source_records_map = inventory["sourceRecords"]
    source_reports = inventory["sourceReports"]

    hashes: dict[str, str | None] = {
        "inventory": None,
        "queue": None,
        "decisions": None,
    }
    if input_hashes is not None:
        _require(isinstance(input_hashes, Mapping), "input_hashes must be a mapping")
        for key in ("inventory", "queue", "decisions"):
            value = input_hashes.get(key)
            if value is not None:
                _require(
                    isinstance(value, str) and bool(_SHA256_PATTERN.fullmatch(value)),
                    f"Invalid input SHA-256 for {key}: {value!r}",
                )
                hashes[key] = value

    decisions_by_id = {
        decision["reviewItemId"]: decision for decision in ledger["reviewDecisions"]
    }

    canonical_foods: list[dict[str, Any]] = []
    output_source_records: list[dict[str, Any]] = []
    profiles: list[dict[str, Any]] = []
    standard_portions: list[dict[str, Any]] = []
    mappings: list[dict[str, Any]] = []
    record_to_food: dict[str, str] = {}

    for item in sorted(queue["reviewItems"], key=lambda entry: entry["reviewItemId"]):
        if item.get("queueCategory") != "accepted_match_group":
            continue
        decision = decisions_by_id[item["reviewItemId"]]
        if decision["decisionStatus"] != "accept_equivalent":
            continue

        group = groups_by_id[item["referenceId"]]
        record_ids = sorted(item["recordIds"])
        _require(
            len(record_ids) == len(set(record_ids)),
            f"Duplicate source record reference in group: {group['groupId']}",
        )
        records = []
        for record_id in record_ids:
            _require(
                record_id in source_records_map,
                f"Missing source record: {record_id}",
            )
            record = source_records_map[record_id]
            _validate_source_record(record_id, record, source_reports)
            records.append(record)

        food_id = _stable_food_id(record_ids)
        fields = _derive_food_fields(records)
        food = {
            "id": food_id,
            "displayName": fields["displayName"],
            "category": fields["category"],
            "foodKind": fields["foodKind"],
            "preparationState": fields["preparationState"],
            "status": "draft",
        }
        canonical_foods.append(food)

        profile_ids: list[str] = []
        portion_ids: list[str] = []
        for record in sorted(records, key=lambda value: value["recordId"]):
            record_id = record["recordId"]
            _require(
                record_id not in record_to_food,
                f"Duplicate source record mapping: {record_id}",
            )
            record_to_food[record_id] = food_id

            mapped_record = copy.deepcopy(dict(record))
            mapped_record["mapping"] = {
                "status": "mapped",
                "canonicalFoodId": food_id,
            }
            output_source_records.append(mapped_record)

            profile = _profile_for_record(record, food_id)
            profiles.append(profile)
            profile_ids.append(profile["id"])

            record_portions = _portions_for_record(record, food_id)
            standard_portions.extend(record_portions)
            portion_ids.extend(portion["id"] for portion in record_portions)

        mappings.append(
            {
                "reviewItemId": item["reviewItemId"],
                "referenceType": item.get("referenceType"),
                "referenceId": item["referenceId"],
                "reviewCategory": item.get("reviewCategory"),
                "matchType": item.get("matchType"),
                "matchRule": item.get("matchRule"),
                "confidence": item.get("confidence"),
                "canonicalFoodId": food_id,
                "sourceRecordIds": record_ids,
                "nutritionProfileIds": sorted(profile_ids),
                "standardPortionIds": sorted(portion_ids),
                "decisionStatus": decision["decisionStatus"],
                "reviewer": decision.get("reviewer"),
                "reviewedAt": decision.get("reviewedAt"),
                "rationale": decision.get("rationale"),
            }
        )

    standalone_food_ids: list[str] = []
    if include_standalone or standalone_record_ids is not None:
        _validated_inventory_record_sets(inventory)
        eligible_ids = standalone_eligible_record_ids(inventory)
        if standalone_record_ids is not None:
            requested = sorted(set(standalone_record_ids))
            ineligible = sorted(set(requested) - set(eligible_ids))
            _require(
                not ineligible,
                f"Standalone source records are not eligible: {ineligible}",
            )
            selected_standalone = requested
        else:
            selected_standalone = eligible_ids
        for record_id in selected_standalone:
            _require(
                record_id not in record_to_food,
                f"Duplicate source record mapping: {record_id}",
            )
            record = source_records_map[record_id]
            _validate_source_record(record_id, record, source_reports)
            food_id = _stable_food_id([record_id])
            fields = _derive_food_fields([record])
            canonical_foods.append(
                {
                    "id": food_id,
                    "displayName": fields["displayName"],
                    "category": fields["category"],
                    "foodKind": fields["foodKind"],
                    "preparationState": fields["preparationState"],
                    "status": "draft",
                }
            )
            standalone_food_ids.append(food_id)
            record_to_food[record_id] = food_id
            mapped_record = copy.deepcopy(dict(record))
            mapped_record["mapping"] = {
                "status": "mapped",
                "canonicalFoodId": food_id,
            }
            output_source_records.append(mapped_record)
            profiles.append(_profile_for_record(record, food_id))
            standard_portions.extend(_portions_for_record(record, food_id))

    canonical_foods.sort(key=lambda value: value["id"])
    output_source_records.sort(key=lambda value: value["recordId"])
    profiles.sort(key=lambda value: value["id"])
    standard_portions.sort(key=lambda value: value["id"])
    mappings.sort(key=lambda value: value["canonicalFoodId"])

    summary = _summarize(
        queue,
        decisions_by_id,
        stale_references,
        canonical_foods,
        output_source_records,
        profiles,
        standard_portions,
        mappings,
    )
    standalone_food_id_set = set(standalone_food_ids)
    standalone_records = [
        record
        for record in output_source_records
        if record["mapping"]["canonicalFoodId"] in standalone_food_id_set
    ]
    summary["standaloneCanonicalFoods"] = len(standalone_food_ids)
    summary["standaloneSourceRecords"] = len(standalone_records)
    summary["standaloneSourceRecordsBySourceId"] = {
        source_id: sum(
            1 for record in standalone_records if record["sourceId"] == source_id
        )
        for source_id in EXTERNAL_SOURCE_IDS
    }
    standalone_category_counts = {
        category: 0 for category in FOOD_CATEGORIES
    }
    for food in canonical_foods:
        if food["id"] in standalone_food_id_set:
            standalone_category_counts[food["category"]] += 1
    summary["standaloneCanonicalFoodsByCategory"] = standalone_category_counts
    queue_meta = queue.get("sourceInventory") or {}
    ledger_meta = queue.get("decisionLedger") or {}
    result = {
        "canonicalCatalogueVersion": CANONICAL_CATALOGUE_VERSION,
        "script": SCRIPT_NAME,
        "publicationEnabled": False,
        "publicationStatus": "disabled_pending_product_signoff",
        "sourceLicencePolicies": copy.deepcopy(SOURCE_LICENCE_POLICIES),
        "sourceInventory": {
            "path": queue_meta.get("path"),
            "inventoryVersion": inventory.get("inventoryVersion"),
            "sha256": hashes["inventory"],
        },
        "reviewQueue": {
            "queueVersion": queue.get("reviewQueueVersion"),
            "sha256": hashes["queue"],
        },
        "decisionLedger": {
            "path": ledger_meta.get("path"),
            "ledgerVersion": ledger.get("reviewDecisionLedgerVersion"),
            "sha256": hashes["decisions"],
        },
        "summary": summary,
        "canonicalFoods": canonical_foods,
        "sourceRecords": output_source_records,
        "nutritionProfiles": profiles,
        "standardPortions": standard_portions,
        "equivalenceMappings": mappings,
        "staleDecisionReferences": stale_references,
    }
    validate_catalogue(result)
    return result


def validate_catalogue(catalogue_payload: Mapping[str, Any]) -> None:
    _require(
        isinstance(catalogue_payload, Mapping),
        "Malformed canonical catalogue: expected object",
    )
    _require(
        catalogue_payload.get("publicationEnabled") is False,
        "Canonical catalogue publicationEnabled must be false",
    )
    for key in (
        "canonicalFoods",
        "sourceRecords",
        "nutritionProfiles",
        "standardPortions",
        "equivalenceMappings",
    ):
        _require(
            isinstance(catalogue_payload.get(key), list),
            f"Malformed canonical catalogue: {key} must be a list",
        )

    foods_by_id: dict[str, Mapping[str, Any]] = {}
    for food in catalogue_payload["canonicalFoods"]:
        _require(isinstance(food, Mapping), "Malformed canonical food record")
        food_id = food.get("id")
        _require(_is_non_empty_string(food_id), "Missing canonical food id")
        _require(food_id not in foods_by_id, f"Duplicate canonical food id: {food_id}")
        _require(
            _is_non_empty_string(food.get("displayName")),
            f"Missing displayName for canonical food: {food_id}",
        )
        _require(
            food.get("category") in FOOD_CATEGORIES,
            f"Invalid category for canonical food: {food_id}",
        )
        _require(
            food.get("foodKind") in FOOD_KINDS,
            f"Invalid foodKind for canonical food: {food_id}",
        )
        _require(
            food.get("preparationState") in FOOD_PREPARATION_STATES,
            f"Invalid preparationState for canonical food: {food_id}",
        )
        _require(
            food.get("status") in CANONICAL_FOOD_STATUSES,
            f"Invalid status for canonical food: {food_id}",
        )
        foods_by_id[food_id] = food

    records_by_identity: dict[tuple[str, str, str], Mapping[str, Any]] = {}
    record_ids: set[str] = set()
    for record in catalogue_payload["sourceRecords"]:
        _require(isinstance(record, Mapping), "Malformed external source record")
        record_id = record.get("recordId")
        _require(_is_non_empty_string(record_id), "Missing source record recordId")
        _require(record_id not in record_ids, f"Duplicate source record: {record_id}")
        record_ids.add(record_id)
        for field in ("sourceVersion", "sourceRecordId", "originalName"):
            _require(
                _is_non_empty_string(record.get(field)),
                f"Missing {field} for source record: {record_id}",
            )
        _require(
            record.get("sourceId") in EXTERNAL_SOURCE_IDS,
            f"Invalid sourceId for source record: {record_id}",
        )
        _require(
            record.get("licenceId") == LICENCE_ID,
            f"Invalid licenceId for source record: {record_id}",
        )
        provenance = record.get("provenance")
        _require(
            isinstance(provenance, Mapping),
            f"Missing provenance for source record: {record_id}",
        )
        _require(
            provenance.get("sourceId") == record["sourceId"],
            f"Invalid provenance sourceId for source record: {record_id}",
        )
        _require(
            provenance.get("sourceVersion") == record["sourceVersion"],
            f"Invalid provenance sourceVersion for source record: {record_id}",
        )
        _require(
            provenance.get("licenceId") == LICENCE_ID,
            f"Invalid provenance licenceId for source record: {record_id}",
        )
        validate_archive_sha256(provenance.get("archiveSha256"))
        validate_extraction_date(provenance.get("extractionDate"))
        mapping = record.get("mapping")
        _require(
            isinstance(mapping, Mapping),
            f"Invalid mapping for source record: {record_id}",
        )
        _require(
            mapping.get("status") == "mapped"
            and _is_non_empty_string(mapping.get("canonicalFoodId"))
            and mapping.get("canonicalFoodId") in foods_by_id,
            f"Source record not mapped to a canonical food: {record_id}",
        )
        records_by_identity[
            (
                record["sourceId"],
                record["sourceVersion"],
                record["sourceRecordId"],
            )
        ] = record

    profile_ids: set[str] = set()
    for profile in catalogue_payload["nutritionProfiles"]:
        _require(isinstance(profile, Mapping), "Malformed nutrition profile")
        profile_id = profile.get("id")
        _require(_is_non_empty_string(profile_id), "Missing nutrition profile id")
        _require(profile_id not in profile_ids, f"Duplicate nutrition profile: {profile_id}")
        profile_ids.add(profile_id)
        _require(
            _is_non_empty_string(profile.get("version")),
            f"Missing nutrition profile version: {profile_id}",
        )
        canonical_food_id = profile.get("canonicalFoodId")
        _require(
            canonical_food_id in foods_by_id,
            f"Nutrition profile references unknown canonical food: {profile_id}",
        )
        _validate_origin(profile.get("origin"), f"nutrition profile {profile_id}")
        origin = profile["origin"]
        source_record = records_by_identity.get(
            (origin["sourceId"], origin["sourceVersion"], origin["sourceRecordId"])
        )
        _require(
            source_record is not None,
            f"Nutrition profile origin does not match a source record: {profile_id}",
        )
        _require(
            source_record["mapping"]["canonicalFoodId"] == canonical_food_id,
            f"Nutrition profile food mapping mismatch: {profile_id}",
        )
        basis = profile.get("basis")
        _require(
            isinstance(basis, Mapping)
            and basis.get("quantity") == 100
            and basis.get("unit") in MEASUREMENT_UNITS,
            f"Invalid nutrition basis for profile: {profile_id}",
        )
        values = profile.get("values")
        _require(
            isinstance(values, Mapping),
            f"Invalid nutrient values for profile: {profile_id}",
        )
        unknown = sorted(set(values) - set(CANONICAL_NUTRIENT_CODES))
        _require(
            not unknown,
            f"Unknown nutrient code in profile {profile_id}: {unknown}",
        )
        for code, value in values.items():
            _require(
                value is None or (_is_number(value) and float(value) >= 0),
                f"Invalid nutrient amount for profile {profile_id}: {code}",
            )
        _require(
            profile.get("status") in PROFILE_STATUSES,
            f"Invalid profile status for profile: {profile_id}",
        )

    portion_ids: set[str] = set()
    for portion in catalogue_payload["standardPortions"]:
        _require(isinstance(portion, Mapping), "Malformed standard portion")
        portion_id = portion.get("id")
        _require(_is_non_empty_string(portion_id), "Missing standard portion id")
        _require(portion_id not in portion_ids, f"Duplicate standard portion: {portion_id}")
        portion_ids.add(portion_id)
        food_id = portion.get("foodId")
        _require(
            _is_non_empty_string(food_id) and food_id in foods_by_id,
            f"Standard portion references unknown canonical food: {portion_id}",
        )
        _require(
            _is_non_empty_string(portion.get("label")),
            f"Missing standard portion label: {portion_id}",
        )
        measurement = portion.get("measurement")
        _require(
            isinstance(measurement, Mapping)
            and _is_number(measurement.get("amount"))
            and float(measurement["amount"]) > 0
            and measurement.get("unit") in MEASUREMENT_UNITS,
            f"Invalid standard portion measurement: {portion_id}",
        )
        _validate_origin(portion.get("origin"), f"standard portion {portion_id}")
        origin = portion["origin"]
        source_record = records_by_identity.get(
            (origin["sourceId"], origin["sourceVersion"], origin["sourceRecordId"])
        )
        _require(
            source_record is not None,
            f"Standard portion origin does not match a source record: {portion_id}",
        )
        _require(
            source_record["mapping"]["canonicalFoodId"] == food_id,
            f"Standard portion food mapping mismatch: {portion_id}",
        )

    mapping_food_ids: set[str] = set()
    for mapping in catalogue_payload["equivalenceMappings"]:
        _require(isinstance(mapping, Mapping), "Malformed equivalence mapping")
        food_id = mapping.get("canonicalFoodId")
        _require(
            food_id in foods_by_id,
            f"Equivalence mapping references unknown canonical food: {food_id}",
        )
        _require(
            food_id not in mapping_food_ids,
            f"Duplicate canonical food mapping: {food_id}",
        )
        mapping_food_ids.add(food_id)
        for record_id in mapping.get("sourceRecordIds", []):
            _require(
                record_id in record_ids,
                f"Equivalence mapping references missing source record: {record_id}",
            )
        for profile_id in mapping.get("nutritionProfileIds", []):
            _require(
                profile_id in profile_ids,
                f"Equivalence mapping references missing nutrition profile: {profile_id}",
            )
        for portion_id in mapping.get("standardPortionIds", []):
            _require(
                portion_id in portion_ids,
                f"Equivalence mapping references missing standard portion: {portion_id}",
            )


def _missing_zero_rows(
    catalogue_payload: Mapping[str, Any],
) -> list[tuple[str, str, str, str, str]]:
    foods_by_id = {
        food["id"]: food for food in catalogue_payload["canonicalFoods"]
    }
    rows = []
    for profile in catalogue_payload["nutritionProfiles"]:
        missing = [
            f"{code} (missing (null))"
            for code in CANONICAL_NUTRIENT_CODES
            if profile["values"].get(code) is None
        ]
        zeros = [
            f"{code} (0.0)"
            for code in CANONICAL_NUTRIENT_CODES
            if profile["values"].get(code) == 0.0
            and profile["values"].get(code) is not None
        ]
        if not missing and not zeros:
            continue
        food = foods_by_id[profile["canonicalFoodId"]]
        rows.append(
            (
                food["id"],
                food["displayName"],
                profile["origin"]["sourceId"],
                ", ".join(missing) if missing else "none",
                ", ".join(zeros) if zeros else "none",
            )
        )
    return rows


def render_summary_markdown(catalogue_payload: Mapping[str, Any]) -> str:
    summary = catalogue_payload["summary"]
    outcomes = summary["decisionOutcomeCounts"]
    status_counts = summary["decisionStatusCounts"]
    lines = [
        "# USDA Canonical Catalogue Summary",
        "",
        "Generated only from current, valid reviewer decisions of "
        "`accept_equivalent` on accepted equivalence groups. No pending, "
        "rejected, deferred, stale, mismatched, or excluded item is converted "
        "into a canonical food.",
        "",
        "- Canonical catalogue version: "
        f"`{catalogue_payload['canonicalCatalogueVersion']}`",
        f"- Publication enabled: `{str(catalogue_payload['publicationEnabled']).lower()}`",
        f"- Publication status: `{catalogue_payload['publicationStatus']}`",
        f"- Review items: `{summary['reviewItems']}`",
        f"- Approved equivalence groups: `{summary['approvedEquivalenceGroups']}`",
        f"- Canonical foods: `{summary['canonicalFoods']}`",
        f"- Approved equivalence foods: `{summary['approvedEquivalenceGroups']}`",
        f"- Standalone foods from eligible unmatched records: `{summary.get('standaloneCanonicalFoods', 0)}`",
        f"- Standalone source records: `{summary.get('standaloneSourceRecords', 0)}`",
        f"- Mapped source records: `{summary['mappedSourceRecords']}`",
        f"- Nutrition profiles: `{summary['nutritionProfiles']}`",
        f"- Standard portions: `{summary['standardPortions']}`",
        "",
        "## Review decision accounting",
        "",
        "| Outcome | Count |",
        "|---|---:|",
        f"| approved | {outcomes['approved']} |",
        f"| pending | {outcomes['pending']} |",
        f"| rejected | {outcomes['rejected']} |",
        f"| deferred | {outcomes['deferred']} |",
        f"| stale | {outcomes['stale']} |",
        f"| excluded | {outcomes['excluded']} |",
        "",
        "### Ledger decision status counts",
        "",
        "| Decision status | Count |",
        "|---|---:|",
    ]
    for status in DECISION_STATUSES:
        lines.append(f"| {status} | {status_counts[status]} |")
    lines.extend(
        [
            "",
            "## Approved canonical foods",
            "",
            "| Canonical food ID | Display name | Category | Food kind | Preparation state | Status | Source records |",
            "|---|---|---|---|---|---|---:|",
        ]
    )
    mappings_by_food = {
        mapping["canonicalFoodId"]: mapping
        for mapping in catalogue_payload["equivalenceMappings"]
    }
    records_by_food: dict[str, int] = {}
    for record in catalogue_payload["sourceRecords"]:
        food_id = record["mapping"]["canonicalFoodId"]
        records_by_food[food_id] = records_by_food.get(food_id, 0) + 1
    if not catalogue_payload["canonicalFoods"]:
        lines.append("| none | none | none | none | none | none | 0 |")
    else:
        for food in catalogue_payload["canonicalFoods"]:
            mapping = mappings_by_food.get(food["id"], {})
            source_count = len(mapping.get("sourceRecordIds", [])) or records_by_food.get(food["id"], 0)
            lines.append(
                f"| `{food['id']}` | {food['displayName']} | `{food['category']}` | "
                f"`{food['foodKind']}` | `{food['preparationState']}` | "
                f"`{food['status']}` | {source_count} |"
            )
    lines.extend(
        [
            "",
            "## MISSING VS ZERO",
            "",
            "`missing (null)` means no reported value; `0.0` is an actual reported "
            "zero. Null is never converted to zero, and source nutrient profiles "
            "are never averaged, merged, or overwritten.",
            "",
            "| Canonical food ID | Display name | Source ID | Missing nutrients (`missing (null)`) | Reported zeros (`0.0`) |",
            "|---|---|---|---|---|",
        ]
    )
    missing_zero = _missing_zero_rows(catalogue_payload)
    if not missing_zero:
        lines.append("| none | none | none | none | none |")
    else:
        for row in missing_zero:
            lines.append(
                f"| `{row[0]}` | {row[1]} | `{row[2]}` | {row[3]} | {row[4]} |"
            )

    lines.extend(
        [
            "",
            "## Source records",
            "",
            "| Record ID | Source ID | Version | Archive SHA-256 | Portions |",
            "|---|---|---|---|---:|",
        ]
    )
    if not catalogue_payload["sourceRecords"]:
        lines.append("| none | none | none | none | 0 |")
    else:
        for record in catalogue_payload["sourceRecords"]:
            provenance = record.get("provenance") or {}
            lines.append(
                f"| `{record['recordId']}` | `{record['sourceId']}` | "
                f"`{record['sourceVersion']}` | "
                f"`{provenance.get('archiveSha256')}` | "
                f"{len(record.get('portions') or [])} |"
            )

    stale_references = catalogue_payload.get("staleDecisionReferences") or []
    lines.extend(["", "## Stale reviewer decisions", ""])
    if not stale_references:
        lines.append("No stale decision references.")
    else:
        lines.extend(
            [
                "| Stale review item ID | Reason | Mismatched fields | Decision status |",
                "|---|---|---|---|",
            ]
        )
        for stale in stale_references:
            decision = stale.get("decision") or {}
            mismatched = ", ".join(stale.get("mismatchedFields") or []) or "none"
            lines.append(
                f"| `{stale['reviewItemId']}` | `{stale.get('reason')}` | "
                f"`{mismatched}` | `{decision.get('decisionStatus')}` |"
            )
    lines.append("")
    return "\n".join(lines)


def write_canonical_catalogue(
    catalogue_payload: Mapping[str, Any],
    output_path: Path,
    summary_path: Path,
) -> None:
    write_json_atomic(output_path, catalogue_payload)
    summary_path = Path(summary_path)
    summary_path.parent.mkdir(parents=True, exist_ok=True)
    summary_path.write_text(
        render_summary_markdown(catalogue_payload), encoding="utf-8"
    )


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description=(
            "Build deterministic canonical catalogue records from explicitly "
            "approved USDA equivalence review decisions."
        )
    )
    parser.add_argument("--inventory", type=Path, default=SOURCE_INVENTORY)
    parser.add_argument("--queue", type=Path, default=SOURCE_QUEUE)
    parser.add_argument("--decisions", type=Path, default=DECISIONS_LEDGER)
    parser.add_argument("--output", type=Path, default=OUTPUT)
    parser.add_argument("--summary", type=Path, default=SUMMARY)
    parser.add_argument(
        "--include-standalone",
        action="store_true",
        help="Include eligible unmatched standalone records as single-source draft foods",
    )
    parser.add_argument(
        "--classification",
        type=Path,
        default=None,
        help="Optional path to write full expansion candidate classification JSON",
    )
    parser.add_argument(
        "--foundation-report",
        type=Path,
        default=ROOT / "data/processed/usda_foundation_report.json",
    )
    parser.add_argument(
        "--sr-legacy-report",
        type=Path,
        default=ROOT / "data/processed/usda_sr_legacy_report.json",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    try:
        inventory = _load_json(args.inventory)
        queue = _load_json(args.queue)
        ledger = _load_json(args.decisions)
        input_hashes = {
            "inventory": _sha256_file(args.inventory),
            "queue": _sha256_file(args.queue),
            "decisions": _sha256_file(args.decisions),
        }
        result = build_canonical_catalogue(
            inventory,
            queue,
            ledger,
            input_hashes=input_hashes,
            include_standalone=args.include_standalone,
        )
        if args.classification is not None:
            foundation_report = (
                _load_json(args.foundation_report)
                if args.foundation_report.exists()
                else None
            )
            sr_legacy_report = (
                _load_json(args.sr_legacy_report)
                if args.sr_legacy_report.exists()
                else None
            )
            classification = classify_usda_catalogue_expansion(
                inventory,
                foundation_report,
                sr_legacy_report,
            )
            write_json_atomic(args.classification, classification)
        write_canonical_catalogue(result, args.output, args.summary)
    except (ValueError, OSError) as error:
        print(f"error: {error}", file=sys.stderr)
        return 2
    print(
        f"Wrote canonical catalogue {args.output} and summary {args.summary} "
        f"({result['summary']['canonicalFoods']} canonical foods)"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
