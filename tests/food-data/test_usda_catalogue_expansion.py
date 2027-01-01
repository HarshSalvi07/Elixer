import copy
import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts" / "food-data"))

import build_usda_canonical_catalogue as builder  # noqa: E402
import export_usda_test_catalogue as exporter  # noqa: E402

APPROVED = {
    "accepted-match-group:exact-0001": "canonical-food:d4929fa1e86a3bec75835d8b",
    "accepted-match-group:exact-0002": "canonical-food:21a8f8cca34d8aadcfe30e22",
    "accepted-match-group:exact-0003": "canonical-food:91e2710cb394893d972b7449",
    "accepted-match-group:exact-0015": "canonical-food:25177813833b88240360c8ca",
}


def read_json(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def approved_ledger(ledger):
    result = copy.deepcopy(ledger)
    decisions = {
        decision["reviewItemId"]: decision
        for decision in result["reviewDecisions"]
    }
    for review_item_id in APPROVED:
        decisions[review_item_id].update(
            {
                "decisionStatus": "accept_equivalent",
                "reviewer": "Elixer product owner",
                "reviewedAt": "2026-12-28T12:00:00+00:00",
                "rationale": "Internal test-only scope for existing four foods.",
            }
        )
    return result


class UsdaCatalogueExpansionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.inventory = read_json(builder.SOURCE_INVENTORY)
        cls.queue = read_json(builder.SOURCE_QUEUE)
        cls.ledger = approved_ledger(read_json(builder.DECISIONS_LEDGER))
        cls.foundation_report = read_json(
            ROOT / "data/processed/usda_foundation_report.json"
        )
        cls.sr_report = read_json(
            ROOT / "data/processed/usda_sr_legacy_report.json"
        )
        cls.classification = builder.classify_usda_catalogue_expansion(
            cls.inventory,
            cls.foundation_report,
            cls.sr_report,
        )

    def selected_standalone_ids(self):
        eligible = builder.standalone_eligible_record_ids(self.inventory)
        records = self.inventory["sourceRecords"]
        foundation = next(
            record_id
            for record_id in eligible
            if records[record_id]["sourceId"] == "usda_fdc_foundation"
            and records[record_id].get("portions")
        )
        sr_with_portion = next(
            record_id
            for record_id in eligible
            if records[record_id]["sourceId"] == "usda_fdc_sr_legacy"
            and records[record_id].get("portions")
        )
        sr_missing_optional = next(
            record_id
            for record_id in eligible
            if records[record_id]["sourceId"] == "usda_fdc_sr_legacy"
            and any(
                records[record_id]["values"].get(code) is None
                for code in ("fibre", "sugar", "saturated_fat", "sodium")
            )
        )
        no_portions = next(
            record_id
            for record_id in eligible
            if not records[record_id].get("portions")
        )
        return sorted(
            {foundation, sr_with_portion, sr_missing_optional, no_portions}
        )

    def test_classifies_all_extracted_records_without_auto_approving(self):
        summary = self.classification["summary"]
        self.assertEqual(summary["totalInventoryRecords"], 8212)
        self.assertEqual(summary["extractedSourceRecords"], 8291)
        self.assertEqual(summary["A_standaloneEligible"], 7863)
        self.assertEqual(
            summary["A_standaloneEligible"]
            + summary["B_exactNameEquivalenceCandidates"]
            + summary["C_likelyEquivalentCandidates"]
            + summary["D_preparationOrFormulationConflicts"]
            + summary["F_cannotPublishForOtherReason"],
            summary["totalInventoryRecords"],
        )
        self.assertEqual(summary["E_incompleteOrInvalidNutrition"], 79)
        self.assertEqual(summary["standaloneWithoutStandardPortions"], 474)
        self.assertEqual(summary["standaloneWithOptionalNutrientMissing"], 2152)
        self.assertEqual(
            summary["A_standaloneEligible"],
            len(self.classification["eligibleStandaloneRecordIds"]),
        )
        self.assertEqual(
            sorted(self.classification["eligibleStandaloneRecordIds"]),
            builder.standalone_eligible_record_ids(self.inventory),
        )
        self.assertIn(
            "meat_poultry_and_fish",
            self.classification["standalonePriorityCategories"],
        )
        self.assertIn(
            "vegetables",
            self.classification["standalonePriorityCategories"],
        )

    def test_builds_standalone_foods_without_merging_or_cross_source_links(self):
        selected = self.selected_standalone_ids()
        catalogue = builder.build_canonical_catalogue(
            self.inventory,
            self.queue,
            self.ledger,
            standalone_record_ids=selected,
        )
        builder.validate_catalogue(catalogue)
        summary = catalogue["summary"]
        self.assertEqual(summary["approvedEquivalenceGroups"], 4)
        self.assertEqual(summary["standaloneCanonicalFoods"], len(selected))
        self.assertEqual(summary["standaloneSourceRecords"], len(selected))
        self.assertEqual(summary["canonicalFoods"], 4 + len(selected))
        self.assertEqual(summary["mappedSourceRecords"], 8 + len(selected))
        self.assertEqual(summary["nutritionProfiles"], 8 + len(selected))

        standalone_food_ids = set()
        selected_set = set(selected)
        for record in catalogue["sourceRecords"]:
            if record["recordId"] in selected_set:
                standalone_food_ids.add(record["mapping"]["canonicalFoodId"])
                self.assertEqual(record["portions"], self.inventory["sourceRecords"][record["recordId"]]["portions"])
                self.assertEqual(record["values"], self.inventory["sourceRecords"][record["recordId"]]["values"])
        self.assertEqual(len(standalone_food_ids), len(selected))
        mapped_foods = {
            mapping["canonicalFoodId"]
            for mapping in catalogue["equivalenceMappings"]
        }
        self.assertTrue(standalone_food_ids.isdisjoint(mapped_foods))
        for profile in catalogue["nutritionProfiles"]:
            self.assertEqual(profile["status"], "draft")

    def test_excluded_conflict_and_duplicate_records_cannot_enter_as_standalone(self):
        excluded_id = next(
            record_id
            for pair in self.inventory["excludedPairs"]
            for record_id in pair["recordIds"]
        )
        duplicate_id = next(
            record_id
            for group in self.inventory["withinSourceDuplicates"]
            for record_id in group["recordIds"]
        )
        for record_id in (excluded_id, duplicate_id):
            with self.subTest(record_id=record_id), self.assertRaisesRegex(
                ValueError, "not eligible"
            ):
                builder.build_canonical_catalogue(
                    self.inventory,
                    self.queue,
                    self.ledger,
                    standalone_record_ids=[record_id],
                )

    def test_exporter_requires_explicit_standalone_approval_and_preserves_sources(self):
        selected = self.selected_standalone_ids()
        catalogue = builder.build_canonical_catalogue(
            self.inventory,
            self.queue,
            self.ledger,
            standalone_record_ids=selected,
        )
        standalone_approvals = [
            {
                "canonicalFoodId": record["mapping"]["canonicalFoodId"],
                "recordId": record["recordId"],
            }
            for record in catalogue["sourceRecords"]
            if record["recordId"] in set(selected)
        ]
        manifest = read_json(exporter.SIGNOFF_MANIFEST)
        hashes = copy.deepcopy(manifest["inputSha256"])

        with self.assertRaisesRegex(
            ValueError, "not approved by sign-off|Unexpected test catalogue counts"
        ):
            exporter.build_published_catalogue(catalogue, manifest, hashes)

        expanded_manifest = copy.deepcopy(manifest)
        expanded_manifest["requestedStandaloneFoods"] = standalone_approvals
        published = exporter.build_published_catalogue(
            catalogue,
            expanded_manifest,
            hashes,
        )
        self.assertEqual(len(published["entries"]), 8 + len(selected))
        published_standalone = [
            entry
            for entry in published["entries"]
            if entry["sourceRecord"]["recordId"] in set(selected)
        ]
        self.assertEqual(len(published_standalone), len(selected))
        for entry in published_standalone:
            self.assertEqual(entry["food"]["status"], "approved")
            self.assertEqual(entry["profile"]["status"], "approved")
            self.assertTrue(entry["published"])

        pending = copy.deepcopy(expanded_manifest)
        pending["approvalStatus"] = exporter.PENDING_APPROVAL_STATUS
        with self.assertRaisesRegex(ValueError, "pending|not approved"):
            exporter.build_published_catalogue(catalogue, pending, hashes)

        forged = copy.deepcopy(expanded_manifest)
        forged["requestedStandaloneFoods"][0]["recordId"] = "wrong-record"
        with self.assertRaisesRegex(ValueError, "source record mismatch"):
            exporter.build_published_catalogue(catalogue, forged, hashes)


if __name__ == "__main__":
    unittest.main()
