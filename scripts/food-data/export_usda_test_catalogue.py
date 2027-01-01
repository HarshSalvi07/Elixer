"""Export a limited, explicitly signed USDA test catalogue for the app.

Requires an internal Elixer test-only product-owner sign-off manifest pinned to
the exact input SHA-256 hashes. Default source policies and the live review
ledger are never modified.
"""

from __future__ import annotations

import argparse
import copy
import hashlib
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Mapping

from build_usda_canonical_catalogue import validate_catalogue

ROOT = Path(__file__).resolve().parents[2]

SOURCE_INVENTORY = ROOT / "data/processed/usda_catalogue_reconciliation_inventory.json"
SOURCE_QUEUE = ROOT / "data/processed/usda_catalogue_reconciliation_review_queue.json"
LIVE_DECISIONS_LEDGER = (
    ROOT / "data/processed/usda_catalogue_reconciliation_review_decisions.json"
)

TEST_DIR = ROOT / "data/processed/usda_test_catalogue"
TEST_QUEUE = TEST_DIR / "test_review_queue.json"
TEST_DECISIONS_LEDGER = TEST_DIR / "test_review_decisions.json"
TEST_CATALOGUE = TEST_DIR / "test_canonical_catalogue.json"
TEST_SUMMARY = TEST_DIR / "test_canonical_catalogue_summary.md"
SIGNOFF_MANIFEST = TEST_DIR / "test_publication_signoff.json"
EXPANSION_CATALOGUE = TEST_DIR / "expanded_canonical_catalogue.json"
EXPANSION_SIGNOFF_MANIFEST = TEST_DIR / "expanded_publication_signoff.json"
OUTPUT_MODULE = (
    ROOT
    / "apps/mobile/src/services/food-catalogue/food-catalogue.published.generated.ts"
)
ENTRIES_SHARD_SIZE = 200

SIGNOFF_VERSION = "1.1.0"
TEST_SCOPE = "internal_elixer_test_only"
PENDING_APPROVAL_STATUS = "pending_genuine_product_owner_approval"
APPROVED_APPROVAL_STATUS = "approved_internal_test_only"
LICENCE_ID = "CC0-1.0"
SOURCE_IDS = ("usda_fdc_foundation", "usda_fdc_sr_legacy")
ATTRIBUTION_MARKERS = ("U.S. Department of Agriculture", "FoodData Central")
_PLACEHOLDER_NAME_TOKENS = {
    "admin",
    "elixer",
    "none",
    "owner",
    "pending",
    "placeholder",
    "product",
    "reviewer",
    "tbd",
    "tba",
    "test",
    "unknown",
}
_PLACEHOLDER_TIMESTAMPS = {
    datetime.fromisoformat("1970-01-01T00:00:00+00:00"),
    datetime.fromisoformat("2026-12-28T12:00:00+00:00"),
}

EXPECTED_APPROVED = {
    "accepted-match-group:exact-0001": "canonical-food:d4929fa1e86a3bec75835d8b",
    "accepted-match-group:exact-0002": "canonical-food:21a8f8cca34d8aadcfe30e22",
    "accepted-match-group:exact-0003": "canonical-food:91e2710cb394893d972b7449",
    "accepted-match-group:exact-0015": "canonical-food:25177813833b88240360c8ca",
}
EXPECTED_COUNTS = {
    "canonicalFoods": 4,
    "sourceRecords": 8,
    "nutritionProfiles": 8,
    "standardPortions": 10,
}
INPUT_HASH_KEYS = (
    "reviewQueue",
    "reviewDecisions",
    "sourceInventory",
    "canonicalCatalogue",
)

_SHA256_PATTERN = re.compile(r"[0-9a-f]{64}")


def _require(condition: bool, message: str) -> None:
    if not condition:
        raise ValueError(message)


def _sha256_file(path: Path) -> str:
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def _load_json(path: Path) -> Any:
    return json.loads(Path(path).read_text(encoding="utf-8"))


