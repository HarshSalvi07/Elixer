import contextlib
import csv
import hashlib
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts" / "food-data"))

import extract_usda_foundation as extractor  # noqa: E402
from usda_nutrient_mapping import (  # noqa: E402
    CANONICAL_NUTRIENT_CODES,
    NutrientMappingError,
    USDA_FDC_ATTRIBUTION_TEXT,
    index_nutrient_definitions,
)


DEFINITION_ROWS = [
    {"id": "1003", "name": "Protein", "unit_name": "G"},
    {"id": "1004", "name": "Total lipid (fat)", "unit_name": "G"},
    {"id": "1005", "name": "Carbohydrate, by difference", "unit_name": "G"},
    {"id": "1008", "name": "Energy", "unit_name": "KCAL"},
    {"id": "2047", "name": "Energy (Atwater General Factors)", "unit_name": "KCAL"},
    {"id": "2048", "name": "Energy (Atwater Specific Factors)", "unit_name": "KCAL"},
    {"id": "1079", "name": "Fiber, total dietary", "unit_name": "G"},
    {"id": "1063", "name": "Sugars, Total", "unit_name": "G"},
    {"id": "2000", "name": "Total Sugars", "unit_name": "G"},
    {"id": "1258", "name": "Fatty acids, total saturated", "unit_name": "G"},
    {"id": "1093", "name": "Sodium, Na", "unit_name": "MG"},
]

ARCHIVE_SHA256 = "b" * 64
EXTRACTION_DATE = "2026-12-26"


def fixture_inputs():
    foods = [
        {
            "fdc_id": "100",
            "data_type": "foundation_food",
            "description": "Foundation complete food",
            "food_category_id": "1",
        },
        {
            "fdc_id": "110",
            "data_type": "foundation_food",
            "description": "Foundation Atwater general",
            "food_category_id": "2",
        },
        {
            "fdc_id": "120",
            "data_type": "foundation_food",
            "description": "Foundation basic energy",
            "food_category_id": "1",
        },
        {
            "fdc_id": "130",
            "data_type": "foundation_food",
            "description": "Foundation missing primaries",
            "food_category_id": "1",
        },
        {
            "fdc_id": "140",
            "data_type": "foundation_food",
            "description": "Foundation negative carbohydrate",
            "food_category_id": "1",
        },
        {
            "fdc_id": "200",
            "data_type": "sr_legacy_food",
            "description": "SR Legacy ignored",
            "food_category_id": "1",
        },
        {
            "fdc_id": "300",
            "data_type": "sub_sample_food",
            "description": "Sample ignored",
            "food_category_id": "1",
        },
    ]
    categories = [
        {"id": "1", "description": "Dairy and Egg Products"},
        {"id": "2", "description": "Spices and Herbs"},
    ]
    definitions = index_nutrient_definitions(DEFINITION_ROWS)
    nutrient_rows = [
        {"fdc_id": "100", "nutrient_id": "2048", "amount": "120"},
        {"fdc_id": "100", "nutrient_id": "2047", "amount": "130"},
        {"fdc_id": "100", "nutrient_id": "1008", "amount": "140"},
        {"fdc_id": "100", "nutrient_id": "1003", "amount": "3"},
        {"fdc_id": "100", "nutrient_id": "1004", "amount": "2"},
        {"fdc_id": "100", "nutrient_id": "1005", "amount": "20"},
        {"fdc_id": "100", "nutrient_id": "1063", "amount": "4"},
        {"fdc_id": "100", "nutrient_id": "2000", "amount": "9"},
        {"fdc_id": "100", "nutrient_id": "1258", "amount": "0.5"},
        {"fdc_id": "100", "nutrient_id": "1093", "amount": "0"},
        {"fdc_id": "110", "nutrient_id": "2047", "amount": "140"},
        {"fdc_id": "110", "nutrient_id": "1008", "amount": "150"},
        {"fdc_id": "110", "nutrient_id": "1003", "amount": "1"},
        {"fdc_id": "110", "nutrient_id": "1004", "amount": "1"},
        {"fdc_id": "110", "nutrient_id": "1005", "amount": "10"},
        {"fdc_id": "110", "nutrient_id": "2000", "amount": "5"},
        {"fdc_id": "110", "nutrient_id": "1258", "amount": "0"},
        {"fdc_id": "120", "nutrient_id": "1008", "amount": "100"},
        {"fdc_id": "120", "nutrient_id": "1003", "amount": "2"},
        {"fdc_id": "120", "nutrient_id": "1004", "amount": "1"},
        {"fdc_id": "120", "nutrient_id": "1005", "amount": "15"},
        {"fdc_id": "130", "nutrient_id": "1003", "amount": "1"},
        {"fdc_id": "140", "nutrient_id": "1008", "amount": "100"},
        {"fdc_id": "140", "nutrient_id": "1003", "amount": "2"},
        {"fdc_id": "140", "nutrient_id": "1004", "amount": "1"},
        {"fdc_id": "140", "nutrient_id": "1005", "amount": "-0.5"},
        {"fdc_id": "200", "nutrient_id": "1005", "amount": "-99"},
        {"fdc_id": "300", "nutrient_id": "1005", "amount": "-10"},
    ]
    portion_rows = [
        {
            "id": "p1",
            "fdc_id": "100",
            "amount": "1",
            "modifier": "serving",
            "portion_description": "",
            "gram_weight": "158",
            "data_points": "1",
        },
        {
            "id": "p2",
            "fdc_id": "100",
            "amount": "0",
            "modifier": "bad amount",
            "portion_description": "",
            "gram_weight": "100",
            "data_points": "",
        },
        {
            "id": "p3",
            "fdc_id": "100",
            "amount": "1",
            "modifier": "bad weight",
            "portion_description": "",
            "gram_weight": "0",
            "data_points": "",
        },
        {
            "id": "p4",
            "fdc_id": "110",
            "amount": "1",
            "modifier": "only invalid portion",
            "portion_description": "",
            "gram_weight": "-5",
            "data_points": "",
        },
        {
            "id": "p5",
            "fdc_id": "120",
            "amount": "",
            "modifier": "",
            "portion_description": "",
            "gram_weight": "100",
            "data_points": "",
        },
        {
            "id": "p6",
            "fdc_id": "130",
            "amount": "1",
            "modifier": "rejected food portion",
            "portion_description": "",
            "gram_weight": "50",
            "data_points": "",
        },
        {
            "id": "p7",
            "fdc_id": "200",
            "amount": "0",
            "modifier": "non-foundation invalid",
            "portion_description": "",
            "gram_weight": "100",
            "data_points": "",
        },
    ]
    return {
        "foods": foods,
        "categories": categories,
        "nutrient_definitions": definitions,
        "nutrient_rows": nutrient_rows,
        "portion_rows": portion_rows,
    }


