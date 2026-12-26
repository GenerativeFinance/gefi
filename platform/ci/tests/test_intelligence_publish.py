"""Read back the CI intelligence bundle against normal lane writer output and known provenance."""

import contextlib
import hashlib
import io
import json
import os
from pathlib import Path
import re
import tempfile
import unittest
from unittest.mock import patch

import run
from aggregate import BASE_LANES, MEASURED
from intelligence import manifest
from intelligence.isolation import required_artifacts
from intelligence.publish import publish

SHA = "1" * 40
ENV = {
    "GITHUB_REPOSITORY": "GenerativeFinance/gefi",
    "GITHUB_SHA": SHA,
    "GITHUB_RUN_ID": "9007199254740993",
    "GITHUB_RUN_ATTEMPT": "2",
    "GITHUB_JOB": "python",
    "GITHUB_WORKFLOW_REF": "GenerativeFinance/gefi/.github/workflows/platform-ci.yml@refs/heads/main",
    "CI_JOB_ID": "123456789",
}
ATTRIBUTION = manifest.attribution_from_env({**ENV, "CI_CHECK_RUN_ID": ENV["CI_JOB_ID"]})
IDENTITY = {"revision": SHA, "dirty": False, "source_sha256": "2" * 64, "runtimes": {"python": "fixture"}}
PASS = {"collected": 1, "passed": 1, "failed": 0, "skipped": 0}


