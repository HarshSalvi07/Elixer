"""Shared USDA nutrient mapping, validation, and provenance helpers.

This module mirrors the canonical nutrient codes and CC0 attribution used by
`apps/mobile/src/services/food-catalogue/`. Outputs are unreviewed candidates;
they do not open publication gates or imply product/legal sign-off.
"""

from __future__ import annotations

import hashlib
import math
import re
from collections import defaultdict
from dataclasses import dataclass
from datetime import date
from pathlib import Path
from typing import Any, Iterable, Mapping

LICENCE_ID = "CC0-1.0"
USDA_FDC_ATTRIBUTION_TEXT = (
    "U.S. Department of Agriculture, Agricultural Research Service. "
    "FoodData Central, 2019. fdc.nal.usda.gov."
)
EXTERNAL_SOURCE_IDS = ("usda_fdc_foundation", "usda_fdc_sr_legacy")
CANONICAL_NUTRIENT_CODES = (
    "energy_kcal",
    "protein",
    "carbohydrate",
    "fat",
    "fibre",
    "sugar",
    "saturated_fat",
    "sodium",
)
PRIMARY_NUTRIENT_CODES = ("energy_kcal", "protein", "carbohydrate", "fat")

_SHA256_PATTERN = re.compile(r"^[0-9a-f]{64}$")


class NutrientMappingError(ValueError):
    """Raised when source nutrient definitions or values fail validation."""


@dataclass(frozen=True)
class NutrientRule:
    nutrient_id: str
    accepted_names: tuple[str, ...]
    expected_unit: str


_ENERGY_1008 = NutrientRule("1008", ("Energy",), "KCAL")
_ENERGY_2047 = NutrientRule(
    "2047", ("Energy (Atwater General Factors)",), "KCAL"
)
_ENERGY_2048 = NutrientRule(
    "2048", ("Energy (Atwater Specific Factors)",), "KCAL"
)

_SHARED_RULES = {
    "protein": (NutrientRule("1003", ("Protein",), "G"),),
    "carbohydrate": (
        NutrientRule("1005", ("Carbohydrate, by difference",), "G"),
    ),
    "fat": (NutrientRule("1004", ("Total lipid (fat)",), "G"),),
    "fibre": (NutrientRule("1079", ("Fiber, total dietary",), "G"),),
    "sugar": (
        NutrientRule("1063", ("Sugars, Total NLEA", "Sugars, Total"), "G"),
        NutrientRule("2000", ("Sugars, Total", "Total Sugars"), "G"),
    ),
    "saturated_fat": (
        NutrientRule("1258", ("Fatty acids, total saturated",), "G"),
    ),
    "sodium": (NutrientRule("1093", ("Sodium, Na",), "MG"),),
}

_NUTRIENT_RULES_BY_SOURCE: dict[str, dict[str, tuple[NutrientRule, ...]]] = {
    "usda_fdc_foundation": {
        "energy_kcal": (_ENERGY_2048, _ENERGY_2047, _ENERGY_1008),
        **_SHARED_RULES,
    },
    "usda_fdc_sr_legacy": {
        "energy_kcal": (_ENERGY_1008,),
        **_SHARED_RULES,
    },
}


def _rules_for(source_id: str) -> dict[str, tuple[NutrientRule, ...]]:
    try:
        return _NUTRIENT_RULES_BY_SOURCE[source_id]
    except KeyError as error:
        raise NutrientMappingError(f"Unsupported USDA source: {source_id}") from error


def mapped_nutrient_ids(source_id: str) -> frozenset[str]:
    return frozenset(
        rule.nutrient_id
        for rules in _rules_for(source_id).values()
        for rule in rules
    )


