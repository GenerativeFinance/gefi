"""#1611: financial-conformance and browser-journey evidence adapters (platform/ci/intelligence/adapters/)."""
import contextlib
import hashlib
import io
import json
import os
from pathlib import Path
import re
import shutil
import tempfile
import unittest

import run
from intelligence import manifest
from intelligence.adapters import browser, financial

ROOT = Path(__file__).resolve().parents[1]
FIXTURES = ROOT / "intelligence" / "fixtures"
FINANCIAL = json.loads((FIXTURES / "financial" / "expected.json").read_text())
BROWSER = json.loads((FIXTURES / "browser" / "expected.json").read_text())


def financial_case(name):
    return FIXTURES / "financial" / "cases" / name


def browser_case(name):
    return FIXTURES / "browser" / "cases" / name / "summary.json"


def reasons_match(got, expected):
    expected = sorted(expected)
    return len(got) == len(expected) and all(g.startswith(e[:-1]) if e.endswith("*") else g == e for g, e in zip(got, expected))


def ga1(lane, group, file, path, ordinal=1):
    """An independent restatement of the #1610 identity for these ASCII inputs."""
    text = json.dumps([lane, group, file, path, ordinal], separators=(",", ":"))
    return "ga1:" + hashlib.sha256(text.encode()).hexdigest()[:32]


class FixtureCases(unittest.TestCase):
    def check(self, expected, adapt, locate):
        self.assertGreaterEqual(len(expected["cases"]), 13)
        for case in expected["cases"]:
            with self.subTest(case["case"]):
                result = adapt(locate(case["case"]), expected["attribution"])
                self.assertEqual(result["state"], case["state"])
                self.assertTrue(reasons_match(result["reasons"], case["reasons"]), result["reasons"])
                self.assertEqual(result["attribution"], expected["attribution"])
                if "binding" in case:
                    self.assertEqual(result["binding"], case["binding"])
                if "items" in case:
                    by_key = {(item.get("kind"), item["name"]): item for item in result["items"]}
                    self.assertEqual(len(result["items"]), len(case["items"]))
                    for want in case["items"]:
                        got = by_key[(want.get("kind", "journey"), want["name"])]
                        self.assertEqual({k: got.get(k) for k in want if k != "kind"}, {k: v for k, v in want.items() if k != "kind"})

    def test_financial_cases(self):
        self.check(FINANCIAL, financial.adapt, financial_case)

    def test_browser_cases(self):
        self.check(BROWSER, browser.adapt, browser_case)

    def test_admission_digests_and_sizes_are_the_files(self):
        """The bound digests are the bytes on disk (checked here with hashlib, as expected.json says sha256sum did)."""
        for entry in json.loads((financial_case("passed") / "summary.json").read_text())["gfmAdmissions"]:
            raw = (financial_case("passed") / entry["file"]).read_bytes()
            self.assertEqual((hashlib.sha256(raw).hexdigest(), len(raw)), (entry["sha256"], entry["bytes"]))

    def test_source_bytes_are_bound(self):
        result = financial.adapt(financial_case("passed"), FINANCIAL["attribution"])
        raw = (financial_case("passed") / "summary.json").read_bytes()
        self.assertEqual(result["source"]["summary"], {"path": "summary.json", "sha256": hashlib.sha256(raw).hexdigest(), "bytes": len(raw)})
        self.assertEqual(len(result["source"]["admissions"]), 3)