def build_fixture_result(**overrides):
    return extractor.build_candidates(
        **{
            **fixture_inputs(),
            "archive_sha256": ARCHIVE_SHA256,
            "extraction_date": EXTRACTION_DATE,
            **overrides,
        }
    )


class FoundationExtractorTests(unittest.TestCase):
    def test_selects_only_foundation_food_rows(self):
        result = build_fixture_result()
        self.assertEqual(result["totalSourceFoodRecords"], 5)
        self.assertEqual(len(result["candidates"]), 3)
        self.assertEqual(
            [item["sourceRecordId"] for item in result["candidates"]],
            ["100", "110", "120"],
        )
        self.assertEqual(
            [item["sourceRecordId"] for item in result["rejectedFoods"]],
            ["130", "140"],
        )

    def test_foundation_energy_priority_and_sugar_mapping(self):
        candidates = {
            item["sourceRecordId"]: item
            for item in build_fixture_result()["candidates"]
        }

        complete = candidates["100"]
        self.assertEqual(complete["values"]["energy_kcal"], 120.0)
        self.assertEqual(
            complete["nutrientProvenance"]["energy_kcal"]["sourceNutrientId"], "2048"
        )
        self.assertEqual(complete["values"]["sugar"], 4.0)
        self.assertEqual(
            complete["nutrientProvenance"]["sugar"]["sourceNutrientId"], "1063"
        )

        general = candidates["110"]
        self.assertEqual(general["values"]["energy_kcal"], 140.0)
        self.assertEqual(
            general["nutrientProvenance"]["energy_kcal"]["sourceNutrientId"], "2047"
        )
        self.assertEqual(general["values"]["sugar"], 5.0)
        self.assertEqual(
            general["nutrientProvenance"]["sugar"]["sourceNutrientId"], "2000"
        )

        basic = candidates["120"]
        self.assertEqual(basic["values"]["energy_kcal"], 100.0)
        self.assertEqual(
            basic["nutrientProvenance"]["energy_kcal"]["sourceNutrientId"], "1008"
        )
        self.assertIsNone(basic["values"]["sugar"])
        self.assertIsNone(basic["nutrientProvenance"]["sugar"])

    def test_missing_optional_nutrients_are_null_and_genuine_zeros_preserved(self):
        candidates = {
            item["sourceRecordId"]: item
            for item in build_fixture_result()["candidates"]
        }
        complete = candidates["100"]
        self.assertIsNone(complete["values"]["fibre"])
        self.assertIsNone(complete["nutrientProvenance"]["fibre"])
        self.assertEqual(complete["values"]["sodium"], 0.0)
        self.assertEqual(complete["values"]["saturated_fat"], 0.5)

        general = candidates["110"]
        self.assertIsNone(general["values"]["fibre"])
        self.assertIsNone(general["values"]["sodium"])
        self.assertEqual(general["values"]["saturated_fat"], 0.0)
        self.assertEqual(general["values"]["carbohydrate"], 10.0)
        self.assertIsNone(general["values"]["fibre"])
        self.assertIsNone(general["values"]["sodium"])
        self.assertIsNotNone(general["values"]["protein"])

        basic = candidates["120"]
        for code in ("fibre", "sugar", "saturated_fat", "sodium"):
            self.assertIsNone(basic["values"][code])
            self.assertIsNone(basic["nutrientProvenance"][code])

    def test_rejects_missing_primaries_and_invalid_numeric_nutrients(self):
        result = build_fixture_result()
        rejected = {
            item["sourceRecordId"]: item for item in result["rejectedFoods"]
        }

        self.assertEqual(
            rejected["130"],
            {
                "sourceRecordId": "130",
                "reason": "missing_primary_nutrients",
                "missingNutrientCodes": [
                    "energy_kcal",
                    "carbohydrate",
                    "fat",
                ],
            },
        )
        self.assertEqual(
            rejected["140"],
            {
                "sourceRecordId": "140",
                "reason": "invalid_nutrient_value",
                "invalidNutrientIds": ["1005"],
            },
        )

    def test_candidate_shape_matches_catalogue_contract(self):
        candidate = build_fixture_result()["candidates"][0]

        self.assertEqual(candidate["recordId"], "usda_fdc_foundation:2026-10-29:100")
        self.assertEqual(candidate["sourceId"], "usda_fdc_foundation")
        self.assertEqual(candidate["sourceVersion"], "2026-10-29")
        self.assertEqual(candidate["sourceRecordId"], "100")
        self.assertEqual(candidate["originalName"], "Foundation complete food")
        self.assertEqual(candidate["licenceId"], "CC0-1.0")
        self.assertEqual(
            candidate["mapping"], {"status": "unmapped", "canonicalFoodId": None}
        )
        self.assertEqual(candidate["sourceCategory"], "Dairy and Egg Products")
        self.assertEqual(candidate["basis"], {"quantity": 100, "unit": "g"})
        self.assertEqual(tuple(candidate["values"].keys()), CANONICAL_NUTRIENT_CODES)
        self.assertEqual(candidate["status"], "candidate_pending_review")
        self.assertEqual(
            candidate["portions"],
            [
                {
                    "sourcePortionId": "p1",
                    "label": "serving",
                    "measurement": {"amount": 158.0, "unit": "g"},
                    "sourceAmount": 1.0,
                    "dataPoints": 1,
                }
            ],
        )

    def test_invalid_portion_does_not_remove_valid_food(self):
        candidates = {
            item["sourceRecordId"]: item
            for item in build_fixture_result()["candidates"]
        }
        self.assertEqual(candidates["110"]["portions"], [])
        self.assertEqual(
            candidates["120"]["portions"],
            [
                {
                    "sourcePortionId": "p5",
                    "label": "Serving",
                    "measurement": {"amount": 100.0, "unit": "g"},
                    "sourceAmount": None,
                    "dataPoints": None,
                }
            ],
        )

    def test_candidate_provenance_is_complete(self):
        candidate = build_fixture_result()["candidates"][0]
        self.assertEqual(
            candidate["provenance"],
            {
                "sourceId": "usda_fdc_foundation",
                "sourceDataset": "Foundation Foods",
                "sourceVersion": "2026-10-29",
                "licenceId": "CC0-1.0",
                "attributionText": USDA_FDC_ATTRIBUTION_TEXT,
                "archiveSha256": ARCHIVE_SHA256,
                "sourceFoodId": "100",
                "extractionDate": EXTRACTION_DATE,
                "extractionScript": "extract_usda_foundation.py",
                "extractionScriptVersion": extractor.EXTRACTION_SCRIPT_VERSION,
            },
        )

    def test_duplicate_foundation_nutrient_readings_are_rejected(self):
        inputs = fixture_inputs()
        inputs["nutrient_rows"].append(
            {"fdc_id": "100", "nutrient_id": "1003", "amount": "1"}
        )
        with self.assertRaisesRegex(NutrientMappingError, "Duplicate nutrient record"):
            build_fixture_result(
                nutrient_rows=inputs["nutrient_rows"],
            )

    def test_invalid_foundation_nutrient_definition_unit_is_rejected(self):
        definitions = index_nutrient_definitions(DEFINITION_ROWS)
        definitions["1003"] = {**definitions["1003"], "unit_name": "MG"}
        with self.assertRaisesRegex(NutrientMappingError, "unit.*1003"):
            build_fixture_result(nutrient_definitions=definitions)

    def test_report_matches_builder_result(self):
        result = build_fixture_result()
        report = extractor.build_report(
            result,
            archive_sha256=ARCHIVE_SHA256,
            extraction_date=EXTRACTION_DATE,
        )
        self.assertEqual(report["sourceId"], "usda_fdc_foundation")
        self.assertEqual(report["licenceId"], "CC0-1.0")
        self.assertEqual(report["archiveSha256"], ARCHIVE_SHA256)
        self.assertEqual(report["extractionDate"], EXTRACTION_DATE)
        self.assertEqual(report["totalSourceFoodRecords"], 5)
        self.assertEqual(report["candidateFoods"], 3)
        self.assertEqual(report["rejectedFoods"], 2)
        self.assertEqual(report["foodsWithPortions"], 2)
        self.assertEqual(report["totalCandidatePortions"], 2)
        self.assertEqual(report["rejectedPortions"], 3)
        self.assertEqual(report["validPortionsOmittedForRejectedFoods"], 1)
        self.assertEqual(report["rejectedRecords"], result["rejectedFoods"])

    def test_report_rejects_invalid_archive_sha256(self):
        result = build_fixture_result()
        for archive_sha256 in ("", "abc", "A" * 64, None):
            with self.subTest(archive_sha256=archive_sha256):
                with self.assertRaisesRegex(
                    NutrientMappingError, "Invalid archive SHA-256"
                ):
                    extractor.build_report(
                        result,
                        archive_sha256=archive_sha256,
                        extraction_date=EXTRACTION_DATE,
                    )

    def test_report_rejects_invalid_extraction_date(self):
        result = build_fixture_result()
        for extraction_date in ("", "not-a-date", "2026-02-30", None):
            with self.subTest(extraction_date=extraction_date):
                with self.assertRaisesRegex(
                    NutrientMappingError, "Invalid extraction date"
                ):
                    extractor.build_report(
                        result,
                        archive_sha256=ARCHIVE_SHA256,
                        extraction_date=extraction_date,
                    )


