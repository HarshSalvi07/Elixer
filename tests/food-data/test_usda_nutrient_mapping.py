import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts" / "food-data"))

from usda_nutrient_mapping import (
    CANONICAL_NUTRIENT_CODES,
    NutrientMappingError,
    build_source_provenance,
    index_nutrient_definitions,
    index_nutrient_readings,
    mapped_nutrient_ids,
    normalize_portion,
    parse_nutrient_amount,
    resolve_food_nutrients,
    validate_source_nutrient_definitions,
)


def nutrient_definition_rows():
    return [
        {"id": "1003", "name": "Protein", "unit_name": "G"},
        {"id": "1004", "name": "Total lipid (fat)", "unit_name": "G"},
        {"id": "1005", "name": "Carbohydrate, by difference", "unit_name": "G"},
        {"id": "1008", "name": "Energy", "unit_name": "KCAL"},
        {"id": "2047", "name": "Energy (Atwater General Factors)", "unit_name": "KCAL"},
        {"id": "2048", "name": "Energy (Atwater Specific Factors)", "unit_name": "KCAL"},
        {"id": "1079", "name": "Fiber, total dietary", "unit_name": "G"},
        {"id": "1063", "name": "Sugars, Total NLEA", "unit_name": "G"},
        {"id": "2000", "name": "Sugars, Total", "unit_name": "G"},
        {"id": "1258", "name": "Fatty acids, total saturated", "unit_name": "G"},
        {"id": "1093", "name": "Sodium, Na", "unit_name": "MG"},
    ]


def definitions():
    return index_nutrient_definitions(nutrient_definition_rows())