class Preservation(unittest.TestCase):
    """Hard boundary: failing, inconclusive and pinned evidence is carried, never upgraded."""

    def test_failed_experiment_and_inconclusive_replay_stay_so_in_a_passed_run(self):
        result = financial.adapt(financial_case("passed"), FINANCIAL["attribution"])
        self.assertEqual(result["state"], "passed")
        outcomes = {(i["kind"], i["name"]): i["outcome"] for i in result["items"]}
        self.assertEqual(outcomes[("experiment", "GF-M64")], "failed")
        self.assertEqual(outcomes[("replay", "GF-M88")], "inconclusive")

    def test_producer_words_are_kept_verbatim(self):
        with tempfile.TemporaryDirectory() as directory:
            shutil.copytree(financial_case("passed"), directory, dirs_exist_ok=True)
            path = Path(directory) / "summary.json"
            summary = json.loads(path.read_text())
            summary["gfmExperiments"][0]["status"] = "blocked"
            summary["gfmReplays"][0]["status"] = "not_run"
            path.write_text(json.dumps(summary))
            outcomes = {(i["kind"], i["name"]): i["outcome"] for i in financial.adapt(directory, FINANCIAL["attribution"])["items"]}
        self.assertEqual((outcomes[("experiment", "GF-M17")], outcomes[("replay", "GF-M17")]), ("blocked", "not_run"))

    def test_no_amount_or_unread_field_is_copied(self):
        result = financial.adapt(financial_case("passed"), FINANCIAL["attribution"])
        allowed = {"id", "kind", "name", "outcome", "counts", "result_id", "classification", "mode", "file", "sha256", "bytes",
                   "model_version_id"}
        for item in result["items"]:
            self.assertLessEqual(set(item), allowed)


class Regression(unittest.TestCase):
    def test_financial_agrees_with_run_py_reader(self):
        """run.financial_report binds a passed summary; the adapter must not pass one that run.py would not bind."""
        revision = FINANCIAL["attribution"]["sha"]
        for name in ("passed", "stale", "unbound", "suite-skipped", "run-failed"):
            with self.subTest(name):
                bound, observed = run.financial_report(financial_case(name) / "summary.json", revision)
                complete = bound and all(run.valid_counts(observed.get(language)) for language in run.FINANCIAL_LANGUAGES)
                state = financial.adapt(financial_case(name), FINANCIAL["attribution"])["state"]
                self.assertEqual(state == "passed", complete)

    def test_browser_journeys_match_the_runner(self):
        source = (ROOT / "browser" / "run-journeys.mjs").read_text()
        listed = re.search(r"export const JOURNEYS = \[([^\]]*)\]", source).group(1)
        self.assertEqual(tuple(re.findall(r'"([^"]+)"', listed)), browser.JOURNEYS)
        for journey in browser.JOURNEYS:
            self.assertTrue((ROOT.parent / "apps" / "web" / "scripts" / f"{journey}-browser-check.mjs").is_file(), journey)

    def test_browser_item_ids_are_ga1_identities_of_the_check_script(self):
        result = browser.adapt(browser_case("all-passed"), BROWSER["attribution"])
        for item in result["items"]:
            self.assertEqual(item["id"], ga1("browser", "browser-journeys", f"platform/apps/web/scripts/{item['name']}-browser-check.mjs", [item["name"]]))

    def test_excluded_journey_is_missing_even_when_the_runner_says_passed(self):
        summary = json.loads(browser_case("excluded-only-gap").read_text())
        self.assertIs(summary["passed"], True)
        self.assertEqual(browser.adapt(browser_case("excluded-only-gap"), BROWSER["attribution"])["state"], "evidence_missing")