def _is_non_empty_string(value: Any) -> bool:
    return isinstance(value, str) and bool(value.strip())


def _validate_approval_role(value: Any) -> None:
    _require(
        _is_non_empty_string(value),
        "Sign-off approvalRole is missing or placeholder",
    )
    normalized = " ".join(value.split()).casefold()
    _require(
        normalized not in {"tbd", "tba", "unknown", "pending", "placeholder", "none", "n/a"},
        "Sign-off approvalRole is missing or placeholder",
    )


def _validate_approval_identity(value: Any) -> None:
    _require(
        _is_non_empty_string(value),
        "Sign-off approvedBy is missing or placeholder",
    )
    tokens = re.findall(r"[A-Za-z][A-Za-z'’-]*", value)
    normalized_tokens = [token.casefold() for token in tokens]
    _require(
        not any(token in _PLACEHOLDER_NAME_TOKENS for token in normalized_tokens),
        "Sign-off approvedBy must name an actual person, not a role or placeholder",
    )
    has_multiple_name_tokens = len(tokens) >= 2
    is_handle = bool(
        re.fullmatch(r"[A-Za-z][A-Za-z0-9._-]+", value.strip())
    ) and any(separator in value for separator in ("-", "_", "."))
    _require(
        has_multiple_name_tokens or is_handle,
        "Sign-off approvedBy must name an actual person, not a role or placeholder",
    )


def _validate_approval_timestamp(value: Any) -> None:
    _require(
        _is_non_empty_string(value),
        "Sign-off approvedAt is missing or placeholder",
    )
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError as error:
        raise ValueError("Sign-off approvedAt is invalid") from error
    _require(
        parsed.tzinfo is not None,
        "Sign-off approvedAt requires timezone",
    )
    _require(
        parsed.astimezone(timezone.utc) not in _PLACEHOLDER_TIMESTAMPS,
        "Sign-off approvedAt is a placeholder timestamp",
    )


def _validate_attribution_text(value: Any, context: str) -> None:
    _require(
        _is_non_empty_string(value)
        and all(marker in value for marker in ATTRIBUTION_MARKERS)
        and "USGS" not in value
        and "Geological Survey" not in value,
        f"{context} must identify USDA FoodData Central, not USGS",
    )