class NutrientMappingTests(unittest.TestCase):
    def test_foundation_energy_priority_2048_then_2047_then_1008_then_missing(self):
        defs = definitions()
        cases = [
            ({"2048": 100.0, "2047": 120.0, "1008": 130.0}, 100.0, "2048"),
            ({"2047": 120.0, "1008": 130.0}, 120.0, "2047"),
            ({"1008": 130.0}, 130.0, "1008"),
            ({}, None, None),
        ]

        for readings, expected_value, expected_id in cases:
            with self.subTest(readings=readings):
                values, details = resolve_food_nutrients(
                    "usda_fdc_foundation", defs, readings
                )
                self.assertEqual(values["energy_kcal"], expected_value)
                if expected_id is None:
                    self.assertIsNone(details["energy_kcal"])
                else:
                    self.assertEqual(
                        details["energy_kcal"]["sourceNutrientId"], expected_id
                    )

    def test_sr_legacy_energy_uses_only_1008(self):
        defs = definitions()
        values, details = resolve_food_nutrients(
            "usda_fdc_sr_legacy",
            defs,
            {"2048": 100.0, "2047": 120.0, "1008": 130.0},
        )
        self.assertEqual(values["energy_kcal"], 130.0)
        self.assertEqual(details["energy_kcal"]["sourceNutrientId"], "1008")

        values, details = resolve_food_nutrients(
            "usda_fdc_sr_legacy", defs, {"2047": 120.0}
        )
        self.assertIsNone(values["energy_kcal"])
        self.assertIsNone(details["energy_kcal"])

    def test_sugar_prefers_1063_then_falls_back_to_2000_for_both_sources(self):
        defs = definitions()
        for source_id in ("usda_fdc_sr_legacy", "usda_fdc_foundation"):
            with self.subTest(source_id=source_id):
                values, details = resolve_food_nutrients(
                    source_id, defs, {"1063": 4.0, "2000": 9.0}
                )
                self.assertEqual(values["sugar"], 4.0)
                self.assertEqual(details["sugar"]["sourceNutrientId"], "1063")

                values, details = resolve_food_nutrients(
                    source_id, defs, {"2000": 9.0}
                )
                self.assertEqual(values["sugar"], 9.0)
                self.assertEqual(details["sugar"]["sourceNutrientId"], "2000")

    def test_missing_nutrients_are_explicit_null_and_zero_is_preserved(self):
        values, details = resolve_food_nutrients(
            "usda_fdc_sr_legacy",
            definitions(),
            {
                "1008": 0.0,
                "1003": 2.7,
                "1004": 0.3,
                "1005": 28.2,
                "1258": 0.0,
            },
        )

        self.assertEqual(tuple(values.keys()), CANONICAL_NUTRIENT_CODES)
        self.assertEqual(values["energy_kcal"], 0.0)
        self.assertEqual(values["saturated_fat"], 0.0)
        self.assertIsNone(values["fibre"])
        self.assertIsNone(values["sugar"])
        self.assertIsNone(values["sodium"])
        self.assertIsNone(details["fibre"])
        self.assertEqual(details["energy_kcal"]["originalValue"], 0.0)

    def test_selected_source_detail_preserves_id_name_unit_and_value(self):
        values, details = resolve_food_nutrients(
            "usda_fdc_sr_legacy", definitions(), {"1003": 2.7, "1093": 15.0}
        )

        self.assertEqual(
            details["protein"],
            {
                "sourceNutrientId": "1003",
                "sourceNutrientName": "Protein",
                "sourceUnit": "G",
                "originalValue": 2.7,
            },
        )
        self.assertEqual(values["protein"], 2.7)
        self.assertEqual(details["sodium"]["sourceNutrientId"], "1093")
        self.assertEqual(details["sodium"]["sourceUnit"], "MG")

    def test_invalid_definition_units_and_names_are_rejected(self):
        defs = definitions()
        defs["1003"] = {**defs["1003"], "unit_name": "MG"}
        with self.assertRaisesRegex(NutrientMappingError, "unit.*1003"):
            validate_source_nutrient_definitions("usda_fdc_sr_legacy", defs)

        defs = definitions()
        defs["1004"] = {**defs["1004"], "name": "Not Fat"}
        with self.assertRaisesRegex(NutrientMappingError, "name.*1004"):
            validate_source_nutrient_definitions("usda_fdc_sr_legacy", defs)

        defs = definitions()
        del defs["1008"]
        with self.assertRaisesRegex(NutrientMappingError, "definition.*1008"):
            validate_source_nutrient_definitions("usda_fdc_sr_legacy", defs)

    def test_index_nutrient_definitions_rejects_duplicate_ids(self):
        rows = nutrient_definition_rows() + [
            {"id": "1003", "name": "Protein", "unit_name": "G"}
        ]
        with self.assertRaisesRegex(NutrientMappingError, "Duplicate nutrient definition"):
            index_nutrient_definitions(rows)

    def test_duplicate_nutrient_records_are_rejected(self):
        rows = [
            {"fdc_id": "1", "nutrient_id": "1003", "amount": "2.7"},
            {"fdc_id": "1", "nutrient_id": "1003", "amount": "2.8"},
        ]
        with self.assertRaisesRegex(NutrientMappingError, "Duplicate nutrient record"):
            index_nutrient_readings("usda_fdc_sr_legacy", rows)

    def test_negative_and_non_finite_nutrient_amounts_are_rejected(self):
        for amount in ("-1", "NaN", "inf", "not-a-number"):
            with self.subTest(amount=amount):
                with self.assertRaises(NutrientMappingError):
                    index_nutrient_readings(
                        "usda_fdc_sr_legacy",
                        [{"fdc_id": "1", "nutrient_id": "1003", "amount": amount}],
                    )

    def test_blank_nutrient_amount_is_treated_as_missing(self):
        readings = index_nutrient_readings(
            "usda_fdc_sr_legacy",
            [{"fdc_id": "1", "nutrient_id": "1003", "amount": " "}],
        )
        self.assertEqual(readings, {})

    def test_mapped_nutrient_ids_follow_source_mapping(self):
        self.assertEqual(
            mapped_nutrient_ids("usda_fdc_foundation"),
            {
                "1003",
                "1004",
                "1005",
                "1008",
                "2047",
                "2048",
                "1079",
                "1063",
                "2000",
                "1258",
                "1093",
            },
        )
        self.assertEqual(
            mapped_nutrient_ids("usda_fdc_sr_legacy"),
            {
                "1003",
                "1004",
                "1005",
                "1008",
                "1079",
                "1063",
                "2000",
                "1258",
                "1093",
            },
        )

    def test_parse_nutrient_amount_validates_numbers(self):
        self.assertEqual(
            parse_nutrient_amount("2.5", food_id="1", nutrient_id="1003"), 2.5
        )
        for amount in ("-1", "NaN", "inf", "not-a-number"):
            with self.subTest(amount=amount):
                with self.assertRaises(NutrientMappingError):
                    parse_nutrient_amount(
                        amount, food_id="1", nutrient_id="1003"
                    )


