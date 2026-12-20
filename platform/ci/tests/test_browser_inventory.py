"""#1230 step 3: every web browser check has exactly one inventory row with an owner and a batch or a skip reason.

`platform/ci/browser/inventory.json` lists all `platform/apps/web/scripts/*-browser-check.mjs`. A script added without
a row, a row left behind by a removed script, or a derived field (`package_script`, `needs`, `runner`) that no longer
matches the source fails here. `last_true_pass` may only name a CI run URL: a local run never counts as one.
"""
import copy
import json
import sys
import tempfile
from pathlib import Path
import unittest
from unittest import mock

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "platform" / "ci" / "browser"))
import inventory  # noqa: E402


class InventoryTests(unittest.TestCase):
    def setUp(self):
        self.rows = inventory.load()["scripts"]

    def test_the_committed_inventory_matches_the_scripts(self):
        self.assertEqual(inventory.problems(self.rows), [])
        self.assertEqual(len(self.rows), len(inventory.scripts()))
        self.assertGreaterEqual(len(self.rows), 135)  # the count #1230 found on 13 Dec

    def test_the_five_journeys_are_the_pr_batch(self):
        journeys = sorted(r["script"] for r in self.rows if r["batch"] == "pr-journeys")
        self.assertEqual(journeys, sorted(f"{name}{inventory.SUFFIX}" for name in inventory.JOURNEYS))

    def test_nobody_is_named_owner_without_a_decision(self):
        # Owners are the page/model sessions' call; until they claim rows the placeholder says so.
        self.assertTrue(all(r["owner"] for r in self.rows))

    def test_no_script_has_a_ci_pass_yet(self):
        # Nothing runs these in CI today, so no row may claim a pass.
        self.assertEqual([r["script"] for r in self.rows if r["last_true_pass"]], [])

    def test_an_unlisted_script_fails(self):
        with tempfile.TemporaryDirectory() as tmp:
            extra = Path(tmp) / "scripts"
            extra.mkdir()
            for row in self.rows:
                (extra / row["script"]).write_text((inventory.SCRIPTS / row["script"]).read_text())
            (extra / "new-thing-browser-check.mjs").write_text("const base = process.env.WEB_TEST_URL;\n")
            with mock.patch.object(inventory, "SCRIPTS", extra):
                found = inventory.problems(self.rows)
        self.assertEqual(found, ["new-thing-browser-check.mjs: no inventory row (run inventory.py --write and fill owner/batch)"])

    def test_a_removed_script_or_duplicate_row_fails(self):
        rows = copy.deepcopy(self.rows) + [{**self.rows[0], "script": "gone-browser-check.mjs"}]
        self.assertIn("gone-browser-check.mjs: row for a script that no longer exists", inventory.problems(rows))
        self.assertIn("duplicate rows", inventory.problems(copy.deepcopy(self.rows) + [copy.deepcopy(self.rows[0])]))

    def test_hand_fields_are_enforced(self):
        cases = {
            "owner": ({"owner": ""}, "no owner"),
            "batch or skip": ({"batch": None, "skip_reason": None}, "neither a batch nor a skip reason"),
            "both": ({"batch": "nightly-url-01", "skip_reason": "x"}, "both a batch and a skip reason"),
            "local pass": ({"last_true_pass": "passed locally 14 Dec"}, "last_true_pass must be the URL"),
            "another repository": ({"last_true_pass": "https://github.com/someone/fork/actions/runs/123"}, "last_true_pass must be the URL"),
            "stale derivation": ({"runner": "self_hosted" if self.rows[0]["runner"] != "self_hosted" else "url"}, "runner is"),
        }
        for label, (change, message) in cases.items():
            with self.subTest(label):
                rows = copy.deepcopy(self.rows)
                rows[0].update(change)
                self.assertTrue(any(message in p for p in inventory.problems(rows)), inventory.problems(rows))
        rows = copy.deepcopy(self.rows)
        rows[0]["last_true_pass"] = "https://github.com/GenerativeFinance/gefi/actions/runs/123/attempts/1"
        self.assertEqual(inventory.problems(rows), [])

    def test_verify_runs_accepts_only_a_completed_successful_run(self):
        rows = copy.deepcopy(self.rows)[:5]
        urls = ["https://github.com/GenerativeFinance/gefi/actions/runs/%d" % n for n in (1, 2, 3, 4)]
        for row, url in zip(rows, urls):
            row["last_true_pass"] = url
        rows[3]["last_true_pass"] = urls[3] + "/attempts/2"
        runs = {("1", None): {"status": "completed", "conclusion": "success"},
                ("2", None): {"status": "completed", "conclusion": "failure"},
                ("3", None): {"status": "in_progress", "conclusion": None}}

        def read(run_id, attempt):
            if (run_id, attempt) not in runs:
                raise RuntimeError("HTTP 404")
            return runs[(run_id, attempt)]

        found = inventory.verify_runs(rows, read=read)
        self.assertEqual(len(found), 3, found)
        self.assertIn("completed/failure, not a success", found[0])
        self.assertIn("in_progress/None, not a success", found[1])
        self.assertIn("could not be read (HTTP 404)", found[2])

    def test_write_keeps_hand_fields_and_is_stable(self):
        edited = copy.deepcopy(self.rows)
        edited[0].update({"owner": "S12", "next_review": "2027-01-15"})
        rebuilt = inventory.build({r["script"]: r for r in edited})
        self.assertEqual(rebuilt[0]["owner"], "S12")
        self.assertEqual(rebuilt, inventory.build({r["script"]: r for r in rebuilt}))
        self.assertEqual(inventory.build({r["script"]: r for r in self.rows}), self.rows)

    def test_command_line_check(self):
        self.assertEqual(inventory.main(["--check"]), 0)


if __name__ == "__main__":
    unittest.main()
