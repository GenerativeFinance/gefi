"""#1230 / S02-T19: which browser checks a pull request runs, and the informational nightly coverage inventory.

`platform/ci/browser/selection.py` decides from the changed paths whether the browser job applies (the preview smoke
and the five journeys, plus any url browser check the change edits) and, for the nightly run, which inventory batches
run and what the inventory does not cover. Nothing here dispatches a run or gates a merge.
"""
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "platform" / "ci" / "browser"))
import selection  # noqa: E402

ROWS = [
    {"script": "a11y-structure-browser-check.mjs", "runner": "url", "batch": "pr-journeys", "skip_reason": None,
     "owner": "unassigned: owner decision on #1230", "next_review": None, "last_true_pass": None},
    {"script": "admin-casework-browser-check.mjs", "runner": "url", "batch": "nightly-url-01", "skip_reason": None,
     "owner": "S12", "next_review": "2026-12-01", "last_true_pass": None},
    {"script": "fixture-server-browser-check.mjs", "runner": "self_hosted", "batch": "nightly-self-hosted",
     "skip_reason": None, "owner": "unassigned: owner decision on #1230", "next_review": None, "last_true_pass": None},
    {"script": "governance-browser-check.mjs", "runner": "external", "batch": None,
     "skip_reason": "needs DATABASE_URL: no synthetic fixture in CI yet", "owner": "unassigned: owner decision on #1230",
     "next_review": "2027-02-01", "last_true_pass": None},
    {"script": "removed-browser-check.mjs", "runner": "url", "batch": "nightly-url-01", "skip_reason": None,
     "owner": "S12", "next_review": None, "last_true_pass": None},
]
ON_DISK = ["a11y-structure-browser-check.mjs", "admin-casework-browser-check.mjs", "fixture-server-browser-check.mjs",
           "governance-browser-check.mjs", "new-thing-browser-check.mjs"]
WEB = "platform/apps/web/"


class PullRequestSelectionTests(unittest.TestCase):
    def select(self, paths, **options):
        return selection.affected(paths, rows=ROWS, **options)

    def test_web_source_runs_the_preview_smoke_and_the_five_journeys(self):
        report = self.select([WEB + "src/components/m8/shell.tsx"])
        self.assertTrue(report["applies"])
        self.assertTrue(report["reason"].startswith("applies: 1 of 1 changed paths"))
        self.assertEqual(report["matched"], [WEB + "src/components/m8/shell.tsx"])
        self.assertTrue(report["preview_smoke"])
        self.assertEqual(report["journeys"], list(selection.JOURNEYS))
        self.assertEqual(report["informational"], True)

    def test_web_api_contracts_the_harness_and_the_lockfile_apply(self):
        for path in ("platform/packages/schemas/src/domain/common.ts", "platform/contracts/v1/service.schema.json",
                     "platform/ci/browser/run-journeys.mjs", "platform/infra/pages/smoke.mjs", "platform/pnpm-lock.yaml",
                     ".github/workflows/browser-ci.yml"):
            with self.subTest(path=path):
                self.assertTrue(self.select([path])["applies"])

    def test_docs_evidence_markdown_and_unrelated_paths_do_not_apply_and_say_why(self):
        for paths in ([WEB + "docs/evidence/x/browser.json"], [WEB + "README.md"], ["platform/services/quant-engine/main.py"],
                      ["README.md", "platform/evaluation/gfm.py"], []):
            with self.subTest(paths=paths):
                report = self.select(paths)
                self.assertFalse(report["applies"])
                self.assertEqual(report["reason"], f"not applicable (0 of {len(paths)} changed paths reach the web app)")
                self.assertEqual((report["journeys"], report["preview_smoke"], report["changed_checks"]), ([], False, []))

    def test_an_unknown_range_applies_everything_never_skips(self):
        report = self.select([], full="workflow_dispatch")
        self.assertTrue(report["applies"])
        self.assertEqual(report["reason"], "applies: full validation (workflow_dispatch)")
        self.assertEqual(report["journeys"], list(selection.JOURNEYS))

    def test_an_edited_url_check_runs_too_and_others_are_named_not_dropped(self):
        paths = [WEB + "scripts/admin-casework-browser-check.mjs", WEB + "scripts/fixture-server-browser-check.mjs",
                 WEB + "scripts/governance-browser-check.mjs", WEB + "scripts/new-thing-browser-check.mjs",
                 WEB + "scripts/a11y-structure-browser-check.mjs"]
        report = self.select(paths)
        self.assertEqual(report["changed_checks"], ["admin-casework-browser-check.mjs"])
        self.assertEqual(report["changed_checks_not_run"], [
            {"script": "fixture-server-browser-check.mjs", "reason": "runner self_hosted: nightly batch nightly-self-hosted"},
            {"script": "governance-browser-check.mjs", "reason": "skipped: needs DATABASE_URL: no synthetic fixture in CI yet"},
            {"script": "new-thing-browser-check.mjs", "reason": "no inventory row"},
        ])

    def test_edited_checks_beyond_the_cap_are_listed_as_not_run(self):
        rows = [{**ROWS[1], "script": f"c{n:02d}-browser-check.mjs"} for n in range(selection.MAX_CHANGED_CHECKS + 2)]
        report = selection.affected([WEB + "scripts/" + row["script"] for row in rows], rows=rows)
        self.assertEqual(len(report["changed_checks"]), selection.MAX_CHANGED_CHECKS)
        self.assertEqual([item["reason"] for item in report["changed_checks_not_run"]],
                         [f"over the cap of {selection.MAX_CHANGED_CHECKS} edited checks per run"] * 2)


