import json
from pathlib import Path
import tempfile
import unittest

from native_profiles import ARTIFACTS, PACKAGE_REQUIRED_TESTS, RUNNER_ROOT, assess_native, sha
from run import counts


def named_cases(count):
    return [{"name": f"case-{index}"} for index in range(count)]


class NativeProfileTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.revision = "a" * 40
        self.jobs = {lane: {"result": "success"} for lane in ARTIFACTS}

    def write(self, lane, name, data):
        path = self.root / f"{ARTIFACTS[lane]}-{self.revision}" / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(data if isinstance(data, str) else json.dumps(data))
        return path

    def checks(self, tier):
        return {c["name"]: c for c in assess_native(self.root, self.jobs, self.revision, tier)}

    def test_manual_profiles_require_exact_jobs_and_reports(self):
        self.assertEqual(self.checks("pr"), {})
        self.assertEqual(self.checks("financial"), {})
        self.assertEqual(set(self.checks("genuine")), ARTIFACTS.keys() - {"native_distribution"})
        self.assertTrue(all(c["status"] == "failed" for c in self.checks("release").values()))
        revision = self.revision
        report = {"status": "passed", "revision": revision, "runnerRevision": revision,
                  "sameCandidateCheckout": True, "runnerDirty": False,
                  "runnerSourceSha256": sha(RUNNER_ROOT / "ci/native_gate.py"), "evidence": {"wheelSha256": "b" * 64},
                  "checks": [{"name": "genuine-public-fixture", "status": "passed", "exit_code": 0},
                             {"name": "required-native-adapter-tests", "status": "passed", "counts": counts(1, 1)}]}
        self.write("genuine", "native.json", report)
        self.assertEqual(self.checks("genuine")["genuine"]["counts"], counts(1, 1))
        for change in ({"runnerRevision": "c" * 40}, {"sameCandidateCheckout": False}, {"runnerDirty": True},
                       {"checks": []}, {"evidence": {"wheelSha256": "invalid"}}):
            self.write("genuine", "native.json", {**report, **change})
            self.assertEqual(self.checks("genuine")["genuine"]["status"], "failed")
        report["checks"][1]["counts"] = counts(1, 0, skipped=1)
        self.write("genuine", "native.json", report)
        self.assertEqual(self.checks("genuine")["genuine"]["status"], "failed")
        report["checks"][1]["counts"] = counts(1, 1)
        self.write("genuine", "native.json", report)
        self.jobs["genuine"]["result"] = "skipped"
        self.assertEqual(self.checks("genuine")["genuine"]["status"], "failed")

    def test_counted_linux_and_postgres_reports_bind_retained_artifact_bytes(self):
        detail = {"sourceRevision": self.revision, "status": "passed", "skipped": 0}
        receipt = {**detail, "requiredGateSatisfied": True}
        linux_proof = self.write("native_resources", "native/proof.bin", "proof")
        linux = self.write("native_resources", "native/report.json", {
            **detail, "cases": named_cases(39), "actualProofSha256": sha(linux_proof)})
        executable = self.write("native_resources", "executable/report.json", {**detail, "cases": named_cases(10)})
        self.write("native_resources", "receipt.json", {
            **receipt, "actualLinuxCases": 39, "actualRootExecutableCases": 10, "productionWorkerSha256": "b" * 64,
            "artifacts": {"native/report.json": sha(linux), "executable/report.json": sha(executable)}})
        admitted_proof = self.write("native_artifact", "public-proof.bin", "proof")
        self.write("native_artifact", "report.json", {
            **detail, "cases": named_cases(8), "normalBinarySha256": "c" * 64, "artifactSha256": sha(admitted_proof)})
        self.write("native_artifact", "receipt.json", {**receipt, "cases": 8})
        worker = self.write("native_job", "report.json", {
            **detail, "cases": named_cases(9), "executions": ["attempt"] * 5, "normalBinarySha256": "d" * 64})
        self.write("native_job", "receipt.json", {**receipt, "cases": 9, "artifacts": {"report.json": sha(worker)}})
        for lane, expected in (("native_resources", 49), ("native_artifact", 8), ("native_job", 9)):
            self.assertEqual(self.checks("genuine")[lane]["counts"], counts(expected, expected))
        linux_proof.unlink()
        admitted_proof.write_text("different proof")
        worker.write_text(worker.read_text() + "\n")
        for lane in ("native_resources", "native_artifact", "native_job"):
            self.assertEqual(self.checks("genuine")[lane]["status"], "failed")

    def test_release_inspection_requires_blocked_rights_and_counts_exact_package_cases(self):
        digest = "b" * 64
        detail = {"sourceRevision": self.revision}
        self.write("native_distribution", "report.json", {
            **detail, "integrity": "passed", "releaseEligibility": "blocked", "normalBinarySha256": "c" * 64,
            "artifactSha256": digest, "artifactBytes": 100})
        self.write("native_distribution", "inventory.json", {**detail, "candidate": {"sha256": digest, "bytes": 100}})
        assessment = {**detail, "candidateDigest": digest, "status": "blocked", "requiredGateSatisfied": False}
        self.write("native_distribution", "release-gate.json", assessment)
        required = sorted(PACKAGE_REQUIRED_TESTS)
        def transcript(methods):
            return "".join(f"{name} (test_package.ExactPackageTests) ... ok\n" for name in methods) + f"Ran {len(methods)} tests in 1.0s\n"

        log = transcript([*required, "test_additional_package_check"])
        self.write("native_distribution", "package-tests.txt", log)
        total = len(required) + 1
        self.assertEqual(self.checks("release")["native_distribution"]["counts"], counts(total, total))
        self.write("native_distribution", "release-gate.json", {**assessment, "candidateDigest": "d" * 64})
        self.assertEqual(self.checks("release")["native_distribution"]["status"], "failed")
        self.write("native_distribution", "release-gate.json", assessment)
        for rejected in (log.replace("... ok", "... skipped 'missing package'"), transcript(required[1:]),
                         transcript([*required, required[0]]), log.replace(f"Ran {total}", "Ran 0")):
            self.write("native_distribution", "package-tests.txt", rejected)
            self.assertEqual(self.checks("release")["native_distribution"]["status"], "failed")
