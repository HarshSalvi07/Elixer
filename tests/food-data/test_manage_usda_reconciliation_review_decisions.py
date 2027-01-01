import contextlib
import copy
import hashlib
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts" / "food-data"))

import manage_usda_reconciliation_review_decisions as manage  # noqa: E402

STATUSES = (
    "pending",
    "accept_equivalent",
    "reject_equivalence",
    "defer",
)


def make_queue():
    return {
        "reviewQueueVersion": "2.0.0",
        "script": "build_usda_reconciliation_review_queue.py",
        "sourceInventory": {
            "path": "data/processed/usda_catalogue_reconciliation_inventory.json",
            "inventoryVersion": "3.0.0",
            "sha256": "a" * 64,
        },
        "autoEquivalenceApplied": False,
        "canonicalIdsAssigned": False,
        "decisionLedger": {
            "version": "1.0.0",
            "path": "data/processed/usda_catalogue_reconciliation_review_decisions.json",
        },
        "reviewItems": [
            {
                "reviewItemId": "accepted-match-group:exact-0001",
                "reviewCategory": "exact_name_match_review",
                "queueCategory": "accepted_match_group",
                "referenceId": "exact-0001",
                "confidence": "high",
                "recordIds": [
                    "usda_fdc_foundation:2026-10-29:1",
                    "usda_fdc_sr_legacy:2018-04:1",
                ],
            },
            {
                "reviewItemId": "accepted-match-group:likely-0001",
                "reviewCategory": "likely_equivalent_review",
                "queueCategory": "accepted_match_group",
                "referenceId": "likely-0001",
                "confidence": "low",
                "recordIds": [
                    "usda_fdc_foundation:2026-10-29:2",
                    "usda_fdc_sr_legacy:2018-04:2",
                ],
            },
            {
                "reviewItemId": "excluded-pair:excluded-0001",
                "reviewCategory": "excluded_pair_review",
                "queueCategory": "excluded_candidate_pair",
                "referenceId": "excluded-0001",
                "confidence": None,
                "recordIds": [
                    "usda_fdc_foundation:2026-10-29:3",
                    "usda_fdc_sr_legacy:2018-04:3",
                ],
            },
            {
                "reviewItemId": "excluded-pair:excluded-0002",
                "reviewCategory": "excluded_pair_review",
                "queueCategory": "excluded_candidate_pair",
                "referenceId": "excluded-0002",
                "confidence": None,
                "recordIds": [
                    "usda_fdc_foundation:2026-10-29:4",
                    "usda_fdc_sr_legacy:2018-04:4",
                ],
            },
        ],
    }


def make_ledger(queue, statuses=None):
    statuses = statuses or {}
    decisions = []
    for item in queue["reviewItems"]:
        status = statuses.get(item["reviewItemId"], "pending")
        decisions.append(
            {
                "reviewItemId": item["reviewItemId"],
                "reviewCategory": item["reviewCategory"],
                "referenceId": item["referenceId"],
                "recordIds": list(item["recordIds"]),
                "decisionStatus": status,
                "reviewer": None,
                "reviewedAt": None,
                "rationale": None,
            }
        )
    return {
        "reviewDecisionLedgerVersion": "1.0.0",
        "script": "build_usda_reconciliation_review_queue.py",
        "sourceInventory": copy.deepcopy(queue["sourceInventory"]),
        "autoEquivalenceApplied": False,
        "canonicalIdsAssigned": False,
        "decisionStatuses": list(STATUSES),
        "summary": {},
        "reviewDecisions": decisions,
        "staleDecisionReferences": [],
    }


