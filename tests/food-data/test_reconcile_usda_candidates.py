import contextlib
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts" / "food-data"))

import reconcile_usda_candidates as reconcile  # noqa: E402

FOUNDATION = "usda_fdc_foundation"
SR_LEGACY = "usda_fdc_sr_legacy"
CODES = (
    "energy_kcal",
    "protein",
    "carbohydrate",
    "fat",
    "fibre",
    "sugar",
    "saturated_fat",
    "sodium",
)


def default_values(**overrides):
    values = {code: 10.0 for code in CODES}
    values.update(overrides)
    return values


def make_candidate(
    source_id,
    source_record_id,
    name,
    *,
    category="Other",
    values=None,
    portions=None,
):
    version = "2026-10-29" if source_id == FOUNDATION else "2018-04"
    return {
        "recordId": f"{source_id}:{version}:{source_record_id}",
        "sourceId": source_id,
        "sourceVersion": version,
        "sourceRecordId": source_record_id,
        "originalName": name,
        "licenceId": "CC0-1.0",
        "mapping": {"status": "unmapped", "canonicalFoodId": None},
        "sourceCategory": category,
        "basis": {"quantity": 100, "unit": "g"},
        "values": values or default_values(),
        "nutrientProvenance": {},
        "portions": portions or [],
        "provenance": {
            "sourceId": source_id,
            "sourceDataset": "fixture",
            "sourceVersion": version,
            "licenceId": "CC0-1.0",
            "attributionText": "fixture attribution",
            "archiveSha256": "a" * 64,
            "sourceFoodId": source_record_id,
            "extractionDate": "2026-12-26",
            "extractionScript": "fixture.py",
            "extractionScriptVersion": "1.0.0",
        },
        "status": "candidate_pending_review",
    }


class NameNormalizationTests(unittest.TestCase):
    def test_normalizes_case_punctuation_and_accents_deterministically(self):
        self.assertEqual(
            reconcile.normalize_name("  Crème Brûlée, RAW!  "),
            "creme brulee raw",
        )
        self.assertEqual(
            reconcile.normalize_name("Bread---white / commercially"),
            "bread white commercially",
        )
        self.assertEqual(reconcile.normalize_name("   "), "")


