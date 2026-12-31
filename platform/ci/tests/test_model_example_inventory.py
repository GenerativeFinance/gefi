"""Published model examples inventory (#1232): drift is named, restated guide numbers are compared, links resolve.

The live-tree check is informational: it prints its findings and fails only with GEFI_MODEL_EXAMPLE_INVENTORY_ENFORCE=1.
The behaviour of the check itself (what it names on a synthetic or copied tree) is always asserted.
"""
from copy import deepcopy
import json
import os
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
from unittest import mock

import model_example_inventory as inventory

ROOT = inventory.ROOT
GUIDE = "docs/financial/separation-models.md"
SPIN = "docs/financial/examples/spin-off-worked-example.json"
CARVE = "docs/financial/examples/carve-out-worked-example.json"


def write(root, path, text):
    target = Path(root) / path
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(text)


def codes(findings, baseline=()):
    return sorted((f["code"], f["subject"], f["location"]) for f in findings if f not in baseline)


class LiveTree(unittest.TestCase):
    def test_inventory_has_one_row_per_declaration_and_check_reports(self):
        recorded = json.loads((ROOT / inventory.INVENTORY).read_text())
        self.assertEqual(recorded["schema"], inventory.SCHEMA)
        findings = inventory.check(ROOT)
        print("\n" + inventory.report(findings), file=sys.stderr)
        if os.environ.get(inventory.ENFORCE) == "1":
            self.assertEqual(findings, [])

    def test_the_summary_lists_every_version_and_names_what_is_out_of_date(self):
        recorded = json.loads((ROOT / inventory.INVENTORY).read_text())
        text = inventory.markdown(recorded, [])
        for row in recorded["rows"]:
            self.assertIn(f"\n| {row['version']} | ", text)
        self.assertIn("Every declared version has a current row", text)
        stale = deepcopy(recorded)
        dropped = stale["rows"].pop()
        failed = next(e for row in stale["rows"] for e in row["examples"] if e["replayedBy"])
        failed["replayedBy"][0]["observed"]["failed"] = 1
        found = [f for f in inventory.check_inventory(ROOT, stale) if f["subject"] == dropped["declaration"]]
        text = inventory.markdown(stale, found)
        self.assertIn(f"- `inventory_row_missing` `{dropped['declaration']}`", text)
        self.assertIn(f"| yes | {failed['path']} | {failed['sha256'][:12]} | no |", text)

    def test_separation_guide_claims_are_found(self):
        # Every restated value is located in the guide: five table rows and nine prose values (2+2+1+2+2).
        claims, missing = inventory.restated_claims(ROOT, inventory.CLAIMS[0])
        self.assertEqual(missing, [])
        self.assertEqual(len(claims), 5 + 9)


