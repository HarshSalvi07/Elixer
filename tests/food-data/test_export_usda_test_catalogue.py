import contextlib
import copy
import hashlib
import io
import json
import sys
import tempfile
import unittest
from datetime import datetime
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

USDA_ATTRIBUTION = (
    "U.S. Department of Agriculture, Agricultural Research Service. "
    "FoodData Central, 2019. fdc.nal.usda.gov."
)

# Synthetic unit-test approval only; never written to the committed manifest.
TEST_APPROVER = "Dev-H"
TEST_APPROVAL_ROLE = "Elixer Product Owner"
TEST_APPROVED_AT = "2027-02-03T14:25:00+00:00"

PROTECTED_HASHES = {
    "data/processed/usda_catalogue_reconciliation_inventory.json": (
        "2d99362786f9e558796614f96f7a8cca0fff50175d3b62d23666d384f0344d0e"
    ),
    "data/processed/usda_catalogue_reconciliation_review_queue.json": (
        "ce56b9a49df3b65de08032d6380b241fa199794c54316bd049792e415604f644"
    ),
    "data/processed/usda_catalogue_reconciliation_review_decisions.json": (
        "faf458bcafea8055bb59d1a28d4afc8c7c916493c6f41c203549b3eb56e7a9f7"
    ),
    "data/processed/usda_canonical_catalogue.json": (
        "728b5151c68dcfecc3ca33fcfeca73374569a805f34710d1cbdc18f798a6bb4a"
    ),
}