def write_json(path, payload):
    Path(path).write_text(
        json.dumps(payload, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )


class DecisionCliTests(unittest.TestCase):
    def test_set_decision_updates_only_target_and_preserves_metadata(self):
        queue = make_queue()
        ledger = make_ledger(queue)
        ledger["customLedgerMetadata"] = {"audit": True}
        unrelated = ledger["reviewDecisions"][1]
        unrelated.update(
            {
                "decisionStatus": "defer",
                "reviewer": "Existing Reviewer",
                "reviewedAt": "2026-01-01T00:00:00+00:00",
                "rationale": "Keep this rationale",
                "extraMetadata": "keep-me",
            }
        )
        target = ledger["reviewDecisions"][0]
        target["extraMetadata"] = "preserve-target-extra"
        original = copy.deepcopy(ledger)

        updated = manage.set_review_decision(
            ledger,
            queue,
            "accepted-match-group:exact-0001",
            "accept_equivalent",
            reviewer="Alice",
            notes="Checked source names and values",
            reviewed_at="2026-12-26T12:00:00+00:00",
        )

        self.assertEqual(ledger, original)
        self.assertEqual(updated["reviewDecisions"][0]["decisionStatus"], "accept_equivalent")
        self.assertEqual(updated["reviewDecisions"][0]["reviewer"], "Alice")
        self.assertEqual(
            updated["reviewDecisions"][0]["reviewedAt"],
            "2026-12-26T12:00:00+00:00",
        )
        self.assertEqual(
            updated["reviewDecisions"][0]["rationale"],
            "Checked source names and values",
        )
        self.assertEqual(
            updated["reviewDecisions"][0]["extraMetadata"],
            "preserve-target-extra",
        )
        self.assertEqual(updated["reviewDecisions"][1], unrelated)
        self.assertEqual(updated["reviewDecisions"][2:], ledger["reviewDecisions"][2:])
        self.assertEqual(updated["customLedgerMetadata"], {"audit": True})
        self.assertEqual(
            updated["staleDecisionReferences"], ledger["staleDecisionReferences"]
        )

        deferred = manage.set_review_decision(
            updated,
            queue,
            "accepted-match-group:exact-0001",
            "defer",
            reviewed_at="2026-12-27T12:00:00+00:00",
        )
        self.assertEqual(deferred["reviewDecisions"][0]["decisionStatus"], "defer")
        self.assertEqual(deferred["reviewDecisions"][0]["reviewer"], "Alice")
        self.assertEqual(
            deferred["reviewDecisions"][0]["rationale"],
            "Checked source names and values",
        )
        self.assertEqual(
            deferred["reviewDecisions"][0]["reviewedAt"],
            "2026-12-27T12:00:00+00:00",
        )

    def test_invalid_status_and_unknown_item_are_rejected_without_mutation(self):
        queue = make_queue()
        ledger = make_ledger(queue)
        original = copy.deepcopy(ledger)
        with self.assertRaisesRegex(ValueError, "Unsupported review decision status"):
            manage.set_review_decision(
                ledger,
                queue,
                "accepted-match-group:exact-0001",
                "accepted_automatically",
            )
        with self.assertRaisesRegex(ValueError, "Unknown review item ID"):
            manage.set_review_decision(
                ledger,
                queue,
                "accepted-match-group:does-not-exist",
                "defer",
            )
        self.assertEqual(ledger, original)
        for status in STATUSES:
            self.assertEqual(manage.validate_decision_status(status), status)

    def test_malformed_ledger_data_is_rejected(self):
        queue = make_queue()
        base = make_ledger(queue)
        cases = []

        wrong_type = copy.deepcopy(base)
        wrong_type["reviewDecisions"] = {}
        cases.append((wrong_type, "Malformed decision ledger"))

        duplicate = copy.deepcopy(base)
        duplicate["reviewDecisions"].append(copy.deepcopy(duplicate["reviewDecisions"][0]))
        cases.append((duplicate, "Duplicate review decision"))

        invalid_status = copy.deepcopy(base)
        invalid_status["reviewDecisions"][0]["decisionStatus"] = "automatic"
        cases.append((invalid_status, "Unsupported review decision status"))

        missing = copy.deepcopy(base)
        missing["reviewDecisions"].pop()
        cases.append((missing, "Missing review decision"))

        unknown = copy.deepcopy(base)
        unknown["reviewDecisions"][0]["reviewItemId"] = "excluded-pair:unknown"
        cases.append((unknown, "Unknown review decision"))

        wrong_identity = copy.deepcopy(base)
        wrong_identity["reviewDecisions"][0]["referenceId"] = "wrong-reference"
        cases.append((wrong_identity, "Review decision identity does not match"))

        malformed_entry = copy.deepcopy(base)
        malformed_entry["reviewDecisions"][0] = "not-an-object"
        cases.append((malformed_entry, "Malformed review decision"))

        missing_permission = copy.deepcopy(base)
        missing_permission["reviewDecisions"][0]["recordIds"] = "not-a-list"
        cases.append((missing_permission, "Malformed review decision"))

        for malformed, pattern in cases:
            with self.subTest(pattern=pattern):
                original = copy.deepcopy(malformed)
                with self.assertRaisesRegex(ValueError, pattern):
                    manage.validate_ledger(malformed, queue)
                self.assertEqual(malformed, original)
                with self.assertRaisesRegex(ValueError, pattern):
                    manage.set_review_decision(
                        malformed,
                        queue,
                        "accepted-match-group:exact-0001",
                        "defer",
                    )

    def test_list_filters_by_review_or_queue_category_and_status(self):
        queue = make_queue()
        ledger = make_ledger(
            queue,
            {
                "accepted-match-group:exact-0001": "accept_equivalent",
                "accepted-match-group:likely-0001": "pending",
                "excluded-pair:excluded-0001": "defer",
                "excluded-pair:excluded-0002": "reject_equivalence",
            },
        )

        exact = manage.list_review_items(
            queue, ledger, category="exact_name_match_review"
        )
        self.assertEqual(
            [item["reviewItemId"] for item in exact],
            ["accepted-match-group:exact-0001"],
        )
        accepted = manage.list_review_items(
            queue, ledger, category="accepted_match_group"
        )
        self.assertEqual(
            [item["reviewItemId"] for item in accepted],
            [
                "accepted-match-group:exact-0001",
                "accepted-match-group:likely-0001",
            ],
        )
        deferred = manage.list_review_items(queue, ledger, status="defer")
        self.assertEqual(
            [item["reviewItemId"] for item in deferred],
            ["excluded-pair:excluded-0001"],
        )
        rejected_excluded = manage.list_review_items(
            queue,
            ledger,
            category="excluded_pair_review",
            status="reject_equivalence",
        )
        self.assertEqual(
            [item["reviewItemId"] for item in rejected_excluded],
            ["excluded-pair:excluded-0002"],
        )
        self.assertEqual(
            [item["decisionStatus"] for item in rejected_excluded],
            ["reject_equivalence"],
        )
        with self.assertRaisesRegex(ValueError, "Unsupported review category"):
            manage.list_review_items(queue, ledger, category="unknown_category")
        with self.assertRaisesRegex(ValueError, "Unsupported review decision status"):
            manage.list_review_items(queue, ledger, status="automatic")

    def test_summary_counts_by_category_and_status(self):
        queue = make_queue()
        ledger = make_ledger(
            queue,
            {
                "accepted-match-group:exact-0001": "accept_equivalent",
                "accepted-match-group:likely-0001": "pending",
                "excluded-pair:excluded-0001": "defer",
                "excluded-pair:excluded-0002": "reject_equivalence",
            },
        )
        summary = manage.summarize_decisions(queue, ledger)
        self.assertEqual(summary["reviewItems"], 4)
        self.assertEqual(summary["decisions"], 4)
        self.assertEqual(
            summary["decisionStatusCounts"],
            {
                "pending": 1,
                "accept_equivalent": 1,
                "reject_equivalence": 1,
                "defer": 1,
            },
        )
        self.assertEqual(
            summary["decisionStatusCountsByReviewCategory"][
                "exact_name_match_review"
            ],
            {
                "pending": 0,
                "accept_equivalent": 1,
                "reject_equivalence": 0,
                "defer": 0,
            },
        )
        self.assertEqual(
            summary["decisionStatusCountsByQueueCategory"][
                "accepted_match_group"
            ],
            {
                "pending": 1,
                "accept_equivalent": 1,
                "reject_equivalence": 0,
                "defer": 0,
            },
        )
        markdown = manage.render_summary_markdown(summary)
        self.assertIn("USDA Reconciliation Review Decision Summary", markdown)
        self.assertIn("| exact_name_match_review | 0 | 1 | 0 | 0 | 1 |", markdown)
        self.assertIn("| excluded_pair_review | 0 | 0 | 1 | 1 | 2 |", markdown)

    def test_cli_list_and_summary_are_read_only_and_deterministic(self):
        queue = make_queue()
        ledger = make_ledger(
            queue,
            {
                "accepted-match-group:exact-0001": "accept_equivalent",
                "excluded-pair:excluded-0001": "defer",
            },
        )
        with tempfile.TemporaryDirectory() as temp_dir:
            temp = Path(temp_dir)
            queue_path = temp / "queue.json"
            decisions_path = temp / "decisions.json"
            write_json(queue_path, queue)
            write_json(decisions_path, ledger)
            queue_before = queue_path.read_bytes()
            decisions_before = decisions_path.read_bytes()

            outputs = []
            for _ in range(2):
                stdout = io.StringIO()
                stderr = io.StringIO()
                with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
                    exit_code = manage.main(
                        [
                            "list",
                            "--queue",
                            str(queue_path),
                            "--decisions",
                            str(decisions_path),
                            "--category",
                            "excluded_pair_review",
                        ]
                    )
                self.assertEqual(exit_code, 0)
                self.assertEqual(stderr.getvalue(), "")
                outputs.append(stdout.getvalue())
            self.assertEqual(outputs[0], outputs[1])
            self.assertIn("excluded-pair:excluded-0001", outputs[0])
            self.assertIn("excluded-pair:excluded-0002", outputs[0])
            self.assertNotIn("accepted-match-group:exact-0001", outputs[0])

            stdout = io.StringIO()
            stderr = io.StringIO()
            with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
                exit_code = manage.main(
                    [
                        "summary",
                        "--queue",
                        str(queue_path),
                        "--decisions",
                        str(decisions_path),
                    ]
                )
            self.assertEqual(exit_code, 0)
            self.assertEqual(stderr.getvalue(), "")
            self.assertIn("USDA Reconciliation Review Decision Summary", stdout.getvalue())
            self.assertIn("| **Total** | **2** | **1** | **0** | **1** | **4** |", stdout.getvalue())
            self.assertEqual(queue_path.read_bytes(), queue_before)
            self.assertEqual(decisions_path.read_bytes(), decisions_before)

    def test_cli_set_persists_decision_and_preserves_unrelated_metadata(self):
        queue = make_queue()
        ledger = make_ledger(queue)
        ledger["customLedgerMetadata"] = {"audit": True}
        ledger["reviewDecisions"][3]["rationale"] = "Keep unrelated note"
        ledger["staleDecisionReferences"] = [{"reviewItemId": "old", "reason": "review_item_missing"}]
        with tempfile.TemporaryDirectory() as temp_dir:
            temp = Path(temp_dir)
            queue_path = temp / "queue.json"
            decisions_path = temp / "decisions.json"
            write_json(queue_path, queue)
            write_json(decisions_path, ledger)
            queue_before = queue_path.read_bytes()

            stdout = io.StringIO()
            stderr = io.StringIO()
            with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
                exit_code = manage.main(
                    [
                        "set",
                        "accepted-match-group:exact-0001",
                        "--queue",
                        str(queue_path),
                        "--decisions",
                        str(decisions_path),
                        "--status",
                        "accept_equivalent",
                        "--reviewer",
                        "Alice",
                        "--notes",
                        "Checked names and values",
                    ]
                )
            self.assertEqual(exit_code, 0)
            self.assertEqual(stderr.getvalue(), "")
            self.assertIn("accepted-match-group:exact-0001", stdout.getvalue())
            self.assertEqual(queue_path.read_bytes(), queue_before)

            saved = json.loads(decisions_path.read_text(encoding="utf-8"))
            self.assertEqual(saved["customLedgerMetadata"], {"audit": True})
            self.assertEqual(
                saved["staleDecisionReferences"],
                [{"reviewItemId": "old", "reason": "review_item_missing"}],
            )
            self.assertEqual(saved["reviewDecisions"][0]["decisionStatus"], "accept_equivalent")
            self.assertEqual(saved["reviewDecisions"][0]["reviewer"], "Alice")
            self.assertEqual(
                saved["reviewDecisions"][0]["rationale"], "Checked names and values"
            )
            self.assertIsNotNone(saved["reviewDecisions"][0]["reviewedAt"])
            self.assertEqual(
                saved["reviewDecisions"][3]["rationale"], "Keep unrelated note"
            )
            self.assertEqual(saved["reviewDecisions"][1:3], ledger["reviewDecisions"][1:3])

    def test_cli_rejects_invalid_requests_without_modifying_ledger(self):
        queue = make_queue()
        ledger = make_ledger(queue)
        with tempfile.TemporaryDirectory() as temp_dir:
            temp = Path(temp_dir)
            queue_path = temp / "queue.json"
            decisions_path = temp / "decisions.json"
            write_json(queue_path, queue)
            write_json(decisions_path, ledger)
            oracle = decisions_path.read_bytes()

            invalid_cases = [
                (
                    [
                        "set",
                        "accepted-match-group:exact-0001",
                        "--queue",
                        str(queue_path),
                        "--decisions",
                        str(decisions_path),
                        "--status",
                        "automatic",
                    ],
                    "Unsupported review decision status",
                ),
                (
                    [
                        "set",
                        "accepted-match-group:missing",
                        "--queue",
                        str(queue_path),
                        "--decisions",
                        str(decisions_path),
                        "--status",
                        "defer",
                    ],
                    "Unknown review item ID",
                ),
            ]
            for args, message in invalid_cases:
                stderr = io.StringIO()
                with contextlib.redirect_stderr(stderr):
                    self.assertEqual(manage.main(args), 2)
                self.assertIn(message, stderr.getvalue())
                self.assertEqual(decisions_path.read_bytes(), oracle)

            malformed = copy.deepcopy(ledger)
            malformed["reviewDecisions"].append(copy.deepcopy(ledger["reviewDecisions"][0]))
            write_json(decisions_path, malformed)
            malformed_before = decisions_path.read_bytes()
            stderr = io.StringIO()
            with contextlib.redirect_stderr(stderr):
                exit_code = manage.main(
                    [
                        "summary",
                        "--queue",
                        str(queue_path),
                        "--decisions",
                        str(decisions_path),
                    ]
                )
            self.assertEqual(exit_code, 2)
            self.assertIn("Duplicate review decision", stderr.getvalue())
            self.assertEqual(decisions_path.read_bytes(), malformed_before)

    def test_deterministic_serialization_and_atomic_write_failure_safety(self):
        queue = make_queue()
        ledger = make_ledger(queue)
        with tempfile.TemporaryDirectory() as temp_dir:
            temp = Path(temp_dir)
            queue_path = temp / "queue.json"
            decisions_path = temp / "decisions.json"
            write_json(queue_path, queue)
            write_json(decisions_path, ledger)
            original_bytes = decisions_path.read_bytes()

            payload_a = {"b": 2, "a": {"y": 1, "x": 2}}
            payload_b = {"a": {"x": 2, "y": 1}, "b": 2}
            path_a = temp / "a.json"
            path_b = temp / "b.json"
            manage.write_json_atomic(path_a, payload_a)
            manage.write_json_atomic(path_b, payload_b)
            self.assertEqual(path_a.read_bytes(), path_b.read_bytes())
            self.assertEqual(
                path_a.read_text(encoding="utf-8"),
                json.dumps(payload_a, indent=2, ensure_ascii=False, sort_keys=True) + "\n",
            )

            with mock.patch.object(manage.os, "replace", side_effect=OSError("replace failed")):
                stderr = io.StringIO()
                with contextlib.redirect_stderr(stderr):
                    exit_code = manage.main(
                        [
                            "set",
                            "accepted-match-group:exact-0001",
                            "--queue",
                            str(queue_path),
                            "--decisions",
                            str(decisions_path),
                            "--status",
                            "accept_equivalent",
                            "--reviewed-at",
                            "2026-12-26T12:00:00+00:00",
                        ]
                    )
            self.assertEqual(exit_code, 2)
            self.assertIn("replace failed", stderr.getvalue())
            self.assertEqual(decisions_path.read_bytes(), original_bytes)
            self.assertEqual(
                sorted(p.name for p in temp.iterdir()),
                ["a.json", "b.json", "decisions.json", "queue.json"],
            )

            args = [
                "set",
                "accepted-match-group:exact-0001",
                "--queue",
                str(queue_path),
                "--decisions",
                str(decisions_path),
                "--status",
                "accept_equivalent",
                "--reviewed-at",
                "2026-12-26T12:00:00+00:00",
            ]
            self.assertEqual(manage.main(args), 0)
            first_bytes = decisions_path.read_bytes()
            self.assertEqual(manage.main(args), 0)
            self.assertEqual(decisions_path.read_bytes(), first_bytes)

    def test_real_audited_queue_and_ledger_remain_unchanged(self):
        queue_path = manage.SOURCE_QUEUE
        ledger_path = manage.DECISIONS_LEDGER
        queue_before = hashlib.sha256(queue_path.read_bytes()).hexdigest()
        ledger_before = hashlib.sha256(ledger_path.read_bytes()).hexdigest()
        self.assertEqual(
            queue_before,
            "ce56b9a49df3b65de08032d6380b241fa199794c54316bd049792e415604f644",
        )
        self.assertEqual(
            ledger_before,
            "faf458bcafea8055bb59d1a28d4afc8c7c916493c6f41c203549b3eb56e7a9f7",
        )
        queue = manage.load_json_file(queue_path)
        ledger = manage.load_json_file(ledger_path)
        items = manage.list_review_items(queue, ledger)
        self.assertEqual(len(items), 165)
        self.assertTrue(all(item["decisionStatus"] == "pending" for item in items))
        summary = manage.summarize_decisions(queue, ledger)
        self.assertEqual(summary["reviewItems"], 165)
        self.assertEqual(
            summary["decisionStatusCounts"],
            {
                "pending": 165,
                "accept_equivalent": 0,
                "reject_equivalence": 0,
                "defer": 0,
            },
        )
        self.assertEqual(
            summary["decisionStatusCountsByReviewCategory"]["exact_name_match_review"]["pending"],
            94,
        )
        self.assertEqual(
            summary["decisionStatusCountsByReviewCategory"]["likely_equivalent_review"]["pending"],
            24,
        )
        self.assertEqual(
            summary["decisionStatusCountsByReviewCategory"]["excluded_pair_review"]["pending"],
            47,
        )
        self.assertEqual(
            hashlib.sha256(queue_path.read_bytes()).hexdigest(), queue_before
        )
        self.assertEqual(
            hashlib.sha256(ledger_path.read_bytes()).hexdigest(), ledger_before
        )


if __name__ == "__main__":
    unittest.main()
