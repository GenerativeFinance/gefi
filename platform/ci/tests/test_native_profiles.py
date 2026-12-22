import hashlib
import json
from pathlib import Path
import tempfile
import unittest

from native_profiles import (ARTIFACTS, RUNNER_ROOT, admitted_inventory, assess_native, job_inventory, package_inventory,
                             owner_migrations, Rejected, resource_inventory, sha)
from run import counts

ADMITTED_OWNER = "6384fe24bcead7743e69bc7a9af88fa0be56ca39"
JOB_OWNER = "45a1bc39396675f400ac6063d3a1e5701a42f55c"


def named_cases(count):
    return [{"name": f"case-{index}"} for index in range(count)]


def producer_cases(required, count):
    """The producer's required cases plus further cases up to `count`, every outcome satisfied."""
    names = sorted(required) + [f"case-{index}" for index in range(count - len(required))]
    return [{"name": name, "expectedOutcomeSatisfied": True} for name in names]


def journal_migrations(length=None):
    """drizzle's applied list for the first `length` entries of this checkout's journal: 1-based id, SQL SHA-256."""
    folder = RUNNER_ROOT / "packages/db/drizzle"
    entries = json.loads((folder / "meta/_journal.json").read_text())["entries"]
    return [{"id": index, "hash": hashlib.sha256((folder / f"{entry['tag']}.sql").read_bytes()).hexdigest()}
            for index, entry in enumerate(entries[:length], 1)]


def job_measurement_mapping():
    """The `measurementMapping` job-conformance/run.py writes into a durable-job receipt after its own assertions."""
    return {"tests": 10, "records": 12, "attempts": 5, "duplicateReplay": "passed", "outOfOrderReplay": "passed",
            "authority": "evidence_only"}


def admitted_cases():
    """The consumer's own cases, as its report states them: only the verified ones reach the native verifier."""
    verified, refused = admitted_inventory()
    return ([{"name": name, "stage": "native_verification", "nativeVerificationBegan": True} for name in sorted(verified)]
            + [{"name": name, "verificationDispatched": False, "nativeVerificationBegan": False, "outcome": "rejected"}
               for name in sorted(refused)])


