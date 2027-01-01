"""Extract reviewed-pending USDA SR Legacy candidates using shared USDA mapping."""

from __future__ import annotations

import argparse
import csv
import json
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterable, Mapping

from usda_nutrient_mapping import (
    LICENCE_ID,
    USDA_FDC_ATTRIBUTION_TEXT,
    PRIMARY_NUTRIENT_CODES,
    build_source_provenance,
    index_nutrient_definitions,
    index_nutrient_readings,
    normalize_portion,
    resolve_food_nutrients,
    sha256_file,
    validate_archive_sha256,
    validate_extraction_date,
    validate_source_nutrient_definitions,
)

ROOT = Path(__file__).resolve().parents[2]

SOURCE_DIR = (
    ROOT
    / "data/food-sources/usda/sr-legacy/extracted/"
    / "FoodData_Central_sr_legacy_food_csv_2018-04"
)
ARCHIVE = (
    ROOT
    / "data/food-sources/usda/sr-legacy/original/"
    / "FoodData_Central_sr_legacy_food_csv_2018-04.zip"
)
OUTPUT = ROOT / "data/processed/usda_sr_legacy_candidates.jsonl"
REPORT = ROOT / "data/processed/usda_sr_legacy_report.json"

SOURCE_ID = "usda_fdc_sr_legacy"
SOURCE_DATASET = "SR Legacy"
SOURCE_VERSION = "2018-04"
EXTRACTION_SCRIPT = "extract_usda_sr_legacy.py"
EXTRACTION_SCRIPT_VERSION = "2.0.0"


def read_csv(path: Path) -> list[dict[str, str]]:
    with open(path, newline="", encoding="utf-8-sig") as file:
        return list(csv.DictReader(file))


def build_candidates(
    *,
    foods: Iterable[Mapping[str, Any]],
    categories: Iterable[Mapping[str, Any]],
    nutrient_definitions: Mapping[str, Mapping[str, Any]],
    nutrient_rows: Iterable[Mapping[str, Any]],
    portion_rows: Iterable[Mapping[str, Any]],
    archive_sha256: str,
    extraction_date: str,
    extraction_script_version: str = EXTRACTION_SCRIPT_VERSION,
) -> dict[str, Any]:
    validate_source_nutrient_definitions(SOURCE_ID, nutrient_definitions)
    readings_by_food = index_nutrient_readings(SOURCE_ID, nutrient_rows)
    category_map = {
        str(row.get("id") or "").strip(): str(row.get("description") or "").strip()
        for row in categories
        if row.get("id")
    }

    food_portions: dict[str, list[dict[str, Any]]] = defaultdict(list)
    rejected_portions = 0
    for row in portion_rows:
        portion = normalize_portion(row)
        food_id = str(row.get("fdc_id") or "").strip()
        if portion is None or not food_id:
            rejected_portions += 1
            continue
        food_portions[food_id].append(portion)

    source_foods = [
        food for food in foods if str(food.get("data_type") or "") == "sr_legacy_food"
    ]
    candidates: list[dict[str, Any]] = []
    rejected_foods: list[dict[str, Any]] = []

    for food in source_foods:
        food_id = str(food.get("fdc_id") or "").strip()
        original_name = str(food.get("description") or "").strip()
        if not food_id or not original_name:
            rejected_foods.append(
                {
                    "sourceRecordId": food_id or None,
                    "reason": "missing_source_identity",
                }
            )
            continue

        values, nutrient_provenance = resolve_food_nutrients(
            SOURCE_ID,
            nutrient_definitions,
            readings_by_food.get(food_id, {}),
        )
        missing_primary = [
            code for code in PRIMARY_NUTRIENT_CODES if values[code] is None
        ]
        if missing_primary:
            rejected_foods.append(
                {
                    "sourceRecordId": food_id,
                    "reason": "missing_primary_nutrients",
                    "missingNutrientCodes": missing_primary,
                }
            )
            continue

        source_category_id = str(food.get("food_category_id") or "").strip()
        provenance = build_source_provenance(
            source_id=SOURCE_ID,
            source_dataset=SOURCE_DATASET,
            source_version=SOURCE_VERSION,
            archive_sha256=archive_sha256,
            source_food_id=food_id,
            extraction_date=extraction_date,
            extraction_script=EXTRACTION_SCRIPT,
            extraction_script_version=extraction_script_version,
        )
        candidates.append(
            {
                "recordId": f"{SOURCE_ID}:{SOURCE_VERSION}:{food_id}",
                "sourceId": SOURCE_ID,
                "sourceVersion": SOURCE_VERSION,
                "sourceRecordId": food_id,
                "originalName": original_name,
                "licenceId": LICENCE_ID,
                "mapping": {"status": "unmapped", "canonicalFoodId": None},
                "sourceCategory": category_map.get(source_category_id),
                "basis": {"quantity": 100, "unit": "g"},
                "values": values,
                "nutrientProvenance": nutrient_provenance,
                "portions": food_portions.get(food_id, []),
                "provenance": provenance,
                "status": "candidate_pending_review",
            }
        )

    rejected_food_ids = {
        item["sourceRecordId"]
        for item in rejected_foods
        if item.get("sourceRecordId")
    }
    valid_portions_omitted_for_rejected_foods = sum(
        len(portions)
        for food_id, portions in food_portions.items()
        if food_id in rejected_food_ids
    )
    return {
        "candidates": candidates,
        "rejectedFoods": rejected_foods,
        "totalSourceFoodRecords": len(source_foods),
        "rejectedPortions": rejected_portions,
        "validPortionsOmittedForRejectedFoods": (
            valid_portions_omitted_for_rejected_foods
        ),
    }


