"""Manage local USDA reconciliation review decisions without touching source data.

The generated review queue is read-only. Only the reviewer-owned decision
ledger can be updated, using validated decision changes and atomic writes.
"""

from __future__ import annotations

import argparse
import copy
import json
import os
import sys
import tempfile
from collections.abc import Mapping
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from build_usda_reconciliation_review_queue import (
    DECISION_LEDGER_VERSION,
    DECISION_STATUSES,
    REVIEW_QUEUE_VERSION,
    validate_decision_status,
)

ROOT = Path(__file__).resolve().parents[2]
SOURCE_QUEUE = ROOT / "data/processed/usda_catalogue_reconciliation_review_queue.json"
DECISIONS_LEDGER = (
    ROOT / "data/processed/usda_catalogue_reconciliation_review_decisions.json"
)
IDENTITY_FIELDS = ("reviewCategory", "referenceId", "recordIds")


def _require(condition: bool, message: str) -> None:
    if not condition:
        raise ValueError(message)


def load_json_file(path: Path) -> Any:
    return json.loads(Path(path).read_text(encoding="utf-8"))


def _queue_items_by_id(queue: Mapping[str, Any]) -> dict[str, Mapping[str, Any]]:
    _require(isinstance(queue, Mapping), "Malformed generated queue: expected object")
    _require(
        queue.get("reviewQueueVersion") == REVIEW_QUEUE_VERSION,
        "Malformed generated queue: unsupported version",
    )
    review_items = queue.get("reviewItems")
    _require(
        isinstance(review_items, list),
        "Malformed generated queue: reviewItems must be a list",
    )
    by_id: dict[str, Mapping[str, Any]] = {}
    for index, item in enumerate(review_items):
        _require(
            isinstance(item, Mapping),
            f"Malformed generated queue item at index {index}",
        )
        review_item_id = item.get("reviewItemId")
        _require(
            isinstance(review_item_id, str) and bool(review_item_id),
            f"Malformed generated queue item at index {index}: missing reviewItemId",
        )
        _require(
            review_item_id not in by_id,
            f"Duplicate generated review item: {review_item_id}",
        )
        by_id[review_item_id] = item
    return by_id


def validate_ledger(
    ledger: Mapping[str, Any], queue: Mapping[str, Any]
) -> None:
    queue_items = _queue_items_by_id(queue)
    _require(isinstance(ledger, Mapping), "Malformed decision ledger: expected object")
    _require(
        ledger.get("reviewDecisionLedgerVersion") == DECISION_LEDGER_VERSION,
        "Malformed decision ledger: unsupported version",
    )
    decisions = ledger.get("reviewDecisions")
    _require(
        isinstance(decisions, list),
        "Malformed decision ledger: reviewDecisions must be a list",
    )

    seen: dict[str, Mapping[str, Any]] = {}
    for index, decision in enumerate(decisions):
        _require(
            isinstance(decision, Mapping),
            f"Malformed review decision at index {index}: expected object",
        )
        review_item_id = decision.get("reviewItemId")
        _require(
            isinstance(review_item_id, str) and bool(review_item_id),
            f"Malformed review decision at index {index}: missing reviewItemId",
        )
        _require(
            review_item_id not in seen,
            f"Duplicate review decision: {review_item_id}",
        )
        validate_decision_status(decision.get("decisionStatus"))
        _require(
            isinstance(decision.get("reviewCategory"), str),
            f"Malformed review decision {review_item_id}: invalid reviewCategory",
        )
        _require(
            isinstance(decision.get("referenceId"), str),
            f"Malformed review decision {review_item_id}: invalid referenceId",
        )
        record_ids = decision.get("recordIds")
        _require(
            isinstance(record_ids, list)
            and all(isinstance(record_id, str) for record_id in record_ids),
            f"Malformed review decision {review_item_id}: invalid recordIds",
        )

        queue_item = queue_items.get(review_item_id)
        _require(
            queue_item is not None,
            f"Unknown review decision: {review_item_id}",
        )
        for field in IDENTITY_FIELDS:
            _require(
                decision.get(field) == queue_item.get(field),
                f"Review decision identity does not match generated queue: "
                f"{review_item_id} field {field}",
            )
        seen[review_item_id] = decision

    for review_item_id in queue_items:
        _require(
            review_item_id in seen,
            f"Missing review decision: {review_item_id}",
        )


