"""#964/#965: the age of the last successful preview sweep, reported independently of the schedule it is about.

Each scheduled sweep (`pages-verify.yml`, `pages-fork-cleanup.yml`) cannot report its own absence. sweep_age.py reads
the newest successful `schedule` run of each, and the publisher prints that report on every fork publish. The
threshold is the owner's: without one, ages are `unjudged`, never `fresh`.
"""
import io
import contextlib
import json
from pathlib import Path
import subprocess
import sys
import unittest
from datetime import datetime, timezone

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "platform" / "infra" / "pages"))
import sweep_age  # noqa: E402

REPO = "owner/gefi"
NOW = datetime(2026, 12, 14, 12, tzinfo=timezone.utc)


def api_with(runs, error=None):
    calls = []

    def api(path):
        calls.append(path)
        if error is not None:
            raise error
        workflow = path.split("/actions/workflows/")[1].split("/")[0]
        found = runs.get(workflow)
        return {"total_count": len(found or []), "workflow_runs": found or []}
    api.calls = calls
    return api


def run(at, run_id=1):
    return {"id": run_id, "updated_at": at, "created_at": at, "head_sha": "a" * 40}


class SweepAgeTests(unittest.TestCase):
    def test_reads_only_successful_scheduled_runs_of_both_sweeps(self):
        api = api_with({})
        sweep_age.report(REPO, NOW, 24, api)
        self.assertEqual(api.calls, [
            f"repos/{REPO}/actions/workflows/pages-verify.yml/runs?event=schedule&status=success&per_page=1",
            f"repos/{REPO}/actions/workflows/pages-fork-cleanup.yml/runs?event=schedule&status=success&per_page=1"])

    def test_fresh_and_overdue_against_the_threshold(self):
        api = api_with({"pages-verify.yml": [run("2026-12-14T03:00:00Z")], "pages-fork-cleanup.yml": [run("2026-12-13T07:04:00Z")]})
        result = sweep_age.report(REPO, NOW, 24, api)
        self.assertEqual([(r["workflow"], r["verdict"], r["age_hours"]) for r in result["sweeps"]],
                         [("pages-verify.yml", "fresh", 9.0), ("pages-fork-cleanup.yml", "overdue", 28.93)])
        self.assertEqual(result["late"], ["pages-fork-cleanup.yml"])

    def test_decision_uses_exact_age_before_rounding_for_display(self):
        result = sweep_age.report(REPO, NOW, 24, api_with({
            "pages-fork-cleanup.yml": [run("2026-12-13T11:59:59Z")],
        }))
        self.assertEqual(result["sweeps"][1]["verdict"], "overdue")

    def test_malformed_or_future_timestamp_is_unreadable_without_hiding_other_sweep(self):
        for stamp in (None, "malformed", "2026-12-14T11:00:00", "2026-12-14T12:00:01Z"):
            with self.subTest(stamp=stamp):
                result = sweep_age.report(REPO, NOW, 24, api_with({
                    "pages-verify.yml": [run(stamp)],
                    "pages-fork-cleanup.yml": [run("2026-12-14T11:00:00Z")],
                }))
                self.assertEqual([row["verdict"] for row in result["sweeps"]], ["unreadable", "fresh"])
                self.assertEqual(result["late"], ["pages-verify.yml"])

    def test_without_a_threshold_nothing_is_called_fresh(self):
        api = api_with({"pages-verify.yml": [run("2026-12-14T11:59:00Z")]})
        result = sweep_age.report(REPO, NOW, None, api)
        self.assertEqual([r["verdict"] for r in result["sweeps"]], ["unjudged", "unjudged"])
        self.assertEqual(result["late"], [])

    def test_never_succeeded_is_late_once_a_threshold_exists(self):
        result = sweep_age.report(REPO, NOW, 24, api_with({}))
        self.assertEqual([r["verdict"] for r in result["sweeps"]], ["never", "never"])
        self.assertEqual(len(result["late"]), 2)

    def test_an_unreadable_listing_is_reported_not_guessed(self):
        error = subprocess.CalledProcessError(1, ["gh"], "HTTP 502")
        result = sweep_age.report(REPO, NOW, 24, api_with({}, error))
        self.assertEqual([r["verdict"] for r in result["sweeps"]], ["unreadable", "unreadable"])
        self.assertEqual(len(result["late"]), 2)
        self.assertEqual(sweep_age.report(REPO, NOW, None, api_with({}, error))["late"], [])

    def test_exit_codes_and_threshold_sources(self):
        api = api_with({"pages-verify.yml": [run("2026-12-12T00:00:00Z")], "pages-fork-cleanup.yml": [run("2026-12-14T11:00:00Z")]})
        env = {"GITHUB_REPOSITORY": REPO}
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(sweep_age.main([], env, NOW, api), 0)  # unjudged
            self.assertEqual(sweep_age.main(["--max-age-hours", "24"], env, NOW, api), 1)
            self.assertEqual(sweep_age.main([], {**env, "PAGES_SWEEP_MAX_AGE_HOURS": "24"}, NOW, api), 1)
            self.assertEqual(sweep_age.main([], {**env, "PAGES_SWEEP_MAX_AGE_HOURS": "100"}, NOW, api), 0)
            self.assertEqual(sweep_age.main(["--report-only"], {**env, "PAGES_SWEEP_MAX_AGE_HOURS": "24"}, NOW, api), 0)
        for bad in ("0", "-1", "721", "soon"):
            with self.subTest(bad=bad), contextlib.redirect_stderr(io.StringIO()), self.assertRaises((SystemExit, ValueError)):
                sweep_age.main(["--max-age-hours", bad], env, NOW, api)

    def test_report_only_never_fails_its_step(self):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            self.assertEqual(sweep_age.entry(["--report-only", "--max-age-hours", "soon"]), 0)
        self.assertIn("error", out.getvalue())
        with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
            sweep_age.entry(["--max-age-hours", "soon"])

    def test_the_report_names_no_secret_and_is_json(self):
        api = api_with({"pages-verify.yml": [run("2026-12-14T03:00:00Z", 49143907611)]})
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            sweep_age.main(["--max-age-hours", "24"], {"GITHUB_REPOSITORY": REPO, "GH_TOKEN": "ghs_secret"}, NOW, api)
        body = json.loads(out.getvalue())
        self.assertEqual(body["sweeps"][0]["run_id"], 49143907611)
        self.assertNotIn("ghs_secret", out.getvalue())


if __name__ == "__main__":
    unittest.main()
