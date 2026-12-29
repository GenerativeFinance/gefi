"""#1286: SBOM and scan of the images the container smoke built.

A stand-in `docker` serves the committed synthetic API image and prepared Trivy reports, so nothing is pulled, built or scanned. The
inventory, the SBOM, its schema check and the policy are the real ones.
"""
import contextlib
from datetime import datetime, timedelta, timezone
import io
import json
import os
from pathlib import Path
import re
import sys
import tempfile
import unittest
from unittest import mock

CI = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(CI), str(CI/"fixtures"/"container-inventory")]
import build_layout  # noqa: E402
import image_evidence as subject  # noqa: E402

REVISION = "f" * 40
DOCKER = """#!%s
import json, pathlib, shutil, sys, tarfile
here = pathlib.Path(__file__).parent
plan, arguments = json.loads((here/"plan.json").read_text()), sys.argv[1:]
with open(here/"calls", "a") as log: log.write(json.dumps(arguments) + "\\n")
if arguments[0] == "save":
    name = arguments[1].rpartition("-")[2]
    if name in plan["missing"]: sys.exit(1)
    with tarfile.open(fileobj=sys.stdout.buffer, mode="w|") as out:
        for entry in sorted((here/"layout").iterdir()): out.add(entry, entry.name)
elif "--download-db-only" in arguments:
    if arguments[-1] in plan["down"]: sys.exit(1)
    cache = pathlib.Path(next(a for a in arguments if a.endswith(":/cache")).removesuffix(":/cache"))
    (cache/"db").mkdir(exist_ok=True)
    (cache/"db"/"metadata.json").write_text(json.dumps({"UpdatedAt": "2026-12-23T19:14:37Z"}))
else:
    out = pathlib.Path(next(a for a in arguments if a.endswith(":/out")).removesuffix(":/out"))
    if plan["reports"].get(out.name) is None: sys.exit(1)
    (out/"trivy.json").write_text(json.dumps(plan["reports"][out.name]))
""" % sys.executable


class ImageEvidenceTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        build_layout.write_api_layout(self.root/"layout")
        index = json.loads((self.root/"layout"/"index.json").read_text())
        manifest = index["manifests"][0]["digest"]
        self.manifest = manifest
        self.config = json.loads((self.root/"layout"/"blobs"/"sha256"/manifest.removeprefix("sha256:")).read_text())["config"]["digest"]
        (self.root/"docker").write_text(DOCKER)
        (self.root/"docker").chmod(0o755)
        (self.root/"smoke").mkdir()
        (self.root/"smoke"/"result.json").write_text(json.dumps({"project": "gefi69-1", "sourceRevision": REVISION}))

    def report(self, *severities, image=None, family="debian"):
        return {"Metadata": {"ImageID": image or self.config, "OS": {"Family": family}}, "Results": [{"Vulnerabilities": [
            {"VulnerabilityID": f"CVE-2026-{n}", "PkgName": "libfixture1", "Severity": level} for n, level in enumerate(severities)]}]}

    def run_evidence(self, reports=None, missing=(), down=()):
        plan = {"reports": {name: self.report() for name in subject.IMAGES} | (reports or {}), "missing": list(missing), "down": list(down)}
        (self.root/"plan.json").write_text(json.dumps(plan))
        environment = {"PATH": f"{self.root}{os.pathsep}{os.environ['PATH']}", "GITHUB_STEP_SUMMARY": str(self.root/"step.md"), "RUNNER_TEMP": str(self.root)}
        with mock.patch.dict(os.environ, environment), contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            code = subject.main(["--smoke", str(self.root/"smoke"), "--out", str(self.root/"out")])
        summary = json.loads((self.root/"out"/"summary.json").read_text())
        return code, {row["image"]: row for row in summary["images"]}, summary

    def test_four_clean_images_pass_with_a_bound_sbom_and_scan_each(self):
        code, rows, summary = self.run_evidence({"api": self.report("LOW", "MEDIUM")})
        self.assertEqual((code, summary["status"], list(rows)), (0, "passed", ["api", "web", "quant", "verifier"]))
        for name, row in rows.items():
            sbom, scan = (json.loads((self.root/"out"/name/file).read_text()) for file in ("sbom.cdx.json", "scan.json"))
            self.assertEqual({row["imageDigest"], sbom["metadata"]["component"]["version"], scan["imageDigest"]}, {self.manifest})
            self.assertEqual((scan["sourceRevision"], scan["database"]), (REVISION, "2026-12-23T19:14:37Z"))
            self.assertEqual((row["sbom"], row["scan"]), tuple(subject.digest(self.root/"out"/name/file) for file in ("sbom.cdx.json", "scan.json")))
        self.assertEqual(rows["api"]["findings"], {"low": 1, "medium": 1})
        # The flattened file system is as large as the image and is not kept.
        self.assertEqual(list((self.root/"out").rglob("*.tar")), [])

    def test_only_the_database_fetch_has_a_network_and_the_scanner_is_pinned(self):
        self.run_evidence()
        calls = [json.loads(line) for line in (self.root/"calls").read_text().splitlines()]
        scans = [call for call in calls if "--offline-scan" in call]
        self.assertEqual(len(scans), 4)
        for call in calls:
            if call[0] == "run":
                self.assertIn(subject.TRIVY_IMAGE, call)
                self.assertEqual("none" in call, call in scans)
        self.assertRegex(subject.TRIVY_IMAGE, rf":{re.escape(subject.TRIVY)}@sha256:[0-9a-f]{{64}}$")
        self.assertEqual([call[1] for call in calls if call[0] == "save"], [f"gefi69-1-{name}" for name in subject.IMAGES])

    def test_a_planted_high_or_critical_finding_in_one_image_fails_and_the_others_are_still_reported(self):
        for severity in ("HIGH", "CRITICAL", "UNKNOWN"):
            with self.subTest(severity), tempfile.TemporaryDirectory() as other:
                code, rows, _ = self.run_evidence({"quant": self.report(severity)})
                self.assertEqual((code, [row["status"] for row in rows.values()]), (1, ["passed", "passed", "failed", "passed"]))
                (self.root/"out").rename(Path(other)/"out")

    def test_a_finding_without_a_fix_passes_only_with_a_listed_exception(self):
        planted = self.report("HIGH")
        planted["Results"][0]["Vulnerabilities"][0]["Status"] = "will_not_fix"
        code, rows, _ = self.run_evidence({"api": planted})
        self.assertEqual((code, rows["api"]["status"], rows["api"]["accepted"]), (1, "failed", 0))
        (self.root/"out").rename(self.root/"first")
        listed = {"advisory": "CVE-2026-0", "package": "libfixture1", "owner": "synthetic", "evidence": "synthetic", "releaseConsequence": "synthetic",
                  "expires": (datetime.now(timezone.utc) + timedelta(days=30)).isoformat()}
        tree = self.root/"platform"
        (tree/"security").mkdir(parents=True)
        for entry in subject.PLATFORM.iterdir():
            if entry.name != "security":
                (tree/entry.name).symlink_to(entry)
        (tree/"security"/"dispositions.json").write_text(json.dumps([listed]))
        with mock.patch.object(subject, "PLATFORM", tree):
            code, rows, _ = self.run_evidence({"api": planted})
        self.assertEqual((code, rows["api"]["status"], rows["api"]["accepted"]), (0, "passed", 1))
        self.assertIn("| api | passed | 0 | 1 | 1 | 0 |", (self.root/"step.md").read_text())

    def test_a_scan_that_did_not_run_or_is_of_something_else_is_blocked_not_passed(self):
        reports = {"api": None, "web": self.report(image="sha256:" + "0" * 64), "quant": self.report(family=""), "verifier": {}}
        code, rows, _ = self.run_evidence(reports)
        self.assertEqual((code, {row["status"] for row in rows.values()}), (1, {"blocked"}))
        self.assertTrue(all(row["sbom"] for row in rows.values()))

    def test_the_second_registry_serves_the_database_and_without_either_every_image_is_blocked(self):
        code, _, summary = self.run_evidence(down=subject.DATABASES[:1])
        self.assertEqual((code, summary["database"]), (0, "2026-12-23T19:14:37Z"))
        (self.root/"out").rename(self.root/"first")
        code, rows, summary = self.run_evidence(down=subject.DATABASES)
        self.assertEqual((code, summary["database"], {row["status"] for row in rows.values()}), (1, None, {"blocked"}))

    def test_an_image_the_smoke_did_not_leave_is_blocked(self):
        code, rows, _ = self.run_evidence(missing=["web"])
        self.assertEqual((code, rows["web"]["status"], rows["api"]["status"]), (1, "blocked", "passed"))
        self.assertIn("| web | blocked | - | - | - | - |", (self.root/"step.md").read_text())

    def test_an_image_that_cannot_be_inventoried_fails(self):
        with mock.patch.object(subject.container_inventory, "main", return_value=2):
            code, rows, _ = self.run_evidence()
        self.assertEqual((code, rows["api"]["reasons"]), (1, ["inventory_refused"]))

    def test_without_a_smoke_result_nothing_is_reported(self):
        with contextlib.redirect_stderr(io.StringIO()):
            self.assertEqual(subject.main(["--smoke", str(self.root/"absent"), "--out", str(self.root/"out")]), 2)
        self.assertFalse((self.root/"out").exists())


class WorkflowTests(unittest.TestCase):
    TEXT = (CI.parents[1]/".github"/"workflows"/"platform-docker.yml").read_text()

    def test_the_evidence_step_follows_the_smoke_and_its_output_is_uploaded(self):
        smoke, evidence, upload = (self.TEXT.index(text) for text in ("platform/scripts/docker-smoke.py", "platform/ci/image_evidence.py", "name: platform-images-${{ github.sha }}"))
        self.assertTrue(smoke < evidence < upload)
        self.assertNotIn("continue-on-error", self.TEXT)


if __name__ == "__main__":
    unittest.main()