def node_transcript(names):
    """`node --test` spec output as the hosted Node 24 job writes it into candidate-tests.txt."""
    return ("".join(f"\u2714 {name} (1.5ms)\n" for name in names)
            + f"\u2139 tests {len(names)}\n\u2139 suites 0\n\u2139 pass {len(names)}\n\u2139 fail 0\n"
              "\u2139 cancelled 0\n\u2139 skipped 0\n\u2139 todo 0\n\u2139 duration_ms 12.5\n")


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
                  "checks": [{"name": "actual-wheel-notice-check", "status": "passed", "counts": None},
                             {"name": "genuine-public-fixture", "status": "passed", "exit_code": 0},
                             {"name": "required-native-adapter-tests", "status": "passed", "counts": counts(1, 1)}]}
        self.write("genuine", "native.json", report)
        self.assertEqual(self.checks("genuine")["genuine"]["counts"], counts(1, 1))
        for change in ({"runnerRevision": "c" * 40}, {"sameCandidateCheckout": False}, {"runnerDirty": True},
                       {"checks": []}, {"evidence": {"wheelSha256": "invalid"}}):
            self.write("genuine", "native.json", {**report, **change})
            self.assertEqual(self.checks("genuine")["genuine"]["status"], "failed")
        report["checks"][2]["counts"] = counts(1, 0, skipped=1)
        self.write("genuine", "native.json", report)
        self.assertEqual(self.checks("genuine")["genuine"]["status"], "failed")
        report["checks"][2]["counts"] = counts(1, 1)
        self.write("genuine", "native.json", report)
        self.jobs["genuine"]["result"] = "skipped"
        self.assertEqual(self.checks("genuine")["genuine"]["status"], "failed")

    def test_counted_linux_and_postgres_reports_bind_retained_artifact_bytes(self):
        detail = {"sourceRevision": self.revision, "status": "passed", "skipped": 0}
        receipt = {**detail, "requiredGateSatisfied": True}
        linux_proof = self.write("native_resources", "native/proof.bin", "proof")
        linux = self.write("native_resources", "native/report.json", {
            **detail, "cases": producer_cases(resource_inventory(), 39), "actualProofSha256": sha(linux_proof)})
        executable = self.write("native_resources", "executable/report.json", {**detail, "cases": named_cases(10)})
        self.write("native_resources", "receipt.json", {
            **receipt, "actualLinuxCases": 39, "actualRootExecutableCases": 10, "productionWorkerSha256": "b" * 64,
            "artifacts": {"native/report.json": sha(linux), "executable/report.json": sha(executable)}})
        admitted_proof = self.write("native_artifact", "public-proof.bin", "proof")
        admitted = self.write("native_artifact", "report.json", {
            **detail, "cases": admitted_cases(), "verificationDispatches": len(admitted_inventory()[0]), "normalBinarySha256": "c" * 64,
            "artifactSha256": sha(admitted_proof), "ownerSourceRevision": ADMITTED_OWNER, "migrations": journal_migrations(15)})
        self.write("native_artifact", "receipt.json", {**receipt, "cases": len(admitted_cases()), "ownerSourceRevision": ADMITTED_OWNER,
                                                       "migrations": 15, "artifacts": {"report.json": sha(admitted)}})
        worker = self.write("native_job", "report.json", {
            **detail, "cases": producer_cases(job_inventory(), 9), "executions": ["attempt"] * 5, "normalBinarySha256": "d" * 64,
            "ownerSourceRevision": JOB_OWNER, "migrations": journal_migrations(15)})
        self.write("native_job", "receipt.json", {**receipt, "cases": 9, "ownerSourceRevision": JOB_OWNER,
                                                  "measurementMapping": job_measurement_mapping(),
                                                  "artifacts": {"report.json": sha(worker)}})
        for lane, expected in (("native_resources", 49), ("native_artifact", len(admitted_cases())), ("native_job", 9)):
            self.assertEqual(self.checks("genuine")[lane]["counts"], counts(expected, expected))
        linux_proof.unlink()
        admitted_proof.write_text("different proof")
        worker.write_text(worker.read_text() + "\n")
        for lane in ("native_resources", "native_artifact", "native_job"):
            self.assertEqual(self.checks("genuine")[lane]["status"], "failed")

    def test_current_owner_journal_digest_and_count_must_match_in_both_compatibility_lanes(self):
        migrations = journal_migrations()
        journal = RUNNER_ROOT / "packages/db/drizzle/meta/_journal.json"
        valid = {"entries": len(migrations), "sha256": sha(journal)}
        report = {"ownerSourceRevision": self.revision, "migrations": migrations, "migrationJournal": valid}
        for lane in ("native_artifact", "native_job"):
            owner_migrations(lane, report, self.revision)
            for metadata in (None, {**valid, "entries": len(migrations) - 1}, {**valid, "sha256": "a" * 64}):
                with self.subTest(lane=lane, metadata=metadata), self.assertRaisesRegex(Rejected, f"{lane}_journal_identity_mismatch"):
                    owner_migrations(lane, {**report, "migrationJournal": metadata}, self.revision)

    def test_release_inspection_requires_blocked_rights_and_counts_exact_package_cases(self):
        digest = "b" * 64
        detail = {"sourceRevision": self.revision}
        self.write("native_distribution", "report.json", {
            **detail, "integrity": "passed", "releaseEligibility": "blocked", "normalBinarySha256": "c" * 64,
            "artifactSha256": digest, "artifactBytes": 100})
        self.write("native_distribution", "inventory.json", {**detail, "candidate": {"sha256": digest, "bytes": 100}})
        assessment = {**detail, "candidateDigest": digest, "status": "blocked", "requiredGateSatisfied": False}
        self.write("native_distribution", "release-gate.json", assessment)
        python, node = (sorted(names) for names in package_inventory())
        required = python
        def transcript(methods):
            return "".join(f"{name} (test_package.ExactPackageTests) ... ok\n" for name in methods) + f"Ran {len(methods)} tests in 1.0s\n"

        log = transcript(required)
        self.write("native_distribution", "package-tests.txt", log)
        self.write("native_distribution", "candidate-tests.txt", node_transcript(node))
        total = len(required)
        self.assertEqual(self.checks("release")["native_distribution"]["counts"], counts(total + len(node), total + len(node)))
        self.write("native_distribution", "release-gate.json", {**assessment, "candidateDigest": "d" * 64})
        self.assertEqual(self.checks("release")["native_distribution"]["status"], "failed")
        self.write("native_distribution", "release-gate.json", assessment)
        for rejected in (log.replace("... ok", "... skipped 'missing package'"), transcript(required[1:]),
                         transcript([*required, "test_additional_package_check"]),
                         transcript([*required, required[0]]), log.replace(f"Ran {total}", "Ran 0")):
            self.write("native_distribution", "package-tests.txt", rejected)
            self.assertEqual(self.checks("release")["native_distribution"]["status"], "failed")