def _validate_signoff(
    manifest: Mapping[str, Any] | None,
    input_hashes: Mapping[str, str],
) -> None:
    _require(isinstance(manifest, Mapping), "Missing sign-off manifest")
    for key in (
        "signoffVersion",
        "approvalStatus",
        "scope",
        "testOnly",
        "notProductionReady",
        "notClinicallyValidated",
        "notUsdaContractOrPersonalGuarantee",
        "approvedBy",
        "approvalRole",
        "approvedAt",
        "sourceBasis",
        "requestedReviewItems",
        "inputSha256",
    ):
        _require(key in manifest, f"Missing sign-off manifest field: {key}")

    _require(
        manifest["signoffVersion"] == SIGNOFF_VERSION,
        "Invalid sign-off manifest version",
    )
    _require(
        manifest["approvalStatus"] == APPROVED_APPROVAL_STATUS,
        "Sign-off approval is pending or not approved "
        f"(status={manifest['approvalStatus']!r})",
    )
    _require(manifest["scope"] == TEST_SCOPE, "Invalid sign-off scope")
    for key in (
        "testOnly",
        "notProductionReady",
        "notClinicallyValidated",
        "notUsdaContractOrPersonalGuarantee",
    ):
        _require(manifest[key] is True, f"Sign-off must set {key}=true")
    _validate_approval_role(manifest["approvalRole"])
    _validate_approval_identity(manifest["approvedBy"])
    _validate_approval_timestamp(manifest["approvedAt"])

    source_basis = manifest["sourceBasis"]
    _require(isinstance(source_basis, Mapping), "Malformed sign-off sourceBasis")
    _require(
        source_basis.get("licenceId") == LICENCE_ID,
        "Sign-off sourceBasis licenceId must be CC0-1.0",
    )
    _require(
        sorted(source_basis.get("sourceIds") or []) == sorted(SOURCE_IDS)
        and isinstance(source_basis.get("sourceIds"), list)
        and len(source_basis["sourceIds"]) == len(SOURCE_IDS),
        "Sign-off sourceBasis sourceIds must be exactly Foundation and SR Legacy",
    )
    _validate_attribution_text(
        source_basis.get("attributionText"),
        "Sign-off sourceBasis attributionText",
    )

    review_items = manifest["requestedReviewItems"]
    _require(isinstance(review_items, list), "Malformed sign-off requestedReviewItems")
    seen_review_items = set()
    seen_foods = set()
    for item in review_items:
        _require(isinstance(item, Mapping), "Malformed requested review item")
        review_item_id = item.get("reviewItemId")
        food_id = item.get("canonicalFoodId")
        _require(_is_non_empty_string(review_item_id), "Missing requested reviewItemId")
        _require(_is_non_empty_string(food_id), "Missing requested canonicalFoodId")
        _require(review_item_id not in seen_review_items, "Duplicate requested review item")
        _require(food_id not in seen_foods, "Duplicate requested canonical food")
        seen_review_items.add(review_item_id)
        seen_foods.add(food_id)

    standalone_items = manifest.get("requestedStandaloneFoods", [])
    _require(
        isinstance(standalone_items, list),
        "Malformed sign-off requestedStandaloneFoods",
    )
    seen_standalone_foods = set()
    seen_standalone_records = set()
    for item in standalone_items:
        _require(isinstance(item, Mapping), "Malformed requested standalone food")
        food_id = item.get("canonicalFoodId")
        record_id = item.get("recordId")
        _require(
            _is_non_empty_string(food_id),
            "Missing requested standalone canonicalFoodId",
        )
        _require(
            _is_non_empty_string(record_id),
            "Missing requested standalone recordId",
        )
        _require(
            food_id not in seen_foods and food_id not in seen_standalone_foods,
            "Duplicate requested canonical food",
        )
        _require(
            record_id not in seen_standalone_records,
            "Duplicate requested standalone record",
        )
        seen_standalone_foods.add(food_id)
        seen_standalone_records.add(record_id)

    manifest_hashes = manifest["inputSha256"]
    _require(isinstance(manifest_hashes, Mapping), "Malformed sign-off inputSha256")
    for key in INPUT_HASH_KEYS:
        expected = manifest_hashes.get(key)
        actual = input_hashes.get(key)
        _require(
            isinstance(expected, str) and bool(_SHA256_PATTERN.fullmatch(expected)),
            f"Missing or invalid sign-off SHA-256 for {key}",
        )
        _require(
            isinstance(actual, str) and bool(_SHA256_PATTERN.fullmatch(actual)),
            f"Missing or invalid input SHA-256 for {key}",
        )
        _require(
            expected == actual,
            f"SHA-256 mismatch for {key}: sign-off {expected} != input {actual}",
        )


def _origin_matches_record(origin: Mapping[str, Any], record: Mapping[str, Any]) -> bool:
    return (
        origin.get("kind") == "external_source"
        and origin.get("sourceId") == record.get("sourceId")
        and origin.get("sourceVersion") == record.get("sourceVersion")
        and origin.get("sourceRecordId") == record.get("sourceRecordId")
        and origin.get("licenceId") == record.get("licenceId")
    )