class SyntheticTree(unittest.TestCase):
    """A minimal platform tree: one declaration with a sibling example, a test module that replays it and a guide."""

    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="gefi-example-inventory-"))
        self.addCleanup(shutil.rmtree, self.root)
        for name in ("ci/run.py", "ci/rust_targets.py"):
            write(self.root, name, (ROOT / name).read_text())
        declaration = {"declaration": "model-version-declaration", "experimentId": "GF-MX", "modelDefinitionId": "model-toy",
                       "producer": {"module": "gefi_quant.toy", "version": "toy-1.0.0", "modelVersionId": "toy-1_0_0"}}
        write(self.root, "services/quant-engine/declarations/toy-1.0.0.json", json.dumps(declaration))
        write(self.root, "services/quant-engine/declarations/toy-1.0.0-example.json", json.dumps({"input": 1, "output": 2}))
        write(self.root, "evaluation/tests/test_toy_declaration.py", "import gefi_quant.toy\n")
        write(self.root, "docs/financial/toy.md", "[Toy](../../services/quant-engine/declarations/toy-1.0.0-example.json)\n")
        write(self.root, "docs/financial/examples/README.txt", "")
        self.trace = {"evaluation/tests/test_toy_declaration.py": {
            "opened": ["services/quant-engine/declarations/toy-1.0.0-example.json"], "imported": ["gefi_quant", "gefi_quant.toy"],
            "tests": 3, "failed": 0, "skipped": 0}}
        self.inventory = inventory.generate(self.root, self.trace)

    def test_generated_row_cites_the_replay_and_fixture_identity(self):
        (row,) = self.inventory["rows"]
        (example,) = row["examples"]
        self.assertEqual(row["status"], "replayed")
        self.assertEqual(example["replayedBy"][0]["group"], "python-evaluation-tests")
        self.assertEqual(example["sha256"], inventory.sha256(self.root / example["path"]))
        self.assertEqual(row["published"]["guides"], ["docs/financial/toy.md:1"])
        self.assertEqual(inventory.check_inventory(self.root, self.inventory), [])
        self.assertEqual(inventory.check_links(self.root), [])

    def test_new_declaration_without_a_row_is_named(self):
        write(self.root, "services/quant-engine/declarations/toy-2.0.0.json", json.dumps({
            "declaration": "model-version-declaration", "experimentId": "GF-MX", "modelDefinitionId": "model-toy",
            "producer": {"module": "gefi_quant.toy", "version": "toy-2.0.0", "modelVersionId": "toy-2_0_0"}}))
        self.assertEqual(codes(inventory.check_inventory(self.root, self.inventory)),
                         [("inventory_row_missing", "services/quant-engine/declarations/toy-2.0.0.json", None)])

    def test_changed_example_removed_replay_and_broken_link_are_named(self):
        write(self.root, "services/quant-engine/declarations/toy-1.0.0-example.json", json.dumps({"input": 1, "output": 3}))
        (self.root / "evaluation/tests/test_toy_declaration.py").unlink()
        write(self.root, "docs/financial/toy.md", "[Toy](../../services/quant-engine/declarations/toy-9.0.0-example.json)\n")
        name, example = "services/quant-engine/declarations/toy-1.0.0.json", "services/quant-engine/declarations/toy-1.0.0-example.json"
        self.assertEqual(codes(inventory.check_inventory(self.root, self.inventory)), [
            ("example_changed", name, example),
            ("published_changed", name, None),
            ("replay_test_missing", name, "evaluation/tests/test_toy_declaration.py"),
        ])
        self.assertEqual(codes(inventory.check_links(self.root)),
                         [("guide_link_unresolved", "docs/financial/toy.md:1", "../../services/quant-engine/declarations/toy-9.0.0-example.json")])

    def test_read_without_producer_import_is_not_a_replay(self):
        trace = deepcopy(self.trace)
        trace["evaluation/tests/test_toy_declaration.py"]["imported"] = ["gefi_quant"]
        (row,) = inventory.generate(self.root, trace)["rows"]
        self.assertEqual(row["status"], "read_not_replayed")
        self.assertEqual(row["examples"][0]["replayedBy"], [])

    def test_declaration_without_example_records_the_missing_reason(self):
        (self.root / "services/quant-engine/declarations/toy-1.0.0-example.json").unlink()
        (row,) = inventory.generate(self.root, {})["rows"]
        self.assertEqual((row["status"], row["reason"]), ("no_executable_example", inventory.NO_EXAMPLE_REASON))

    def instead(self, *entry):
        """The findings on a tree whose one declaration has no example and this INSTEAD entry."""
        (self.root / "services/quant-engine/declarations/toy-1.0.0-example.json").unlink(missing_ok=True)
        write(self.root, "docs/financial/toy.md", "")
        with mock.patch.object(inventory, "INSTEAD", {"toy-1.0.0": entry} if entry else {}):
            made = inventory.generate(self.root, {})
            return made["rows"][0]["reason"], [f["code"] for f in inventory.check_inventory(self.root, made)]

    def test_what_a_version_has_instead_of_an_example_is_checked(self):
        write(self.root, "studies/toy.json", '{"modelVersion": "toy-1.0.0"}')
        write(self.root, "studies/older.json", '{"modelVersion": "toy-0.9.0"}')
        write(self.root, "elsewhere/test_toy.py", "")
        for entry, reason, found in (
            ((), "recorded no reason", ["no_example_reason_missing"]),
            (("recorded_result", "studies/toy.json"), "studies/toy.json records results of this version", []),
            (("recorded_result", "studies/older.json"), "studies/older.json", ["instead_other_version"]),
            (("recorded_result", "studies/older.json", "toy-0.9.0"), "studies/older.json", []),
            (("recorded_result", "studies/none.json"), "studies/none.json", ["instead_missing"]),
            (("tests_only", "evaluation/tests/test_toy_declaration.py"), "no recorded result names this version", []),
            (("tests_only", "elsewhere/test_toy.py"), "elsewhere/test_toy.py", ["instead_unselected"]),
        ):
            with self.subTest(entry=entry):
                text, codes_found = self.instead(*entry)
                self.assertIn(reason, text)
                self.assertEqual(codes_found, found)

    def test_a_recorded_result_that_tests_only_overlooks_is_named(self):
        write(self.root, "evaluation/results/toy/attempt-1.json", '{"modelVersion": "toy-1.0.0"}')
        self.assertEqual(self.instead("tests_only", "evaluation/tests/test_toy_declaration.py")[1], ["instead_result_exists"])

    def test_an_entry_is_named_once_the_version_has_an_example_or_the_reason_changes(self):
        with mock.patch.object(inventory, "INSTEAD", {"toy-1.0.0": ("recorded_result", "studies/toy.json")}):
            self.assertEqual([f["code"] for f in inventory.check_inventory(self.root, self.inventory)], ["instead_not_needed"])
        (self.root / "services/quant-engine/declarations/toy-1.0.0-example.json").unlink()
        write(self.root, "docs/financial/toy.md", "")
        made = inventory.generate(self.root, {})
        made["rows"][0]["reason"] = "another reason"
        self.assertIn("reason_changed", [f["code"] for f in inventory.check_inventory(self.root, made)])