def read_json(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def sha256(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def approved_ledger(ledger):
    result = copy.deepcopy(ledger)
    decisions = {
        decision["reviewItemId"]: decision
        for decision in result["reviewDecisions"]
    }
    for review_item_id in APPROVED:
        decision = decisions[review_item_id]
        decision.update(
            {
                "decisionStatus": "accept_equivalent",
                "reviewer": "Elixer product owner",
                "reviewedAt": "2026-12-28T12:00:00+00:00",
                "rationale": (
                    "Internal Elixer test-only approval for the explicit four-"
                    "food USDA device-test scope; source records and nutrient "
                    "differences remain preserved."
                ),
            }
        )
    return result


def write_json(path, payload):
    Path(path).write_text(
        json.dumps(payload, indent=2, ensure_ascii=False, sort_keys=True) + "\n",
        encoding="utf-8",
    )


class ExportUsdaTestCatalogueTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.queue = read_json(exporter.SOURCE_QUEUE)
        cls.live_ledger = read_json(exporter.LIVE_DECISIONS_LEDGER)
        cls.inventory = read_json(exporter.SOURCE_INVENTORY)
        cls.test_ledger = approved_ledger(cls.live_ledger)
        cls.catalogue = builder.build_canonical_catalogue(
            cls.inventory,
            cls.queue,
            cls.test_ledger,
        )
        cls.hashes = {
            "reviewQueue": "1" * 64,
            "reviewDecisions": "2" * 64,
            "sourceInventory": "3" * 64,
            "canonicalCatalogue": "4" * 64,
        }
        cls.pending_manifest = {
            "signoffVersion": exporter.SIGNOFF_VERSION,
            "approvalStatus": exporter.PENDING_APPROVAL_STATUS,
            "scope": "internal_elixer_test_only",
            "testOnly": True,
            "notProductionReady": True,
            "notClinicallyValidated": True,
            "notUsdaContractOrPersonalGuarantee": True,
            "approvedBy": None,
            "approvalRole": None,
            "approvedAt": None,
            "pendingApprovalReason": (
                "Genuine named Elixer product-owner identity and actual "
                "approval timestamp have not been supplied."
            ),
            "sourceBasis": {
                "licenceId": "CC0-1.0",
                "sourceIds": [
                    "usda_fdc_foundation",
                    "usda_fdc_sr_legacy",
                ],
                "attributionText": USDA_ATTRIBUTION,
            },
            "requestedReviewItems": [
                {
                    "reviewItemId": review_item_id,
                    "canonicalFoodId": canonical_food_id,
                }
                for review_item_id, canonical_food_id in sorted(
                    APPROVED.items()
                )
            ],
            "inputSha256": cls.hashes,
        }

    def approved_manifest(self):
        manifest = copy.deepcopy(self.pending_manifest)
        manifest.update(
            {
                "approvalStatus": exporter.APPROVED_APPROVAL_STATUS,
                "approvedBy": TEST_APPROVER,
                "approvalRole": TEST_APPROVAL_ROLE,
                "approvedAt": TEST_APPROVED_AT,
            }
        )
        manifest.pop("pendingApprovalReason", None)
        return manifest

    def test_exports_exactly_four_approved_foods_with_expected_counts(self):
        manifest = self.approved_manifest()
        published = exporter.build_published_catalogue(
            self.catalogue,
            manifest,
            self.hashes,
        )
        self.assertEqual(len(published["entries"]), 8)
        self.assertEqual(
            {entry["food"]["id"] for entry in published["entries"]},
            set(APPROVED.values()),
        )
        self.assertEqual(
            len(
                {
                    entry["profile"]["id"]
                    for entry in published["entries"]
                }
            ),
            8,
        )
        self.assertEqual(
            sum(len(entry["standardPortions"]) for entry in published["entries"]),
            10,
        )
        for entry in published["entries"]:
            self.assertTrue(entry["published"])
            self.assertEqual(entry["food"]["status"], "approved")
            self.assertEqual(entry["profile"]["status"], "approved")
            self.assertEqual(
                entry["sourceRecord"]["mapping"]["status"],
                "mapped",
            )
        self.assertEqual(
            {
                policy["sourceId"]: policy["acceptanceStatus"]
                for policy in published["sourceLicencePolicies"]
            },
            {
                "usda_fdc_foundation": "accepted",
                "usda_fdc_sr_legacy": "accepted",
            },
        )
        self.assertEqual(
            published["signoff"]["approvalStatus"],
            exporter.APPROVED_APPROVAL_STATUS,
        )
        self.assertEqual(published["signoff"]["approvedBy"], TEST_APPROVER)
        self.assertEqual(published["signoff"]["approvedAt"], TEST_APPROVED_AT)

    def test_preserves_attribution_provenance_and_missing_versus_zero(self):
        published = exporter.build_published_catalogue(
            self.catalogue,
            self.approved_manifest(),
            self.hashes,
        )
        entries = {
            (
                entry["food"]["id"],
                entry["sourceRecord"]["sourceId"],
            ): entry
            for entry in published["entries"]
        }
        foundation = entries[
            (
                APPROVED["accepted-match-group:exact-0003"],
                "usda_fdc_foundation",
            )
        ]
        legacy = entries[
            (
                APPROVED["accepted-match-group:exact-0003"],
                "usda_fdc_sr_legacy",
            )
        ]
        self.assertIsNone(foundation["profile"]["values"]["fibre"])
        self.assertIsNone(foundation["profile"]["values"]["sugar"])
        self.assertEqual(legacy["profile"]["values"]["fibre"], 0.0)
        self.assertEqual(legacy["profile"]["values"]["sugar"], 0.0)
        self.assertEqual(
            foundation["sourceRecord"]["provenance"]["archiveSha256"],
            "c3158a5d1b758f56ef20ec76d93603d2bf872e739d51f5f3079e3ef46181351a",
        )
        self.assertEqual(
            legacy["sourceRecord"]["provenance"]["archiveSha256"],
            "b80817294b8850530aaedf2e515c02593b1824f763a0ff356e5c2081643e6fd0",
        )
        for policy in published["sourceLicencePolicies"]:
            self.assertEqual(policy["licenceId"], "CC0-1.0")
            self.assertEqual(policy["attributionText"], USDA_ATTRIBUTION)
            self.assertIn("U.S. Department of Agriculture", policy["attributionText"])
            self.assertIn("FoodData Central", policy["attributionText"])
            self.assertNotIn("USGS", policy["attributionText"])

    def test_missing_or_incomplete_signoff_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "Missing sign-off"):
            exporter.build_published_catalogue(
                self.catalogue,
                None,
                self.hashes,
            )
        with self.assertRaisesRegex(ValueError, "Missing sign-off"):
            exporter.build_published_catalogue(
                self.catalogue,
                {},
                self.hashes,
            )
        for key in (
            "approvalStatus",
            "approvedBy",
            "approvalRole",
            "approvedAt",
            "scope",
            "sourceBasis",
            "requestedReviewItems",
            "inputSha256",
        ):
            manifest = self.approved_manifest()
            del manifest[key]
            with self.subTest(key=key), self.assertRaises(ValueError):
                exporter.build_published_catalogue(
                    self.catalogue,
                    manifest,
                    self.hashes,
                )
        for key in (
            "testOnly",
            "notProductionReady",
            "notClinicallyValidated",
            "notUsdaContractOrPersonalGuarantee",
        ):
            manifest = self.approved_manifest()
            manifest[key] = False
            with self.subTest(key=key), self.assertRaises(ValueError):
                exporter.build_published_catalogue(
                    self.catalogue,
                    manifest,
                    self.hashes,
                )

    def test_pending_or_placeholder_approval_cannot_publish(self):
        with self.assertRaisesRegex(ValueError, "pending|not approved"):
            exporter.build_published_catalogue(
                self.catalogue,
                self.pending_manifest,
                self.hashes,
            )

        for identity in (
            None,
            "",
            "   ",
            "Elixer product owner",
            "Product Owner",
            "TBD",
            "placeholder",
            "unknown",
            "Madonna",
        ):
            manifest = self.approved_manifest()
            manifest["approvedBy"] = identity
            with self.subTest(identity=identity), self.assertRaisesRegex(
                ValueError, "approvedBy"
            ):
                exporter.build_published_catalogue(
                    self.catalogue,
                    manifest,
                    self.hashes,
                )

        for timestamp in (
            None,
            "",
            "2026-12-28T12:00:00+00:00",
            "1970-01-01T00:00:00+00:00",
            "2026-12-28",
            "2026-12-28T12:00:00",
            "not-a-timestamp",
        ):
            manifest = self.approved_manifest()
            manifest["approvedAt"] = timestamp
            with self.subTest(timestamp=timestamp), self.assertRaisesRegex(
                ValueError, "approvedAt"
            ):
                exporter.build_published_catalogue(
                    self.catalogue,
                    manifest,
                    self.hashes,
                )

        for role in (None, "", "   ", "TBD", "placeholder", "unknown"):
            manifest = self.approved_manifest()
            manifest["approvalRole"] = role
            with self.subTest(role=role), self.assertRaisesRegex(
                ValueError, "approvalRole"
            ):
                exporter.build_published_catalogue(
                    self.catalogue,
                    manifest,
                    self.hashes,
                )

    def test_signoff_hash_mismatch_is_rejected(self):
        manifest = self.approved_manifest()
        manifest["inputSha256"]["reviewDecisions"] = "f" * 64
        with self.assertRaisesRegex(ValueError, "SHA-256 mismatch"):
            exporter.build_published_catalogue(
                self.catalogue,
                manifest,
                self.hashes,
            )

    def test_unapproved_foods_are_rejected(self):
        manifest = self.approved_manifest()
        manifest["requestedReviewItems"] = manifest["requestedReviewItems"][:-1]
        with self.assertRaisesRegex(ValueError, "not approved by sign-off"):
            exporter.build_published_catalogue(
                self.catalogue,
                manifest,
                self.hashes,
            )

    def test_invalid_profile_is_rejected(self):
        catalogue = copy.deepcopy(self.catalogue)
        catalogue["nutritionProfiles"][0]["values"]["energy_kcal"] = -1
        with self.assertRaises(ValueError):
            exporter.build_published_catalogue(
                catalogue,
                self.approved_manifest(),
                self.hashes,
            )

    def test_wrong_attribution_is_rejected(self):
        manifest = self.approved_manifest()
        manifest["sourceBasis"]["attributionText"] = (
            "USGS Geological Survey. FoodData Central."
        )
        with self.assertRaisesRegex(ValueError, "USDA FoodData Central"):
            exporter.build_published_catalogue(
                self.catalogue,
                manifest,
                self.hashes,
            )

    def test_render_and_cli_are_deterministic_for_valid_approval(self):
        manifest = self.approved_manifest()
        published = exporter.build_published_catalogue(
            self.catalogue,
            manifest,
            self.hashes,
        )
        first_render = exporter.render_published_module(published)
        second_render = exporter.render_published_module(published)
        self.assertEqual(first_render, second_render)
        self.assertIn("PUBLISHED_FOOD_CATALOGUE_ENTRIES", first_render)
        self.assertIn("PUBLISHED_SOURCE_LICENCE_POLICIES", first_render)
        self.assertIn(TEST_APPROVER, first_render)
        self.assertIn(TEST_APPROVED_AT, first_render)
        self.assertIn("FoodData Central", first_render)
        self.assertNotIn("USGS", first_render)

        with tempfile.TemporaryDirectory() as temp_dir:
            temp = Path(temp_dir)
            queue_path = temp / "queue.json"
            ledger_path = temp / "decisions.json"
            catalogue_path = temp / "catalogue.json"
            signoff_path = temp / "signoff.json"
            output_path = temp / "published.ts"
            write_json(queue_path, self.queue)
            write_json(ledger_path, self.test_ledger)
            write_json(catalogue_path, self.catalogue)
            hashes = {
                "reviewQueue": sha256(queue_path),
                "reviewDecisions": sha256(ledger_path),
                "sourceInventory": sha256(exporter.SOURCE_INVENTORY),
                "canonicalCatalogue": sha256(catalogue_path),
            }
            manifest_copy = self.approved_manifest()
            manifest_copy["inputSha256"] = hashes
            write_json(signoff_path, manifest_copy)
            argv = [
                "--queue",
                str(queue_path),
                "--decisions",
                str(ledger_path),
                "--inventory",
                str(exporter.SOURCE_INVENTORY),
                "--catalogue",
                str(catalogue_path),
                "--signoff",
                str(signoff_path),
                "--output",
                str(output_path),
            ]
            stdout = io.StringIO()
            stderr = io.StringIO()
            with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
                self.assertEqual(exporter.main(argv), 0)
            self.assertEqual(stderr.getvalue(), "")
            expected_render = exporter.render_published_module(
                exporter.build_published_catalogue(
                    self.catalogue,
                    manifest_copy,
                    hashes,
                )
            )
            first_bytes = output_path.read_bytes()
            self.assertEqual(first_bytes.decode("utf-8"), expected_render)
            with contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(exporter.main(argv), 0)
            self.assertEqual(output_path.read_bytes(), first_bytes)

            tampered_output = temp / "tampered.ts"
            manifest_copy["inputSha256"]["canonicalCatalogue"] = "0" * 64
            write_json(signoff_path, manifest_copy)
            stderr = io.StringIO()
            with contextlib.redirect_stderr(stderr):
                self.assertEqual(
                    exporter.main(argv[:-1] + [str(tampered_output)]),
                    2,
                )
            self.assertIn("SHA-256 mismatch", stderr.getvalue())
            self.assertFalse(tampered_output.exists())

    def test_pending_manifest_refuses_to_write_output(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            temp = Path(temp_dir)
            queue_path = temp / "queue.json"
            ledger_path = temp / "decisions.json"
            catalogue_path = temp / "catalogue.json"
            signoff_path = temp / "signoff.json"
            output_path = temp / "published.ts"
            write_json(queue_path, self.queue)
            write_json(ledger_path, self.test_ledger)
            write_json(catalogue_path, self.catalogue)
            hashes = {
                "reviewQueue": sha256(queue_path),
                "reviewDecisions": sha256(ledger_path),
                "sourceInventory": sha256(exporter.SOURCE_INVENTORY),
                "canonicalCatalogue": sha256(catalogue_path),
            }
            manifest = copy.deepcopy(self.pending_manifest)
            manifest["inputSha256"] = hashes
            write_json(signoff_path, manifest)
            argv = [
                "--queue",
                str(queue_path),
                "--decisions",
                str(ledger_path),
                "--inventory",
                str(exporter.SOURCE_INVENTORY),
                "--catalogue",
                str(catalogue_path),
                "--signoff",
                str(signoff_path),
                "--output",
                str(output_path),
            ]
            stderr = io.StringIO()
            with contextlib.redirect_stderr(stderr):
                self.assertEqual(exporter.main(argv), 2)
            self.assertIn("pending", stderr.getvalue().lower())
            self.assertFalse(output_path.exists())

            output_path.write_text("SAFE_EXISTING_OUTPUT", encoding="utf-8")
            stderr = io.StringIO()
            with contextlib.redirect_stderr(stderr):
                self.assertEqual(exporter.main(argv), 2)
            self.assertEqual(
                output_path.read_text(encoding="utf-8"),
                "SAFE_EXISTING_OUTPUT",
            )

    def test_render_and_write_shard_large_catalogues_deterministically(self):
        entries = [
            {"index": index, "name": f"Food {index}'s \\ item"}
            for index in range(exporter.ENTRIES_SHARD_SIZE + 1)
        ]
        published = {
            "signoff": {"approvalStatus": exporter.APPROVED_APPROVAL_STATUS},
            "sourceLicencePolicies": [],
            "entries": entries,
        }
        rendered = exporter.render_published_module(published)
        self.assertIn(
            "from './food-catalogue.published.generated.entries/entries-000'",
            rendered,
        )
        self.assertIn(
            "from './food-catalogue.published.generated.entries/entries-001'",
            rendered,
        )
        self.assertIn("...PUBLISHED_FOOD_CATALOGUE_ENTRY_SHARD_000,", rendered)
        self.assertIn("...PUBLISHED_FOOD_CATALOGUE_ENTRY_SHARD_001,", rendered)
        self.assertNotIn('"index":0', rendered)
        self.assertEqual(rendered, exporter.render_published_module(published))

        with tempfile.TemporaryDirectory() as temp_dir:
            output_path = Path(temp_dir) / "published.ts"
            shard_dir = Path(temp_dir) / "published.entries"
            exporter.write_published_module(published, output_path)
            shard_files = sorted(shard_dir.glob("entries-*.ts"))
            self.assertEqual(
                [path.name for path in shard_files],
                ["entries-000.ts", "entries-001.ts"],
            )
            self.assertEqual(
                output_path.read_text(encoding="utf-8"),
                exporter.render_published_module(
                    published,
                    module_stem=output_path.stem,
                ),
            )
            recovered = []
            for path in shard_files:
                chunk_text = path.read_text(encoding="utf-8")
                payload = chunk_text.split(
                    "export const ENTRIES = ", 1
                )[1].rsplit(
                    " as unknown as readonly CatalogueSearchEntry[];\n", 1
                )[0]
                recovered.extend(json.loads(payload))
            self.assertEqual(recovered, entries)

            stale = shard_dir / "entries-999.ts"
            stale.write_text("stale", encoding="utf-8")
            exporter.write_published_module(published, output_path)
            self.assertFalse(stale.exists())

    def test_committed_manifest_is_approved_and_generated_module_matches(self):
        queue = read_json(exporter.TEST_QUEUE)
        ledger = read_json(exporter.TEST_DECISIONS_LEDGER)
        catalogue = read_json(exporter.EXPANSION_CATALOGUE)
        manifest = read_json(exporter.EXPANSION_SIGNOFF_MANIFEST)
        generated = exporter.OUTPUT_MODULE.read_text(encoding="utf-8")
        hashes = {
            "reviewQueue": sha256(exporter.TEST_QUEUE),
            "reviewDecisions": sha256(exporter.TEST_DECISIONS_LEDGER),
            "sourceInventory": sha256(exporter.SOURCE_INVENTORY),
            "canonicalCatalogue": sha256(exporter.EXPANSION_CATALOGUE),
        }
        self.assertEqual(manifest["inputSha256"], hashes)
        self.assertEqual(
            manifest["approvalStatus"],
            exporter.APPROVED_APPROVAL_STATUS,
        )
        self.assertEqual(manifest["approvedBy"], "Dev-H")
        self.assertEqual(manifest["approvalRole"], "Elixer Product Owner")
        self.assertEqual(
            manifest["approvalScope"],
            "Internal development and physical-device testing only.",
        )
        self.assertEqual(manifest["productionApproval"], "not_granted")
        self.assertEqual(manifest["clinicalValidation"], "not_granted")
        self.assertNotIn("pendingApprovalReason", manifest)
        self.assertIsInstance(manifest["approvedAt"], str)
        self.assertNotIn(
            manifest["approvedAt"],
            (
                "2026-12-28T12:00:00+00:00",
                "1970-01-01T00:00:00+00:00",
            ),
        )
        parsed = datetime.fromisoformat(
            manifest["approvedAt"].replace("Z", "+00:00")
        )
        self.assertIsNotNone(parsed.tzinfo)
        self.assertEqual(
            {
                (item["reviewItemId"], item["canonicalFoodId"])
                for item in manifest["requestedReviewItems"]
            },
            set(APPROVED.items()),
        )
        self.assertEqual(len(manifest["requestedStandaloneFoods"]), 7863)
        self.assertEqual(
            len(
                {
                    item["canonicalFoodId"]
                    for item in manifest["requestedStandaloneFoods"]
                }
            ),
            7863,
        )
        published = exporter.build_published_catalogue(
            catalogue,
            manifest,
            hashes,
        )
        self.assertEqual(len(published["entries"]), 7871)
        self.assertEqual(
            len({entry["food"]["id"] for entry in published["entries"]}),
            7867,
        )
        self.assertTrue(
            set(APPROVED.values())
            <= {entry["food"]["id"] for entry in published["entries"]}
        )
        self.assertEqual(
            len({entry["profile"]["id"] for entry in published["entries"]}),
            7871,
        )
        self.assertEqual(
            sum(len(entry["standardPortions"]) for entry in published["entries"]),
            14069,
        )
        self.assertEqual(
            generated,
            exporter.render_published_module(published),
        )
        shard_dir = (
            exporter.OUTPUT_MODULE.parent
            / f"{exporter.OUTPUT_MODULE.stem}.entries"
        )
        shard_files = sorted(shard_dir.glob("entries-*.ts"))
        self.assertEqual(
            len(shard_files),
            (len(published["entries"]) + exporter.ENTRIES_SHARD_SIZE - 1)
            // exporter.ENTRIES_SHARD_SIZE,
        )
        recovered = []
        shard_texts = []
        for path in shard_files:
            chunk_text = path.read_text(encoding="utf-8")
            shard_texts.append(chunk_text)
            payload = chunk_text.split("export const ENTRIES = ", 1)[1].rsplit(
                " as unknown as readonly CatalogueSearchEntry[];\n", 1
            )[0]
            recovered.extend(json.loads(payload))
        self.assertEqual(recovered, published["entries"])
        self.assertIn("PUBLISHED_FOOD_CATALOGUE_APPROVAL_STATUS", generated)
        self.assertIn(exporter.APPROVED_APPROVAL_STATUS, generated)
        self.assertIn('"published":true', "".join(shard_texts))
        self.assertIn('"approvalStatus":"approved_internal_test_only"', generated)
        self.assertIn('"approvedBy":"Dev-H"', generated)
        self.assertIn('"approvalRole":"Elixer Product Owner"', generated)
        self.assertNotIn("USGS", generated)
        self.assertEqual(queue["decisionLedger"]["path"], str(exporter.TEST_DECISIONS_LEDGER.relative_to(ROOT)))
        self.assertEqual(queue["reviewItems"], self.queue["reviewItems"])
        statuses = {}
        for decision in ledger["reviewDecisions"]:
            statuses[decision["decisionStatus"]] = (
                statuses.get(decision["decisionStatus"], 0) + 1
            )
        self.assertEqual(statuses, {"accept_equivalent": 4, "pending": 161})
        for decision in ledger["reviewDecisions"]:
            if decision["decisionStatus"] == "accept_equivalent":
                self.assertIn(decision["reviewItemId"], APPROVED)
                self.assertEqual(decision["reviewer"], "Elixer product owner")
                self.assertEqual(
                    decision["reviewedAt"],
                    "2026-12-28T12:00:00+00:00",
                )
        for decision in self.live_ledger["reviewDecisions"]:
            self.assertEqual(decision["decisionStatus"], "pending")
        self.assertEqual(
            manifest["sourceBasis"]["attributionText"],
            USDA_ATTRIBUTION,
        )
        self.assertNotIn("USGS", manifest["sourceBasis"]["attributionText"])
        for policy in catalogue["sourceLicencePolicies"]:
            if policy["sourceId"].startswith("usda_fdc_"):
                self.assertEqual(
                    policy["attributionText"],
                    USDA_ATTRIBUTION,
                )
                self.assertNotIn("USGS", policy["attributionText"])
        for record in catalogue["sourceRecords"]:
            attribution = record["provenance"]["attributionText"]
            self.assertEqual(attribution, USDA_ATTRIBUTION)
            self.assertNotIn("USGS", attribution)
            self.assertNotIn("Geological Survey", attribution)
        for relative_path, expected_hash in PROTECTED_HASHES.items():
            with self.subTest(path=relative_path):
                self.assertEqual(
                    sha256(ROOT / relative_path),
                    expected_hash,
                )


if __name__ == "__main__":
    unittest.main()