def list_review_items(
    queue: Mapping[str, Any],
    ledger: Mapping[str, Any],
    *,
    category: str | None = None,
    status: str | None = None,
) -> list[dict[str, Any]]:
    validate_ledger(ledger, queue)
    if status is not None:
        validate_decision_status(status)
    queue_items = list(queue["reviewItems"])
    decisions_by_id = {
        decision["reviewItemId"]: decision
        for decision in ledger["reviewDecisions"]
    }
    queue_categories = {
        item.get("reviewCategory") for item in queue_items
    } | {item.get("queueCategory") for item in queue_items}
    if category is not None and category not in queue_categories:
        raise ValueError(f"Unsupported review category: {category!r}")

    rows = []
    for queue_item in queue_items:
        review_item_id = queue_item["reviewItemId"]
        decision = decisions_by_id[review_item_id]
        if category is not None and category not in (
            queue_item.get("reviewCategory"),
            queue_item.get("queueCategory"),
        ):
            continue
        if status is not None and decision["decisionStatus"] != status:
            continue
        row = copy.deepcopy(dict(queue_item))
        row.update(copy.deepcopy(dict(decision)))
        rows.append(row)
    return rows


def summarize_decisions(
    queue: Mapping[str, Any], ledger: Mapping[str, Any]
) -> dict[str, Any]:
    rows = list_review_items(queue, ledger)
    status_counts = {status: 0 for status in DECISION_STATUSES}
    review_category_counts: dict[str, dict[str, int]] = {}
    queue_category_counts: dict[str, dict[str, int]] = {}
    for row in rows:
        status = row["decisionStatus"]
        status_counts[status] += 1
        review_category = row["reviewCategory"]
        review_category_counts.setdefault(
            review_category, {status_name: 0 for status_name in DECISION_STATUSES}
        )[status] += 1
        queue_category = row.get("queueCategory")
        if isinstance(queue_category, str):
            queue_category_counts.setdefault(
                queue_category, {status_name: 0 for status_name in DECISION_STATUSES}
            )[status] += 1
    return {
        "reviewItems": len(queue["reviewItems"]),
        "decisions": len(rows),
        "decisionStatusCounts": status_counts,
        "decisionStatusCountsByReviewCategory": {
            category: review_category_counts[category]
            for category in sorted(review_category_counts)
        },
        "decisionStatusCountsByQueueCategory": {
            category: queue_category_counts[category]
            for category in sorted(queue_category_counts)
        },
    }


def _status_table(
    category_label: str,
    counts_by_category: Mapping[str, Mapping[str, int]],
) -> list[str]:
    lines = [
        f"| {category_label} | "
        + " | ".join(DECISION_STATUSES)
        + " | Total |",
        "|---|" + "---:|" * (len(DECISION_STATUSES) + 1),
    ]
    totals = {status: 0 for status in DECISION_STATUSES}
    for category in sorted(counts_by_category):
        counts = counts_by_category[category]
        for status in DECISION_STATUSES:
            totals[status] += counts[status]
        lines.append(
            f"| {category} | "
            + " | ".join(str(counts[status]) for status in DECISION_STATUSES)
            + f" | {sum(counts.values())} |"
        )
    lines.append(
        "| **Total** | **"
        + "** | **".join(str(totals[status]) for status in DECISION_STATUSES)
        + f"** | **{sum(totals.values())}** |"
    )
    return lines


def render_summary_markdown(summary: Mapping[str, Any]) -> str:
    lines = [
        "# USDA Reconciliation Review Decision Summary",
        "",
        "Read-only summary of reviewer-owned decisions. No automatic equivalence",
        "decisions, canonical IDs, aliases, merges, or publication gates are created.",
        "",
        f"- Review items: `{summary['reviewItems']}`",
        f"- Decisions: `{summary['decisions']}`",
        "",
        "## Counts by review category and decision status",
        "",
        *_status_table(
            "Review category",
            summary["decisionStatusCountsByReviewCategory"],
        ),
        "",
        "## Counts by queue category and decision status",
        "",
        *_status_table(
            "Queue category",
            summary["decisionStatusCountsByQueueCategory"],
        ),
        "",
    ]
    return "\n".join(lines)


