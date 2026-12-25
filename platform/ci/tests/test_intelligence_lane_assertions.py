"""Per-assertion documents from the reporter output a lane kept (#1610, #1611)."""
import contextlib
import hashlib
import io
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

import run
from aggregate import MEASURED
from intelligence import lane_assertions, manifest
from intelligence.publish import publish
from test_intelligence_publish import ATTRIBUTION, ENV, IDENTITY

GROUP = "python-ci-tests"
SUITE = '''import unittest
class Case(unittest.TestCase):
    def test_one(self): self.assertEqual(1, 1)
    def test_two(self): self.assertEqual({two}, 2)
    @unittest.skip("not here")
    def test_three(self): pass
'''


def vitest(path, **outcomes):
    rows = [{"ancestorTitles": ["suite"], "title": name, "fullName": f"suite {name}", "status": status}
            for name, status in outcomes.items()]
    return json.dumps({"testResults": [{"name": str(path), "status": "passed", "assertionResults": rows}]})


class LaneAssertions(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name).resolve()
        self.platform = self.root / "platform"
        self.results = self.platform / "ci-results"
        self.folder = self.platform / "ci/tests"
        self.folder.mkdir(parents=True)
        for target, value in (("RESULTS", self.results), ("ROOT", self.platform), ("SOURCES", self.results / "assertion-sources")):
            replaced = patch.object(run, target, value)
            replaced.start()
            self.addCleanup(replaced.stop)

    def suite(self, two="2"):
        """A real unittest run through the lane's own runner, kept by the lane's own helper."""
        (self.folder / "test_sample.py").write_text(SUITE.format(two=two))
        log = []
        with contextlib.redirect_stdout(io.StringIO()):
            code, value = run.run_python_suite(self.folder, "test_*.py", log=log)
            run.retain_source("python", GROUP, "unittest-verbose", "".join(log), self.folder)
        return {"name": GROUP, "status": run.test_status(code, value), "exit_code": code, "counts": value}

    def collect(self, *checks, lane="python", groups=(GROUP,)):
        return lane_assertions.collect(self.results, lane, groups, {"checks": list(checks)}, ATTRIBUTION)

    def reason(self, *checks, **options):
        index, files = self.collect(*checks, **options)
        self.assertEqual(files, {})
        self.assertFalse(index["complete"])
        (state,) = index["checks"].values()
        self.assertEqual(state["state"], "refused")
        return state["reason"]

    def test_what_a_test_prints_stays_before_the_closing_lines(self):
        with patch.dict(globals(), SUITE=SUITE.replace("self.assertEqual(1, 1)", "print('said by a test')")), \
                patch.dict(os.environ):
            os.environ.pop("PYTHONUNBUFFERED", None)  # hosted runners do not set it, and it would hide the defect
            check = self.suite()
        raw = next(self.results.rglob("*.raw")).read_text()
        self.assertLess(raw.index("said by a test"), raw.index("Ran 3 tests"))
        index, _ = self.collect(check)
        self.assertEqual(index["checks"][GROUP]["state"], "extracted")

    def test_real_suite_becomes_attributed_assertions(self):
        index, files = self.collect(self.suite())
        self.assertTrue(index["complete"])
        document = files[f"assertions/{GROUP}.run.json"]
        self.assertEqual(document["attribution"], ATTRIBUTION)
        self.assertEqual({tuple(r["path"]): (r["file"], r["outcome"]) for r in document["assertions"]}, {
            ("Case", "test_one"): ("platform/ci/tests/test_sample.py", "passed"),
            ("Case", "test_two"): ("platform/ci/tests/test_sample.py", "passed"),
            ("Case", "test_three"): ("platform/ci/tests/test_sample.py", "skipped")})

    def test_a_failed_case_stays_failed(self):
        _, files = self.collect(self.suite(two="3"))
        outcomes = {r["path"][-1]: r["outcome"] for r in files[f"assertions/{GROUP}.run.json"]["assertions"]}
        self.assertEqual(outcomes, {"test_one": "passed", "test_two": "failed", "test_three": "skipped"})

    def test_a_check_without_a_source_is_named_and_never_complete(self):
        index, files = self.collect({"name": GROUP, "status": "passed", "counts": run.counts(1, 1)})
        self.assertEqual((index["checks"], index["complete"], files), ({GROUP: {"state": "not_retained"}}, False, {}))
        self.assertFalse(self.collect(groups=())[0]["complete"])

    def test_counts_that_disagree_with_the_lane_report_are_refused(self):
        check = self.suite()
        for key in ("collected", "passed", "skipped", "failed"):
            with self.subTest(key):
                self.assertEqual(self.reason({**check, "counts": {**check["counts"], key: check["counts"][key] + 1}}),
                                 "count_mismatch")
        self.assertEqual(self.reason({**check, "counts": None}), "lane_counts_missing")
        self.assertEqual(self.reason(), "lane_counts_missing")

    def test_failed_source_cannot_stand_for_a_passed_check(self):
        check = self.suite(two="3")
        self.assertEqual(self.reason({**check, "status": "passed"} | {"counts": run.counts(3, 2, 0, 1)}), "count_mismatch")

    def test_altered_source_is_refused(self):
        check = self.suite()
        raw = self.results / "assertion-sources/python" / f"{GROUP}.run.raw"
        raw.write_bytes(raw.read_bytes().replace(b"skipped", b"ignored"))
        self.assertEqual(self.reason(check), "source_digest_mismatch")
        raw.unlink()
        self.assertEqual(self.reason(check), "source_missing_or_unsafe")

    def test_malformed_descriptors_are_refused(self):
        check = self.suite()
        path = self.results / "assertion-sources/python" / f"{GROUP}.run.json"
        good = json.loads(path.read_text())
        for text in ("", "[]", "{}", "[" * 5000, json.dumps({**good, "extra": 1}), json.dumps({**good, "root": 5}),
                     json.dumps({**good, "file": []})):
            with self.subTest(text[:40]):
                path.write_text(text)
                self.assertEqual(self.reason(check), "descriptor_malformed")
        path.write_text(json.dumps({**good, "group": "python-evaluation-tests"}))
        self.assertEqual(self.reason(check), "descriptor_group_mismatch")
        path.write_text(json.dumps({**good, "root": "../outside"}))
        self.assertEqual(self.reason(check), "extract_refused:root_invalid")

    def test_reason_never_quotes_test_output_and_secret_like_titles_are_withheld(self):
        token = "ghp_" + "a1B2" * 9
        file = self.platform / "packages/calc/a.test.ts"
        for raw, expected in ((vitest(file, **{token: "passed"}), "title_secret_like"),
                              (vitest(file, **{"case": token}), "extract_refused:vitest_status_unknown")):
            run.retain_source("typescript", "typescript-calc", "vitest-json", raw, self.platform / "packages/calc")
            index, files = self.collect({"name": "typescript-calc", "status": "passed", "counts": run.counts(1, 1)},
                                        lane="typescript", groups=("typescript-calc",))
            self.assertEqual(index["checks"]["typescript-calc"]["reason"], expected)
            self.assertNotIn(token, json.dumps([index, files]))

    def test_phases_follow_the_lane_rule_and_must_name_the_same_cases(self):
        name, file = "postgres-cash", self.platform / "packages/db/tests/cash-runs.test.ts"

        def phases(writer, reader):
            for phase, rows in (("run", writer), ("restore", reader)):
                run.retain_source("typescript", name, "vitest-json", vitest(file, **rows), self.platform, phase=phase)
            return self.collect({"name": name, "status": "passed", "counts": run.counts(2, 2)}, lane="typescript", groups=(name,))
        index, files = phases({"write": "passed", "read": "skipped"}, {"write": "skipped", "read": "passed"})
        self.assertEqual((index["checks"][name]["state"], len(files)), ("extracted", 2))
        index, files = phases({"write": "passed", "read": "passed"}, {"write": "skipped", "read": "passed"})
        self.assertEqual((index["checks"][name]["reason"], files), ("count_mismatch", {}))
        index, files = phases({"write": "passed", "read": "passed"}, {"write": "passed"})
        self.assertEqual((index["checks"][name]["reason"], files), ("phase_inventory_mismatch", {}))

    def test_the_financial_lane_keeps_each_helper_suite(self):
        tap = ("TAP version 13\n# Subtest: sums\nok 1 - sums\n1..1\n# tests 1\n# suites 0\n# pass 1\n# fail 0\n"
               "# cancelled 0\n# skipped 0\n# todo 0\n")
        said = "test_a (test_financial_owner_evidence.T.test_a) ... ok\n\n" + "-" * 70 + "\nRan 1 test in 0.001s\n\nOK\n"

        def python_suite(*_, log):
            log.append(said)
            return 0, run.counts(1, 1)
        reports = []
        with patch.object(run, "execute", return_value=(0, tap)), patch.object(run, "run_python_suite", python_suite), \
                patch.object(run, "write_report", lambda lane, checks: reports.append(checks)), \
                patch.object(run.subprocess, "check_output", return_value="a" * 40), \
                contextlib.redirect_stdout(io.StringIO()):
            run.financial()
        groups = {"financial-owner-evidence-tests", *(f"{name}-tests" for name in run.FINANCIAL_HELPER_SUITES)}
        index, _ = lane_assertions.collect(self.results, "financial", groups, {"checks": reports[0]}, ATTRIBUTION)
        self.assertEqual({state["state"] for state in index["checks"].values()}, {"extracted"})
        self.assertTrue(index["complete"])

    def test_symlinked_sources_are_refused(self):
        check = self.suite()
        real = self.results / "assertion-sources"
        real.rename(self.root / "elsewhere")
        real.symlink_to(self.root / "elsewhere")
        self.assertEqual(self.reason(check), "source_missing_or_unsafe")

    def test_keeping_a_source_never_raises(self):
        (self.folder / "test_sample.py").write_text("")
        with contextlib.redirect_stdout(io.StringIO()) as said:
            run.retain_source("python", GROUP, "unittest-verbose", self.root / "absent", self.folder)
            run.retain_source("python", GROUP, "unittest-verbose", "x", self.root.parent)
            run.retain_source("python", GROUP, "unittest-verbose", None, self.folder)
            with patch.object(run, "SOURCES", self.folder / "test_sample.py" / "blocked"):
                run.retain_source("python", GROUP, "unittest-verbose", "x", self.folder)
        self.assertEqual(said.getvalue().count("assertion source not kept"), 4)

    def test_only_a_running_lane_keeps_sources(self):
        with patch.object(run, "SOURCES", None):
            self.suite()
        self.assertFalse(self.results.exists())

    def test_the_web_suite_is_attributed_to_the_file_that_ran_each_case(self):
        web = self.platform / "apps/web"
        web.mkdir(parents=True)
        (web / "package.json").write_text(json.dumps({"scripts": {"test": "node --test *.test.mjs"}}))
        (web / "shared.mjs").write_text("import {test} from 'node:test'; export const shared=()=>test('shared',()=>{});")
        head = "import {describe,it,test} from 'node:test'; import {shared} from './shared.mjs'; shared();"
        (web / "a.test.mjs").write_text(head + "describe('g',{concurrency:true},()=>{it('slow',()=>new Promise(r=>setTimeout(r,60)));it('fast',()=>{});});")
        (web / "b.test.mjs").write_text(head + "test('parent',async t=>{await t.test('child',()=>{});});test('bad',()=>{BAD});")

        def outcomes(body):
            (web / "b.test.mjs").write_text((head + "test('parent',async t=>{await t.test('child',()=>{});});test('bad',()=>{BAD});").replace("BAD", body))
            with contextlib.redirect_stdout(io.StringIO()):
                check = run.web_check(web)
            index, files = self.collect(check, lane="typescript", groups=("web-tests",))
            self.assertTrue(index["complete"], index)
            return check["status"], {(Path(r["file"]).name, *r["path"]): r["outcome"] for r in files["assertions/web-tests.run.json"]["assertions"]}
        names = {("a.test.mjs", "shared"), ("a.test.mjs", "g", "slow"), ("a.test.mjs", "g", "fast"), ("b.test.mjs", "shared"),
                 ("b.test.mjs", "parent"), ("b.test.mjs", "parent", "child"), ("b.test.mjs", "bad")}
        self.assertEqual(outcomes(""), ("passed", dict.fromkeys(names, "passed")))
        self.assertEqual(outcomes("throw Error('x')"), ("failed", {**dict.fromkeys(names, "passed"), ("b.test.mjs", "bad"): "failed"}))

    def test_a_broken_record_writer_does_not_change_the_web_check(self):
        web = self.platform / "apps/web"
        web.mkdir(parents=True)
        (web / "package.json").write_text(json.dumps({"scripts": {"test": "node --test *.test.mjs"}}))
        (web / "a.test.mjs").write_text("import {test} from 'node:test'; test('one',()=>{});")
        with contextlib.redirect_stdout(io.StringIO()):
            expected = run.web_check(web)
            with patch.object(run, "retain_source", side_effect=lambda *a, **k: None):
                self.assertEqual(run.web_check(web), expected)
        self.assertEqual((expected["status"], expected["passed_by_file"]), ("passed", {"a.test.mjs": 1}))

    def test_the_rust_lane_keeps_each_crate(self):
        reports = []

        def execute(command, *_, **__):
            if command[:2] != ["cargo", "test"]:
                return 0, ""
            service = next(name for name, crate in run.rust_targets.CRATES.items() if crate["manifest"] in command)
            return 0, "".join(f"     Running {target} (target/debug/deps/x-1)\n\nrunning 1 test\ntest m::t{n} ... ok\n\n"
                              "test result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s\n\n"
                              for n, target in enumerate(run.rust_targets.CRATES[service]["targets"]))
        with patch.object(run, "execute", side_effect=execute), \
                patch.object(run, "write_report", lambda lane, checks: reports.append(checks)):
            run.rust()
        index, files = self.collect(*reports[0], lane="rust", groups=MEASURED["rust"])
        self.assertTrue(index["complete"], index)
        self.assertEqual({r["file"] for r in files["assertions/zk-verifier-tests.run.json"]["assertions"]},
                         {f"platform/services/zk-verifier/{name}" for name in ("src/lib.rs", "src/main.rs", "tests/linux_observation_sequence.rs")})

    def test_a_lane_starts_without_an_earlier_runs_sources(self):
        self.suite()
        with patch.object(sys, "argv", ["run.py", "python"]), patch.object(run, "python_tests", return_value=0):
            self.assertEqual(run.main(), 0)
        self.assertFalse((self.results / "assertion-sources/python").exists())

    def test_publication_carries_documents_but_no_raw_output(self):
        check = self.suite()
        checks = [check if name == GROUP else {"name": name, "status": "passed", "counts": run.counts(1, 1), "exit_code": 0}
                  for name in sorted(MEASURED["python"])]
        with patch.dict(os.environ, ENV, clear=True), patch.object(run, "identity", return_value=IDENTITY), \
                contextlib.redirect_stdout(io.StringIO()):
            run.write_report("python", checks)
        output = self.root / "bundle"
        receipt = publish(self.results, output, "python", ATTRIBUTION)
        self.assertEqual(manifest.verify(output, ATTRIBUTION)["verdict"], "verified")
        listed = {item["path"]: item["sha256"] for item in receipt["artifacts"]}
        name = f"assertions/{GROUP}.run.json"
        self.assertEqual(listed[name], hashlib.sha256((output / name).read_bytes()).hexdigest())
        self.assertFalse(any(path.endswith(".raw") for path in listed))
        index = json.loads((output / "assertions.json").read_text())
        self.assertFalse(index["complete"])
        self.assertEqual({k for k, v in index["checks"].items() if v["state"] == "extracted"}, {GROUP})


if __name__ == "__main__":
    unittest.main()