def build_report(
    result: Mapping[str, Any],
    *,
    archive_sha256: str,
    extraction_date: str,
    extraction_script_version: str = EXTRACTION_SCRIPT_VERSION,
) -> dict[str, Any]:
    archive_sha256 = validate_archive_sha256(archive_sha256)
    extraction_date = validate_extraction_date(extraction_date)
    candidates = result["candidates"]
    return {
        "sourceId": SOURCE_ID,
        "sourceDataset": SOURCE_DATASET,
        "sourceVersion": SOURCE_VERSION,
        "licenceId": LICENCE_ID,
        "attributionText": USDA_FDC_ATTRIBUTION_TEXT,
        "archiveSha256": archive_sha256,
        "extractionDate": extraction_date,
        "extractionScript": EXTRACTION_SCRIPT,
        "extractionScriptVersion": extraction_script_version,
        "totalSourceFoodRecords": result["totalSourceFoodRecords"],
        "candidateFoods": len(candidates),
        "rejectedFoods": len(result["rejectedFoods"]),
        "foodsWithPortions": sum(bool(item["portions"]) for item in candidates),
        "totalCandidatePortions": sum(len(item["portions"]) for item in candidates),
        "rejectedPortions": result["rejectedPortions"],
        "validPortionsOmittedForRejectedFoods": result[
            "validPortionsOmittedForRejectedFoods"
        ],
        "rejectedRecords": result["rejectedFoods"],
    }


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Extract USDA SR Legacy candidate foods for review."
    )
    parser.add_argument("--source-dir", type=Path, default=SOURCE_DIR)
    parser.add_argument("--archive", type=Path, default=ARCHIVE)
    parser.add_argument("--output", type=Path, default=OUTPUT)
    parser.add_argument("--report", type=Path, default=REPORT)
    parser.add_argument(
        "--extraction-date",
        default=datetime.now(timezone.utc).strftime("%Y-%m-%d"),
        help="Extraction date recorded in provenance (YYYY-MM-DD).",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> dict[str, Any]:
    args = parse_args(argv)
    source_dir: Path = args.source_dir
    nutrient_definitions = index_nutrient_definitions(
        read_csv(source_dir / "nutrient.csv")
    )
    archive_sha256 = sha256_file(args.archive)

    result = build_candidates(
        foods=read_csv(source_dir / "food.csv"),
        categories=read_csv(source_dir / "food_category.csv"),
        nutrient_definitions=nutrient_definitions,
        nutrient_rows=read_csv(source_dir / "food_nutrient.csv"),
        portion_rows=read_csv(source_dir / "food_portion.csv"),
        archive_sha256=archive_sha256,
        extraction_date=args.extraction_date,
    )
    report = build_report(
        result,
        archive_sha256=archive_sha256,
        extraction_date=args.extraction_date,
    )

    args.output.parent.mkdir(parents=True, exist_ok=True)
    with open(args.output, "w", encoding="utf-8") as file:
        for candidate in result["candidates"]:
            file.write(json.dumps(candidate, ensure_ascii=False) + "\n")

    args.report.parent.mkdir(parents=True, exist_ok=True)
    with open(args.report, "w", encoding="utf-8") as file:
        json.dump(report, file, indent=2, ensure_ascii=False)

    summary = {
        "candidate_file": str(args.output),
        "report_file": str(args.report),
        "candidate_foods": report["candidateFoods"],
        "rejected_foods": report["rejectedFoods"],
        "foods_with_portions": report["foodsWithPortions"],
        "total_candidate_portions": report["totalCandidatePortions"],
        "rejected_portions": report["rejectedPortions"],
    }
    print(json.dumps(summary, indent=2))
    return report


if __name__ == "__main__":
    main()
