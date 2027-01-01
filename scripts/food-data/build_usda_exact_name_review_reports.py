"""Build read-only Markdown review reports for exact-name USDA reconciliation groups.

Reads the generated review queue, separate reviewer decision ledger, and preserved
source inventory. Writes only deterministic report batch files.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
from pathlib import Path
from typing import Any, Mapping

from manage_usda_reconciliation_review_decisions import validate_ledger
from usda_nutrient_mapping import CANONICAL_NUTRIENT_CODES

ROOT = Path(__file__).resolve().parents[2]

SOURCE_QUEUE = ROOT / "data/processed/usda_catalogue_reconciliation_review_queue.json"
DECISIONS_LEDGER = ROOT / "data/processed/usda_catalogue_reconciliation_review_decisions.json"
SOURCE_INVENTORY = ROOT / "data/processed/usda_catalogue_reconciliation_inventory.json"
OUTPUT_DIR = ROOT / "data/processed/usda_exact_name_review_reports"

BATCH_SIZE = 10
REVIEW_CATEGORY = "exact_name_match_review"


def _require(condition: bool, message: str) -> None:
    if not condition:
        raise ValueError(message)


def _sha256_file(path: Path) -> str:
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def _load_json(path: Path) -> Any:
    return json.loads(Path(path).read_text(encoding="utf-8"))


def _display_number(value: Any) -> str:
    if isinstance(value, bool):
        return str(value)
    if isinstance(value, (int, float)):
        return str(float(value))
    return str(value)


def _display_nutrient(value: Any) -> str:
    if value is None:
        return "missing (null)"
    return _display_number(value)


def _is_zero(value: Any) -> bool:
    return (
        isinstance(value, (int, float))
        and not isinstance(value, bool)
        and float(value) == 0.0
    )


def _source_record(
    record_id: str,
    source_records: Mapping[str, Any],
) -> Mapping[str, Any]:
    _require(
        record_id in source_records,
        f"Missing source record: {record_id}",
    )
    record = source_records[record_id]
    _require(isinstance(record, Mapping), f"Malformed source record: {record_id}")
    return record


def _source_detail(
    item: Mapping[str, Any], record_id: str
) -> Mapping[str, Any]:
    for detail in item.get("sourceRecords") or []:
        if detail.get("recordId") == record_id:
            return detail
    return {}


def _hint_states(
    item: Mapping[str, Any], field: str, record_ids: list[str]
) -> str:
    hints = sorted(
        {
            hint
            for record_id in record_ids
            for hint in (item.get(field) or {}).get(record_id, [])
        }
    )
    return ", ".join(hints) if hints else "none"


def _render_nutrient_table(record: Mapping[str, Any]) -> list[str]:
    values = record.get("values") or {}
    lines = [
        "#### Nutrient profile",
        "",
        "| Nutrient | Value |",
        "|---|---:|",
    ]
    for code in CANONICAL_NUTRIENT_CODES:
        lines.append(f"| {code} | {_display_nutrient(values.get(code))} |")
    lines.append("")
    return lines


def _render_portions(record: Mapping[str, Any]) -> list[str]:
    lines = ["#### Portions", ""]
    portions = record.get("portions") or []
    if not portions:
        lines.extend(["No portions recorded.", ""])
        return lines
    for portion in portions:
        measurement = portion.get("measurement") or {}
        amount = _display_number(measurement.get("amount"))
        unit = measurement.get("unit")
        data_points = portion.get("dataPoints")
        data_points_text = "none" if data_points is None else str(data_points)
        source_amount = portion.get("sourceAmount")
        lines.append(
            f"- Source portion ID `{portion.get('sourcePortionId')}`: "
            f"`{portion.get('label')}` — `{amount} {unit}` "
            f"(source amount: `{_display_number(source_amount)}`; "
            f"data points: `{data_points_text}`)"
        )
    lines.append("")
    return lines


def _render_conflict(conflict: Mapping[str, Any]) -> str:
    conflict_type = conflict.get("type")
    code = conflict.get("nutrientCode")
    if conflict_type == "nutrient_values":
        minimum = _display_number(conflict.get("minimum"))
        maximum = _display_number(conflict.get("maximum"))
        record_ids = ", ".join(
            f"`{record_id}`" for record_id in conflict.get("recordIds") or []
        )
        return (
            f"- `nutrient_values` — `{code}`: minimum `{minimum}`, "
            f"maximum `{maximum}`; records: {record_ids}"
        )
    if conflict_type == "nutrient_presence":
        present = ", ".join(
            f"`{record_id}`" for record_id in conflict.get("presentRecordIds") or []
        )
        missing = ", ".join(
            f"`{record_id}`" for record_id in conflict.get("missingRecordIds") or []
        )
        return (
            f"- `nutrient_presence` — `{code}`: "
            f"present: {present}; missing: {missing}"
        )
    return f"- `{conflict_type}` — `{code}`"


def _render_item(
    item: Mapping[str, Any],
    decision: Mapping[str, Any],
    source_records: Mapping[str, Any],
) -> list[str]:
    item_id = item["reviewItemId"]
    record_ids = sorted(item["recordIds"])
    lines = [
        f"## `{item_id}`",
        "",
        f"- Review item ID: `{item_id}`",
        f"- Reference ID: `{item['referenceId']}`",
        f"- Review category: `{item['reviewCategory']}`",
        f"- Confidence: `{item.get('confidence')}`",
        (
            f"- Preparation states: "
            f"`{_hint_states(item, 'preparationHints', record_ids)}`"
        ),
        (
            f"- Formulation states: "
            f"`{_hint_states(item, 'formulationHints', record_ids)}`"
        ),
    ]
    match_edges = item.get("matchEdges") or []
    if match_edges:
        edge_scores = ", ".join(
            f"`{edge['recordIds'][0]}` ↔ `{edge['recordIds'][1]}`: "
            f"`{_display_number(edge['similarity'])}`"
            for edge in match_edges
        )
        lines.append(f"- Match edges: {edge_scores}")
    lines.extend(
        [
            f"- Current reviewer decision: `{decision.get('decisionStatus')}`",
            (
                f"- Reviewer: `{decision.get('reviewer')}`"
                if decision.get("reviewer")
                else "- Reviewer: none recorded"
            ),
            (
                f"- Reviewed at: `{decision.get('reviewedAt')}`"
                if decision.get("reviewedAt")
                else "- Reviewed at: none recorded"
            ),
            (
                f"- Rationale: {decision.get('rationale')}"
                if decision.get("rationale")
                else "- Rationale: none recorded"
            ),
            "",
        ]
    )

    for record_id in record_ids:
        record = _source_record(record_id, source_records)
        detail = _source_detail(item, record_id)
        provenance = record.get("provenance") or {}
        basis = record.get("basis") or {}
        lines.extend(
            [
                f"### Source record `{record_id}`",
                "",
                f"- Record ID: `{record.get('recordId', record_id)}`",
                f"- Source ID: `{record.get('sourceId', detail.get('sourceId'))}`",
                (
                    f"- Source type: "
                    f"`{detail.get('sourceType', record.get('sourceType'))}`"
                ),
                (
                    f"- Source dataset: "
                    f"`{detail.get('sourceDataset', provenance.get('sourceDataset'))}`"
                ),
                f"- Source record ID: `{record.get('sourceRecordId')}`",
                f"- Source version: `{record.get('sourceVersion')}`",
                f"- Original food name: {record.get('originalName')}",
                (
                    f"- Preparation states: "
                    f"`{_hint_states(item, 'preparationHints', [record_id])}`"
                ),
                (
                    f"- Formulation states: "
                    f"`{_hint_states(item, 'formulationHints', [record_id])}`"
                ),
                f"- Source category: `{record.get('sourceCategory')}`",
                f"- Licence ID: `{record.get('licenceId')}`",
                (
                    f"- Basis: `{_display_number(basis.get('quantity'))} "
                    f"{basis.get('unit')}`"
                ),
                "",
            ]
        )
        lines.extend(_render_nutrient_table(record))
        lines.extend(_render_portions(record))

    lines.extend(["### Nutrient conflicts", ""])
    conflicts = item.get("nutrientConflicts") or []
    if conflicts:
        for conflict in conflicts:
            lines.append(_render_conflict(conflict))
    else:
        lines.append("No nutrient conflicts recorded.")
    lines.append("")

    lines.extend(
        [
            "### Missing vs zero",
            "",
            "**MISSING VS ZERO** marks presence conflicts where the present record "
            "reports numeric zero while the other record has no value.",
            "",
        ]
    )
    missing_zero_lines = []
    for conflict in conflicts:
        if conflict.get("type") != "nutrient_presence":
            continue
        code = conflict.get("nutrientCode")
        for present_id in conflict.get("presentRecordIds") or []:
            present_record = _source_record(present_id, source_records)
            value = (present_record.get("values") or {}).get(code)
            if not _is_zero(value):
                continue
            for missing_id in conflict.get("missingRecordIds") or []:
                missing_zero_lines.append(
                    f"- **MISSING VS ZERO** — `{code}`: `{present_id}` reports "
                    f"`{_display_nutrient(value)}`; `{missing_id}` is "
                    "`missing (null)`."
                )
    if missing_zero_lines:
        lines.extend(missing_zero_lines)
    else:
        lines.append("No missing-versus-zero differences detected.")
    lines.append("")
    return lines


def _render_batch(
    batch_number: int,
    batch_count: int,
    items: list[Mapping[str, Any]],
    decisions_by_id: Mapping[str, Mapping[str, Any]],
    source_records: Mapping[str, Any],
    input_hashes: Mapping[str, str],
) -> str:
    lines = [
        "# USDA Exact-Name Reconciliation Review Report",
        "",
        "No automatic approval is applied. This report is read-only and does not "
        "modify reviewer decisions, source records, or the audited reconciliation "
        "inventory. No canonical IDs, aliases, merges, or publication gates are "
        "created.",
        "",
        f"- Batch: `{batch_number}` of `{batch_count}`",
        f"- Review category: `{REVIEW_CATEGORY}`",
        f"- Batch size: `{BATCH_SIZE}`",
        f"- Review items in batch: `{len(items)}`",
        f"- Queue SHA-256: `{input_hashes.get('queue', 'not provided')}`",
        f"- Decisions ledger SHA-256: `{input_hashes.get('decisions', 'not provided')}`",
        f"- Source inventory SHA-256: `{input_hashes.get('inventory', 'not provided')}`",
        "",
        "---",
        "",
    ]
    for item in items:
        decision = decisions_by_id[item["reviewItemId"]]
        lines.extend(_render_item(item, decision, source_records))
        lines.extend(["---", ""])
    return "\n".join(lines).rstrip() + "\n"


def build_report_files(
    queue: Mapping[str, Any],
    ledger: Mapping[str, Any],
    inventory: Mapping[str, Any],
    input_hashes: Mapping[str, str] | None = None,
    batch_size: int = BATCH_SIZE,
) -> dict[str, str]:
    _require(
        isinstance(batch_size, int)
        and not isinstance(batch_size, bool)
        and batch_size > 0,
        "Invalid batch size",
    )
    _require(isinstance(inventory, Mapping), "Malformed source inventory")
    source_records = inventory.get("sourceRecords")
    _require(isinstance(source_records, Mapping), "Missing sourceRecords map")
    validate_ledger(ledger, queue)

    items = [
        item
        for item in queue.get("reviewItems") or []
        if item.get("reviewCategory") == REVIEW_CATEGORY
    ]
    items.sort(key=lambda item: item["reviewItemId"])
    decisions_by_id = {
        decision["reviewItemId"]: decision
        for decision in ledger.get("reviewDecisions") or []
    }
    hashes = dict(input_hashes) if input_hashes else {}
    batches = [
        items[index : index + batch_size]
        for index in range(0, len(items), batch_size)
    ]
    report_files: dict[str, str] = {}
    for batch_index, batch_items in enumerate(batches, start=1):
        filename = f"batch-{batch_index:02d}.md"
        report_files[filename] = _render_batch(
            batch_index,
            len(batches),
            batch_items,
            decisions_by_id,
            source_records,
            hashes,
        )
    return report_files


def write_report_files(
    report_files: Mapping[str, str],
    output_dir: Path,
) -> None:
    output_dir = Path(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    for filename, content in report_files.items():
        (output_dir / filename).write_text(content, encoding="utf-8")


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description=(
            "Build deterministic read-only Markdown review reports for exact-name "
            "USDA reconciliation groups."
        )
    )
    parser.add_argument("--queue", type=Path, default=SOURCE_QUEUE)
    parser.add_argument("--decisions", type=Path, default=DECISIONS_LEDGER)
    parser.add_argument("--inventory", type=Path, default=SOURCE_INVENTORY)
    parser.add_argument("--output-dir", type=Path, default=OUTPUT_DIR)
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    try:
        queue = _load_json(args.queue)
        ledger = _load_json(args.decisions)
        inventory = _load_json(args.inventory)
        input_hashes = {
            "queue": _sha256_file(args.queue),
            "decisions": _sha256_file(args.decisions),
            "inventory": _sha256_file(args.inventory),
        }
        report_files = build_report_files(
            queue,
            ledger,
            inventory,
            input_hashes=input_hashes,
        )
        write_report_files(report_files, args.output_dir)
    except (ValueError, OSError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2
    print(
        f"Wrote {len(report_files)} report files to {args.output_dir}: "
        + ", ".join(report_files)
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
