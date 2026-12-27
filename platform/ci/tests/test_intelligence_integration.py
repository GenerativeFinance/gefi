"""#1609-#1611 integration: one job's evidence from manifest to adapters and assertions, and the review regressions.

Every expected value here is written by hand from the fixture files or from how unittest and the producers behave; none
is read back from the code under test. The three regression classes each fail on the code before this change:

- UnittestShapes: a documented failing test was dropped (compare() said passed), subtests and fixture errors were
  refused, and nothing compared the cases read with unittest's own closing counts;
- FinancialCoverage: a passed summary without its experiment, replay or admission lists, or with an experiment left
  out of them, was `passed`;
- ManifestRepository: a manifest attributed to another repository was `verified` when only the commit was expected.
"""
import contextlib
import io
import json
import os
from pathlib import Path
import shutil
import tempfile
import unittest
from unittest import mock

from intelligence import assertions, bundle, manifest
from intelligence.adapters import browser, financial
import run

FIXTURES = Path(__file__).resolve().parents[1] / "intelligence" / "fixtures"
REPO = "GenerativeFinance/gefi"
FIN_SHA = "8f29482d611ada50c0e7631a5637e79117ba4f94"  # sourceRevision of fixtures/financial/cases/passed/summary.json
ATTRIBUTION = {"repository": REPO, "sha": FIN_SHA, "run_id": "49000000123", "run_attempt": 2, "job": "financial",
               "job_id": "152000000123"}


def extract_unittest(raw, root="platform/ci/intelligence/fixtures/assertions"):
    return assertions.extract(raw, "unittest-verbose", "python", "python-ci-tests", ATTRIBUTION, root)


def outcomes(document):
    return {"/".join(record["path"]): (record["file"], record["outcome"]) for record in document["assertions"]}


def trailer(ran, final):
    return f"\n----------------------------------------------------------------------\nRan {ran} in 0.001s\n\n{final}\n"