class FoundationMainTests(unittest.TestCase):
    def test_main_is_deterministic_with_explicit_date_without_foundation_join_csv(self):
        inputs = fixture_inputs()
        headers = {
            "food.csv": [
                "fdc_id",
                "data_type",
                "description",
                "food_category_id",
            ],
            "food_category.csv": ["id", "description"],
            "nutrient.csv": ["id", "name", "unit_name"],
            "food_nutrient.csv": ["fdc_id", "nutrient_id", "amount"],
            "food_portion.csv": [
                "id",
                "fdc_id",
                "amount",
                "modifier",
                "portion_description",
                "gram_weight",
                "data_points",
            ],
        }
        rows_by_file = {
            "food.csv": inputs["foods"],
            "food_category.csv": inputs["categories"],
            "nutrient.csv": DEFINITION_ROWS,
            "food_nutrient.csv": inputs["nutrient_rows"],
            "food_portion.csv": inputs["portion_rows"],
        }

        with tempfile.TemporaryDirectory() as directory:
            temp = Path(directory)
            source_dir = temp / "source"
            source_dir.mkdir()
            for filename, rows in rows_by_file.items():
                with open(source_dir / filename, "w", encoding="utf-8", newline="") as file:
                    writer = csv.DictWriter(file, fieldnames=headers[filename])
                    writer.writeheader()
                    writer.writerows(rows)

            archive = temp / "foundation.zip"
            archive.write_bytes(b"foundation archive fixture")
            archive_sha256 = hashlib.sha256(archive.read_bytes()).hexdigest()

            outputs = []
            for run in ("one", "two"):
                output = temp / f"{run}.jsonl"
                report = temp / f"{run}.json"
                with contextlib.redirect_stdout(io.StringIO()):
                    returned = extractor.main(
                        [
                            "--source-dir",
                            str(source_dir),
                            "--archive",
                            str(archive),
                            "--output",
                            str(output),
                            "--report",
                            str(report),
                            "--extraction-date",
                            EXTRACTION_DATE,
                        ]
                    )
                outputs.append(
                    (output.read_bytes(), report.read_bytes(), returned)
                )

            self.assertEqual(outputs[0][0], outputs[1][0])
            self.assertEqual(outputs[0][1], outputs[1][1])
            report = json.loads(outputs[0][1])
            self.assertEqual(report["archiveSha256"], archive_sha256)
            self.assertEqual(report["candidateFoods"], 3)
            self.assertEqual(report["rejectedFoods"], 2)
            self.assertEqual(report["totalCandidatePortions"], 2)
            self.assertEqual(report["rejectedPortions"], 3)
            self.assertEqual(report["validPortionsOmittedForRejectedFoods"], 1)

            candidate = json.loads(outputs[0][0].splitlines()[0])
            self.assertEqual(candidate["provenance"]["archiveSha256"], archive_sha256)


if __name__ == "__main__":
    unittest.main()