class ReconciliationTests(unittest.TestCase):
    def test_exact_match_keeps_duplicate_source_records_intact(self):
        foundation_one = make_candidate(
            FOUNDATION,
            "100",
            "Broccoli, raw",
            category="Vegetables and Vegetable Products",
            portions=[
                {
                    "sourcePortionId": "p1",
                    "label": "cup",
                    "measurement": {"amount": 91.0, "unit": "g"},
                    "sourceAmount": 1.0,
                    "dataPoints": 2,
                }
            ],
        )
        foundation_two = make_candidate(
            FOUNDATION,
            "101",
            "BROCCOLI, RAW",
            category="Vegetables and Vegetable Products",
        )
        sr = make_candidate(
            SR_LEGACY,
            "200",
            "broccoli   raw",
            category="Vegetables and Vegetable Products",
        )

        inventory = reconcile.build_inventory(
            [foundation_one, foundation_two],
            [sr],
            foundation_report={"sourceId": FOUNDATION},
            sr_legacy_report={"sourceId": SR_LEGACY},
        )

        self.assertEqual(inventory["summary"]["exactNameMatchGroups"], 1)
        self.assertEqual(inventory["summary"]["likelyEquivalentGroups"], 0)
        group = inventory["matchGroups"][0]
        self.assertEqual(group["matchType"], "exact_normalized_name")
        self.assertEqual(group["matchRule"], "normalized_name_exact")
        self.assertEqual(group["confidence"], "high")
        self.assertTrue(group["requiresManualReview"])
        self.assertEqual(group["normalizedNames"], ["broccoli raw"])
        self.assertEqual(
            group["foundationRecordIds"],
            [foundation_one["recordId"], foundation_two["recordId"]],
        )
        self.assertEqual(group["srLegacyRecordIds"], [sr["recordId"]])
        self.assertEqual(
            group["withinSourceDuplicates"]["foundationRecordIds"],
            [foundation_one["recordId"], foundation_two["recordId"]],
        )
        self.assertEqual(group["conflicts"], [])
        self.assertEqual(len(group["matchEdges"]), 3)
        for edge in group["matchEdges"]:
            self.assertEqual(edge["similarity"], 1.0)
            self.assertEqual(len(edge["recordIds"]), 2)

        self.assertEqual(
            inventory["sourceRecords"][foundation_one["recordId"]],
            foundation_one,
        )
        self.assertEqual(
            inventory["sourceRecords"][foundation_two["recordId"]],
            foundation_two,
        )
        self.assertEqual(inventory["sourceRecords"][sr["recordId"]], sr)
        self.assertEqual(
            inventory["sourceRecords"][sr["recordId"]]["mapping"],
            {"status": "unmapped", "canonicalFoodId": None},
        )

    def test_raw_vs_cooked_are_not_grouped_as_likely_equivalent(self):
        foundation = make_candidate(
            FOUNDATION,
            "110",
            "Tofu, raw",
            category="Legumes and Legume Products",
            values=default_values(protein=8.0, energy_kcal=100.0),
        )
        sr = make_candidate(
            SR_LEGACY,
            "210",
            "Tofu, cooked",
            category="Legumes and Legume Products",
            values=default_values(protein=15.0, energy_kcal=100.0),
        )

        inventory = reconcile.build_inventory(
            [foundation],
            [sr],
            foundation_report={},
            sr_legacy_report={},
        )

        self.assertEqual(inventory["matchGroups"], [])
        self.assertEqual(inventory["summary"]["likelyEquivalentGroups"], 0)
        self.assertEqual(
            {item["recordId"] for item in inventory["unmatchedRecords"]},
            {foundation["recordId"], sr["recordId"]},
        )

    def test_exact_group_reports_food_kind_and_nutrient_conflicts(self):
        foundation = make_candidate(
            FOUNDATION,
            "112",
            "Tofu",
            category="Beverages",
            values=default_values(protein=8.0, energy_kcal=100.0, fibre=1.0),
        )
        sr = make_candidate(
            SR_LEGACY,
            "212",
            "TOFU",
            category="Legumes and Legume Products",
            values=default_values(protein=15.0, energy_kcal=100.0, fibre=None),
        )

        inventory = reconcile.build_inventory(
            [foundation],
            [sr],
            foundation_report={},
            sr_legacy_report={},
        )

        group = inventory["matchGroups"][0]
        self.assertEqual(group["matchType"], "exact_normalized_name")
        self.assertEqual(group["confidence"], "high")
        conflicts = group["conflicts"]
        by_type = {item["type"]: item for item in conflicts}
        self.assertIn("food_kind", by_type)
        self.assertEqual(
            by_type["food_kind"]["hints"],
            ["beverage", "plant_food"],
        )
        nutrient_conflicts = [
            item for item in conflicts if item["type"] == "nutrient_values"
        ]
        self.assertEqual(len(nutrient_conflicts), 1)
        self.assertEqual(nutrient_conflicts[0]["nutrientCode"], "protein")
        self.assertEqual(nutrient_conflicts[0]["minimum"], 8.0)
        self.assertEqual(nutrient_conflicts[0]["maximum"], 15.0)
        presence = [
            item for item in conflicts if item["type"] == "nutrient_presence"
        ]
        self.assertEqual(len(presence), 1)
        self.assertEqual(presence[0]["nutrientCode"], "fibre")
        self.assertEqual(presence[0]["presentRecordIds"], [foundation["recordId"]])
        self.assertEqual(presence[0]["missingRecordIds"], [sr["recordId"]])

        self.assertEqual(
            inventory["summary"]["acceptedMatchGroupsWithConflicts"], 1
        )
        self.assertEqual(
            inventory["summary"]["acceptedMatchGroupConflictsByType"]["food_kind"],
            1,
        )
        self.assertEqual(
            inventory["summary"]["acceptedMatchGroupConflictsByType"][
                "nutrient_values"
            ],
            1,
        )
        self.assertEqual(
            inventory["summary"]["acceptedMatchGroupConflictsByType"][
                "nutrient_presence"
            ],
            1,
        )

    def test_preparation_and_formulation_conflicts_exclude_jaccard_matches(self):
        pairs = [
            (
                "Peanuts, dry roasted, raw, party, snack mix",
                "Peanuts, dry roasted, cooked, party, snack mix",
            ),
            (
                "Peanuts, dry roasted, salted, party, snack mix",
                "Peanuts, dry roasted, unsalted, party, snack mix",
            ),
            (
                "Peanuts, dry roasted, fortified, party, snack mix",
                "Peanuts, dry roasted, unfortified, party, snack mix",
            ),
            (
                "Peanuts, dry roasted, smoked, party, snack mix",
                "Peanuts, dry roasted, unsmoked, party, snack mix",
            ),
            (
                "Peanuts, dried, party, snack mix, classic, salted",
                "Peanuts, fresh, party, snack mix, classic, salted",
            ),
            (
                "Peanuts, roasted, party, snack mix, classic, salted",
                "Peanuts, unroasted, party, snack mix, classic, salted",
            ),
        ]
        for index, (left_name, right_name) in enumerate(pairs):
            with self.subTest(left_name=left_name):
                foundation = make_candidate(FOUNDATION, f"114{index}", left_name)
                sr = make_candidate(SR_LEGACY, f"214{index}", right_name)
                left_tokens = reconcile._core_token_set(left_name)
                right_tokens = reconcile._core_token_set(right_name)
                similarity = len(left_tokens & right_tokens) / len(
                    left_tokens | right_tokens
                )
                self.assertGreaterEqual(similarity, reconcile._JACCARD_THRESHOLD)

                inventory = reconcile.build_inventory(
                    [foundation],
                    [sr],
                    foundation_report={},
                    sr_legacy_report={},
                )

                self.assertEqual(inventory["matchGroups"], [])
                self.assertEqual(
                    {item["recordId"] for item in inventory["unmatchedRecords"]},
                    {foundation["recordId"], sr["recordId"]},
                )

    def test_formulation_conflict_detection_reports_explicit_distinctions(self):
        cases = [
            (
                "Peanut butter, salted",
                "Peanut butter, unsalted",
                ["salted", "unsalted"],
            ),
            (
                "Flour, fortified",
                "Flour, unfortified",
                ["fortified", "unfortified"],
            ),
            ("Fish, smoked", "Fish, unsmoked", ["smoked", "unsmoked"]),
            (
                "Milk, full fat",
                "Milk, defatted",
                ["defatted_or_nonfat", "full_fat"],
            ),
        ]
        for left_name, right_name, expected_hints in cases:
            with self.subTest(left_name=left_name):
                left = make_candidate(FOUNDATION, "116", left_name)
                right = make_candidate(SR_LEGACY, "216", right_name)
                conflicts = reconcile._group_conflicts([left, right])
                formulation = [
                    conflict
                    for conflict in conflicts
                    if conflict["type"] == "formulation"
                ]
                self.assertEqual(len(formulation), 1)
                self.assertEqual(formulation[0]["hints"], expected_hints)
                self.assertEqual(
                    formulation[0]["recordIds"],
                    sorted([left["recordId"], right["recordId"]]),
                )

    def test_one_sided_formulation_distinction_excludes_salted_egg_pair(self):
        foundation = make_candidate(
            FOUNDATION,
            "170",
            "Egg, whole, raw, frozen, pasteurized",
            values=default_values(sodium=121.0),
        )
        sr = make_candidate(
            SR_LEGACY,
            "270",
            "Egg, whole, raw, frozen, salted, pasteurized",
            values=default_values(sodium=3663.0),
        )

        inventory = reconcile.build_inventory(
            [foundation],
            [sr],
            foundation_report={},
            sr_legacy_report={},
        )

        self.assertEqual(inventory["matchGroups"], [])
        self.assertEqual(inventory["summary"]["likelyEquivalentGroups"], 0)
        self.assertEqual(inventory["summary"]["excludedPairs"], 1)
        self.assertEqual(
            inventory["summary"]["preparationConflictedExcludedPairs"], 0
        )
        self.assertEqual(
            inventory["summary"]["formulationConflictedExcludedPairs"], 1
        )
        self.assertEqual(len(inventory["excludedPairs"]), 1)
        pair = inventory["excludedPairs"][0]
        self.assertEqual(pair["excludedPairId"], "excluded-0001")
        self.assertEqual(pair["foundationRecordId"], foundation["recordId"])
        self.assertEqual(pair["foundationSourceId"], FOUNDATION)
        self.assertEqual(pair["foundationSourceRecordId"], "170")
        self.assertEqual(pair["srLegacyRecordId"], sr["recordId"])
        self.assertEqual(pair["srLegacySourceId"], SR_LEGACY)
        self.assertEqual(pair["srLegacySourceRecordId"], "270")
        self.assertEqual(
            pair["recordIds"], [foundation["recordId"], sr["recordId"]]
        )
        self.assertEqual(
            pair["foundationOriginalName"],
            "Egg, whole, raw, frozen, pasteurized",
        )
        self.assertEqual(
            pair["srLegacyOriginalName"],
            "Egg, whole, raw, frozen, salted, pasteurized",
        )
        self.assertEqual(pair["similarity"], 0.833333)
        self.assertEqual(pair["exclusionReasons"], ["formulation"])
        self.assertEqual(
            pair["preparationHints"],
            {
                "foundation": ["frozen", "pasteurized", "raw"],
                "srLegacy": ["frozen", "pasteurized", "raw"],
            },
        )
        self.assertEqual(
            pair["formulationHints"],
            {"foundation": [], "srLegacy": ["salted"]},
        )
        self.assertEqual(len(pair["nutrientConflicts"]), 1)
        self.assertEqual(pair["nutrientConflicts"][0]["type"], "nutrient_values")
        self.assertEqual(pair["nutrientConflicts"][0]["nutrientCode"], "sodium")
        self.assertEqual(pair["nutrientConflicts"][0]["minimum"], 121.0)
        self.assertEqual(pair["nutrientConflicts"][0]["maximum"], 3663.0)
        self.assertEqual(
            {item["recordId"] for item in inventory["unmatchedRecords"]},
            {foundation["recordId"], sr["recordId"]},
        )
        self.assertEqual(
            inventory["sourceRecords"][foundation["recordId"]], foundation
        )
        self.assertEqual(inventory["sourceRecords"][sr["recordId"]], sr)

        summary_text = reconcile.render_summary_markdown(inventory)
        self.assertIn("Accepted match-group conflict counts", summary_text)
        self.assertIn("Excluded-pair review counts", summary_text)
        self.assertIn("not counted in accepted match-group conflict counts", summary_text)
        self.assertIn("Excluded candidate pairs | 1", summary_text)
        self.assertIn("Preparation-conflicted excluded pairs | 0", summary_text)
        self.assertIn("Formulation-conflicted excluded pairs | 1", summary_text)

    def test_one_sided_preparation_and_formulation_distinctions_are_excluded(self):
        base = "Peanuts, party, snack mix, classic, crunch, harvest"
        cases = [
            (
                f"{base} raw",
                base,
                ["preparation_state"],
            ),
            (
                f"{base} cooked",
                base,
                ["preparation_state"],
            ),
            (
                f"{base} fresh",
                base,
                ["preparation_state"],
            ),
            (
                f"{base} dried",
                base,
                ["preparation_state"],
            ),
            (
                base,
                f"{base} salted",
                ["formulation"],
            ),
            (
                base,
                f"{base} unsalted",
                ["formulation"],
            ),
            (
                base,
                f"{base} fortified",
                ["formulation"],
            ),
        ]
        for index, (left_name, right_name, expected_reasons) in enumerate(cases):
            with self.subTest(left_name=left_name, right_name=right_name):
                foundation = make_candidate(FOUNDATION, f"171{index}", left_name)
                sr = make_candidate(SR_LEGACY, f"271{index}", right_name)
                self.assertGreaterEqual(
                    reconcile._core_token_similarity(foundation, sr),
                    reconcile._JACCARD_THRESHOLD,
                )

                inventory = reconcile.build_inventory(
                    [foundation],
                    [sr],
                    foundation_report={},
                    sr_legacy_report={},
                )

                self.assertEqual(inventory["matchGroups"], [])
                self.assertEqual(
                    {item["recordId"] for item in inventory["unmatchedRecords"]},
                    {foundation["recordId"], sr["recordId"]},
                )
                self.assertEqual(len(inventory["excludedPairs"]), 1)
                pair = inventory["excludedPairs"][0]
                self.assertEqual(pair["exclusionReasons"], expected_reasons)
                self.assertEqual(
                    pair["recordIds"], [foundation["recordId"], sr["recordId"]]
                )
                self.assertEqual(
                    inventory["summary"]["excludedPairs"],
                    1,
                )
                self.assertEqual(
                    inventory["summary"]["preparationConflictedExcludedPairs"],
                    1 if expected_reasons == ["preparation_state"] else 0,
                )
                self.assertEqual(
                    inventory["summary"]["formulationConflictedExcludedPairs"],
                    1 if expected_reasons == ["formulation"] else 0,
                )

    def test_excluded_pair_counts_cover_overlapping_reasons_and_nutrients(self):
        foundation = make_candidate(
            FOUNDATION,
            "174",
            "alpha beta gamma delta epsilon zeta raw salted",
            values=default_values(energy_kcal=100.0),
        )
        sr = make_candidate(
            SR_LEGACY,
            "274",
            "alpha beta gamma delta epsilon zeta",
            values=default_values(energy_kcal=130.0),
        )

        inventory = reconcile.build_inventory(
            [foundation],
            [sr],
            foundation_report={},
            sr_legacy_report={},
        )

        self.assertEqual(inventory["matchGroups"], [])
        self.assertEqual(inventory["summary"]["excludedPairs"], 1)
        self.assertEqual(
            inventory["summary"]["preparationConflictedExcludedPairs"], 1
        )
        self.assertEqual(
            inventory["summary"]["formulationConflictedExcludedPairs"], 1
        )
        pair = inventory["excludedPairs"][0]
        self.assertEqual(
            pair["exclusionReasons"], ["preparation_state", "formulation"]
        )
        self.assertEqual(pair["similarity"], 0.75)
        energy = [
            conflict
            for conflict in pair["nutrientConflicts"]
            if conflict["type"] == "nutrient_values"
            and conflict["nutrientCode"] == "energy_kcal"
        ]
        self.assertEqual(len(energy), 1)
        self.assertEqual(energy[0]["minimum"], 100.0)
        self.assertEqual(energy[0]["maximum"], 130.0)

    def test_excluded_pairs_are_deterministic_and_preserve_all_records(self):
        prep_foundation = make_candidate(
            FOUNDATION,
            "175",
            "alpha beta gamma delta epsilon zeta raw",
            values=default_values(energy_kcal=100.0),
        )
        prep_sr = make_candidate(
            SR_LEGACY,
            "275",
            "alpha beta gamma delta epsilon zeta",
            values=default_values(energy_kcal=130.0),
        )
        form_foundation = make_candidate(
            FOUNDATION,
            "176",
            "theta iota kappa lambda mu nu unsalted",
            values=default_values(protein=5.0),
        )
        form_sr = make_candidate(
            SR_LEGACY,
            "276",
            "theta iota kappa lambda mu nu",
            values=default_values(protein=9.0),
        )
        foundation_report = {"sourceId": FOUNDATION, "candidateFoods": 2}
        sr_report = {"sourceId": SR_LEGACY, "candidateFoods": 2}

        forward = reconcile.build_inventory(
            [prep_foundation, form_foundation],
            [prep_sr, form_sr],
            foundation_report=foundation_report,
            sr_legacy_report=sr_report,
        )
        reversed_result = reconcile.build_inventory(
            [form_foundation, prep_foundation],
            [form_sr, prep_sr],
            foundation_report=foundation_report,
            sr_legacy_report=sr_report,
        )
        self.assertEqual(forward, reversed_result)

        self.assertEqual(forward["matchGroups"], [])
        self.assertEqual(forward["summary"]["excludedPairs"], 2)
        self.assertEqual(
            forward["summary"]["preparationConflictedExcludedPairs"], 1
        )
        self.assertEqual(
            forward["summary"]["formulationConflictedExcludedPairs"], 1
        )
        source_ids = set(forward["sourceRecords"])
        self.assertEqual(
            source_ids,
            {
                prep_foundation["recordId"],
                prep_sr["recordId"],
                form_foundation["recordId"],
                form_sr["recordId"],
            },
        )
        self.assertEqual(
            forward["sourceRecords"][prep_foundation["recordId"]],
            prep_foundation,
        )
        self.assertEqual(
            forward["sourceRecords"][form_sr["recordId"]], form_sr
        )
        self.assertEqual(
            forward["sourceRecords"],
            {**reversed_result["sourceRecords"]},
        )
        unmatched_ids = {
            item["recordId"] for item in forward["unmatchedRecords"]
        }
        self.assertEqual(unmatched_ids, source_ids)
        self.assertEqual(len(forward["unmatchedRecords"]), 4)

        excluded = forward["excludedPairs"]
        self.assertEqual(
            [pair["excludedPairId"] for pair in excluded],
            ["excluded-0001", "excluded-0002"],
        )
        for pair in excluded:
            self.assertEqual(len(pair["recordIds"]), 2)
            self.assertTrue(set(pair["recordIds"]).issubset(source_ids))
            self.assertEqual(pair["foundationSourceId"], FOUNDATION)
            self.assertEqual(pair["srLegacySourceId"], SR_LEGACY)
        self.assertEqual(
            excluded[0]["foundationRecordId"], prep_foundation["recordId"]
        )
        self.assertEqual(excluded[0]["exclusionReasons"], ["preparation_state"])
        self.assertEqual(
            excluded[1]["foundationRecordId"], form_foundation["recordId"]
        )
        self.assertEqual(excluded[1]["exclusionReasons"], ["formulation"])

    def test_excluded_pair_record_may_independently_belong_to_an_accepted_group(self):
        foundation = make_candidate(FOUNDATION, "178", "Alpha beta gamma delta raw")
        sr_excluded = make_candidate(SR_LEGACY, "278", "Alpha beta gamma delta")
        sr_exact = make_candidate(
            SR_LEGACY, "279", "alpha beta gamma delta raw"
        )

        inventory = reconcile.build_inventory(
            [foundation],
            [sr_excluded, sr_exact],
            foundation_report={},
            sr_legacy_report={},
        )

        self.assertEqual(len(inventory["matchGroups"]), 1)
        group = inventory["matchGroups"][0]
        self.assertEqual(group["matchType"], "exact_normalized_name")
        self.assertEqual(
            group["recordIds"],
            sorted([foundation["recordId"], sr_exact["recordId"]]),
        )
        self.assertEqual(len(inventory["excludedPairs"]), 1)
        excluded = inventory["excludedPairs"][0]
        self.assertEqual(
            excluded["recordIds"],
            sorted([foundation["recordId"], sr_excluded["recordId"]]),
        )
        self.assertEqual(excluded["exclusionReasons"], ["preparation_state"])
        self.assertEqual(
            {item["recordId"] for item in inventory["unmatchedRecords"]},
            {sr_excluded["recordId"]},
        )
        self.assertEqual(
            inventory["sourceRecords"],
            {
                foundation["recordId"]: foundation,
                sr_excluded["recordId"]: sr_excluded,
                sr_exact["recordId"]: sr_exact,
            },
        )
        summary_text = reconcile.render_summary_markdown(inventory)
        self.assertIn(
            "each source record remains preserved and may independently belong to another accepted group or remain unmatched",
            summary_text,
        )

    def test_nutrient_conflicts_ignore_ordinary_variation_and_flag_meaningful_differences(self):
        foundation = make_candidate(
            FOUNDATION,
            "118",
            "Milk, whole",
            values=default_values(energy_kcal=100.0, fibre=1.0, sodium=100.0),
        )
        sr_close = make_candidate(
            SR_LEGACY,
            "218",
            "MILK, WHOLE",
            values=default_values(energy_kcal=108.0, fibre=1.0, sodium=106.0),
        )
        close_inventory = reconcile.build_inventory(
            [foundation],
            [sr_close],
            foundation_report={},
            sr_legacy_report={},
        )
        self.assertEqual(close_inventory["matchGroups"][0]["conflicts"], [])

        sr_different = make_candidate(
            SR_LEGACY,
            "219",
            "milk whole",
            values=default_values(energy_kcal=120.0, fibre=None, sodium=106.0),
        )
        different_inventory = reconcile.build_inventory(
            [foundation],
            [sr_different],
            foundation_report={},
            sr_legacy_report={},
        )
        conflicts = different_inventory["matchGroups"][0]["conflicts"]
        energy = [
            conflict
            for conflict in conflicts
            if conflict["type"] == "nutrient_values"
            and conflict["nutrientCode"] == "energy_kcal"
        ]
        self.assertEqual(len(energy), 1)
        self.assertEqual(energy[0]["minimum"], 100.0)
        self.assertEqual(energy[0]["maximum"], 120.0)
        presence = [
            conflict
            for conflict in conflicts
            if conflict["type"] == "nutrient_presence"
            and conflict["nutrientCode"] == "fibre"
        ]
        self.assertEqual(len(presence), 1)
        self.assertEqual(presence[0]["presentRecordIds"], [foundation["recordId"]])
        self.assertEqual(presence[0]["missingRecordIds"], [sr_different["recordId"]])

    def test_jaccard_rule_matches_non_stopword_name_variants(self):
        foundation = make_candidate(
            FOUNDATION,
            "120",
            "Flour, wheat, all-purpose, enriched, bleached",
            category="Cereal Grains and Pasta",
        )
        sr = make_candidate(
            SR_LEGACY,
            "220",
            "Wheat flour, white, all-purpose, enriched, bleached",
            category="Cereal Grains and Pasta",
        )

        inventory = reconcile.build_inventory(
            [foundation],
            [sr],
            foundation_report={},
            sr_legacy_report={},
        )

        group = inventory["matchGroups"][0]
        self.assertEqual(group["matchType"], "likely_equivalent")
        self.assertEqual(group["matchRule"], "core_token_jaccard_0_75")
        self.assertEqual(group["confidence"], "low")
        self.assertEqual(group["conflicts"], [])
        self.assertEqual(
            group["matchEdges"],
            [
                {
                    "recordIds": sorted([foundation["recordId"], sr["recordId"]]),
                    "similarity": 0.857143,
                }
            ],
        )

    def test_jaccard_complete_link_splits_below_threshold_pair(self):
        foundation_low = make_candidate(
            FOUNDATION, "160", "alpha beta gamma delta"
        )
        foundation_high = make_candidate(
            FOUNDATION, "161", "alpha beta gamma delta elderberry fig"
        )
        sr = make_candidate(
            SR_LEGACY, "260", "alpha beta gamma delta elderberry"
        )

        inventory = reconcile.build_inventory(
            [foundation_low, foundation_high],
            [sr],
            foundation_report={},
            sr_legacy_report={},
        )

        self.assertEqual(inventory["summary"]["likelyEquivalentGroups"], 1)
        group = inventory["matchGroups"][0]
        self.assertEqual(
            group["recordIds"],
            sorted([foundation_high["recordId"], sr["recordId"]]),
        )
        self.assertEqual(group["matchRule"], "core_token_jaccard_0_75")
        self.assertEqual(group["confidence"], "low")
        self.assertEqual(
            group["matchEdges"],
            [
                {
                    "recordIds": sorted([foundation_high["recordId"], sr["recordId"]]),
                    "similarity": 0.833333,
                }
            ],
        )
        self.assertEqual(
            {item["recordId"] for item in inventory["unmatchedRecords"]},
            {foundation_low["recordId"]},
        )

    def test_unmatched_records_and_within_source_duplicates_are_retained(self):
        first = make_candidate(FOUNDATION, "130", "Mystery Food A")
        second = make_candidate(FOUNDATION, "131", "mystery food a")
        unmatched_sr = make_candidate(SR_LEGACY, "230", "Completely different")

        inventory = reconcile.build_inventory(
            [first, second],
            [unmatched_sr],
            foundation_report={},
            sr_legacy_report={},
        )

        self.assertEqual(inventory["matchGroups"], [])
        unmatched_ids = {
            item["recordId"] for item in inventory["unmatchedRecords"]
        }
        self.assertEqual(
            unmatched_ids,
            {first["recordId"], second["recordId"], unmatched_sr["recordId"]},
        )
        self.assertEqual(inventory["summary"]["unmatchedRecords"], 3)
        self.assertEqual(inventory["summary"]["withinSourceDuplicateGroups"], 1)
        duplicate_group = inventory["withinSourceDuplicates"][0]
        self.assertEqual(duplicate_group["sourceId"], FOUNDATION)
        self.assertEqual(duplicate_group["normalizedName"], "mystery food a")
        self.assertEqual(
            duplicate_group["recordIds"],
            [first["recordId"], second["recordId"]],
        )
        self.assertEqual(
            duplicate_group["reviewCategory"], "within_source_duplicate_review"
        )
        self.assertTrue(duplicate_group["requiresManualReview"])
        self.assertEqual(duplicate_group["conflicts"], [])
        self.assertEqual(
            inventory["summary"]["withinSourceDuplicateGroupsWithConflicts"], 0
        )

    def test_within_source_duplicate_groups_include_conflicts(self):
        first = make_candidate(
            FOUNDATION,
            "132",
            "Mystery Food B",
            values=default_values(energy_kcal=10.0, fibre=1.0),
        )
        second = make_candidate(
            FOUNDATION,
            "133",
            "mystery food b",
            values=default_values(energy_kcal=100.0, fibre=None),
        )

        inventory = reconcile.build_inventory(
            [first, second],
            [],
            foundation_report={},
            sr_legacy_report={},
        )

        duplicate_group = inventory["withinSourceDuplicates"][0]
        self.assertEqual(
            duplicate_group["reviewCategory"], "within_source_duplicate_review"
        )
        conflicts = duplicate_group["conflicts"]
        by_type = {item["type"]: item for item in conflicts}
        self.assertIn("nutrient_values", by_type)
        self.assertEqual(by_type["nutrient_values"]["nutrientCode"], "energy_kcal")
        self.assertEqual(by_type["nutrient_values"]["minimum"], 10.0)
        self.assertEqual(by_type["nutrient_values"]["maximum"], 100.0)
        self.assertIn("nutrient_presence", by_type)
        self.assertEqual(by_type["nutrient_presence"]["nutrientCode"], "fibre")
        self.assertEqual(
            inventory["summary"]["withinSourceDuplicateGroupsWithConflicts"], 1
        )

    def test_preserves_source_reports_and_rejects_invalid_candidates(self):
        foundation_report = {"sourceId": FOUNDATION, "candidateFoods": 1}
        sr_report = {"sourceId": SR_LEGACY, "candidateFoods": 1}
        valid = make_candidate(FOUNDATION, "134", "Valid Food")
        inventory = reconcile.build_inventory(
            [valid],
            [],
            foundation_report=foundation_report,
            sr_legacy_report=sr_report,
        )
        self.assertEqual(
            inventory["sourceReports"],
            {FOUNDATION: foundation_report, SR_LEGACY: sr_report},
        )

        bad_source = {**valid, "sourceId": "other_source"}
        with self.assertRaisesRegex(ValueError, "Unsupported source ID"):
            reconcile.build_inventory(
                [bad_source],
                [],
                foundation_report={},
                sr_legacy_report={},
            )

        missing_record_id = dict(valid)
        del missing_record_id["recordId"]
        with self.assertRaisesRegex(ValueError, "Missing recordId"):
            reconcile.build_inventory(
                [missing_record_id],
                [],
                foundation_report={},
                sr_legacy_report={},
            )

        duplicate_sr = make_candidate(SR_LEGACY, "234", "Other Food")
        duplicate_sr["recordId"] = valid["recordId"]
        with self.assertRaisesRegex(ValueError, "Duplicate recordId"):
            reconcile.build_inventory(
                [valid],
                [duplicate_sr],
                foundation_report={},
                sr_legacy_report={},
            )

    def test_inventory_ignores_input_order_and_outputs_are_byte_deterministic(self):
        foundation_a = make_candidate(
            FOUNDATION,
            "140",
            "Carrots, raw",
            category="Vegetables and Vegetable Products",
        )
        foundation_b = make_candidate(FOUNDATION, "141", "Solo Foundation")
        sr_a = make_candidate(
            SR_LEGACY,
            "240",
            "Carrots, raw",
            category="Vegetables and Vegetable Products",
        )
        sr_b = make_candidate(SR_LEGACY, "241", "Solo Legacy")
        foundation_report = {"sourceId": FOUNDATION, "candidateFoods": 2}
        sr_report = {"sourceId": SR_LEGACY, "candidateFoods": 2}

        forward = reconcile.build_inventory(
            [foundation_a, foundation_b],
            [sr_a, sr_b],
            foundation_report=foundation_report,
            sr_legacy_report=sr_report,
        )
        reversed_result = reconcile.build_inventory(
            [foundation_b, foundation_a],
            [sr_b, sr_a],
            foundation_report=foundation_report,
            sr_legacy_report=sr_report,
        )
        self.assertEqual(forward, reversed_result)

        with tempfile.TemporaryDirectory() as temp_dir:
            temp = Path(temp_dir)
            foundation_candidates = temp / "foundation.jsonl"
            sr_candidates = temp / "sr.jsonl"
            foundation_report_path = temp / "foundation_report.json"
            sr_report_path = temp / "sr_report.json"
            outputs = []
            for index, reverse in enumerate((False, True)):
                f_rows = [foundation_b, foundation_a] if reverse else [foundation_a, foundation_b]
                s_rows = [sr_b, sr_a] if reverse else [sr_a, sr_b]
                foundation_candidates.write_text(
                    "".join(json.dumps(row) + "\n" for row in f_rows),
                    encoding="utf-8",
                )
                sr_candidates.write_text(
                    "".join(json.dumps(row) + "\n" for row in s_rows),
                    encoding="utf-8",
                )
                foundation_report_path.write_text(
                    json.dumps(foundation_report), encoding="utf-8"
                )
                sr_report_path.write_text(json.dumps(sr_report), encoding="utf-8")
                output_path = temp / f"inventory_{index}.json"
                summary_path = temp / f"summary_{index}.md"
                with contextlib.redirect_stdout(io.StringIO()):
                    result = reconcile.main(
                        [
                            "--foundation-candidates",
                            str(foundation_candidates),
                            "--sr-legacy-candidates",
                            str(sr_candidates),
                            "--foundation-report",
                            str(foundation_report_path),
                            "--sr-legacy-report",
                            str(sr_report_path),
                            "--output",
                            str(output_path),
                            "--summary",
                            str(summary_path),
                        ]
                    )
                outputs.append(
                    (
                        output_path.read_bytes(),
                        summary_path.read_bytes(),
                        result,
                    )
                )

            self.assertEqual(outputs[0][0], outputs[1][0])
            self.assertEqual(outputs[0][1], outputs[1][1])
            self.assertEqual(outputs[0][2], outputs[1][2])
            summary_text = outputs[0][1].decode("utf-8")
            self.assertIn("USDA Catalogue Reconciliation Summary", summary_text)
            self.assertIn("exact_normalized_name", summary_text)
            self.assertIn("No automatic merge", summary_text)
            persisted = json.loads(outputs[0][0].decode("utf-8"))
            self.assertEqual(persisted["summary"]["exactNameMatchGroups"], 1)
            self.assertEqual(persisted["summary"]["unmatchedRecords"], 2)
            self.assertFalse(persisted["autoMergeApplied"])
            self.assertFalse(persisted["canonicalIdsAssigned"])


if __name__ == "__main__":
    unittest.main()