class UnittestShapes(unittest.TestCase):
    ROOT = "platform/ci/intelligence/fixtures/assertions"

    def test_every_python_312_shape_is_read(self):
        document = extract_unittest((FIXTURES / "assertions" / "unittest-shapes.txt").read_bytes())
        shapes = f"{self.ROOT}/shapes_case.py"
        self.assertEqual(outcomes(document), {
            "Shapes/test_a_plain": (shapes, "passed"),
            "Shapes/test_b_documented_fail": (shapes, "failed"),
            "Shapes/test_c_documented_pass": (shapes, "passed"),
            "Shapes/test_d_subtests_pass": (shapes, "passed"),
            "Shapes/test_e_subtests_fail": (shapes, "failed"),
            "Shapes/test_f_skip": (shapes, "skipped"),
            "Shapes/test_g_expected_failure": (shapes, "skipped"),
            "Shapes/test_h_unexpected_success": (shapes, "failed"),
            "Shapes/test_i_prints_before_failing": (shapes, "failed"),
            "Shapes/test_j_error": (shapes, "failed"),
            "Shapes/test_k_subtest_skipped": (shapes, "skipped"),
            "BrokenClass/setUpClass": (shapes, "failed"),
            assertions.IMPORT_FAILURE: (f"{self.ROOT}/broken_import_case.py", "failed"),
        })
        self.assertEqual(assertions.compare(document)["verdict"], "failed")

    def test_a_documented_failure_is_not_dropped(self):
        raw = ("test_b (shapes_case.Shapes.test_b)\nA docstring. ... FAIL\n" + trailer("1 test", "FAILED (failures=1)")).encode()
        document = extract_unittest(raw)
        self.assertEqual([r["outcome"] for r in document["assertions"]], ["failed"])
        self.assertEqual(assertions.compare(document)["verdict"], "failed")

    def test_identities_do_not_depend_on_docstrings_or_subtests(self):
        plain = extract_unittest(("test_b (shapes_case.Shapes.test_b) ... ok\n" + trailer("1 test", "OK")).encode())
        documented = extract_unittest(("test_b (shapes_case.Shapes.test_b)\nDoc. ... ok\n" + trailer("1 test", "OK")).encode())
        self.assertEqual([r["id"] for r in plain["assertions"]], [r["id"] for r in documented["assertions"]])

    def test_a_test_that_prints_ok_and_fails_is_refused(self):
        raw = (FIXTURES / "assertions" / "unittest-spoofed.txt").read_bytes()
        self.assertIn(b"... ok\nFAIL", raw)  # the fixture really shows the printed word where the result goes
        with self.assertRaisesRegex(assertions.AssertionInputError, r"^unittest_count_mismatch:failures:1!=0$"):
            extract_unittest(raw)

    def test_disagreement_with_the_closing_counts_is_refused(self):
        good = "test_a (m.C.test_a) ... ok\ntest_b (m.C.test_b) ... FAIL\n"
        extract_unittest((good + trailer("2 tests", "FAILED (failures=1)")).encode())
        cases = {
            "no trailer": (good, r"^unittest_truncated:no_trailer$"),
            "fewer tests ran": (good + trailer("3 tests", "FAILED (failures=1)"), r"^unittest_count_mismatch:ran:3!=2$"),
            "trailer says OK": (good + trailer("2 tests", "OK"), r"^unittest_count_mismatch:failures:0!=1$"),
            "an injected passing case": ("test_x (m.C.test_x) ... ok\n" + good + trailer("2 tests", "FAILED (failures=1)"),
                                         r"^unittest_count_mismatch:ran:2!=3$"),
            "unknown trailer count": (good + trailer("2 tests", "FAILED (failures=1, flukes=2)"), r"^unittest_malformed:trailer"),
            "subtest of another test": ("test_a (m.C.test_a) ... \n  test_b (m.C.test_b) (i=1) ... FAIL\n"
                                        + trailer("1 test", "FAILED (failures=1)"), r"^unittest_malformed:subtest"),
            "header then nothing": ("test_a (m.C.test_a)\n" + trailer("1 test", "OK"), r"^unittest_malformed:docstring"),
        }
        for name, (text, error) in cases.items():
            with self.subTest(name), self.assertRaisesRegex(assertions.AssertionInputError, error):
                extract_unittest(text.encode())


class FinancialCoverage(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.dir)
        shutil.copytree(FIXTURES / "financial" / "cases" / "passed", self.dir, dirs_exist_ok=True)

    def adapt(self, mutate):
        summary = json.loads((self.dir / "summary.json").read_text())
        mutate(summary)
        (self.dir / "summary.json").write_text(json.dumps(summary))
        attribution = dict(ATTRIBUTION)
        result = financial.adapt(self.dir, attribution)
        return result["state"], result["reasons"]

    def test_the_unchanged_fixture_still_passes(self):
        self.assertEqual(self.adapt(lambda s: None), ("passed", []))

    def test_absent_lists_are_missing_evidence(self):
        self.assertEqual(self.adapt(lambda s: s.pop("gfmAdmissions")),
                         ("evidence_missing", ["evidence_missing|admission_entry_missing:GF-M17",
                                               "evidence_missing|admission_entry_missing:GF-M64",
                                               "evidence_missing|admission_entry_missing:GF-M88",
                                               "evidence_missing|summary_field_absent:gfmAdmissions"]))

    def test_absent_experiment_and_replay_lists_are_missing_evidence(self):
        state, reasons = self.adapt(lambda s: [s.pop(k) for k in ("gfmExperiments", "gfmReplays")])
        self.assertEqual((state, reasons), ("evidence_missing", ["evidence_missing|summary_field_absent:gfmExperiments",
                                                                  "evidence_missing|summary_field_absent:gfmReplays"]))

    def test_an_experiment_left_out_of_replays_or_admissions_is_missing_evidence(self):
        def drop_first_admission(summary):
            entry = summary["gfmAdmissions"].pop(0)
            (self.dir / entry["file"]).unlink()
        self.assertEqual(self.adapt(drop_first_admission), ("evidence_missing", ["evidence_missing|admission_entry_missing:GF-M17"]))

    def test_a_replay_left_out_is_missing_evidence(self):
        self.assertEqual(self.adapt(lambda s: s["gfmReplays"].pop(1)), ("evidence_missing", ["evidence_missing|replay_entry_missing:GF-M64"]))

    def test_no_admitted_experiment_is_missing_evidence(self):
        def empty(summary):
            for key in ("gfmExperiments", "gfmReplays", "gfmAdmissions"):
                summary[key] = []
        self.assertEqual(self.adapt(empty), ("evidence_missing", ["evidence_missing|experiments_empty"]))

    def test_a_replay_of_an_experiment_not_admitted_is_rejected(self):
        def extra(summary):
            summary["gfmReplays"].append(dict(summary["gfmReplays"][0], experimentId="GF-M99"))
        self.assertEqual(self.adapt(extra), ("rejected", ["rejected|summary_inconsistent:replay:GF-M99"]))


