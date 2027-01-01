"""Build a deterministic human-review queue from audited USDA reconciliation inventory v3.

Generated review items and the reviewer-owned decision ledger are written as
separate files. Regeneration preserves existing valid decisions, initializes new
items as pending, and retains stale decisions without applying them.
"""

from __future__ import annotations

import argparse
import copy
import hashlib
import json
import re
from collections import Counter
from pathlib import Path
from typing import Any, Mapping

from reconcile_usda_candidates import _formulation_hints, _preparation_hints

ROOT = Path(__file__).resolve().parents[2]

SOURCE_INVENTORY = ROOT / "data/processed/usda_catalogue_reconciliation_inventory.json"
OUTPUT = ROOT / "data/processed/usda_catalogue_reconciliation_review_queue.json"
DECISIONS = ROOT / "data/processed/usda_catalogue_reconciliation_review_decisions.json"
SUMMARY = ROOT / "data/processed/usda_catalogue_reconciliation_review_summary.md"

SOURCE_INVENTORY_VERSION = "3.0.0"
REVIEW_QUEUE_VERSION = "2.0.0"
DECISION_LEDGER_VERSION = "1.0.0"
SCRIPT_NAME = "build_usda_reconciliation_review_queue.py"

SOURCE_TYPES = {
    "usda_fdc_foundation": "foundation_food",
    "usda_fdc_sr_legacy": "sr_legacy_food",
}
DECISION_STATUSES = (
    "pending",
    "accept_equivalent",
    "reject_equivalence",
    "defer",
)
REVIEW_CATEGORY_ORDER = (
    "exact_name_match_review",
    "likely_equivalent_review",
    "excluded_pair_review",
)
_DECISION_IDENTITY_FIELDS = ("reviewCategory", "referenceId", "recordIds")
_SHA256_PATTERN = re.compile(r"^[0-9a-f]{64}$")


def _require(condition: bool, message: str) -> None:
    if not condition:
        raise ValueError(message)


def load_inventory(path: Path) -> tuple[dict[str, Any], str]:
    raw = Path(path).read_bytes()
    sha256 = hashlib.sha256(raw).hexdigest()
    return json.loads(raw.decode("utf-8")), sha256


def validate_decision_status(status: Any) -> str:
    if status not in DECISION_STATUSES:
        raise ValueError(f"Unsupported review decision status: {status!r}")
    return status


def _display_path(path: Path) -> str:
    try:
        return str(Path(path).resolve().relative_to(ROOT))
    except ValueError:
        return str(path)


