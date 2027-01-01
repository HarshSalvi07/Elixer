import contextlib
import copy
import hashlib
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts" / "food-data"))

import build_usda_canonical_catalogue as catalogue  # noqa: E402


def read_json(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def sha256(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


class CanonicalCatalogueBuilderTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.base_inventory = read_json(catalogue.SOURCE_INVENTORY)
        cls.base_queue = read_json(catalogue.SOURCE_QUEUE)
        cls.base_ledger = read_json(catalogue.DECISIONS_LEDGER)

        cls.queue_items = {
            item["reviewItemId"]: item for item in cls.base_queue["reviewItems"]
        }
        cls.groups = {
            group["groupId"]: group for group in cls.base_inventory["matchGroups"]
        }
        cls.pairs = {
            pair["excludedPairId"]: pair
            for pair in cls.base_inventory["excludedPairs"]
        }

    def make_fixture(self, item_ids):
        queue_items = [copy.deepcopy(self.queue_items[item_id]) for item_id in item_ids]
        record_ids = sorted(
            {record_id for item in queue_items for record_id in item["recordIds"]}
        )
        selected_group_ids = {
            item["referenceId"]
            for item in queue_items
            if item["queueCategory"] == "accepted_match_group"
        }
        selected_pair_ids = {
            item["referenceId"]
            for item in queue_items
            if item["queueCategory"] == "excluded_candidate_pair"
        }

        inventory_keys = set(self.base_inventory) - {
            "sourceRecords",
            "matchGroups",
            "excludedPairs",
            "unmatchedRecords",
        }
        inventory = {
            key: copy.deepcopy(self.base_inventory[key]) for key in inventory_keys
        }
        inventory["sourceRecords"] = {
            record_id: copy.deepcopy(self.base_inventory["sourceRecords"][record_id])
            for record_id in record_ids
        }
        inventory["matchGroups"] = [
            copy.deepcopy(self.groups[group_id])
            for group_id in sorted(selected_group_ids)
        ]
        inventory["excludedPairs"] = [
            copy.deepcopy(self.pairs[pair_id])
            for pair_id in sorted(selected_pair_ids)
        ]
        inventory["unmatchedRecords"] = []

        queue = {
            key: copy.deepcopy(value)
            for key, value in self.base_queue.items()
            if key not in ("reviewItems", "summary")
        }
        queue["reviewItems"] = queue_items
        queue["summary"] = {}

        ledger = {
            key: copy.deepcopy(value)
            for key, value in self.base_ledger.items()
            if key not in ("reviewDecisions", "summary", "staleDecisionReferences")
        }
        item_ids_set = set(item_ids)
        ledger["reviewDecisions"] = [
            copy.deepcopy(decision)
            for decision in self.base_ledger["reviewDecisions"]
            if decision["reviewItemId"] in item_ids_set
        ]
        ledger["summary"] = {}
        ledger["staleDecisionReferences"] = []
        return inventory, queue, ledger

    def set_decision(
        self,
        ledger,
        item_id,
        status,
        *,
        reviewer="Test Reviewer",
        reviewed_at="2026-12-28T10:00:00+00:00",
        rationale="Reviewed against source records",
    ):
        updated = copy.deepcopy(ledger)
        for decision in updated["reviewDecisions"]:
            if decision["reviewItemId"] == item_id:
                decision.update(
                    {
                        "decisionStatus": status,
                        "reviewer": reviewer,
                        "reviewedAt": reviewed_at,
                        "rationale": rationale,
                    }
                )
                return updated
        raise AssertionError(f"Missing review decision fixture: {item_id}")

    def test_approved_equivalence_group_builds_canonical_records(self):
        inventory, queue, ledger = self.make_fixture(
            ["accepted-match-group:exact-0001"]
        )
        ledger = self.set_decision(
            ledger, "accepted-match-group:exact-0001", "accept_equivalent"
        )
        before = copy.deepcopy((inventory, queue, ledger))

        result = catalogue.build_canonical_catalogue(inventory, queue, ledger)
        catalogue.validate_catalogue(result)

        self.assertEqual((inventory, queue, ledger), before)
        self.assertFalse(result["publicationEnabled"])
        self.assertEqual(result["summary"]["approvedEquivalenceGroups"], 1)
        self.assertEqual(len(result["canonicalFoods"]), 1)
        self.assertEqual(len(result["equivalenceMappings"]), 1)
        food = result["canonicalFoods"][0]
        self.assertEqual(food["status"], "draft")
        self.assertTrue(food["id"])
        self.assertTrue(food["displayName"])

        mapping = result["equivalenceMappings"][0]
        self.assertEqual(mapping["reviewItemId"], "accepted-match-group:exact-0001")
        self.assertEqual(mapping["canonicalFoodId"], food["id"])
        self.assertEqual(mapping["decisionStatus"], "accept_equivalent")
        self.assertEqual(mapping["reviewer"], "Test Reviewer")
        self.assertEqual(mapping["rationale"], "Reviewed against source records")
        self.assertEqual(
            mapping["sourceRecordIds"],
            sorted(self.groups["exact-0001"]["recordIds"]),
        )

        source_records = {record["recordId"]: record for record in result["sourceRecords"]}
        self.assertEqual(
            sorted(source_records), sorted(self.groups["exact-0001"]["recordIds"])
        )
        for record in source_records.values():
            self.assertEqual(
                record["mapping"],
                {"status": "mapped", "canonicalFoodId": food["id"]},
            )
            self.assertEqual(record["licenceId"], "CC0-1.0")
            self.assertIn("provenance", record)
            self.assertIn("archiveSha256", record["provenance"])
        self.assertEqual(len(result["nutritionProfiles"]), 2)
        self.assertTrue(
            all(
                profile["canonicalFoodId"] == food["id"]
                and profile["status"] == "draft"
                for profile in result["nutritionProfiles"]
            )
        )
        self.assertEqual(
            sorted(profile["origin"]["sourceId"] for profile in result["nutritionProfiles"]),
            ["usda_fdc_foundation", "usda_fdc_sr_legacy"],
        )

    def test_unapproved_decisions_stale_and_excluded_items_are_not_processed(self):
        inventory, queue, ledger = self.make_fixture(
            [
                "accepted-match-group:exact-0001",
                "accepted-match-group:exact-0002",
                "accepted-match-group:exact-0003",
                "accepted-match-group:exact-0005",
                "excluded-pair:excluded-0001",
            ]
        )
        ledger = self.set_decision(
            ledger, "accepted-match-group:exact-0001", "accept_equivalent"
        )
        ledger = self.set_decision(
            ledger, "accepted-match-group:exact-0002", "reject_equivalence"
        )
        ledger = self.set_decision(
            ledger, "accepted-match-group:exact-0003", "defer"
        )
        ledger = self.set_decision(
            ledger, "excluded-pair:excluded-0001", "accept_equivalent"
        )
        ledger["staleDecisionReferences"].append(
            {
                "reviewItemId": "accepted-match-group:exact-0005",
                "reason": "review_item_identity_changed",
                "mismatchedFields": ["recordIds"],
                "decision": {
                    "reviewItemId": "accepted-match-group:exact-0005",
                    "reviewCategory": "exact_name_match_review",
                    "referenceId": "exact-0005",
                    "recordIds": ["stale-record"],
                    "decisionStatus": "accept_equivalent",
                    "reviewer": "Old Reviewer",
                    "reviewedAt": "2026-12-01T00:00:00+00:00",
                    "rationale": "Stale approval",
                },
            }
        )

        result = catalogue.build_canonical_catalogue(inventory, queue, ledger)
        catalogue.validate_catalogue(result)

        self.assertEqual(
            [mapping["reviewItemId"] for mapping in result["equivalenceMappings"]],
            ["accepted-match-group:exact-0001"],
        )
        self.assertEqual(
            {record["mapping"]["canonicalFoodId"] for record in result["sourceRecords"]},
            {result["canonicalFoods"][0]["id"]},
        )
        summary = result["summary"]
        self.assertEqual(summary["approvedEquivalenceGroups"], 1)
        self.assertEqual(summary["decisionOutcomeCounts"]["approved"], 1)
        self.assertEqual(summary["decisionOutcomeCounts"]["pending"], 1)
        self.assertEqual(summary["decisionOutcomeCounts"]["rejected"], 1)
        self.assertEqual(summary["decisionOutcomeCounts"]["deferred"], 1)
        self.assertEqual(summary["decisionOutcomeCounts"]["stale"], 1)
        self.assertEqual(summary["decisionOutcomeCounts"]["excluded"], 1)
        self.assertEqual(
            summary["decisionStatusCounts"],
            {
                "pending": 1,
                "accept_equivalent": 2,
                "reject_equivalence": 1,
                "defer": 1,
            },
        )
        self.assertEqual(
            [stale["reviewItemId"] for stale in result["staleDecisionReferences"]],
            ["accepted-match-group:exact-0005"],
        )
        for mapping in result["equivalenceMappings"]:
            self.assertNotEqual(mapping["reviewItemId"], "accepted-match-group:exact-0005")
            self.assertNotEqual(mapping["reviewItemId"], "excluded-pair:excluded-0001")

        markdown = catalogue.render_summary_markdown(result)
        self.assertIn("# USDA Canonical Catalogue Summary", markdown)
        self.assertIn("Publication enabled: `false`", markdown)
        self.assertIn("MISSING VS ZERO", markdown)

    def test_duplicate_source_records_are_all_preserved(self):
        inventory, queue, ledger = self.make_fixture(
            ["accepted-match-group:exact-0005"]
        )
        ledger = self.set_decision(
            ledger, "accepted-match-group:exact-0005", "accept_equivalent"
        )

        result = catalogue.build_canonical_catalogue(inventory, queue, ledger)
        catalogue.validate_catalogue(result)

        food_id = result["canonicalFoods"][0]["id"]
        record_ids = self.groups["exact-0005"]["recordIds"]
        self.assertEqual(len(record_ids), 3)
        self.assertEqual(
            sorted(record["recordId"] for record in result["sourceRecords"]),
            sorted(record_ids),
        )
        self.assertEqual(len(result["nutritionProfiles"]), 3)
        self.assertEqual(len({profile["id"] for profile in result["nutritionProfiles"]}), 3)
        self.assertEqual(
            len({profile["origin"]["sourceRecordId"] for profile in result["nutritionProfiles"]}),
            3,
        )
        foundation_ids = set(self.groups["exact-0005"]["withinSourceDuplicates"]["foundationRecordIds"])
        self.assertEqual(len(foundation_ids), 2)
        preserved_foundation = [
            record
            for record in result["sourceRecords"]
            if record["recordId"] in foundation_ids
        ]
        self.assertEqual(len(preserved_foundation), 2)
        self.assertTrue(
            all(record["mapping"]["canonicalFoodId"] == food_id for record in result["sourceRecords"])
        )

    def test_source_specific_nutrient_profiles_preserve_null_and_zero(self):
        inventory, queue, ledger = self.make_fixture(
            ["accepted-match-group:exact-0003"]
        )
        ledger = self.set_decision(
            ledger, "accepted-match-group:exact-0003", "accept_equivalent"
        )

        result = catalogue.build_canonical_catalogue(inventory, queue, ledger)
        profiles = {
            profile["origin"]["sourceId"]: profile
            for profile in result["nutritionProfiles"]
        }
        foundation = profiles["usda_fdc_foundation"]
        sr_legacy = profiles["usda_fdc_sr_legacy"]

        self.assertIsNone(foundation["values"]["fibre"])
        self.assertIsNone(foundation["values"]["sugar"])
        self.assertEqual(sr_legacy["values"]["fibre"], 0.0)
        self.assertEqual(sr_legacy["values"]["sugar"], 0.0)
        self.assertEqual(foundation["values"]["sodium"], 54.94)
        self.assertEqual(sr_legacy["values"]["sodium"], 66.0)
        self.assertNotEqual(foundation["id"], sr_legacy["id"])
        self.assertEqual(
            foundation["canonicalFoodId"], result["canonicalFoods"][0]["id"]
        )
        self.assertEqual(
            sr_legacy["canonicalFoodId"], result["canonicalFoods"][0]["id"]
        )

        json_roundtrip = json.loads(json.dumps(result))
        roundtrip_profiles = {
            profile["origin"]["sourceId"]: profile
            for profile in json_roundtrip["nutritionProfiles"]
        }
        self.assertIsNone(roundtrip_profiles["usda_fdc_foundation"]["values"]["fibre"])
        self.assertEqual(roundtrip_profiles["usda_fdc_sr_legacy"]["values"]["fibre"], 0.0)
        markdown = catalogue.render_summary_markdown(result)
        self.assertIn("missing (null)", markdown)
        self.assertIn("0.0", markdown)

    def test_source_specific_portions_preserve_measurements_and_origin(self):
        inventory, queue, ledger = self.make_fixture(
            ["accepted-match-group:exact-0003"]
        )
        ledger = self.set_decision(
            ledger, "accepted-match-group:exact-0003", "accept_equivalent"
        )

        result = catalogue.build_canonical_catalogue(inventory, queue, ledger)
        food_id = result["canonicalFoods"][0]["id"]
        sr_record_id = "usda_fdc_sr_legacy:2018-04:174036"
        sr_source_record = next(
            record for record in result["sourceRecords"] if record["recordId"] == sr_record_id
        )
        original_portion = inventory["sourceRecords"][sr_record_id]["portions"][0]
        self.assertEqual(sr_source_record["portions"], [original_portion])
        self.assertEqual(original_portion["sourcePortionId"], "93671")

        portions = [
            portion
            for portion in result["standardPortions"]
            if portion["foodId"] == food_id
            and portion["origin"]["sourceRecordId"] == "174036"
        ]
        self.assertEqual(len(portions), 1)
        portion = portions[0]
        self.assertEqual(portion["label"], "oz")
        self.assertEqual(portion["measurement"], {"amount": 113.0, "unit": "g"})
        self.assertEqual(
            portion["origin"],
            {
                "kind": "external_source",
                "sourceId": "usda_fdc_sr_legacy",
                "sourceVersion": "2018-04",
                "sourceRecordId": "174036",
                "licenceId": "CC0-1.0",
            },
        )
        self.assertEqual(result["summary"]["standardPortions"], 1)

    def test_canonical_ids_and_output_are_order_independent(self):
        inventory, queue, ledger = self.make_fixture(
            [
                "accepted-match-group:exact-0001",
                "accepted-match-group:exact-0003",
            ]
        )
        ledger = self.set_decision(
            ledger, "accepted-match-group:exact-0001", "accept_equivalent"
        )
        ledger = self.set_decision(
            ledger, "accepted-match-group:exact-0003", "accept_equivalent"
        )
        hashes = {"inventory": "a" * 64, "queue": "b" * 64, "decisions": "c" * 64}
        first = catalogue.build_canonical_catalogue(
            inventory, queue, ledger, input_hashes=hashes
        )

        reordered_inventory = copy.deepcopy(inventory)
        reordered_inventory["sourceRecords"] = dict(
            reversed(list(reordered_inventory["sourceRecords"].items()))
        )
        reordered_inventory["matchGroups"] = list(
            reversed(reordered_inventory["matchGroups"])
        )
        reordered_queue = copy.deepcopy(queue)
        reordered_queue["reviewItems"] = list(reversed(reordered_queue["reviewItems"]))
        reordered_ledger = copy.deepcopy(ledger)
        reordered_ledger["reviewDecisions"] = list(
            reversed(reordered_ledger["reviewDecisions"])
        )
        second = catalogue.build_canonical_catalogue(
            reordered_inventory, reordered_queue, reordered_ledger, input_hashes=hashes
        )

        self.assertEqual(first, second)
        first_ids = {food["id"] for food in first["canonicalFoods"]}
        second_ids = {food["id"] for food in second["canonicalFoods"]}
        self.assertEqual(first_ids, second_ids)
        self.assertEqual(len(first_ids), 2)
        repeated = catalogue.build_canonical_catalogue(
            inventory, queue, ledger, input_hashes=hashes
        )
        self.assertEqual(first, repeated)

    def test_invalid_or_incomplete_provenance_is_rejected(self):
        inventory, queue, ledger = self.make_fixture(
            ["accepted-match-group:exact-0001"]
        )
        ledger = self.set_decision(
            ledger, "accepted-match-group:exact-0001", "accept_equivalent"
        )
        record_id = self.groups["exact-0001"]["recordIds"][0]

        with self.subTest("missing archive checksum"):
            broken = copy.deepcopy(inventory)
            del broken["sourceRecords"][record_id]["provenance"]["archiveSha256"]
            with self.assertRaisesRegex(ValueError, "archiveSha256"):
                catalogue.build_canonical_catalogue(broken, queue, ledger)

        with self.subTest("invalid archive checksum"):
            broken = copy.deepcopy(inventory)
            broken["sourceRecords"][record_id]["provenance"]["archiveSha256"] = "BAD"
            with self.assertRaisesRegex(ValueError, "archiveSha256"):
                catalogue.build_canonical_catalogue(broken, queue, ledger)

        with self.subTest("missing provenance"):
            broken = copy.deepcopy(inventory)
            del broken["sourceRecords"][record_id]["provenance"]
            with self.assertRaisesRegex(ValueError, "provenance"):
                catalogue.build_canonical_catalogue(broken, queue, ledger)

        with self.subTest("missing source record"):
            broken = copy.deepcopy(inventory)
            del broken["sourceRecords"][record_id]
            with self.assertRaisesRegex(ValueError, "Missing source record"):
                catalogue.build_canonical_catalogue(broken, queue, ledger)

        with self.subTest("invalid generated contract rejected"):
            result = catalogue.build_canonical_catalogue(inventory, queue, ledger)
            broken_result = copy.deepcopy(result)
            broken_result["canonicalFoods"][0]["category"] = "invalid_category"
            with self.assertRaisesRegex(ValueError, "category"):
                catalogue.validate_catalogue(broken_result)

            broken_profile = copy.deepcopy(result)
            broken_profile["nutritionProfiles"][0]["origin"]["licenceId"] = "BAD"
            with self.assertRaisesRegex(ValueError, "licence"):
                catalogue.validate_catalogue(broken_profile)

    def test_cli_writes_deterministic_output_without_modifying_inputs(self):
        inventory, queue, ledger = self.make_fixture(
            ["accepted-match-group:exact-0001"]
        )
        ledger = self.set_decision(
            ledger, "accepted-match-group:exact-0001", "accept_equivalent"
        )
        with tempfile.TemporaryDirectory() as temp_dir:
            temp = Path(temp_dir)
            inventory_path = temp / "inventory.json"
            queue_path = temp / "queue.json"
            ledger_path = temp / "decisions.json"
            output_path = temp / "catalogue.json"
            summary_path = temp / "summary.md"
            inventory_path.write_text(json.dumps(inventory), encoding="utf-8")
            queue_path.write_text(json.dumps(queue), encoding="utf-8")
            ledger_path.write_text(json.dumps(ledger), encoding="utf-8")
            input_hashes = {
                "inventory": sha256(inventory_path),
                "queue": sha256(queue_path),
                "decisions": sha256(ledger_path),
            }
            argv = [
                "--inventory",
                str(inventory_path),
                "--queue",
                str(queue_path),
                "--decisions",
                str(ledger_path),
                "--output",
                str(output_path),
                "--summary",
                str(summary_path),
            ]
            stdout = io.StringIO()
            stderr = io.StringIO()
            with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
                exit_code = catalogue.main(argv)
            self.assertEqual(exit_code, 0)
            self.assertEqual(stderr.getvalue(), "")
            self.assertIn(str(output_path), stdout.getvalue())
            self.assertTrue(output_path.is_file())
            self.assertTrue(summary_path.is_file())
            first_output = output_path.read_bytes()
            first_summary = summary_path.read_bytes()
            self.assertIn(b'"reviewItemId": "accepted-match-group:exact-0001"', first_output)
            self.assertIn(
                b"Publication enabled: `false`", first_summary
            )

            with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
                second_code = catalogue.main(argv)
            self.assertEqual(second_code, 0)
            self.assertEqual(output_path.read_bytes(), first_output)
            self.assertEqual(summary_path.read_bytes(), first_summary)
            self.assertEqual(sha256(inventory_path), input_hashes["inventory"])
            self.assertEqual(sha256(queue_path), input_hashes["queue"])
            self.assertEqual(sha256(ledger_path), input_hashes["decisions"])

            broken_inventory = copy.deepcopy(inventory)
            record_id = self.groups["exact-0001"]["recordIds"][0]
            del broken_inventory["sourceRecords"][record_id]["provenance"]["archiveSha256"]
            broken_path = temp / "broken_inventory.json"
            broken_path.write_text(json.dumps(broken_inventory), encoding="utf-8")
            broken_hash = sha256(broken_path)
            failed_output = temp / "failed" / "catalogue.json"
            failed_summary = temp / "failed" / "summary.md"
            failed_stderr = io.StringIO()
            with contextlib.redirect_stderr(failed_stderr):
                failed_code = catalogue.main(
                    [
                        "--inventory",
                        str(broken_path),
                        "--queue",
                        str(queue_path),
                        "--decisions",
                        str(ledger_path),
                        "--output",
                        str(failed_output),
                        "--summary",
                        str(failed_summary),
                    ]
                )
            self.assertEqual(failed_code, 2)
            self.assertIn("archiveSha256", failed_stderr.getvalue())
            self.assertFalse(failed_output.exists())
            self.assertFalse(failed_summary.exists())
            self.assertEqual(sha256(broken_path), broken_hash)


if __name__ == "__main__":
    unittest.main()