def index_nutrient_definitions(
    rows: Iterable[Mapping[str, Any]],
) -> dict[str, dict[str, str]]:
    definitions: dict[str, dict[str, str]] = {}
    for row in rows:
        nutrient_id = str(row.get("id") or "").strip()
        name = str(row.get("name") or "").strip()
        unit = str(row.get("unit_name") or "").strip()
        if not nutrient_id or not name or not unit:
            raise NutrientMappingError(
                f"Invalid nutrient definition row: {nutrient_id or '<missing id>'}"
            )
        if nutrient_id in definitions:
            raise NutrientMappingError(
                f"Duplicate nutrient definition for nutrient {nutrient_id}"
            )
        definitions[nutrient_id] = {
            "id": nutrient_id,
            "name": name,
            "unit_name": unit,
        }
    return definitions


def validate_source_nutrient_definitions(
    source_id: str,
    definitions: Mapping[str, Mapping[str, Any]],
) -> None:
    rules_by_code = _rules_for(source_id)
    for code in CANONICAL_NUTRIENT_CODES:
        for rule in rules_by_code[code]:
            definition = definitions.get(rule.nutrient_id)
            if definition is None:
                raise NutrientMappingError(
                    f"Missing nutrient definition for nutrient {rule.nutrient_id}"
                )

            unit = str(definition.get("unit_name") or "").strip().upper()
            if unit != rule.expected_unit:
                raise NutrientMappingError(
                    f"Invalid unit for nutrient {rule.nutrient_id}: "
                    f"expected {rule.expected_unit}, got {unit or '<blank>'}"
                )

            name = str(definition.get("name") or "").strip()
            if name not in rule.accepted_names:
                raise NutrientMappingError(
                    f"Invalid name for nutrient {rule.nutrient_id}: "
                    f"expected one of {rule.accepted_names}, got {name or '<blank>'}"
                )


def parse_nutrient_amount(raw: Any, *, food_id: str, nutrient_id: str) -> float:
    try:
        value = float(raw)
    except (TypeError, ValueError) as error:
        raise NutrientMappingError(
            f"Invalid amount for food {food_id}, nutrient {nutrient_id}: {raw}"
        ) from error
    if not math.isfinite(value) or value < 0:
        raise NutrientMappingError(
            f"Invalid amount for food {food_id}, nutrient {nutrient_id}: {raw}"
        )
    return value


def index_nutrient_readings(
    source_id: str,
    nutrient_rows: Iterable[Mapping[str, Any]],
) -> dict[str, dict[str, float]]:
    mapped_ids = mapped_nutrient_ids(source_id)
    readings: dict[str, dict[str, float]] = defaultdict(dict)
    seen: set[tuple[str, str]] = set()

    for row in nutrient_rows:
        nutrient_id = str(row.get("nutrient_id") or "").strip()
        if nutrient_id not in mapped_ids:
            continue

        food_id = str(row.get("fdc_id") or "").strip()
        if not food_id:
            raise NutrientMappingError(
                f"Missing food id for nutrient record {nutrient_id}"
            )

        key = (food_id, nutrient_id)
        if key in seen:
            raise NutrientMappingError(
                f"Duplicate nutrient record for food {food_id}, nutrient {nutrient_id}"
            )
        seen.add(key)

        raw_amount = row.get("amount")
        amount_text = "" if raw_amount is None else str(raw_amount).strip()
        if not amount_text:
            continue
        readings[food_id][nutrient_id] = parse_nutrient_amount(
            amount_text, food_id=food_id, nutrient_id=nutrient_id
        )

    return dict(readings)