def build_published_catalogue(
    canonical_catalogue: Mapping[str, Any],
    signoff_manifest: Mapping[str, Any] | None,
    input_hashes: Mapping[str, str],
) -> dict[str, Any]:
    """Validate the signed test scope and build published app catalogue entries."""
    _validate_signoff(signoff_manifest, input_hashes)
    assert signoff_manifest is not None
    validate_catalogue(canonical_catalogue)
    _require(
        canonical_catalogue.get("canonicalCatalogueVersion") == "1.0.0",
        "Unsupported canonical catalogue version",
    )
    counts = {
        key: len(canonical_catalogue[key]) for key in EXPECTED_COUNTS
    }
    standalone_scope = signoff_manifest.get("requestedStandaloneFoods", [])
    if not standalone_scope:
        _require(
            counts == EXPECTED_COUNTS,
            f"Unexpected test catalogue counts: {counts} != {EXPECTED_COUNTS}",
        )

    approved_pairs = {
        (item["reviewItemId"], item["canonicalFoodId"])
        for item in signoff_manifest["requestedReviewItems"]
    }
    expected_pairs = set(EXPECTED_APPROVED.items())
    unexpected_pairs = sorted(approved_pairs - expected_pairs)
    _require(
        not unexpected_pairs,
        f"Unapproved sign-off approval: {unexpected_pairs}",
    )
    missing_pairs = sorted(expected_pairs - approved_pairs)
    if missing_pairs:
        missing_review_item = missing_pairs[0][0]
        raise ValueError(
            "Canonical food is not approved by sign-off manifest: "
            f"{EXPECTED_APPROVED[missing_review_item]}"
        )

    foods_by_id = {
        food["id"]: food for food in canonical_catalogue["canonicalFoods"]
    }
    mapping_by_food = {
        mapping["canonicalFoodId"]: mapping
        for mapping in canonical_catalogue["equivalenceMappings"]
    }
    standalone_approvals = {
        item["canonicalFoodId"]: item["recordId"]
        for item in standalone_scope
    }
    relationships_by_food: dict[str, list[Mapping[str, Any]]] = {}
    for record in canonical_catalogue["sourceRecords"]:
        food_id = record["mapping"]["canonicalFoodId"]
        relationships_by_food.setdefault(food_id, []).append(record)
    for food_id, record_id in sorted(standalone_approvals.items()):
        _require(
            food_id in foods_by_id,
            f"Approved standalone food missing from catalogue: {food_id}",
        )
        _require(
            food_id not in mapping_by_food,
            f"Standalone food must not be an equivalence mapping: {food_id}",
        )
        food_records = relationships_by_food.get(food_id, [])
        _require(
            len(food_records) == 1
            and food_records[0].get("recordId") == record_id,
            f"Standalone food source record mismatch: {food_id}",
        )
    approved_food_ids = {pair[1] for pair in approved_pairs} | set(
        standalone_approvals
    )
    for food_id in sorted(foods_by_id):
        _require(
            food_id in approved_food_ids,
            f"Canonical food is not approved by sign-off manifest: {food_id}",
        )
    for food_id in sorted(approved_food_ids):
        _require(
            food_id in foods_by_id,
            f"Approved canonical food missing from catalogue: {food_id}",
        )

    mappings_by_review_item = {
        mapping["reviewItemId"]: mapping
        for mapping in canonical_catalogue["equivalenceMappings"]
    }
    for review_item_id, food_id in sorted(EXPECTED_APPROVED.items()):
        mapping = mappings_by_review_item.get(review_item_id)
        _require(
            mapping is not None
            and mapping.get("canonicalFoodId") == food_id
            and mapping.get("decisionStatus") == "accept_equivalent",
            f"Unapproved equivalence mapping: {review_item_id}",
        )
    approved_equivalence_foods = {pair[1] for pair in approved_pairs}
    for mapping in canonical_catalogue["equivalenceMappings"]:
        _require(
            mapping.get("canonicalFoodId") in approved_equivalence_foods,
            "Equivalence mapping food is not approved by sign-off manifest: "
            f"{mapping.get('canonicalFoodId')}",
        )

    source_basis = signoff_manifest["sourceBasis"]
    canonical_policies = {
        policy["sourceId"]: policy
        for policy in canonical_catalogue["sourceLicencePolicies"]
    }
    for source_id in SOURCE_IDS:
        policy = canonical_policies.get(source_id)
        _require(
            policy is not None
            and policy.get("licenceId") == LICENCE_ID
            and policy.get("acceptanceStatus") == "pending_product_signoff"
            and policy.get("attributionText") == source_basis["attributionText"],
            f"Canonical source policy mismatch for {source_id}",
        )
        _validate_attribution_text(
            policy.get("attributionText"),
            f"Canonical source policy attribution for {source_id}",
        )

    records_by_food: dict[str, list[Mapping[str, Any]]] = {}
    for record in canonical_catalogue["sourceRecords"]:
        _require(
            record.get("licenceId") == LICENCE_ID,
            f"Source record licence must be CC0-1.0: {record.get('recordId')}",
        )
        provenance_attribution = (record.get("provenance") or {}).get(
            "attributionText"
        )
        _validate_attribution_text(
            provenance_attribution,
            f"Source record provenance attribution for {record.get('recordId')}",
        )
        _require(
            provenance_attribution == source_basis["attributionText"],
            f"Source record attribution mismatch: {record.get('recordId')}",
        )
        mapping = record.get("mapping") or {}
        food_id = mapping.get("canonicalFoodId")
        _require(
            mapping.get("status") == "mapped"
            and _is_non_empty_string(food_id)
            and food_id in foods_by_id,
            f"Source record is not mapped to an approved food: {record.get('recordId')}",
        )
        records_by_food.setdefault(food_id, []).append(record)

    profiles = canonical_catalogue["nutritionProfiles"]
    portions = canonical_catalogue["standardPortions"]
    entries: list[dict[str, Any]] = []
    used_profile_ids: set[str] = set()
    used_portion_ids: set[str] = set()

    for food_id in sorted(foods_by_id):
        food = copy.deepcopy(dict(foods_by_id[food_id]))
        food["status"] = "approved"
        records = sorted(
            records_by_food.get(food_id, []),
            key=lambda record: record["recordId"],
        )
        _require(records, f"No source records mapped to food: {food_id}")
        for record in records:
            matching_profiles = [
                profile
                for profile in profiles
                if profile.get("canonicalFoodId") == food_id
                and _origin_matches_record(profile.get("origin") or {}, record)
            ]
            _require(
                len(matching_profiles) == 1,
                f"Expected exactly one profile for source record: {record['recordId']}",
            )
            profile = copy.deepcopy(dict(matching_profiles[0]))
            _require(
                profile.get("status") == "draft",
                f"Expected draft profile before publication: {profile.get('id')}",
            )
            profile["status"] = "approved"
            used_profile_ids.add(profile["id"])

            matching_portions = [
                portion
                for portion in portions
                if portion.get("foodId") == food_id
                and _origin_matches_record(portion.get("origin") or {}, record)
            ]
            matching_portions = sorted(
                (copy.deepcopy(dict(portion)) for portion in matching_portions),
                key=lambda portion: portion["id"],
            )
            used_portion_ids.update(portion["id"] for portion in matching_portions)
            entries.append(
                {
                    "food": copy.deepcopy(food),
                    "sourceRecord": copy.deepcopy(dict(record)),
                    "profile": profile,
                    "aliases": [],
                    "standardPortions": matching_portions,
                    "published": True,
                }
            )

    _require(
        used_profile_ids == {profile["id"] for profile in profiles},
        "Unlinked nutrition profiles remain in canonical catalogue",
    )
    _require(
        used_portion_ids == {portion["id"] for portion in portions},
        "Unlinked standard portions remain in canonical catalogue",
    )

    policies = [
        {
            "sourceId": source_id,
            "licenceId": LICENCE_ID,
            "acceptanceStatus": "accepted",
            "attributionText": source_basis["attributionText"],
        }
        for source_id in SOURCE_IDS
    ]
    return {
        "signoff": copy.deepcopy(dict(signoff_manifest)),
        "sourceLicencePolicies": policies,
        "entries": entries,
    }