class SeparationGuideControls(unittest.TestCase):
    """Deliberate-failure controls on a copy of the separation guide, its two examples and the quant-engine package."""

    @classmethod
    def setUpClass(cls):
        cls.root = Path(tempfile.mkdtemp(prefix="gefi-example-claims-"))
        for path in (GUIDE, SPIN, CARVE):
            write(cls.root, path, (ROOT / path).read_text())
        shutil.copytree(ROOT / "services/quant-engine/gefi_quant", cls.root / "services/quant-engine/gefi_quant",
                        ignore=shutil.ignore_patterns("__pycache__"))
        cls.saved = {path: (cls.root / path).read_text() for path in (GUIDE, SPIN, "services/quant-engine/gefi_quant/spin_off.py")}
        # Findings the copied tree already has; the controls assert only what each fault adds, so a stale guide in the
        # live tree is reported by LiveTree (informational) and does not fail these always-on controls.
        cls.baseline = inventory.check_claims(cls.root)
        for name in [m for m in sys.modules if m == "gefi_quant" or m.startswith("gefi_quant.")]:
            del sys.modules[name]

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.root)
        engine = str((cls.root / "services/quant-engine").resolve())
        if engine in sys.path:
            sys.path.remove(engine)
        for name in [m for m in sys.modules if m == "gefi_quant" or m.startswith("gefi_quant.")]:
            del sys.modules[name]

    def tearDown(self):
        for path, text in self.saved.items():
            (self.root / path).write_text(text)
        for name in [m for m in sys.modules if m == "gefi_quant" or m.startswith("gefi_quant.")]:
            del sys.modules[name]

    def line(self, text):
        return next(n for n, line in enumerate((self.root / GUIDE).read_text().splitlines(), 1) if text in line)

    def test_unchanged_copy_matches_the_baseline(self):
        self.assertEqual(inventory.check_claims(self.root), self.baseline)
        if os.environ.get(inventory.ENFORCE) == "1":
            self.assertEqual(self.baseline, [])

    def test_guide_only_change_names_the_line(self):
        guide = (self.root / GUIDE).read_text()
        (self.root / GUIDE).write_text(guide.replace("| Parent operating cash: `600 − 300 − 70 − 5 + 20` | 245 |",
                                                     "| Parent operating cash: `600 − 300 − 70 − 5 + 20` | 246 |"))
        line = self.line("Parent operating cash")
        self.assertEqual(codes(inventory.check_claims(self.root), self.baseline), [
            ("guide_arithmetic_mismatch", f"{GUIDE}:{line}", "600 − 300 − 70 − 5 + 20"),
            ("guide_restates_stale_value", f"{GUIDE}:{line}", "expected.periods.0.parentOperatingCashMinor"),
        ])

    def test_guide_prose_change_names_the_line(self):
        guide = (self.root / GUIDE).read_text()
        (self.root / GUIDE).write_text(guide.replace("Revenue allocation gives 60/40.", "Revenue allocation gives 60/45."))
        self.assertEqual(codes(inventory.check_claims(self.root), self.baseline), [
            ("guide_restates_stale_value", f"{GUIDE}:{self.line('Revenue allocation gives')}",
             "expected.historicalAllocations.0.spinAllocatedMinor")])

    def test_producer_parameter_change_names_the_example_and_each_guide_line(self):
        # The transition fee is prorated by overlapping days; doubling it moves 2 x 20 between parent and SpinCo:
        # parent 600 - 300 - 70 - 5 + 40 = 265, SpinCo 400 - 200 - 20 - 30 - 15 - 40 = 95; combined stays 360.
        source = self.root / "services/quant-engine/gefi_quant/spin_off.py"
        text = source.read_text()
        fault = 'round_even(pv["fullPeriodTransitionFeeMinor"] * overlap, (b - a).days)'
        self.assertEqual(text.count(fault), 1)
        source.write_text(text.replace(fault, 'round_even(pv["fullPeriodTransitionFeeMinor"] * 2 * overlap, (b - a).days)'))
        parent, spin = self.line("Parent operating cash"), self.line("SpinCo operating cash")
        found = inventory.check_claims(self.root)
        self.assertEqual(codes(found, self.baseline), [
            ("example_stale_against_producer", SPIN, "expected.periods.0.parentOperatingCashMinor"),
            ("example_stale_against_producer", SPIN, "expected.periods.0.spinOperatingCashMinor"),
            ("guide_stale_against_producer", f"{GUIDE}:{parent}", "expected.periods.0.parentOperatingCashMinor"),
            ("guide_stale_against_producer", f"{GUIDE}:{spin}", "expected.periods.0.spinOperatingCashMinor"),
        ])
        self.assertIn("returns 265", next(f["detail"] for f in found if f["subject"] == f"{GUIDE}:{parent}"))
        self.assertIn("returns 95", next(f["detail"] for f in found if f["subject"] == f"{GUIDE}:{spin}"))

    def test_unit_change_in_the_table_header_is_named(self):
        guide = (self.root / GUIDE).read_text()
        (self.root / GUIDE).write_text(guide.replace("| Expected and observed minor units |", "| Expected and observed units |"))
        found = codes(inventory.check_claims(self.root), self.baseline)
        self.assertIn(("guide_claim_anchor_missing", GUIDE, "| Independent calculation | Expected and observed minor units |"), found)


if __name__ == "__main__":
    unittest.main()
