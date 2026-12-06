import json
from pathlib import Path
from shutil import copytree
import tempfile
import unittest

from recovery_profile import assess_recovery
from run import ROOT, counts


SOURCE = "90e4ea4ca6376f1aac498c5f449143651a9a1133"
HISTORICAL = ROOT / "domain/release-assessments/90e4ea4/recovery"


class RecoveryProfileTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.receipt = Path(temp.name) / "recovery"
        copytree(HISTORICAL, self.receipt)
        # The current runner uses a dedicated Vitest integration filename.
        for path in self.receipt.glob("drill-*.json"):
            path.write_text(path.read_text().replace("release-recovery-drill.test.ts", "release-recovery-drill.integration.ts"))

    def check(self, revision=SOURCE, result="success"):
        return assess_recovery(self.receipt, {"result": result}, revision)

    def test_counts_actual_prior_procedure_and_candidate_checks(self):
        self.assertEqual(self.check()["counts"], counts(15, 15))

    def test_rejects_a_missing_phase_or_foreign_candidate(self):
        self.assertEqual(self.check(revision="0" * 40)["status"], "failed")
        (self.receipt / "drill-6-audit-continuity.json").unlink()
        self.assertEqual(self.check()["status"], "failed")

    def test_rejects_a_zero_test_phase_or_unsuccessful_job(self):
        self.assertEqual(self.check(result="cancelled")["status"], "failed")
        (self.receipt / "drill-5-candidate-read.json").write_text('{"testResults": []}')
        self.assertEqual(self.check()["status"], "failed")

    def test_rejects_fixture_recovery(self):
        path = self.receipt / "drill.json"
        report = json.loads(path.read_text())
        report["recovery"]["procedure"]["executionScope"] = "fixture_only"
        path.write_text(json.dumps(report))
        self.assertEqual(self.check()["status"], "failed")

    def test_rejects_backfills_even_if_rollforward_claims_success(self):
        path = self.receipt / "drill.json"
        report = json.loads(path.read_text())
        self.assertEqual(report["rollforward"]["status"], "passed")
        report["rollforward"]["preExistingRowsChangedByMigration"] = ["ledger"]
        path.write_text(json.dumps(report))
        self.assertEqual(self.check()["status"], "failed")