def _entries_shard_payloads(entries: list[Any]) -> list[str]:
    return [
        json.dumps(
            entries[index : index + ENTRIES_SHARD_SIZE],
            ensure_ascii=False,
            sort_keys=True,
            separators=(",", ":"),
        )
        for index in range(0, len(entries), ENTRIES_SHARD_SIZE)
    ]


def render_published_module(
    published: Mapping[str, Any],
    module_stem: str = OUTPUT_MODULE.stem,
) -> str:
    signoff_json = json.dumps(
        published["signoff"],
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
    )
    policies_json = json.dumps(
        published["sourceLicencePolicies"],
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
    )
    entries = published["entries"]
    shard_count = (
        len(entries) + ENTRIES_SHARD_SIZE - 1
    ) // ENTRIES_SHARD_SIZE
    if len(entries) <= ENTRIES_SHARD_SIZE:
        entries_json = json.dumps(
            entries,
            ensure_ascii=False,
            sort_keys=True,
            separators=(",", ":"),
        )
        entry_imports = ""
        entry_declaration = (
            "// Keep full source metadata (basis, values, provenance, portions) at runtime.\n"
            f"const TEST_CATALOGUE_ENTRIES = {entries_json} as const;\n"
            "\n"
            "export const PUBLISHED_FOOD_CATALOGUE_ENTRIES: readonly "
            "CatalogueSearchEntry[] = TEST_CATALOGUE_ENTRIES;\n"
        )
    else:
        entry_imports = "".join(
            "import { ENTRIES as PUBLISHED_FOOD_CATALOGUE_ENTRY_SHARD_"
            f"{index:03d} }} from './{module_stem}.entries/entries-{index:03d}';\n"
            for index in range(shard_count)
        )
        spreads = "".join(
            f"  ...PUBLISHED_FOOD_CATALOGUE_ENTRY_SHARD_{index:03d},\n"
            for index in range(shard_count)
        )
        entry_declaration = (
            "// Keep full source metadata (basis, values, provenance, portions) at runtime.\n"
            "// Sharded so Metro/Babel never parses the full catalogue in one module.\n"
            "const TEST_CATALOGUE_ENTRIES: readonly CatalogueSearchEntry[] = [\n"
            f"{spreads}"
            "];\n"
            "\n"
            "export const PUBLISHED_FOOD_CATALOGUE_ENTRIES: readonly "
            "CatalogueSearchEntry[] = TEST_CATALOGUE_ENTRIES;\n"
        )
    module = (
        "/**\n"
        " * AUTO-GENERATED by scripts/food-data/export_usda_test_catalogue.py.\n"
        " * Internal Elixer test-only USDA Foundation/SR Legacy publication scope.\n"
        " * Not production-ready and not clinically validated.\n"
        " */\n"
        "import type {\n"
        "  CatalogueSearchEntry,\n"
        "  SourceLicencePolicy,\n"
        "} from './food-catalogue.types';\n"
    )
    if entry_imports:
        module += "\n" + entry_imports
    module += (
        "\n"
        "export const PUBLISHED_FOOD_CATALOGUE_APPROVAL_STATUS = "
        f"{json.dumps(APPROVED_APPROVAL_STATUS)} as const;\n"
        "\n"
        f"export const PUBLISHED_FOOD_CATALOGUE_SIGNOFF = {signoff_json} as const;\n"
        "\n"
        "export const PUBLISHED_SOURCE_LICENCE_POLICIES: readonly "
        f"SourceLicencePolicy[] = {policies_json} as const;\n"
        "\n"
        f"{entry_declaration}"
    )
    return module