class ManifestRepository(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.dir)
        shutil.copytree(FIXTURES / "manifest" / "cases" / "valid", self.dir, dirs_exist_ok=True)
        self.sha = "1" * 40

    def test_a_commit_alone_is_not_enough(self):
        result = manifest.verify(self.dir, {"sha": self.sha})
        self.assertEqual(result["verdict"], "rejected")
        self.assertEqual([f["detail"] for f in result["findings"]], ["repository is required"])

    def test_a_fork_manifest_for_the_same_commit_is_rejected(self):
        original = json.loads((self.dir / manifest.MANIFEST_NAME).read_text())
        (self.dir / manifest.MANIFEST_NAME).unlink()
        fork = manifest.build(self.dir, "python", dict(original["attribution"], repository="someone/gefi"))
        (self.dir / manifest.MANIFEST_NAME).write_text(json.dumps(fork))
        result = manifest.verify(self.dir, {"sha": self.sha, "repository": REPO})
        self.assertEqual(result["verdict"], "rejected")
        self.assertIn({"code": "attribution_mismatch", "field": "repository"}, result["findings"])

    def test_the_command_line_requires_the_repository(self):
        with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit) as stop:
            manifest.main(["verify", "--dir", str(self.dir), "--sha", self.sha])
        self.assertEqual(stop.exception.code, 2)