class ProvenanceValidationTests(unittest.TestCase):
    def provenance_args(self):
        return {
            "source_id": "usda_fdc_sr_legacy",
            "source_dataset": "SR Legacy",
            "source_version": "2018-04",
            "archive_sha256": "a" * 64,
            "source_food_id": "100",
            "extraction_date": "2026-12-26",
            "extraction_script": "extract_usda_sr_legacy.py",
            "extraction_script_version": "2.0.0",
        }

    def test_build_source_provenance_rejects_invalid_archive_sha256(self):
        for archive_sha256 in ("", "abc", "A" * 64, "g" * 64, None):
            with self.subTest(archive_sha256=archive_sha256):
                args = self.provenance_args()
                args["archive_sha256"] = archive_sha256
                with self.assertRaisesRegex(
                    NutrientMappingError, "Invalid archive SHA-256"
                ):
                    build_source_provenance(**args)

    def test_build_source_provenance_rejects_invalid_extraction_date(self):
        for extraction_date in ("", "not-a-date", "2026-02-30", None):
            with self.subTest(extraction_date=extraction_date):
                args = self.provenance_args()
                args["extraction_date"] = extraction_date
                with self.assertRaisesRegex(
                    NutrientMappingError, "Invalid extraction date"
                ):
                    build_source_provenance(**args)

    def test_build_source_provenance_rejects_missing_required_fields(self):
        fields = (
            "source_dataset",
            "source_version",
            "source_food_id",
            "extraction_script",
            "extraction_script_version",
        )
        for field in fields:
            for value in ("", "   ", None):
                with self.subTest(field=field, value=value):
                    args = self.provenance_args()
                    args[field] = value
                    with self.assertRaisesRegex(
                        NutrientMappingError, f"Missing provenance field: {field}"
                    ):
                        build_source_provenance(**args)


class PortionNormalizationTests(unittest.TestCase):
    def test_normalizes_valid_portion_to_contract_measurement_shape(self):
        portion = normalize_portion(
            {
                "id": "81549",
                "amount": "1",
                "modifier": "serving",
                "portion_description": "",
                "gram_weight": "34",
                "data_points": "2",
            }
        )
        self.assertEqual(
            portion,
            {
                "sourcePortionId": "81549",
                "label": "serving",
                "measurement": {"amount": 34.0, "unit": "g"},
                "sourceAmount": 1.0,
                "dataPoints": 2,
            },
        )

    def test_blank_optional_amount_is_allowed_and_label_falls_back(self):
        portion = normalize_portion(
            {
                "id": "2",
                "amount": "",
                "modifier": "",
                "portion_description": "",
                "gram_weight": "100",
                "data_points": "",
            }
        )
        self.assertEqual(portion["label"], "Serving")
        self.assertIsNone(portion["sourceAmount"])
        self.assertIsNone(portion["dataPoints"])

    def test_rejects_non_positive_or_non_finite_amount_and_gram_weight(self):
        base = {
            "id": "1",
            "amount": "1",
            "modifier": "serving",
            "portion_description": "",
            "gram_weight": "100",
            "data_points": "",
        }
        invalid_rows = [
            {**base, "amount": "0"},
            {**base, "amount": "-1"},
            {**base, "amount": "NaN"},
            {**base, "amount": "inf"},
            {**base, "gram_weight": "0"},
            {**base, "gram_weight": "-5"},
            {**base, "gram_weight": "NaN"},
            {**base, "gram_weight": "inf"},
        ]
        for row in invalid_rows:
            with self.subTest(row=row):
                self.assertIsNone(normalize_portion(row))


if __name__ == "__main__":
    unittest.main()