class NightlyInventoryTests(unittest.TestCase):
    NOW = datetime(2026, 12, 15, 3, 0, tzinfo=timezone.utc)

    def nightly(self, previous=None):
        return selection.nightly(ROWS, ON_DISK, self.NOW, previous)

    def test_runnable_batches_skips_and_rows_without_a_script(self):
        report = self.nightly()
        self.assertEqual(report["informational"], True)
        self.assertEqual(report["matrix"], [
            {"batch": "nightly-self-hosted", "scripts": ["fixture-server-browser-check.mjs"]},
            {"batch": "nightly-url-01", "scripts": ["admin-casework-browser-check.mjs"]},
        ])
        self.assertEqual(report["skipped"], [{"script": "governance-browser-check.mjs",
                                              "reason": "needs DATABASE_URL: no synthetic fixture in CI yet"}])
        self.assertEqual(report["unlisted"], ["new-thing-browser-check.mjs"])
        self.assertEqual(report["rows_without_script"], ["removed-browser-check.mjs"])
        self.assertEqual(report["coverage"], {"scripts_on_disk": 5, "pr": 1, "nightly": 2, "skipped": 1, "unlisted": 1,
                                              "with_ci_pass": 0, "owner_unassigned": 3})
        self.assertEqual(report["review_due"], ["admin-casework-browser-check.mjs"])

    def test_a_script_without_a_row_is_never_counted_as_covered(self):
        report = self.nightly()
        covered = {s for entry in report["matrix"] for s in entry["scripts"]} | {"a11y-structure-browser-check.mjs"}
        self.assertNotIn("new-thing-browser-check.mjs", covered)
        self.assertNotIn("removed-browser-check.mjs", covered)

    def test_freshness_comes_from_the_previous_report_not_the_schedule(self):
        self.assertEqual((self.nightly()["previous_run_age_seconds"], self.nightly()["freshness"]),
                         (None, "unknown: no previous report"))
        fresh = self.nightly({"schema": selection.NIGHTLY_SCHEMA, "generated_at": "2026-12-14T03:00:00Z"})
        self.assertEqual((fresh["previous_run_age_seconds"], fresh["freshness"]), (86400, "fresh"))
        stale = self.nightly({"schema": selection.NIGHTLY_SCHEMA, "generated_at": "2026-12-12T03:00:00Z"})
        self.assertEqual(stale["freshness"], "stale: previous report is 72 h old (limit 36 h)")
        broken = self.nightly({"generated_at": "yesterday"})
        self.assertEqual(broken["freshness"], "unknown: previous report unreadable")


class CommandLineTests(unittest.TestCase):
    def run_cli(self, *args, env=None):
        return subprocess.run([sys.executable, str(ROOT / "platform" / "ci" / "browser" / "selection.py"), *args],
                              capture_output=True, text=True, timeout=60, env={**os.environ, **(env or {})})

    def test_pr_reads_the_changes_report_and_writes_outputs(self):
        with tempfile.TemporaryDirectory() as tmp:
            changes, output, github = Path(tmp) / "changes.json", Path(tmp) / "browser.json", Path(tmp) / "out"
            changes.write_text(json.dumps({"schema": "gefi.lane-changes/v1", "paths": [WEB + "src/app/page.tsx"]}))
            done = self.run_cli("pr", "--changes", str(changes), "--output", str(output), env={"GITHUB_OUTPUT": str(github)})
            self.assertEqual(done.returncode, 0, done.stderr)
            self.assertTrue(json.loads(output.read_text())["applies"])
            self.assertIn("applies=true", github.read_text())

    def test_pr_with_a_missing_or_failed_changes_report_applies(self):
        with tempfile.TemporaryDirectory() as tmp:
            failed = Path(tmp) / "failed.json"
            failed.write_text(json.dumps({"schema": "gefi.lane-changes/v1", "error": "cannot diff"}))
            for path, reason in ((Path(tmp) / "absent.json", "changes report unreadable"), (failed, "changes report failed")):
                with self.subTest(reason=reason):
                    done = self.run_cli("pr", "--changes", str(path))
                    self.assertEqual(done.returncode, 0, done.stderr)
                    report = json.loads(done.stdout)
                    self.assertTrue(report["applies"])
                    self.assertEqual(report["reason"], f"applies: full validation ({reason})")

    def test_nightly_on_the_committed_inventory_is_informational(self):
        done = self.run_cli("nightly")
        self.assertEqual(done.returncode, 0, done.stderr)
        report = json.loads(done.stdout)
        self.assertEqual(report["coverage"]["scripts_on_disk"], len(selection.inventory.scripts()))
        self.assertEqual(sum(report["coverage"][k] for k in ("pr", "nightly", "skipped", "unlisted")),
                         report["coverage"]["scripts_on_disk"])


if __name__ == "__main__":
    unittest.main()
