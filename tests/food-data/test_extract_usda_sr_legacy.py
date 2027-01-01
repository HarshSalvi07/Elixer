import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts" / "food-data"))

import extract_usda_sr_legacy as extractor  # noqa: E402
from usda_nutrient_mapping import (  # noqa: E402
    CANONICAL_NUTRIENT_CODES,
    USDA_FDC_ATTRIBUTION_TEXT,
    NutrientMappingError,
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
    {"id": "1063", "name": "Sugars, Total NLEA", "unit_name": "G"},
    {"id": "2000", "name": "Sugars, Total", "unit_name": "G"},
    {"id": "1258", "name": "Fatty acids, total saturated", "unit_name": "G"},
    {"id": "1093", "name": "Sodium, Na", "unit_name": "MG"},
]

ARCHIVE_SHA256 = "a" * 64
EXTRACTION_DATE = "2026-12-26"


def build_fixture_result():
    foods = [
        {
            "fdc_id": "100",
            "data_type": "sr_legacy_food",
            "description": "Rice, cooked",
            "food_category_id": "1",
            "publication_date": "2018-04-01",
        },
        {
            "fdc_id": "200",
            "data_type": "sr_legacy_food",
            "description": "Incomplete food",
            "food_category_id": "1",
            "publication_date": "2018-04-01",
        },
        {
            "fdc_id": "300",
            "data_type": "foundation_food",
            "description": "Not SR Legacy",
            "food_category_id": "1",
            "publication_date": "2019-04-01",
        },
    ]
    categories = [{"id": "1", "code": "0500", "description": "Cereal Grains and Pasta"}]
    definitions = index_nutrient_definitions(DEFINITION_ROWS)
    nutrient_rows = [
        {"fdc_id": "100", "nutrient_id": "1008", "amount": "130"},
        {"fdc_id": "100", "nutrient_id": "1003", "amount": "2.7"},
        {"fdc_id": "100", "nutrient_id": "1004", "amount": "0.3"},
        {"fdc_id": "100", "nutrient_id": "1005", "amount": "28.2"},
        {"fdc_id": "100", "nutrient_id": "2000", "amount": "5"},
        {"fdc_id": "100", "nutrient_id": "1258", "amount": "0"},
        {"fdc_id": "200", "nutrient_id": "1003", "amount": "1"},
        {"fdc_id": "200", "nutrient_id": "1004", "amount": "1"},
        {"fdc_id": "300", "nutrient_id": "1008", "amount": "100"},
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
            "fdc_id": "200",
            "amount": "1",
            "modifier": "serving",
            "portion_description": "",
            "gram_weight": "50",
            "data_points": "",
        },
    ]
    return extractor.build_candidates(
        foods=foods,
        categories=categories,
        nutrient_definitions=definitions,
        nutrient_rows=nutrient_rows,
        portion_rows=portion_rows,
        archive_sha256=ARCHIVE_SHA256,
        extraction_date=EXTRACTION_DATE,
    )


class SrLegacyExtractorTests(unittest.TestCase):
    def test_builds_contract_aligned_candidate_and_rejects_bad_records(self):
        result = build_fixture_result()
        candidates = result["candidates"]
        rejected_foods = result["rejectedFoods"]

        self.assertEqual(len(candidates), 1)
        self.assertEqual(result["rejectedPortions"], 2)
        self.assertEqual(len(rejected_foods), 1)
        self.assertEqual(rejected_foods[0]["sourceRecordId"], "200")
        self.assertEqual(
            rejected_foods[0]["missingNutrientCodes"],
            ["energy_kcal", "carbohydrate"],
        )

        candidate = candidates[0]
        self.assertEqual(candidate["recordId"], "usda_fdc_sr_legacy:2018-04:100")
        self.assertEqual(candidate["sourceId"], "usda_fdc_sr_legacy")
        self.assertEqual(candidate["sourceVersion"], "2018-04")
        self.assertEqual(candidate["sourceRecordId"], "100")
        self.assertEqual(candidate["originalName"], "Rice, cooked")
        self.assertEqual(candidate["licenceId"], "CC0-1.0")
        self.assertEqual(
            candidate["mapping"], {"status": "unmapped", "canonicalFoodId": None}
        )
        self.assertEqual(candidate["sourceCategory"], "Cereal Grains and Pasta")
        self.assertEqual(candidate["basis"], {"quantity": 100, "unit": "g"})
        self.assertEqual(tuple(candidate["values"].keys()), CANONICAL_NUTRIENT_CODES)
        self.assertEqual(candidate["values"]["energy_kcal"], 130.0)
        self.assertEqual(candidate["values"]["protein"], 2.7)
        self.assertEqual(candidate["values"]["sugar"], 5.0)
        self.assertEqual(candidate["values"]["saturated_fat"], 0.0)
        self.assertIsNone(candidate["values"]["fibre"])
        self.assertIsNone(candidate["values"]["sodium"])
        self.assertEqual(candidate["nutrientProvenance"]["sugar"]["sourceNutrientId"], "2000")
        self.assertIsNone(candidate["nutrientProvenance"]["fibre"])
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
        self.assertEqual(candidate["status"], "candidate_pending_review")

    def test_candidate_provenance_is_complete(self):
        candidate = build_fixture_result()["candidates"][0]
        self.assertEqual(
            candidate["provenance"],
            {
                "sourceId": "usda_fdc_sr_legacy",
                "sourceDataset": "SR Legacy",
                "sourceVersion": "2018-04",
                "licenceId": "CC0-1.0",
                "attributionText": USDA_FDC_ATTRIBUTION_TEXT,
                "archiveSha256": ARCHIVE_SHA256,
                "sourceFoodId": "100",
                "extractionDate": EXTRACTION_DATE,
                "extractionScript": "extract_usda_sr_legacy.py",
                "extractionScriptVersion": extractor.EXTRACTION_SCRIPT_VERSION,
            },
        )

    def test_report_matches_builder_result(self):
        result = build_fixture_result()
        report = extractor.build_report(
            result,
            archive_sha256=ARCHIVE_SHA256,
            extraction_date=EXTRACTION_DATE,
        )
        self.assertEqual(report["sourceId"], "usda_fdc_sr_legacy")
        self.assertEqual(report["licenceId"], "CC0-1.0")
        self.assertEqual(report["archiveSha256"], ARCHIVE_SHA256)
        self.assertEqual(report["extractionDate"], EXTRACTION_DATE)
        self.assertEqual(report["totalSourceFoodRecords"], 2)
        self.assertEqual(report["candidateFoods"], 1)
        self.assertEqual(report["rejectedFoods"], 1)
        self.assertEqual(report["foodsWithPortions"], 1)
        self.assertEqual(report["totalCandidatePortions"], 1)
        self.assertEqual(report["rejectedPortions"], 2)
        self.assertEqual(report["validPortionsOmittedForRejectedFoods"], 1)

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


if __name__ == "__main__":
    unittest.main()