class OneJob(unittest.TestCase):
    """A financial job directory: run.py's own lane report, the conformance output, a browser summary and raw unittest
    output, manifested and verified, then every document bound to that manifest."""

    def setUp(self):
        self.job = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.job)
        shutil.copytree(FIXTURES / "financial" / "cases" / "passed", self.job / "financial-conformance")
        browser_summary = json.loads((FIXTURES / "browser" / "cases" / "all-passed" / "summary.json").read_text())
        browser_summary["revision"] = FIN_SHA
        for journey in browser_summary["journeys"]:
            if journey.get("revision") is not None:
                journey["revision"] = FIN_SHA
        (self.job / "browser").mkdir()
        (self.job / "browser" / "summary.json").write_text(json.dumps(browser_summary, indent=2))
        (self.job / "evidence").mkdir()
        shutil.copy(FIXTURES / "assertions" / "unittest-shapes.txt", self.job / "evidence" / "unittest.txt")
        self.write_lane_report()
        written = manifest.build(self.job, "financial", ATTRIBUTION)
        (self.job / manifest.MANIFEST_NAME).write_text(json.dumps(written, indent=2, sort_keys=True))

    def write_lane_report(self):
        env = {"GITHUB_RUN_ID": ATTRIBUTION["run_id"], "GITHUB_RUN_ATTEMPT": str(ATTRIBUTION["run_attempt"]),
               "GITHUB_JOB": ATTRIBUTION["job"], "CI_CHECK_RUN_ID": ATTRIBUTION["job_id"]}
        identity = {"revision": FIN_SHA, "dirty": False, "source_sha256": "a" * 64, "runtimes": {"python": "3.12.14"}}
        checks = [{"name": "financial-conformance", "status": "passed", "exit_code": 0, "counts": run.counts(3, 3)}]
        with mock.patch.dict(os.environ, env), mock.patch.object(run, "RESULTS", self.job), \
                mock.patch.object(run, "identity", return_value=identity), contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(run.write_report("financial", checks), 0)
        self.lane_report = json.loads((self.job / "financial.json").read_text())

    def verify(self):
        return manifest.verify(self.job, {key: ATTRIBUTION[key] for key in ("repository", "sha", "run_id", "run_attempt", "job")})

    def documents(self):
        return {
            "financial": financial.adapt(self.job / "financial-conformance", ATTRIBUTION),
            "browser": browser.adapt(self.job / "browser" / "summary.json", ATTRIBUTION),
            "assertions": assertions.extract((self.job / "evidence" / "unittest.txt").read_bytes(), "unittest-verbose",
                                             "python", "python-ci-tests", ATTRIBUTION, "platform/ci/intelligence/fixtures/assertions"),
        }

    def bind_all(self, verification, documents, lane_report=None):
        return {
            "financial": bundle.bind(verification, documents["financial"], base="financial-conformance",
                                     lane_report=self.lane_report if lane_report is None else lane_report),
            "browser": bundle.bind(verification, documents["browser"], base="browser"),
            "assertions": bundle.bind(verification, documents["assertions"], source_path="evidence/unittest.txt"),
        }

    def test_everything_binds_and_keeps_its_own_outcome(self):
        # The lane report is run.py's, and carries #1223's digest of the summary it was written with.
        self.assertEqual(self.lane_report["producer"]["run_attempt"], "2")
        self.assertEqual(self.lane_report["summary_sha256"],
                         __import__("hashlib").sha256((self.job / "financial-conformance" / "summary.json").read_bytes()).hexdigest())
        verification = self.verify()
        self.assertEqual((verification["verdict"], verification["findings"]), ("verified", []))
        documents = self.documents()
        self.assertEqual(documents["financial"]["state"], "passed")
        self.assertEqual(documents["browser"]["state"], "passed")
        self.assertEqual(assertions.compare(documents["assertions"])["verdict"], "failed")  # bound, and still failing
        for name, result in self.bind_all(verification, documents).items():
            with self.subTest(name):
                self.assertEqual((result["verdict"], result["findings"]), ("bound", []))
                self.assertEqual(result["manifest_sha256"], verification["manifest_sha256"])

    def test_a_summary_edited_after_the_manifest_binds_nothing(self):
        summary = self.job / "financial-conformance" / "summary.json"
        summary.write_bytes(summary.read_bytes() + b" ")
        verification = self.verify()
        self.assertEqual(verification["verdict"], "rejected")
        self.assertIn({"code": "digest_mismatch", "path": "financial-conformance/summary.json"}, verification["findings"])
        results = self.bind_all(verification, self.documents())
        self.assertEqual({name: r["verdict"] for name, r in results.items()},
                         {"financial": "rejected", "browser": "rejected", "assertions": "rejected"})

    def test_a_document_from_another_attempt_is_rejected(self):
        verification = self.verify()
        earlier = dict(ATTRIBUTION, run_attempt=1)
        document = browser.adapt(self.job / "browser" / "summary.json", earlier)
        self.assertEqual(document["state"], "passed")  # the adapter alone cannot tell
        result = bundle.bind(verification, document, base="browser")
        self.assertEqual((result["verdict"], result["findings"]),
                         ("rejected", [{"code": "attribution_mismatch", "field": "run_attempt"}]))

    def test_a_document_from_another_workflow_is_rejected_when_both_name_one(self):
        from intelligence import bundle as binder
        document = {"schema": "gefi-ci-evidence/v1", "adapter": "browser-journeys", "source": {"path": "a", "sha256": "0" * 64, "bytes": 1},
                    "attribution": {"repository": "o/r", "sha": "1" * 40, "run_id": "1", "run_attempt": 1, "job": "j",
                                    "workflow": ".github/workflows/a.yml"}}
        verified = {"verdict": "verified", "attribution": dict(document["attribution"]),
                    "artifacts": [{"path": "a", "sha256": "0" * 64, "bytes": 1}]}
        self.assertEqual(binder.bind(verified, document)["verdict"], "bound")
        verified["attribution"]["workflow"] = ".github/workflows/b.yml"
        result = binder.bind(verified, document)
        self.assertEqual((result["verdict"], result["findings"]),
                         ("rejected", [{"code": "attribution_mismatch", "field": "workflow"}]))
        del verified["attribution"]["workflow"]  # a retained v1 manifest names none
        self.assertEqual(binder.bind(verified, document)["verdict"], "bound")

    def test_a_document_read_outside_the_manifest_is_rejected(self):
        outside = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, outside)
        summary = json.loads((self.job / "browser" / "summary.json").read_text())
        summary["journeys"][0]["detail"] = "different bytes, same verdict"
        (outside / "summary.json").write_text(json.dumps(summary))
        document = browser.adapt(outside / "summary.json", ATTRIBUTION)
        self.assertEqual(document["state"], "passed")
        result = bundle.bind(self.verify(), document, base="browser")
        self.assertEqual((result["verdict"], result["findings"]),
                         ("rejected", [{"code": "source_digest_mismatch", "path": "browser/summary.json"}]))
        result = bundle.bind(self.verify(), document, base="elsewhere")
        self.assertEqual(result["findings"], [{"code": "source_unlisted", "path": "elsewhere/summary.json"}])

    def test_the_lane_report_must_name_the_summary_the_adapter_read(self):
        verification = self.verify()
        stale = dict(self.lane_report, summary_sha256="0" * 64)
        result = bundle.bind(verification, self.documents()["financial"], base="financial-conformance", lane_report=stale)
        self.assertEqual((result["verdict"], result["findings"]), ("rejected", [{"code": "lane_report_summary_mismatch"}]))

    def test_no_manifest_is_never_bound(self):
        (self.job / manifest.MANIFEST_NAME).unlink()
        verification = self.verify()
        self.assertEqual(verification["verdict"], "evidence_missing")
        for name, result in self.bind_all(verification, self.documents()).items():
            with self.subTest(name):
                self.assertEqual(result["verdict"], "evidence_missing")
                self.assertEqual(result["findings"], [{"code": "manifest_evidence_missing"}])

    def test_a_document_without_a_source_is_missing_evidence(self):
        document = browser.adapt(self.job / "browser" / "absent.json", ATTRIBUTION)
        self.assertEqual(document["state"], "evidence_missing")
        result = bundle.bind(self.verify(), document, base="browser")
        self.assertEqual((result["verdict"], result["findings"]), ("evidence_missing", [{"code": "source_absent"}]))

    def test_unbindable_input_is_refused(self):
        verification = self.verify()
        with self.assertRaisesRegex(ValueError, "^source_path_required"):
            bundle.bind(verification, self.documents()["assertions"])
        with self.assertRaisesRegex(ValueError, "^document_schema_unsupported"):
            bundle.bind(verification, {"schema": "something-else/v1"})
        with self.assertRaisesRegex(ValueError, "^base_invalid"):
            bundle.bind(verification, self.documents()["browser"], base="../browser")
        traversal = dict(self.documents()["browser"], source={"path": "../financial.json", "sha256": "0" * 64, "bytes": 1})
        result = bundle.bind(verification, traversal, base="browser")
        self.assertEqual(result["findings"], [{"code": "source_path_invalid", "path": "../financial.json"}])


if __name__ == "__main__":
    unittest.main()