def render_disabled_published_module(signoff_manifest: Mapping[str, Any]) -> str:
    signoff_json = json.dumps(
        signoff_manifest,
        indent=2,
        ensure_ascii=False,
        sort_keys=True,
    )
    return (
        "/**\n"
        " * AUTO-GENERATED by scripts/food-data/export_usda_test_catalogue.py.\n"
        " * Safely disabled: genuine named product-owner approval and actual\n"
        " * approval timestamp have not been supplied. No catalogue entries or\n"
        " * accepted USDA source policies are published while approval is pending.\n"
        " */\n"
        "import type {\n"
        "  CatalogueSearchEntry,\n"
        "  SourceLicencePolicy,\n"
        "} from './food-catalogue.types';\n"
        "\n"
        "export const PUBLISHED_FOOD_CATALOGUE_APPROVAL_STATUS = "
        f"{json.dumps(signoff_manifest.get('approvalStatus'))} as const;\n"
        "\n"
        f"export const PUBLISHED_FOOD_CATALOGUE_SIGNOFF = {signoff_json} as const;\n"
        "\n"
        "export const PUBLISHED_SOURCE_LICENCE_POLICIES: readonly "
        "SourceLicencePolicy[] = [];\n"
        "\n"
        "export const PUBLISHED_FOOD_CATALOGUE_ENTRIES: readonly "
        "CatalogueSearchEntry[] = [];\n"
    )