class Publication(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        root = Path(temporary.name)
        self.source = root / "ci-results"
        self.output = root / "bundle"

    def write(self, checks, identity=IDENTITY, lane="python"):
        with patch.dict(os.environ, {**ENV, "GITHUB_JOB": lane}, clear=True), patch.object(run, "identity", return_value=identity), \
                patch.object(run, "RESULTS", self.source), contextlib.redirect_stdout(io.StringIO()):
            return run.write_report(lane, checks)

    def read(self, name):
        return json.loads((self.output / name).read_bytes())


class NormalizedPublication(Publication):
    def test_regular_lane_writer_bytes_and_receipts_verify(self):
        checks = [
            {"name": name, "status": "passed", "counts": PASS, "exit_code": 0}
            for name in sorted(MEASURED["python"])
        ]
        self.assertEqual(self.write(checks), 0)
        (self.source / "raw.log").write_text("not a normalized result")
        source_bytes = (self.source / "python.json").read_bytes()
        receipt = publish(self.source, self.output, "python", ATTRIBUTION)
        self.assertEqual((self.output / "python.json").read_bytes(), source_bytes)
        self.assertEqual(self.read("python.json")["producer"]["job_id"], ENV["CI_JOB_ID"])
        self.assertEqual(receipt["attribution"], ATTRIBUTION)
        self.assertEqual(set(path.name for path in self.output.iterdir()),
                         {"artifact-manifest.json", "assertions.json", "python.json", "coverage.json", "failure-fingerprints.json"})
        for item in receipt["artifacts"]:
            data = (self.output / item["path"]).read_bytes()
            self.assertEqual((item["sha256"], item["bytes"]), (hashlib.sha256(data).hexdigest(), len(data)))
        self.assertEqual(manifest.verify(self.output, ATTRIBUTION)["verdict"], "verified")
        self.assertTrue(self.read("coverage.json")["complete"])
        self.assertEqual(self.read("failure-fingerprints.json"), [])

        with self.assertRaisesRegex(ValueError, "output_already_exists"):
            publish(self.source, self.output, "python", ATTRIBUTION)
        (self.output / "coverage.json").write_text("{}")
        self.assertEqual(manifest.verify(self.output, ATTRIBUTION)["verdict"], "rejected")

    def test_failed_lane_is_attributable_without_counting_absent_or_skipped_checks(self):
        self.assertEqual(self.write([
            {"name": "python-ci-tests", "status": "failed", "reason": "test_failed: fixture"},
            {"name": "python-service-contract-tests", "status": "passed", "counts": None},
            {"name": "python-evaluation-tests", "status": "passed",
             "counts": {"collected": 2, "passed": 0, "failed": 0, "skipped": 2}},
            {"name": "python-relative-value-model-tests", "status": "passed", "exit_code": 2, "counts": PASS},
            {"name": "python-quant-engine-tests", "status": "passed",
             "counts": {"collected": 2, "passed": 1, "failed": 0, "skipped": 1}},
        ]), 1)
        publish(self.source, self.output, "python", ATTRIBUTION)
        coverage = self.read("coverage.json")
        self.assertFalse(coverage["complete"])
        states = {item["check"]: item["state"] for item in coverage["entries"]}
        self.assertEqual(states["python-ci-tests"], "not_passed")
        self.assertEqual(states["python-evaluation-tests"], "empty")
        self.assertEqual(states["python-service-contract-tests"], "missing")
        self.assertEqual(states["python-relative-value-model-tests"], "not_passed")
        self.assertEqual(states["python-quant-engine-tests"], "not_passed")
        fingerprints = self.read("failure-fingerprints.json")
        self.assertEqual(len(fingerprints), 1)
        self.assertEqual(fingerprints[0]["report_sha256"], hashlib.sha256((self.source / "python.json").read_bytes()).hexdigest())
        self.assertEqual(fingerprints[0]["producer"]["run_id"], ENV["GITHUB_RUN_ID"])
        self.assertEqual(manifest.verify(self.output, ATTRIBUTION)["verdict"], "verified")

    def test_missing_wrong_attempt_wrong_job_id_and_dirty_report_publish_nothing(self):
        with self.assertRaisesRegex(ValueError, "normalized_report_missing"):
            publish(self.source, self.output, "python", ATTRIBUTION)
        checks = [{"name": "python-ci-tests", "status": "passed", "counts": PASS}]
        self.write(checks)
        for attribution, message in (
            ({**ATTRIBUTION, "run_attempt": 1}, "producer_mismatch"),
            ({**ATTRIBUTION, "job_id": "123456780"}, "producer_job_id_mismatch"),
            ({**ATTRIBUTION, "job": "typescript"}, "lane_job_mismatch"),
        ):
            with self.subTest(attribution=attribution), self.assertRaisesRegex(ValueError, message):
                publish(self.source, self.output, "python", attribution)
            self.assertFalse(self.output.exists())
        self.write(checks, {**IDENTITY, "dirty": True})
        with self.assertRaisesRegex(ValueError, "lane_report_mismatch"):
            publish(self.source, self.output, "python", ATTRIBUTION)
        self.assertFalse(self.output.exists())


class FinancialPublication(Publication):
    ATTRIBUTION = {**ATTRIBUTION, "job": "financial"}

    def lane(self):
        self.write([{"name": "financial-typescript", "status": "passed", "counts": PASS, "exit_code": 0}], lane="financial")
        folder = self.source / "financial-conformance"
        folder.mkdir()
        return folder

    def test_the_conformance_record_is_bound_to_the_job_and_names_its_files(self):
        raw = json.dumps({"status": "failed", "stage": "typescript", "sourceRevision": SHA}).encode()
        (self.lane() / "summary.json").write_bytes(raw)
        publish(self.source, self.output, "financial", self.ATTRIBUTION)
        record = self.read("financial-conformance.json")
        self.assertEqual((record["state"], record["attribution"]), ("failed", self.ATTRIBUTION))
        self.assertEqual(record["source"]["summary"]["sha256"], hashlib.sha256(raw).hexdigest())
        self.assertFalse((self.output / "summary.json").exists())
        self.assertEqual(manifest.verify(self.output, self.ATTRIBUTION)["verdict"], "verified")

    def test_absent_stale_or_malformed_evidence_is_recorded_and_never_passes(self):
        folder = self.lane()
        for number, (raw, state) in enumerate(((None, "evidence_missing"), (b"{", "rejected"),
                (json.dumps({"status": "failed", "stage": "x", "sourceRevision": "3" * 40}).encode(), "rejected"))):
            with self.subTest(raw=raw):
                if raw is not None:
                    (folder / "summary.json").write_bytes(raw)
                self.output = self.output.with_name(f"bundle-{number}")
                publish(self.source, self.output, "financial", self.ATTRIBUTION)
                self.assertEqual(self.read("financial-conformance.json")["state"], state)


class WorkflowSidecar(unittest.TestCase):
    def test_required_download_excludes_every_intelligence_sidecar(self):
        workflow = (run.ROOT.parent / ".github/workflows/platform-ci.yml").read_text()
        self.assertEqual(required_artifacts(workflow),
                         {f"platform-{lane}" for lane in (*BASE_LANES, "changes", "containers", "financial")})

    def test_wildcard_required_download_is_refused_by_the_isolation_check(self):
        workflow = (run.ROOT.parent / ".github/workflows/platform-ci.yml").read_text()
        allowed = "platform-{typescript,python,rust,contracts,changes,containers,financial}"
        with self.assertRaisesRegex(ValueError, "^required_download_must_allowlist_artifacts$"):
            required_artifacts(workflow.replace(allowed, "platform-*"))
        with self.assertRaisesRegex(ValueError, "^required_download_includes_sidecar$"):
            required_artifacts(workflow.replace(allowed, allowed.replace("rust", "rust,intelligence-rust")))
        # A later download into the same directory is checked too, and one with no selector takes every artifact.
        for step in ("          pattern: '*-attempt-1'\n", ""):
            extra = ("      - uses: actions/download-artifact@0 # v0\n        with:\n" + step
                     + "          path: platform/ci-results\n      - name: Require actual successful jobs")
            with self.assertRaisesRegex(ValueError, "^required_download_must_allowlist_artifacts$"):
                required_artifacts(workflow.replace("      - name: Require actual successful jobs", extra))

    def test_base_lanes_upload_sidecars_without_changing_normalized_artifact_paths(self):
        workflow = (run.ROOT.parent / ".github/workflows/platform-ci.yml").read_text()
        from intelligence.publish import LANES
        self.assertEqual(LANES, (*BASE_LANES, "financial"))
        for lane in LANES:
            with self.subTest(lane=lane):
                start = workflow.index(f"  {lane}:\n")
                end = workflow.index("\n  ", workflow.index("retention-days: 7", start) + len("retention-days: 7"))
                normal = workflow[start:end]
                self.assertIn(f"name: platform-{lane}\n", normal)
                self.assertIn(f"platform/ci-results/{lane}.json\n", normal)
                self.assertNotIn("intelligence.publish", normal)
                self.assertIn(f"intelligence.publish --lane {lane}", workflow)
                self.assertIn(f"platform-intelligence-{lane}-attempt-", workflow)
        self.assertEqual(workflow.count("steps.intelligence.outcome == 'success'"), len(LANES))
        steps = workflow.split("      - name: Stage CI intelligence evidence (informational)\n")[1:]
        self.assertEqual(len(steps), len(LANES))
        for step in steps:  # neither the staging step nor its upload can fail a job
            self.assertEqual(step[:step.index("retention-days: 7")].count("        continue-on-error: true\n"), 2)

    def test_required_downloads_each_lane_report_once_and_no_sidecar(self):
        """#1223: after a rerun, a sidecar of the failed attempt replaced the passing report on #1928."""
        workflow = (run.ROOT.parent / ".github/workflows/platform-ci.yml").read_text()
        steps = re.split(r"\n      - ", workflow)
        merged = [step for step in steps if "download-artifact@" in step and "merge-multiple: true" in step]
        self.assertEqual(len(merged), 1)
        names = re.search(r"\n +pattern: platform-\{([a-z,]+)\}\n", merged[0]).group(1).split(",")  # no wildcard
        writers = {}
        for step in steps:
            name = re.search(r"upload-artifact@[\s\S]*?\n +name: (platform-\S+)", step)
            if name and name.group(1) != "platform-required":
                writers[name.group(1)] = re.findall(r"platform/ci-results/\S+", step)
        lanes = {name.removeprefix("platform-") for name in writers if not name.startswith("platform-intelligence-")}
        self.assertEqual(sorted(names), sorted(lanes))
        paths = [path for lane in names for path in writers[f"platform-{lane}"]]
        self.assertEqual(len(paths), len(set(paths)), "two artifacts would write the same file")
        for lane in names:
            self.assertIn(f"platform/ci-results/{lane}.json", writers[f"platform-{lane}"])