def resolve_food_nutrients(
    source_id: str,
    definitions: Mapping[str, Mapping[str, Any]],
    readings: Mapping[str, Any],
) -> tuple[dict[str, float | None], dict[str, dict[str, Any] | None]]:
    validate_source_nutrient_definitions(source_id, definitions)
    rules_by_code = _rules_for(source_id)
    values: dict[str, float | None] = {}
    provenance: dict[str, dict[str, Any] | None] = {}

    for code in CANONICAL_NUTRIENT_CODES:
        selected_rule: NutrientRule | None = None
        selected_value: float | None = None
        for rule in rules_by_code[code]:
            if rule.nutrient_id in readings:
                selected_rule = rule
                selected_value = parse_nutrient_amount(
                    readings[rule.nutrient_id],
                    food_id="<resolved>",
                    nutrient_id=rule.nutrient_id,
                )
                break

        if selected_rule is None:
            values[code] = None
            provenance[code] = None
            continue

        definition = definitions[selected_rule.nutrient_id]
        values[code] = selected_value
        provenance[code] = {
            "sourceNutrientId": selected_rule.nutrient_id,
            "sourceNutrientName": str(definition["name"]).strip(),
            "sourceUnit": str(definition["unit_name"]).strip(),
            "originalValue": selected_value,
        }

    return values, provenance


def normalize_portion(row: Mapping[str, Any]) -> dict[str, Any] | None:
    portion_id = str(row.get("id") or "").strip()
    if not portion_id:
        return None

    raw_weight = row.get("gram_weight")
    weight_text = "" if raw_weight is None else str(raw_weight).strip()
    try:
        weight = float(weight_text)
    except ValueError:
        return None
    if not math.isfinite(weight) or weight <= 0:
        return None

    raw_amount = row.get("amount")
    amount_text = "" if raw_amount is None else str(raw_amount).strip()
    source_amount: float | None = None
    if amount_text:
        try:
            source_amount = float(amount_text)
        except ValueError:
            return None
        if not math.isfinite(source_amount) or source_amount <= 0:
            return None

    raw_data_points = row.get("data_points")
    data_points_text = (
        "" if raw_data_points is None else str(raw_data_points).strip()
    )
    data_points: int | None = None
    if data_points_text:
        try:
            data_points = int(data_points_text)
        except ValueError:
            return None

    modifier = str(row.get("modifier") or "").strip()
    description = str(row.get("portion_description") or "").strip()
    label = modifier or description or "Serving"

    return {
        "sourcePortionId": portion_id,
        "label": label,
        "measurement": {"amount": weight, "unit": "g"},
        "sourceAmount": source_amount,
        "dataPoints": data_points,
    }


def validate_archive_sha256(value: Any) -> str:
    if not isinstance(value, str) or not _SHA256_PATTERN.fullmatch(value):
        raise NutrientMappingError("Invalid archive SHA-256")
    return value


def validate_extraction_date(value: Any) -> str:
    try:
        date.fromisoformat(value)
    except (TypeError, ValueError) as error:
        raise NutrientMappingError("Invalid extraction date") from error
    return value


def build_source_provenance(
    *,
    source_id: str,
    source_dataset: str,
    source_version: str,
    archive_sha256: str,
    source_food_id: str,
    extraction_date: str,
    extraction_script: str,
    extraction_script_version: str,
) -> dict[str, str]:
    if source_id not in EXTERNAL_SOURCE_IDS:
        raise NutrientMappingError(f"Unsupported USDA source: {source_id}")
    for field_name, value in (
        ("source_dataset", source_dataset),
        ("source_version", source_version),
        ("source_food_id", source_food_id),
        ("extraction_script", extraction_script),
        ("extraction_script_version", extraction_script_version),
    ):
        if not isinstance(value, str) or not value.strip():
            raise NutrientMappingError(f"Missing provenance field: {field_name}")

    archive_sha256 = validate_archive_sha256(archive_sha256)
    extraction_date = validate_extraction_date(extraction_date)

    return {
        "sourceId": source_id,
        "sourceDataset": source_dataset.strip(),
        "sourceVersion": source_version.strip(),
        "licenceId": LICENCE_ID,
        "attributionText": USDA_FDC_ATTRIBUTION_TEXT,
        "archiveSha256": archive_sha256,
        "sourceFoodId": source_food_id.strip(),
        "extractionDate": extraction_date,
        "extractionScript": extraction_script.strip(),
        "extractionScriptVersion": extraction_script_version.strip(),
    }


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as file:
        for chunk in iter(lambda: file.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()