class Adversarial(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="gefi-adapter-"))
        self.addCleanup(shutil.rmtree, self.dir)

    def test_leak_values_are_never_copied(self):
        secret = "ghp_" + "Q" * 36
        summary = json.loads(browser_case("leak").read_text())
        summary["leaks"][0]["value"] = secret
        summary["leaks"].append({"file": "../../etc/passwd", "kind": secret})
        (self.dir / "summary.json").write_text(json.dumps(summary))
        result = browser.adapt(self.dir / "summary.json", BROWSER["attribution"])
        self.assertNotIn(secret, json.dumps(result))
        self.assertIn("failed|private_value_detected:unnamed", result["reasons"])

    def test_symlinked_evidence_is_rejected(self):
        os.symlink(browser_case("all-passed"), self.dir / "summary.json")
        self.assertEqual(browser.adapt(self.dir / "summary.json", BROWSER["attribution"])["reasons"], ["rejected|summary_malformed:symlink"])
        shutil.copytree(financial_case("passed"), self.dir / "fin")
        (self.dir / "fin" / "gfm-admissions" / "GF-M64.json").unlink()
        os.symlink(financial_case("passed") / "gfm-admissions" / "GF-M64.json", self.dir / "fin" / "gfm-admissions" / "GF-M64.json")
        self.assertEqual(financial.adapt(self.dir / "fin", FINANCIAL["attribution"])["reasons"], ["rejected|admission_path_invalid:GF-M64"])

    def test_duplicate_or_malformed_entries_are_rejected(self):
        shutil.copytree(financial_case("passed"), self.dir / "fin")
        path = self.dir / "fin" / "summary.json"
        summary = json.loads(path.read_text())
        summary["gfmReplays"].append(dict(summary["gfmReplays"][0]))
        summary["gfmExperiments"].append({"experimentId": "GF-M17; rm -rf /", "status": "passed"})
        path.write_text(json.dumps(summary))
        reasons = financial.adapt(self.dir / "fin", FINANCIAL["attribution"])["reasons"]
        self.assertIn("rejected|summary_malformed:gfmReplays_duplicate", reasons)
        self.assertIn("rejected|summary_malformed:gfmExperiments", reasons)

    def test_browser_shape_errors(self):
        good = json.loads(browser_case("all-passed").read_text())
        cases = {
            "journey_inconsistent:a11y-structure": lambda s: s["journeys"][4].update(state="flaky"),
            "journey_inconsistent:comparison-outcome": lambda s: s["journeys"].append(dict(s["journeys"][3])),
            "summary_malformed:mode": lambda s: s.update(mode="production"),
            "summary_malformed:shape": lambda s: s.update(passed="yes"),
        }
        for reason, change in cases.items():
            with self.subTest(reason):
                summary = json.loads(json.dumps(good))
                change(summary)
                (self.dir / "summary.json").write_text(json.dumps(summary))
                result = browser.adapt(self.dir / "summary.json", BROWSER["attribution"])
                self.assertEqual(result["state"], "rejected")
                self.assertIn("rejected|" + reason, result["reasons"])

    def test_attribution_is_validated_before_reading(self):
        for adapt, target in ((financial.adapt, financial_case("passed")), (browser.adapt, browser_case("all-passed"))):
            with self.subTest(adapt.__module__), self.assertRaises(manifest.AttributionError):
                adapt(target, {**FINANCIAL["attribution"], "sha": "HEAD"})


class CommandLine(unittest.TestCase):
    def run_main(self, module, argv):
        with contextlib.redirect_stdout(io.StringIO()):
            return module.main(argv)

    def test_exit_codes(self):
        f = ["--repository", "GenerativeFinance/gefi", "--run-id", "49000000002", "--run-attempt", "1", "--job", "financial"]
        self.assertEqual(self.run_main(financial, ["--dir", str(financial_case("passed")), "--sha", FINANCIAL["attribution"]["sha"], *f]), 0)
        self.assertEqual(self.run_main(financial, ["--dir", str(financial_case("run-failed")), "--sha", FINANCIAL["attribution"]["sha"], *f]), 1)
        self.assertEqual(self.run_main(financial, ["--dir", str(financial_case("empty")), "--sha", FINANCIAL["attribution"]["sha"], *f]), 3)
        self.assertEqual(self.run_main(financial, ["--dir", str(financial_case("stale")), "--sha", FINANCIAL["attribution"]["sha"], *f]), 4)
        self.assertEqual(self.run_main(financial, ["--dir", str(financial_case("passed")), "--sha", "HEAD", *f]), 2)
        b = ["--sha", BROWSER["attribution"]["sha"], "--repository", "GenerativeFinance/gefi", "--run-id", "1", "--run-attempt", "1", "--job", "browser"]
        self.assertEqual(self.run_main(browser, ["--summary", str(browser_case("excluded-only-gap")), *b]), 3)


if __name__ == "__main__":
    unittest.main()
