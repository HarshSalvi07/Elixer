import contextlib
import copy
import hashlib
import io
import json
import re
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts" / "food-data"))

import build_usda_exact_name_review_reports as reports  # noqa: E402


def read_json(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def sha256(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def item_section(markdown, item_id):
    marker = f"## `{item_id}`"
    start = markdown.index(marker)
    next_item = markdown.find("\n## `", start + len(marker))
    return markdown[start:] if next_item == -1 else markdown[start:next_item]


class ExactNameReviewReportTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.queue = read_json(reports.SOURCE_QUEUE)
        cls.ledger = read_json(reports.DECISIONS_LEDGER)
        cls.inventory = read_json(reports.SOURCE_INVENTORY)
        cls.input_hashes = {
            "queue": sha256(reports.SOURCE_QUEUE),
            "decisions": sha256(reports.DECISIONS_LEDGER),
            "inventory": sha256(reports.SOURCE_INVENTORY),
        }
        cls.report_files = reports.build_report_files(
            cls.queue,
            cls.ledger,
            cls.inventory,
            input_hashes=cls.input_hashes,
            batch_size=reports.BATCH_SIZE,
        )

    def test_batches_cover_all_94_exact_items_once_with_stable_ids(self):
        self.assertEqual(reports.BATCH_SIZE, 10)
        self.assertEqual(
            list(self.report_files),
            [f"batch-{index:02d}.md" for index in range(1, 11)],
        )
        collected_ids = []
        batch_sizes = []
        for name, markdown in self.report_files.items():
            with self.subTest(batch=name):
                self.assertIn(
                    "# USDA Exact-Name Reconciliation Review Report",
                    markdown,
                )
                self.assertIn("No automatic approval", markdown)
                item_ids = re.findall(
                    r"^## `([^`]+)`$", markdown, flags=re.MULTILINE
                )
                self.assertTrue(item_ids)
                batch_sizes.append(len(item_ids))
                collected_ids.extend(item_ids)
        expected_ids = sorted(
            item["reviewItemId"]
            for item in self.queue["reviewItems"]
            if item["reviewCategory"] == "exact_name_match_review"
        )
        self.assertEqual(len(expected_ids), 94)
        self.assertEqual(collected_ids, expected_ids)
        self.assertEqual(len(set(collected_ids)), 94)
        self.assertEqual(batch_sizes, [10] * 9 + [4])
        self.assertEqual(collected_ids[0], "accepted-match-group:exact-0001")
        self.assertEqual(collected_ids[-1], "accepted-match-group:exact-0094")

    def test_reports_show_source_records_nutrients_portions_and_conflicts(self):
        exact_one = item_section(
            self.report_files["batch-01.md"],
            "accepted-match-group:exact-0001",
        )
        for expected in (
            "usda_fdc_foundation:2026-10-29:321611",
            "usda_fdc_sr_legacy:2018-04:169143",
            "usda_fdc_foundation",
            "usda_fdc_sr_legacy",
            "foundation_food",
            "sr_legacy_food",
            "Foundation Foods",
            "SR Legacy",
            "Beans, snap, green, canned, regular pack, drained solids",
            "Preparation states: `canned`",
            "energy_kcal",
            "20.0",
            "sodium",
            "282.0",
            "drained",
            "129.0 g",
            "118859",
            "Nutrient conflicts",
            "fibre",
        ):
            with self.subTest(expected=expected):
                self.assertIn(expected, exact_one)
        self.assertGreaterEqual(
            exact_one.count(
                "Beans, snap, green, canned, regular pack, drained solids"
            ),
            2,
        )

        exact_three = item_section(
            self.report_files["batch-01.md"],
            "accepted-match-group:exact-0003",
        )
        for expected in (
            "Missing vs zero",
            "MISSING VS ZERO",
            "missing (null)",
            "0.0",
            "fibre",
            "sugar",
            "sodium",
            "54.94",
            "66.0",
            "usda_fdc_foundation:2026-10-29:2514744",
            "usda_fdc_sr_legacy:2018-04:174036",
            "113.0 g",
        ):
            with self.subTest(expected=expected):
                self.assertIn(expected, exact_three)

    def test_reports_show_current_decision_and_rationale_without_mutation(self):
        ledger = copy.deepcopy(self.ledger)
        target_id = "accepted-match-group:exact-0002"
        for decision in ledger["reviewDecisions"]:
            if decision["reviewItemId"] == target_id:
                decision.update(
                    {
                        "decisionStatus": "defer",
                        "reviewer": "Reviewer One",
                        "reviewedAt": "2026-12-26T12:00:00+00:00",
                        "rationale": "Check the sodium conflict manually",
                    }
                )
                break
        report_files = reports.build_report_files(
            self.queue,
            ledger,
            self.inventory,
            input_hashes=self.input_hashes,
        )
        section = item_section(
            report_files["batch-01.md"],
            target_id,
        )
        self.assertIn("Current reviewer decision: `defer`", section)
        self.assertIn("Reviewer: `Reviewer One`", section)
        self.assertIn("Check the sodium conflict manually", section)
        self.assertIn("2026-12-26T12:00:00+00:00", section)

        default_section = item_section(
            self.report_files["batch-01.md"],
            "accepted-match-group:exact-0001",
        )
        self.assertIn("Current reviewer decision: `pending`", default_section)
        self.assertIn("Rationale: none recorded", default_section)

        original = copy.deepcopy(self.queue)
        original_ledger = copy.deepcopy(self.ledger)
        original_inventory = copy.deepcopy(self.inventory)
        reports.build_report_files(
            self.queue,
            self.ledger,
            self.inventory,
            input_hashes=self.input_hashes,
        )
        self.assertEqual(self.queue, original)
        self.assertEqual(self.ledger, original_ledger)
        self.assertEqual(self.inventory, original_inventory)

    def test_reports_are_deterministic_regardless_of_input_list_order(self):
        repeated = reports.build_report_files(
            self.queue,
            self.ledger,
            self.inventory,
            input_hashes=self.input_hashes,
        )
        self.assertEqual(repeated, self.report_files)

        reordered_queue = copy.deepcopy(self.queue)
        reordered_ledger = copy.deepcopy(self.ledger)
        reordered_inventory = copy.deepcopy(self.inventory)
        reordered_queue["reviewItems"].reverse()
        reordered_ledger["reviewDecisions"].reverse()
        reordered_inventory["sourceRecords"] = dict(
            reversed(list(reordered_inventory["sourceRecords"].items()))
        )
        self.assertEqual(
            reports.build_report_files(
                reordered_queue,
                reordered_ledger,
                reordered_inventory,
                input_hashes=self.input_hashes,
            ),
            self.report_files,
        )

        with tempfile.TemporaryDirectory() as first_dir, tempfile.TemporaryDirectory() as second_dir:
            first = Path(first_dir)
            second = Path(second_dir)
            reports.write_report_files(self.report_files, first)
            reports.write_report_files(self.report_files, second)
            first_names = sorted(path.name for path in first.iterdir())
            second_names = sorted(path.name for path in second.iterdir())
            self.assertEqual(first_names, second_names)
            self.assertEqual(first_names, list(self.report_files))
            for name in first_names:
                self.assertEqual(
                    (first / name).read_bytes(),
                    (second / name).read_bytes(),
                )

    def test_cli_writes_reports_and_never_modifies_inputs(self):
        before_hashes = {
            path: sha256(path)
            for path in (
                reports.SOURCE_QUEUE,
                reports.DECISIONS_LEDGER,
                reports.SOURCE_INVENTORY,
            )
        }
        with tempfile.TemporaryDirectory() as temp_dir:
            output_dir = Path(temp_dir) / "reports"
            stdout = io.StringIO()
            stderr = io.StringIO()
            with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
                first_status = reports.main(
                    [
                        "--queue",
                        str(reports.SOURCE_QUEUE),
                        "--decisions",
                        str(reports.DECISIONS_LEDGER),
                        "--inventory",
                        str(reports.SOURCE_INVENTORY),
                        "--output-dir",
                        str(output_dir),
                    ]
                )
            self.assertEqual(first_status, 0)
            self.assertEqual(stderr.getvalue(), "")
            self.assertIn("batch-01.md", stdout.getvalue())
            first_files = {
                path.name: path.read_bytes()
                for path in sorted(output_dir.iterdir())
            }
            self.assertEqual(sorted(first_files), list(self.report_files))

            stdout = io.StringIO()
            stderr = io.StringIO()
            with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
                second_status = reports.main(
                    [
                        "--queue",
                        str(reports.SOURCE_QUEUE),
                        "--decisions",
                        str(reports.DECISIONS_LEDGER),
                        "--inventory",
                        str(reports.SOURCE_INVENTORY),
                        "--output-dir",
                        str(output_dir),
                    ]
                )
            self.assertEqual(second_status, 0)
            self.assertEqual(stderr.getvalue(), "")
            second_files = {
                path.name: path.read_bytes()
                for path in sorted(output_dir.iterdir())
            }
            self.assertEqual(second_files, first_files)

        after_hashes = {
            path: sha256(path)
            for path in (
                reports.SOURCE_QUEUE,
                reports.DECISIONS_LEDGER,
                reports.SOURCE_INVENTORY,
            )
        }
        self.assertEqual(after_hashes, before_hashes)

    def test_rejects_missing_referenced_source_record_before_writing(self):
        inventory = copy.deepcopy(self.inventory)
        exact_one = next(
            item
            for item in self.queue["reviewItems"]
            if item["reviewItemId"] == "accepted-match-group:exact-0001"
        )
        missing_id = exact_one["recordIds"][0]
        del inventory["sourceRecords"][missing_id]
        with self.assertRaisesRegex(ValueError, "Missing source record"):
            reports.build_report_files(
                self.queue,
                self.ledger,
                inventory,
                input_hashes=self.input_hashes,
            )

        with tempfile.TemporaryDirectory() as temp_dir:
            output_dir = Path(temp_dir) / "reports"
            queue_path = Path(temp_dir) / "queue.json"
            ledger_path = Path(temp_dir) / "decisions.json"
            inventory_path = Path(temp_dir) / "inventory.json"
            queue_path.write_text(json.dumps(self.queue), encoding="utf-8")
            ledger_path.write_text(json.dumps(self.ledger), encoding="utf-8")
            inventory_path.write_text(json.dumps(inventory), encoding="utf-8")
            before = inventory_path.read_bytes()
            stdout = io.StringIO()
            stderr = io.StringIO()
            with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
                status = reports.main(
                    [
                        "--queue",
                        str(queue_path),
                        "--decisions",
                        str(ledger_path),
                        "--inventory",
                        str(inventory_path),
                        "--output-dir",
                        str(output_dir),
                    ]
                )
            self.assertEqual(status, 2)
            self.assertIn("Missing source record", stderr.getvalue())
            self.assertFalse(output_dir.exists())
            self.assertEqual(inventory_path.read_bytes(), before)


if __name__ == "__main__":
    unittest.main()