def render_review_items_table(items: list[Mapping[str, Any]]) -> str:
    if not items:
        return "No review items found.\n"
    headers = (
        "reviewItemId",
        "queueCategory",
        "reviewCategory",
        "decisionStatus",
        "reviewer",
        "rationale",
    )

    def cell(value: Any) -> str:
        if value is None:
            return ""
        return str(value).replace("|", "\\|").replace("\n", " ")

    lines = [
        "| " + " | ".join(headers) + " |",
        "|---|" * len(headers),
    ]
    for item in items:
        lines.append(
            "| " + " | ".join(cell(item.get(header)) for header in headers) + " |"
        )
    return "\n".join(lines) + "\n"


def _now_reviewed_at() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def set_review_decision(
    ledger: Mapping[str, Any],
    queue: Mapping[str, Any],
    item_id: str,
    status: str,
    *,
    reviewer: str | None = None,
    notes: str | None = None,
    reviewed_at: str | None = None,
) -> dict[str, Any]:
    validate_decision_status(status)
    queue_items = _queue_items_by_id(queue)
    _require(item_id in queue_items, f"Unknown review item ID: {item_id}")
    validate_ledger(ledger, queue)

    updated = copy.deepcopy(dict(ledger))
    for decision in updated["reviewDecisions"]:
        if decision["reviewItemId"] != item_id:
            continue
        decision["decisionStatus"] = status
        if reviewer is not None:
            decision["reviewer"] = reviewer
        if notes is not None:
            decision["rationale"] = notes
        decision["reviewedAt"] = reviewed_at or _now_reviewed_at()
        break
    return updated


def write_json_atomic(path: Path, payload: Any) -> None:
    path = Path(path)
    serialized = json.dumps(payload, indent=2, ensure_ascii=False, sort_keys=True) + "\n"
    path.parent.mkdir(parents=True, exist_ok=True)
    temp_path: Path | None = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="w",
            encoding="utf-8",
            dir=path.parent,
            prefix=f".{path.name}.",
            suffix=".tmp",
            delete=False,
        ) as handle:
            temp_path = Path(handle.name)
            handle.write(serialized)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temp_path, path)
        temp_path = None
    finally:
        if temp_path is not None:
            try:
                temp_path.unlink()
            except FileNotFoundError:
                pass


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description=(
            "List, set, and summarize local USDA reconciliation review decisions."
        )
    )
    subparsers = parser.add_subparsers(dest="command", required=True)

    list_parser = subparsers.add_parser(
        "list", help="List review items by category and decision status."
    )
    list_parser.add_argument("--queue", type=Path, default=SOURCE_QUEUE)
    list_parser.add_argument("--decisions", type=Path, default=DECISIONS_LEDGER)
    list_parser.add_argument("--category")
    list_parser.add_argument("--status")

    summary_parser = subparsers.add_parser(
        "summary", help="Show a read-only summary of decision counts."
    )
    summary_parser.add_argument("--queue", type=Path, default=SOURCE_QUEUE)
    summary_parser.add_argument("--decisions", type=Path, default=DECISIONS_LEDGER)

    set_parser = subparsers.add_parser(
        "set", help="Set one review item's decision and write the ledger atomically."
    )
    set_parser.add_argument("review_item_id")
    set_parser.add_argument("--queue", type=Path, default=SOURCE_QUEUE)
    set_parser.add_argument("--decisions", type=Path, default=DECISIONS_LEDGER)
    set_parser.add_argument("--status", required=True)
    set_parser.add_argument("--reviewer")
    set_parser.add_argument("--notes")
    set_parser.add_argument("--reviewed-at")
    return parser


def main(argv: list[str] | None = None) -> int:
    args = _build_parser().parse_args(argv)
    try:
        queue = load_json_file(args.queue)
        ledger = load_json_file(args.decisions)
        if args.command == "list":
            items = list_review_items(
                queue,
                ledger,
                category=args.category,
                status=args.status,
            )
            print(render_review_items_table(items), end="")
            return 0
        if args.command == "summary":
            summary = summarize_decisions(queue, ledger)
            print(render_summary_markdown(summary), end="")
            return 0
        if args.command == "set":
            updated = set_review_decision(
                ledger,
                queue,
                args.review_item_id,
                args.status,
                reviewer=args.reviewer,
                notes=args.notes,
                reviewed_at=args.reviewed_at,
            )
            write_json_atomic(args.decisions, updated)
            print(
                f"Updated review decision {args.review_item_id}: "
                f"{args.status}"
            )
            return 0
    except (ValueError, OSError) as error:
        print(f"error: {error}", file=sys.stderr)
        return 2
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
