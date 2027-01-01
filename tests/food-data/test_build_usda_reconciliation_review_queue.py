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

import build_usda_reconciliation_review_queue as review_queue  # noqa: E402

SOURCE_INVENTORY_SHA256 = (
    "2d99362786f9e558796614f96f7a8cca0fff50175d3b62d23666d384f0344d0e"
)


class ReviewQueueTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.inventory, cls.inventory_sha256 = review_queue.load_inventory(
            review_queue.SOURCE_INVENTORY
        )
        cls.queue = review_queue.build_review_queue(
            cls.inventory,
            source_inventory_sha256=cls.inventory_sha256,
        )
        cls.ledger = review_queue.build_review_decision_ledger(cls.queue)

    def test_loads_audited_v3_inventory_as_sole_source(self):
        self.assertEqual(
            self.inventory["inventoryVersion"],
            review_queue.SOURCE_INVENTORY_VERSION,
        )
        self.assertEqual(self.inventory_sha256, SOURCE_INVENTORY_SHA256)
        self.assertEqual(
            hashlib.sha256(review_queue.SOURCE_INVENTORY.read_bytes()).hexdigest(),
            SOURCE_INVENTORY_SHA256,
        )
        self.assertEqual(self.queue["sourceInventory"]["inventoryVersion"], "3.0.0")
        self.assertEqual(
            self.queue["sourceInventory"]["sha256"], SOURCE_INVENTORY_SHA256
        )
        self.assertFalse(self.queue["autoEquivalenceApplied"])
        self.assertFalse(self.queue["canonicalIdsAssigned"])
        self.assertNotIn("reviewDecisions", self.queue)
        self.assertNotIn("decisions", self.queue)
        self.assertEqual(
            self.queue["decisionLedger"]["version"],
            review_queue.DECISION_LEDGER_VERSION,
        )
        self.assertEqual(
            self.ledger["reviewDecisionLedgerVersion"],
            review_queue.DECISION_LEDGER_VERSION,
        )
        self.assertEqual(self.ledger["sourceInventory"], self.queue["sourceInventory"])
        self.assertFalse(self.ledger["autoEquivalenceApplied"])
        self.assertFalse(self.ledger["canonicalIdsAssigned"])

    def test_covers_every_group_and_excluded_pair_without_duplicates(self):
        self.assertEqual(len(self.inventory["matchGroups"]), 118)
        self.assertEqual(len(self.inventory["excludedPairs"]), 47)
        items = self.queue["reviewItems"]
        self.assertEqual(len(items), 165)

        item_ids = [item["reviewItemId"] for item in items]
        self.assertEqual(len(item_ids), len(set(item_ids)))
        accepted = {
            item["referenceId"]
            for item in items
            if item["queueCategory"] == "accepted_match_group"
        }
        excluded = {
            item["referenceId"]
            for item in items
            if item["queueCategory"] == "excluded_candidate_pair"
        }
        self.assertEqual(
            accepted,
            {group["groupId"] for group in self.inventory["matchGroups"]},
        )
        self.assertEqual(
            excluded,
            {pair["excludedPairId"] for pair in self.inventory["excludedPairs"]},
        )
        self.assertEqual(len(accepted), 118)
        self.assertEqual(len(excluded), 47)

        decisions = self.ledger["reviewDecisions"]
        self.assertEqual(len(decisions), len(items))
        decision_ids = [entry["reviewItemId"] for entry in decisions]
        self.assertEqual(decision_ids, item_ids)
        self.assertEqual(len(decision_ids), len(set(decision_ids)))
        self.assertEqual(self.ledger["staleDecisionReferences"], [])

    def test_items_preserve_source_references_and_review_metadata(self):
        groups = {
            group["groupId"]: group for group in self.inventory["matchGroups"]
        }
        excluded = {
            pair["excludedPairId"]: pair for pair in self.inventory["excludedPairs"]
        }
        source_records = self.inventory["sourceRecords"]

        for item in self.queue["reviewItems"]:
            with self.subTest(reviewItemId=item["reviewItemId"]):
                record_ids = item["recordIds"]
                self.assertEqual(record_ids, sorted(record_ids))
                self.assertTrue(set(record_ids).issubset(source_records))
                detail_ids = [
                    detail["recordId"] for detail in item["sourceRecords"]
                ]
                self.assertEqual(detail_ids, record_ids)
                self.assertTrue(item["requiresManualReview"])

                for detail in item["sourceRecords"]:
                    source = source_records[detail["recordId"]]
                    self.assertEqual(detail["sourceId"], source["sourceId"])
                    self.assertEqual(
                        detail["sourceRecordId"], source["sourceRecordId"]
                    )
                    self.assertEqual(detail["originalName"], source["originalName"])
                    self.assertEqual(
                        detail["sourceDataset"],
                        source["provenance"]["sourceDataset"],
                    )
                    self.assertEqual(detail["sourceCategory"], source["sourceCategory"])
                    self.assertIn(
                        detail["sourceType"],
                        ("foundation_food", "sr_legacy_food"),
                    )
                    self.assertIsInstance(detail["preparationHints"], list)
                    self.assertIsInstance(detail["formulationHints"], list)

                self.assertEqual(set(item["preparationHints"]), set(record_ids))
                self.assertEqual(set(item["formulationHints"]), set(record_ids))
                self.assertIsInstance(item["conflicts"], list)
                self.assertIsInstance(item["nutrientConflicts"], list)
                for conflict in item["nutrientConflicts"]:
                    self.assertIn(
                        conflict["type"], ("nutrient_values", "nutrient_presence")
                    )

                if item["queueCategory"] == "accepted_match_group":
                    group = groups[item["referenceId"]]
                    self.assertEqual(item["reviewCategory"], group["reviewCategory"])
                    self.assertEqual(item["confidence"], group["confidence"])
                    self.assertEqual(item["matchEdges"], group["matchEdges"])
                    self.assertEqual(item["conflicts"], group["conflicts"])
                    self.assertEqual(
                        item["nutrientConflicts"],
                        [
                            conflict
                            for conflict in group["conflicts"]
                            if conflict["type"]
                            in ("nutrient_values", "nutrient_presence")
                        ],
                    )
                    self.assertEqual(item["exclusionReasons"], [])
                else:
                    pair = excluded[item["referenceId"]]
                    self.assertEqual(
                        item["reviewCategory"], "excluded_pair_review"
                    )
                    self.assertIsNone(item["confidence"])
                    self.assertEqual(item["similarity"], pair["similarity"])
                    self.assertEqual(
                        item["matchEdges"],
                        [
                            {
                                "recordIds": pair["recordIds"],
                                "similarity": pair["similarity"],
                            }
                        ],
                    )
                    self.assertEqual(
                        item["exclusionReasons"], pair["exclusionReasons"]
                    )
                    self.assertEqual(
                        item["nutrientConflicts"], pair["nutrientConflicts"]
                    )
                    self.assertEqual(
                        item["preparationHints"][pair["foundationRecordId"]],
                        pair["preparationHints"]["foundation"],
                    )
                    self.assertEqual(
                        item["formulationHints"][pair["srLegacyRecordId"]],
                        pair["formulationHints"]["srLegacy"],
                    )

    def test_explicit_review_decisions_are_valid_and_traceable(self):
        self.assertEqual(
            review_queue.DECISION_STATUSES,
            (
                "pending",
                "accept_equivalent",
                "reject_equivalence",
                "defer",
            ),
        )
        self.assertEqual(
            list(self.ledger["decisionStatuses"]),
            list(review_queue.DECISION_STATUSES),
        )
        for status in review_queue.DECISION_STATUSES:
            self.assertEqual(review_queue.validate_decision_status(status), status)
        with self.assertRaisesRegex(ValueError, "Unsupported review decision status"):
            review_queue.validate_decision_status("accepted_automatically")

        items = {
            item["reviewItemId"]: item for item in self.queue["reviewItems"]
        }
        for decision in self.ledger["reviewDecisions"]:
            with self.subTest(reviewItemId=decision["reviewItemId"]):
                item = items[decision["reviewItemId"]]
                self.assertEqual(decision["decisionStatus"], "pending")
                self.assertEqual(decision["reviewCategory"], item["reviewCategory"])
                self.assertEqual(decision["referenceId"], item["referenceId"])
                self.assertEqual(decision["recordIds"], item["recordIds"])
                self.assertTrue(set(decision["recordIds"]).issubset(
                    self.inventory["sourceRecords"]
                ))
                self.assertIsNone(decision["reviewer"])
                self.assertIsNone(decision["reviewedAt"])
                self.assertIsNone(decision["rationale"])

    def test_output_is_deterministic_regardless_of_inventory_list_order(self):
        reordered = dict(self.inventory)
        reordered["matchGroups"] = list(reversed(self.inventory["matchGroups"]))
        reordered["excludedPairs"] = list(reversed(self.inventory["excludedPairs"]))
        reordered["sourceRecords"] = dict(
            reversed(list(self.inventory["sourceRecords"].items()))
        )
        rebuilt = review_queue.build_review_queue(
            reordered,
            source_inventory_sha256=self.inventory_sha256,
        )
        self.assertEqual(rebuilt, self.queue)
        rebuilt_ledger = review_queue.build_review_decision_ledger(rebuilt)
        self.assertEqual(rebuilt_ledger, self.ledger)
        self.assertEqual(
            review_queue.render_summary_markdown(rebuilt, rebuilt_ledger),
            review_queue.render_summary_markdown(self.queue, self.ledger),
        )

        with tempfile.TemporaryDirectory() as temp_dir:
            temp = Path(temp_dir)
            output_path = temp / "queue.json"
            decisions_path = temp / "decisions.json"
            summary_path = temp / "summary.md"
            review_queue.write_review_queue(
                self.queue,
                self.ledger,
                output_path,
                decisions_path,
                summary_path,
            )
            first_queue = output_path.read_bytes()
            first_decisions = decisions_path.read_bytes()
            first_summary = summary_path.read_bytes()
            self.assertEqual(json.loads(first_queue), self.queue)
            self.assertEqual(json.loads(first_decisions), self.ledger)
            self.assertNotIn("reviewDecisions", json.loads(first_queue))
            self.assertIn("reviewDecisions", json.loads(first_decisions))
            self.assertEqual(
                first_summary.decode("utf-8"),
                review_queue.render_summary_markdown(self.queue, self.ledger),
            )

            review_queue.write_review_queue(
                rebuilt,
                rebuilt_ledger,
                output_path,
                decisions_path,
                summary_path,
            )
            self.assertEqual(output_path.read_bytes(), first_queue)
            self.assertEqual(decisions_path.read_bytes(), first_decisions)
            self.assertEqual(summary_path.read_bytes(), first_summary)

    def test_markdown_summary_counts_by_category_and_decision_status(self):
        markdown = review_queue.render_summary_markdown(
            self.queue, self.ledger
        )
        self.assertIn("USDA Catalogue Reconciliation Review Queue Summary", markdown)
        self.assertIn(
            "| exact_name_match_review | 94 | 0 | 0 | 0 | 94 |",
            markdown,
        )
        self.assertIn(
            "| likely_equivalent_review | 24 | 0 | 0 | 0 | 24 |",
            markdown,
        )
        self.assertIn(
            "| excluded_pair_review | 47 | 0 | 0 | 0 | 47 |",
            markdown,
        )
        self.assertIn(
            "| **Total** | **165** | **0** | **0** | **0** | **165** |",
            markdown,
        )
        summary = self.queue["summary"]
        ledger_summary = self.ledger["summary"]
        self.assertEqual(summary["reviewItems"], 165)
        self.assertEqual(summary["acceptedMatchGroups"], 118)
        self.assertEqual(summary["excludedCandidatePairs"], 47)
        self.assertEqual(ledger_summary["reviewDecisions"], 165)
        self.assertEqual(
            ledger_summary["decisionStatusCounts"],
            {
                "pending": 165,
                "accept_equivalent": 0,
                "reject_equivalence": 0,
                "defer": 0,
            },
        )
        self.assertEqual(ledger_summary["staleDecisionReferences"], 0)

    def test_rejects_unsupported_inventory_and_invalid_checksum(self):
        unsupported = copy.deepcopy(self.inventory)
        unsupported["inventoryVersion"] = "2.0.0"
        with self.assertRaisesRegex(ValueError, "Unsupported inventory version"):
            review_queue.build_review_queue(
                unsupported,
                source_inventory_sha256=self.inventory_sha256,
            )
        with self.assertRaisesRegex(ValueError, "Invalid inventory SHA-256"):
            review_queue.build_review_queue(
                self.inventory,
                source_inventory_sha256="not-a-sha256",
            )

    def test_regeneration_preserves_valid_decisions_and_reviewer_metadata(self):
        existing = copy.deepcopy(self.ledger)
        expected_statuses = {
            "accept_equivalent": 1,
            "reject_equivalence": 1,
            "defer": 1,
        }
        for index, status in enumerate(expected_statuses):
            decision = existing["reviewDecisions"][index]
            decision["decisionStatus"] = status
            decision["reviewer"] = f"Reviewer {index}"
            decision["reviewedAt"] = f"2026-12-2{index + 6}T12:00:00Z"
            decision["rationale"] = f"Reviewer notes {index}"

        regenerated = review_queue.build_review_decision_ledger(
            self.queue, existing
        )
        self.assertEqual(len(regenerated["reviewDecisions"]), 165)
        for index in range(3):
            self.assertEqual(
                regenerated["reviewDecisions"][index],
                existing["reviewDecisions"][index],
            )
        self.assertEqual(
            regenerated["summary"]["decisionStatusCounts"],
            {
                "pending": 162,
                "accept_equivalent": 1,
                "reject_equivalence": 1,
                "defer": 1,
            },
        )
        self.assertEqual(regenerated["staleDecisionReferences"], [])
        self.assertEqual(
            review_queue.build_review_decision_ledger(self.queue, regenerated),
            regenerated,
        )
        self.assertEqual(
            review_queue.build_review_queue(
                self.inventory,
                source_inventory_sha256=self.inventory_sha256,
            ),
            self.queue,
        )

    def test_new_items_initialize_pending_without_overwriting_existing(self):
        existing = copy.deepcopy(self.ledger)
        removed = existing["reviewDecisions"].pop(5)
        existing["reviewDecisions"][0]["decisionStatus"] = "reject_equivalence"
        existing["reviewDecisions"][0]["reviewer"] = "Reviewer 0"
        existing["reviewDecisions"][0]["rationale"] = "Keep rejection"

        regenerated = review_queue.build_review_decision_ledger(
            self.queue, existing
        )
        self.assertEqual(
            [entry["reviewItemId"] for entry in regenerated["reviewDecisions"]],
            [item["reviewItemId"] for item in self.queue["reviewItems"]],
        )
        by_id = {
            entry["reviewItemId"]: entry
            for entry in regenerated["reviewDecisions"]
        }
        self.assertEqual(
            by_id[self.queue["reviewItems"][0]["reviewItemId"]],
            existing["reviewDecisions"][0],
        )
        new_decision = by_id[removed["reviewItemId"]]
        self.assertEqual(new_decision["decisionStatus"], "pending")
        self.assertIsNone(new_decision["reviewer"])
        self.assertIsNone(new_decision["reviewedAt"])
        self.assertIsNone(new_decision["rationale"])
        self.assertEqual(new_decision["recordIds"], removed["recordIds"])
        self.assertEqual(regenerated["staleDecisionReferences"], [])

    def test_stale_missing_review_item_is_retained_and_reported(self):
        existing = copy.deepcopy(self.ledger)
        removed = copy.deepcopy(existing["reviewDecisions"].pop())
        stale_entry = copy.deepcopy(removed)
        stale_entry["reviewItemId"] = "excluded-pair:excluded-9999"
        stale_entry["referenceId"] = "excluded-9999"
        stale_entry["decisionStatus"] = "defer"
        stale_entry["reviewer"] = "Reviewer Stale"
        stale_entry["reviewedAt"] = "2026-12-26T15:00:00Z"
        stale_entry["rationale"] = "Historical decision notes"
        existing["reviewDecisions"].append(stale_entry)

        regenerated = review_queue.build_review_decision_ledger(
            self.queue, existing
        )
        current_ids = {
            entry["reviewItemId"]
            for entry in regenerated["reviewDecisions"]
        }
        self.assertNotIn(stale_entry["reviewItemId"], current_ids)
        self.assertIn(removed["reviewItemId"], current_ids)
        removed_decision = {
            entry["reviewItemId"]: entry
            for entry in regenerated["reviewDecisions"]
        }[removed["reviewItemId"]]
        self.assertEqual(removed_decision["decisionStatus"], "pending")

        self.assertEqual(len(regenerated["staleDecisionReferences"]), 1)
        stale_wrapper = regenerated["staleDecisionReferences"][0]
        self.assertEqual(
            stale_wrapper["reviewItemId"], stale_entry["reviewItemId"]
        )
        self.assertEqual(stale_wrapper["reason"], "review_item_missing")
        self.assertEqual(stale_wrapper["mismatchedFields"], [])
        self.assertEqual(stale_wrapper["decision"], stale_entry)
        self.assertEqual(
            regenerated["summary"]["staleDecisionReferences"], 1
        )
        markdown = review_queue.render_summary_markdown(
            self.queue, regenerated
        )
        self.assertIn("Stale reviewer decisions", markdown)
        self.assertIn("excluded-pair:excluded-9999", markdown)
        self.assertIn("review_item_missing", markdown)

        repeated = review_queue.build_review_decision_ledger(
            self.queue, regenerated
        )
        self.assertEqual(
            repeated["staleDecisionReferences"],
            regenerated["staleDecisionReferences"],
        )

    def test_stale_identity_change_does_not_reinterpret_existing_decision(self):
        existing = copy.deepcopy(self.ledger)
        modified = copy.deepcopy(existing["reviewDecisions"][0])
        modified["decisionStatus"] = "accept_equivalent"
        modified["reviewer"] = "Reviewer B"
        modified["reviewedAt"] = "2026-12-26T16:00:00Z"
        modified["rationale"] = "Accepted prior identity"
        modified["recordIds"] = sorted(
            modified["recordIds"]
            + ["usda_fdc_foundation:2026-10-29:000000"]
        )
        existing["reviewDecisions"][0] = modified

        regenerated = review_queue.build_review_decision_ledger(
            self.queue, existing
        )
        current = regenerated["reviewDecisions"][0]
        current_item = self.queue["reviewItems"][0]
        self.assertEqual(current["reviewItemId"], current_item["reviewItemId"])
        self.assertEqual(current["decisionStatus"], "pending")
        self.assertEqual(current["recordIds"], current_item["recordIds"])
        self.assertIsNone(current["reviewer"])
        self.assertIsNone(current["reviewedAt"])
        self.assertIsNone(current["rationale"])

        self.assertEqual(len(regenerated["staleDecisionReferences"]), 1)
        stale_wrapper = regenerated["staleDecisionReferences"][0]
        self.assertEqual(stale_wrapper["reviewItemId"], modified["reviewItemId"])
        self.assertEqual(
            stale_wrapper["reason"], "review_item_identity_changed"
        )
        self.assertEqual(stale_wrapper["mismatchedFields"], ["recordIds"])
        self.assertEqual(stale_wrapper["decision"], modified)
        self.assertEqual(
            regenerated["summary"]["decisionStatusCounts"]["pending"], 165
        )
        self.assertEqual(
            regenerated["summary"]["staleDecisionReferences"], 1
        )
        markdown = review_queue.render_summary_markdown(
            self.queue, regenerated
        )
        self.assertIn("review_item_identity_changed", markdown)
        self.assertIn("recordIds", markdown)

    def test_invalid_status_and_duplicate_decisions_are_rejected(self):
        invalid = copy.deepcopy(self.ledger)
        invalid["reviewDecisions"][0][
            "decisionStatus"
        ] = "accepted_automatically"
        with self.assertRaisesRegex(
            ValueError, "Unsupported review decision status"
        ):
            review_queue.build_review_decision_ledger(self.queue, invalid)

        duplicate = copy.deepcopy(self.ledger)
        duplicate["reviewDecisions"].append(
            copy.deepcopy(duplicate["reviewDecisions"][0])
        )
        with self.assertRaisesRegex(ValueError, "Duplicate review decision"):
            review_queue.build_review_decision_ledger(self.queue, duplicate)

    def test_persisted_decisions_regenerate_deterministically(self):
        existing = copy.deepcopy(self.ledger)
        existing["reviewDecisions"][0]["decisionStatus"] = "accept_equivalent"
        existing["reviewDecisions"][0]["reviewer"] = "Reviewer A"
        existing["reviewDecisions"][0]["rationale"] = "First review"
        existing["reviewDecisions"][1]["decisionStatus"] = "defer"
        existing["reviewDecisions"][1]["rationale"] = "Needs more data"

        first_ledger = review_queue.build_review_decision_ledger(
            self.queue, existing
        )
        reordered = copy.deepcopy(existing)
        reordered["reviewDecisions"] = list(
            reversed(reordered["reviewDecisions"])
        )
        second_ledger = review_queue.build_review_decision_ledger(
            self.queue, reordered
        )
        self.assertEqual(second_ledger, first_ledger)

        with tempfile.TemporaryDirectory() as temp_dir:
            temp = Path(temp_dir)
            outputs = []
            for name in ("one", "two"):
                directory = temp / name
                output_path = directory / "queue.json"
                decisions_path = directory / "decisions.json"
                summary_path = directory / "summary.md"
                review_queue.write_review_queue(
                    self.queue,
                    first_ledger,
                    output_path,
                    decisions_path,
                    summary_path,
                )
                outputs.append(
                    (
                        output_path.read_bytes(),
                        decisions_path.read_bytes(),
                        summary_path.read_bytes(),
                    )
                )
            self.assertEqual(outputs[0], outputs[1])
            stored_ledger = json.loads(outputs[0][1])
            self.assertEqual(stored_ledger, first_ledger)
            self.assertEqual(
                stored_ledger["reviewDecisions"][0]["decisionStatus"],
                "accept_equivalent",
            )
            self.assertEqual(
                stored_ledger["reviewDecisions"][0]["reviewer"],
                "Reviewer A",
            )
            self.assertEqual(
                stored_ledger["reviewDecisions"][0]["rationale"],
                "First review",
            )

    def test_cli_migrates_legacy_embedded_decisions_once(self):
        legacy_decision = copy.deepcopy(self.ledger["reviewDecisions"][0])
        legacy_decision["decisionStatus"] = "accept_equivalent"
        legacy_decision["reviewer"] = "Legacy Reviewer"
        legacy_decision["reviewedAt"] = "2026-12-26T17:00:00Z"
        legacy_decision["rationale"] = "Embedded reviewer decision"

        with tempfile.TemporaryDirectory() as temp_dir:
            temp = Path(temp_dir)
            output_path = temp / "queue.json"
            decisions_path = temp / "decisions.json"
            summary_path = temp / "summary.md"
            output_path.write_text(
                json.dumps(
                    {"reviewDecisions": [legacy_decision]},
                    indent=2,
                )
                + "\n",
                encoding="utf-8",
            )
            with contextlib.redirect_stdout(io.StringIO()):
                exit_code = review_queue.main(
                    [
                        "--inventory",
                        str(review_queue.SOURCE_INVENTORY),
                        "--output",
                        str(output_path),
                        "--decisions",
                        str(decisions_path),
                        "--summary",
                        str(summary_path),
                    ]
                )
            self.assertEqual(exit_code, 0)
            queue_output = json.loads(output_path.read_text(encoding="utf-8"))
            self.assertNotIn("reviewDecisions", queue_output)
            stored_ledger = json.loads(
                decisions_path.read_text(encoding="utf-8")
            )
            self.assertEqual(
                stored_ledger["reviewDecisions"][0], legacy_decision
            )
            self.assertEqual(
                stored_ledger["summary"]["decisionStatusCounts"][
                    "accept_equivalent"
                ],
                1,
            )
            self.assertEqual(
                stored_ledger["summary"]["decisionStatusCounts"]["pending"],
                164,
            )
            self.assertTrue(summary_path.read_text(encoding="utf-8").strip())


if __name__ == "__main__":
    unittest.main()