def write_published_module(published: Mapping[str, Any], output_path: Path) -> None:
    output_path = Path(output_path)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    shard_dir = output_path.parent / f"{output_path.stem}.entries"
    if shard_dir.exists():
        for stale in shard_dir.glob("entries-*.ts"):
            stale.unlink()
    entries = published["entries"]
    if len(entries) > ENTRIES_SHARD_SIZE:
        shard_dir.mkdir(parents=True, exist_ok=True)
        for index, payload in enumerate(_entries_shard_payloads(entries)):
            (shard_dir / f"entries-{index:03d}.ts").write_text(
                "/**\n"
                " * AUTO-GENERATED by scripts/food-data/export_usda_test_catalogue.py.\n"
                " */\n"
                "import type { CatalogueSearchEntry } from '../food-catalogue.types';\n"
                "\n"
                f"export const ENTRIES = {payload} "
                "as unknown as readonly CatalogueSearchEntry[];\n",
                encoding="utf-8",
            )
    output_path.write_text(
        render_published_module(published, module_stem=output_path.stem),
        encoding="utf-8",
    )


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description=(
            "Export a deterministic internal Elixer test-only published "
            "catalogue from an explicitly signed USDA test scope."
        )
    )
    parser.add_argument("--queue", type=Path, default=TEST_QUEUE)
    parser.add_argument("--decisions", type=Path, default=TEST_DECISIONS_LEDGER)
    parser.add_argument("--inventory", type=Path, default=SOURCE_INVENTORY)
    parser.add_argument("--catalogue", type=Path, default=TEST_CATALOGUE)
    parser.add_argument("--signoff", type=Path, default=SIGNOFF_MANIFEST)
    parser.add_argument("--output", type=Path, default=OUTPUT_MODULE)
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    try:
        canonical_catalogue = _load_json(args.catalogue)
        signoff_manifest = _load_json(args.signoff)
        input_hashes = {
            "reviewQueue": _sha256_file(args.queue),
            "reviewDecisions": _sha256_file(args.decisions),
            "sourceInventory": _sha256_file(args.inventory),
            "canonicalCatalogue": _sha256_file(args.catalogue),
        }
        published = build_published_catalogue(
            canonical_catalogue,
            signoff_manifest,
            input_hashes,
        )
        write_published_module(published, args.output)
    except (ValueError, OSError) as error:
        print(f"error: {error}", file=sys.stderr)
        return 2
    print(
        f"Wrote signed test-only published catalogue with "
        f"{len(published['entries'])} source entries to {args.output}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