def _nutrient_conflicts(conflicts: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [
        conflict
        for conflict in conflicts
        if conflict.get("type") in ("nutrient_values", "nutrient_presence")
    ]


def _source_record_details(
    record_ids: list[str], source_records: Mapping[str, Any]
) -> list[dict[str, Any]]:
    details = []
    for record_id in sorted(record_ids):
        _require(
            record_id in source_records,
            f"Unknown source record reference: {record_id}",
        )
        record = source_records[record_id]
        source_id = record.get("sourceId")
        _require(
            source_id in SOURCE_TYPES,
            f"Unsupported source ID: {source_id!r}",
        )
        original_name = record.get("originalName")
        provenance = record.get("provenance") or {}
        details.append(
            {
                "recordId": record["recordId"],
                "sourceId": source_id,
                "sourceType": SOURCE_TYPES[source_id],
                "sourceDataset": provenance.get("sourceDataset"),
                "sourceVersion": record.get("sourceVersion"),
                "sourceRecordId": record.get("sourceRecordId"),
                "originalName": original_name,
                "sourceCategory": record.get("sourceCategory"),
                "licenceId": record.get("licenceId"),
                "preparationHints": list(_preparation_hints(original_name)),
                "formulationHints": list(_formulation_hints(original_name)),
            }
        )
    return details


def _hints_by_record(
    details: list[dict[str, Any]], key: str
) -> dict[str, list[str]]:
    return {detail["recordId"]: list(detail[key]) for detail in details}


def _build_group_item(
    group: Mapping[str, Any],
    source_records: Mapping[str, Any],
) -> dict[str, Any]:
    record_ids = sorted(group["recordIds"])
    details = _source_record_details(record_ids, source_records)
    conflicts = list(group["conflicts"])
    return {
        "reviewItemId": f"accepted-match-group:{group['groupId']}",
        "reviewCategory": group["reviewCategory"],
        "queueCategory": "accepted_match_group",
        "referenceType": "matchGroup",
        "referenceId": group["groupId"],
        "requiresManualReview": group["requiresManualReview"],
        "matchType": group["matchType"],
        "matchRule": group["matchRule"],
        "confidence": group["confidence"],
        "normalizedNames": list(group["normalizedNames"]),
        "recordIds": record_ids,
        "sourceRecords": details,
        "matchEdges": [dict(edge) for edge in group["matchEdges"]],
        "preparationHints": _hints_by_record(details, "preparationHints"),
        "formulationHints": _hints_by_record(details, "formulationHints"),
        "exclusionReasons": [],
        "conflicts": conflicts,
        "nutrientConflicts": _nutrient_conflicts(conflicts),
    }


def _build_excluded_pair_item(
    pair: Mapping[str, Any],
    source_records: Mapping[str, Any],
) -> dict[str, Any]:
    record_ids = sorted(pair["recordIds"])
    details = _source_record_details(record_ids, source_records)
    return {
        "reviewItemId": f"excluded-pair:{pair['excludedPairId']}",
        "reviewCategory": "excluded_pair_review",
        "queueCategory": "excluded_candidate_pair",
        "referenceType": "excludedPair",
        "referenceId": pair["excludedPairId"],
        "requiresManualReview": True,
        "confidence": None,
        "recordIds": record_ids,
        "sourceRecords": details,
        "similarity": pair["similarity"],
        "matchEdges": [
            {
                "recordIds": list(pair["recordIds"]),
                "similarity": pair["similarity"],
            }
        ],
        "preparationHints": _hints_by_record(details, "preparationHints"),
        "formulationHints": _hints_by_record(details, "formulationHints"),
        "exclusionReasons": list(pair["exclusionReasons"]),
        "conflicts": [],
        "nutrientConflicts": [dict(conflict) for conflict in pair["nutrientConflicts"]],
    }


def _review_decision(item: Mapping[str, Any]) -> dict[str, Any]:
    return {
        "reviewItemId": item["reviewItemId"],
        "reviewCategory": item["reviewCategory"],
        "referenceId": item["referenceId"],
        "recordIds": list(item["recordIds"]),
        "decisionStatus": validate_decision_status("pending"),
        "reviewer": None,
        "reviewedAt": None,
        "rationale": None,
    }


def _ordered_categories(categories: set[str]) -> list[str]:
    ordered = [category for category in REVIEW_CATEGORY_ORDER if category in categories]
    ordered.extend(sorted(categories - set(ordered)))
    return ordered


def _summarize_items(items: list[dict[str, Any]]) -> dict[str, Any]:
    category_counts = Counter(item["reviewCategory"] for item in items)
    queue_category_counts = Counter(item["queueCategory"] for item in items)

    confidence_counts = {"high": 0, "medium": 0, "low": 0}
    for item in items:
        confidence = item.get("confidence")
        if confidence in confidence_counts:
            confidence_counts[confidence] += 1

    referenced_record_ids = {
        record_id for item in items for record_id in item["recordIds"]
    }
    return {
        "reviewItems": len(items),
        "acceptedMatchGroups": queue_category_counts["accepted_match_group"],
        "excludedCandidatePairs": queue_category_counts["excluded_candidate_pair"],
        "reviewCategoryCounts": {
            category: category_counts[category]
            for category in _ordered_categories(set(category_counts))
        },
        "queueCategoryCounts": dict(sorted(queue_category_counts.items())),
        "acceptedMatchGroupConfidenceCounts": confidence_counts,
        "referencedSourceRecords": len(referenced_record_ids),
        "sourceReferenceOccurrences": sum(
            len(item["recordIds"]) for item in items
        ),
    }


def build_review_queue(
    inventory: Mapping[str, Any],
    source_inventory_sha256: str,
    *,
    source_inventory_path: str | None = None,
    decision_ledger_path: str | None = None,
) -> dict[str, Any]:
    _require(isinstance(inventory, Mapping), "Inventory must be a JSON object")
    _require(
        inventory.get("inventoryVersion") == SOURCE_INVENTORY_VERSION,
        f"Unsupported inventory version: {inventory.get('inventoryVersion')!r}",
    )
    _require(
        isinstance(source_inventory_sha256, str)
        and bool(_SHA256_PATTERN.fullmatch(source_inventory_sha256)),
        f"Invalid inventory SHA-256: {source_inventory_sha256!r}",
    )
    match_groups = inventory.get("matchGroups")
    excluded_pairs = inventory.get("excludedPairs")
    source_records = inventory.get("sourceRecords")
    _require(isinstance(match_groups, list), "Missing matchGroups list")
    _require(isinstance(excluded_pairs, list), "Missing excludedPairs list")
    _require(isinstance(source_records, Mapping), "Missing sourceRecords map")

    group_ids = [group.get("groupId") for group in match_groups]
    pair_ids = [pair.get("excludedPairId") for pair in excluded_pairs]
    _require(len(group_ids) == len(set(group_ids)), "Duplicate match group ID")
    _require(len(pair_ids) == len(set(pair_ids)), "Duplicate excluded pair ID")

    sorted_groups = sorted(match_groups, key=lambda group: group["groupId"])
    sorted_pairs = sorted(excluded_pairs, key=lambda pair: pair["excludedPairId"])
    items = [
        _build_group_item(group, source_records) for group in sorted_groups
    ] + [
        _build_excluded_pair_item(pair, source_records) for pair in sorted_pairs
    ]
    return {
        "reviewQueueVersion": REVIEW_QUEUE_VERSION,
        "script": SCRIPT_NAME,
        "sourceInventory": {
            "path": source_inventory_path or _display_path(SOURCE_INVENTORY),
            "inventoryVersion": inventory["inventoryVersion"],
            "sha256": source_inventory_sha256,
        },
        "autoEquivalenceApplied": False,
        "canonicalIdsAssigned": False,
        "decisionLedger": {
            "version": DECISION_LEDGER_VERSION,
            "path": decision_ledger_path or _display_path(DECISIONS),
        },
        "summary": _summarize_items(items),
        "reviewItems": items,
    }


def _validate_existing_ledger(
    ledger: Mapping[str, Any] | None,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    if ledger is None:
        return [], []
    _require(isinstance(ledger, Mapping), "Invalid review decision ledger")
    version = ledger.get("reviewDecisionLedgerVersion")
    if version is not None:
        _require(
            version == DECISION_LEDGER_VERSION,
            f"Unsupported review decision ledger version: {version!r}",
        )
    decisions = ledger.get("reviewDecisions", [])
    stale = ledger.get("staleDecisionReferences", [])
    _require(isinstance(decisions, list), "Invalid review decisions list")
    _require(isinstance(stale, list), "Invalid stale decision references list")

    seen_ids: set[str] = set()
    validated = []
    for decision in decisions:
        _require(isinstance(decision, Mapping), "Invalid review decision entry")
        review_item_id = decision.get("reviewItemId")
        _require(
            isinstance(review_item_id, str) and bool(review_item_id),
            "Missing review decision reviewItemId",
        )
        validate_decision_status(decision.get("decisionStatus"))
        _require(
            review_item_id not in seen_ids,
            f"Duplicate review decision: {review_item_id}",
        )
        seen_ids.add(review_item_id)
        validated.append(copy.deepcopy(dict(decision)))
    return validated, copy.deepcopy(stale)


def build_review_decision_ledger(
    queue: Mapping[str, Any],
    existing_ledger: Mapping[str, Any] | None = None,
) -> dict[str, Any]:
    items = {
        item["reviewItemId"]: item for item in queue["reviewItems"]
    }
    existing_decisions, stale_references = _validate_existing_ledger(existing_ledger)
    existing_by_id = {
        decision["reviewItemId"]: decision for decision in existing_decisions
    }

    current_decisions: list[dict[str, Any]] = []
    for item in queue["reviewItems"]:
        review_item_id = item["reviewItemId"]
        existing = existing_by_id.get(review_item_id)
        if existing is not None:
            mismatched_fields = [
                field
                for field in _DECISION_IDENTITY_FIELDS
                if existing.get(field) != item[field]
            ]
            if not mismatched_fields:
                current_decisions.append(copy.deepcopy(existing))
                continue
            stale_references.append(
                {
                    "reviewItemId": review_item_id,
                    "reason": "review_item_identity_changed",
                    "mismatchedFields": mismatched_fields,
                    "decision": copy.deepcopy(existing),
                }
            )
        current_decisions.append(_review_decision(item))

    for decision in existing_decisions:
        review_item_id = decision["reviewItemId"]
        if review_item_id not in items:
            stale_references.append(
                {
                    "reviewItemId": review_item_id,
                    "reason": "review_item_missing",
                    "mismatchedFields": [],
                    "decision": copy.deepcopy(decision),
                }
            )

    decision_status_counts = {status: 0 for status in DECISION_STATUSES}
    status_by_category: dict[str, dict[str, int]] = {}
    for item in queue["reviewItems"]:
        status_by_category.setdefault(
            item["reviewCategory"],
            {status: 0 for status in DECISION_STATUSES},
        )
    for decision in current_decisions:
        status = validate_decision_status(decision["decisionStatus"])
        decision_status_counts[status] += 1
        status_by_category[decision["reviewCategory"]][status] += 1

    return {
        "reviewDecisionLedgerVersion": DECISION_LEDGER_VERSION,
        "script": SCRIPT_NAME,
        "sourceInventory": copy.deepcopy(dict(queue["sourceInventory"])),
        "autoEquivalenceApplied": False,
        "canonicalIdsAssigned": False,
        "decisionStatuses": list(DECISION_STATUSES),
        "summary": {
            "reviewDecisions": len(current_decisions),
            "decisionStatusCounts": decision_status_counts,
            "decisionStatusCountsByReviewCategory": {
                category: status_by_category[category]
                for category in _ordered_categories(set(status_by_category))
            },
            "staleDecisionReferences": len(stale_references),
        },
        "reviewDecisions": current_decisions,
        "staleDecisionReferences": stale_references,
    }


def render_summary_markdown(
    queue: Mapping[str, Any], ledger: Mapping[str, Any]
) -> str:
    summary = queue["summary"]
    ledger_summary = ledger["summary"]
    source_inventory = queue["sourceInventory"]
    statuses = list(ledger["decisionStatuses"])
    lines = [
        "# USDA Catalogue Reconciliation Review Queue Summary",
        "",
        "No automatic equivalence is applied: every queue item starts as `pending`.",
        "Generated review items and the reviewer-owned decision ledger are separate",
        "files. The original inventory and candidate source records are read-only and",
        "unchanged. No canonical food IDs, aliases, merges, or publication gates are",
        "created.",
        "",
        f"- Review queue version: `{queue['reviewQueueVersion']}`",
        f"- Decision ledger version: `{queue['decisionLedger']['version']}`",
        f"- Decision ledger path: `{queue['decisionLedger']['path']}`",
        f"- Source inventory path: `{source_inventory['path']}`",
        f"- Source inventory version: `{source_inventory['inventoryVersion']}`",
        f"- Source inventory SHA-256: `{source_inventory['sha256']}`",
        f"- Auto-equivalence applied: `{queue['autoEquivalenceApplied']}`",
        f"- Canonical IDs assigned: `{queue['canonicalIdsAssigned']}`",
        f"- Review items: `{summary['reviewItems']}`",
        f"- Accepted match groups: `{summary['acceptedMatchGroups']}`",
        f"- Excluded candidate pairs: `{summary['excludedCandidatePairs']}`",
        f"- Referenced source records: `{summary['referencedSourceRecords']}`",
        f"- Source reference occurrences: `{summary['sourceReferenceOccurrences']}`",
        f"- Reviewer decisions: `{ledger_summary['reviewDecisions']}`",
        f"- Stale reviewer decision references: `{ledger_summary['staleDecisionReferences']}`",
        "",
        "## Counts by review category and decision status",
        "",
        "| Review category | "
        + " | ".join(statuses)
        + " | Total |",
        "|---|" + "---:|" * (len(statuses) + 1),
    ]
    for category in _ordered_categories(
        set(summary["reviewCategoryCounts"])
    ):
        counts = ledger_summary["decisionStatusCountsByReviewCategory"][category]
        cells = [str(counts[status]) for status in statuses]
        lines.append(
            f"| {category} | "
            + " | ".join(cells)
            + f" | {summary['reviewCategoryCounts'][category]} |"
        )
    totals = [str(ledger_summary["decisionStatusCounts"][status]) for status in statuses]
    lines.append(
        "| **Total** | **"
        + "** | **".join(totals)
        + f"** | **{ledger_summary['reviewDecisions']}** |"
    )
    lines.extend(
        [
            "",
            "## Decision status options",
            "",
            "- `pending`: no reviewer decision recorded (default).",
            "- `accept_equivalent`: reviewer accepts the proposed equivalence for follow-up; this does not merge records or assign canonical IDs.",
            "- `reject_equivalence`: reviewer rejects the proposed equivalence.",
            "- `defer`: reviewer defers the item for later review.",
            "",
            "Every decision references its queue item, inventory reference, and sorted",
            "source record IDs. Reviewer fields (`reviewer`, `reviewedAt`, `rationale`) are",
            "left empty until a human reviewer records a decision.",
            "",
            "Existing valid reviewer decisions are preserved when the queue is",
            "regenerated; genuinely new review items are initialized as `pending`.",
            "",
        ]
    )
    stale_references = ledger["staleDecisionReferences"]
    if stale_references:
        lines.extend(
            [
                "## Stale reviewer decisions",
                "",
                "Stale decisions are retained in the ledger for audit and are never",
                "applied to a changed queue item.",
                "",
                "| Stale reviewItemId | Reason | Mismatched fields | Decision status |",
                "|---|---|---|---|",
            ]
        )
        for stale in stale_references:
            decision = stale.get("decision") or {}
            mismatched = ", ".join(stale.get("mismatchedFields") or []) or "none"
            lines.append(
                f"| `{stale['reviewItemId']}` | `{stale['reason']}` | "
                f"`{mismatched}` | `{decision.get('decisionStatus')}` |"
            )
        lines.append("")
    return "\n".join(lines)


def _write_json(path: Path, payload: Mapping[str, Any]) -> None:
    path.write_text(
        json.dumps(payload, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )


def write_review_queue(
    queue: Mapping[str, Any],
    ledger: Mapping[str, Any],
    output_path: Path,
    decisions_path: Path,
    summary_path: Path,
) -> None:
    output_path = Path(output_path)
    decisions_path = Path(decisions_path)
    summary_path = Path(summary_path)
    for path in (output_path, decisions_path, summary_path):
        path.parent.mkdir(parents=True, exist_ok=True)
    _write_json(output_path, queue)
    _write_json(decisions_path, ledger)
    summary_path.write_text(
        render_summary_markdown(queue, ledger),
        encoding="utf-8",
    )


def _load_json_file(path: Path) -> Any:
    return json.loads(Path(path).read_text(encoding="utf-8"))


def _existing_decision_ledger(
    decisions_path: Path, output_path: Path
) -> Mapping[str, Any] | None:
    if decisions_path.exists():
        return _load_json_file(decisions_path)
    if output_path.exists():
        legacy_output = _load_json_file(output_path)
        if isinstance(legacy_output, Mapping) and "reviewDecisions" in legacy_output:
            return {
                "reviewDecisions": copy.deepcopy(
                    legacy_output.get("reviewDecisions")
                )
            }
    return None


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description=(
            "Build a deterministic review queue and separate reviewer decision "
            "ledger from the audited USDA reconciliation inventory."
        )
    )
    parser.add_argument("--inventory", type=Path, default=SOURCE_INVENTORY)
    parser.add_argument("--output", type=Path, default=OUTPUT)
    parser.add_argument("--decisions", type=Path, default=DECISIONS)
    parser.add_argument("--summary", type=Path, default=SUMMARY)
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    inventory, sha256 = load_inventory(args.inventory)
    queue = build_review_queue(
        inventory,
        source_inventory_sha256=sha256,
        source_inventory_path=_display_path(args.inventory),
        decision_ledger_path=_display_path(args.decisions),
    )
    existing_ledger = _existing_decision_ledger(args.decisions, args.output)
    ledger = build_review_decision_ledger(queue, existing_ledger)
    write_review_queue(queue, ledger, args.output, args.decisions, args.summary)
    print(json.dumps(ledger["summary"], indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
