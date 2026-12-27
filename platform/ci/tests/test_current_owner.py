"""#1222: the current-owner native jobs run the candidate as its own API owner, beside the frozen-owner jobs."""
import copy
import json
from pathlib import Path
import re
import tempfile
import unittest

import current_owner
from native_gate import sha
from native_profiles import DRIZZLE, Rejected

ROOT = Path(__file__).resolve().parents[3]
WORKFLOWS = ROOT / ".github/workflows"
JOBS = {"admitted-native-artifact.yml": ("current-owner-artifact", "native_artifact", "current-owner-admitted"),
        "durable-native-job.yml": ("current-owner-job", "native_job", "current-owner-durable")}
REVISION = "c" * 40


def job(workflow, name):
    text = (WORKFLOWS / workflow).read_text(encoding="utf-8")
    match = re.search(rf"(?ms)^  {re.escape(name)}:\n(.*?)(?=^  \S|\Z)", text)
    return match.group(1) if match else ""


class CurrentOwnerReport(unittest.TestCase):
    def setUp(self):
        journal = DRIZZLE / "meta/_journal.json"
        entries = json.loads(journal.read_text(encoding="utf-8"))["entries"]
        self.report = {"status": "passed", "sourceRevision": REVISION, "ownerSourceRevision": REVISION,
                       "migrationJournal": {"entries": len(entries), "sha256": sha(journal)},
                       "migrations": [{"id": index, "hash": sha(DRIZZLE / f"{entry['tag']}.sql")}
                                      for index, entry in enumerate(entries, 1)]}

    def refusal(self, edit):
        report = copy.deepcopy(self.report)
        edit(report)
        with tempfile.TemporaryDirectory() as folder:
            (Path(folder) / "report.json").write_text(json.dumps(report), encoding="utf-8")
            try:
                return current_owner.check("native_job", folder, REVISION)
            except Rejected as error:
                return str(error)

    def test_the_whole_journal_passes(self):
        self.assertEqual(self.refusal(lambda report: None), len(self.report["migrations"]))
        self.assertGreater(len(self.report["migrations"]), 15)

    def test_a_different_migration_list_is_refused(self):
        def swap(report):
            report["migrations"][0]["hash"], report["migrations"][1]["hash"] = (
                report["migrations"][1]["hash"], report["migrations"][0]["hash"])
        for edit in (lambda report: report["migrations"].pop(), lambda report: report["migrations"].__delitem__(slice(15, None)),
                     lambda report: report["migrations"][-1].update(hash="0" * 64), swap):
            self.assertEqual(self.refusal(edit), f"native_job_migrations_mismatch:{REVISION}")
        self.assertEqual(self.refusal(lambda report: report.update(migrations=[])), "native_job_migrations_missing")

    def test_another_journal_is_refused(self):
        self.assertEqual(self.refusal(lambda report: report["migrationJournal"].update(sha256="0" * 64)),
                         f"native_job_journal_identity_mismatch:{REVISION}")

    def test_a_report_about_another_owner_or_a_failed_run_is_refused(self):
        frozen = "45a1bc39396675f400ac6063d3a1e5701a42f55c"
        self.assertEqual(self.refusal(lambda report: report.update(ownerSourceRevision=frozen)), "native_job_ownerSourceRevision_not_candidate")
        self.assertEqual(self.refusal(lambda report: report.update(sourceRevision=frozen)), "native_job_sourceRevision_not_candidate")
        self.assertEqual(self.refusal(lambda report: report.update(status="partial")), "native_job_report_not_passed")

    def test_an_absent_report_is_refused(self):
        with tempfile.TemporaryDirectory() as folder, self.assertRaisesRegex(Rejected, "native_artifact_report_unreadable"):
            current_owner.check("native_artifact", folder, REVISION)


class CurrentOwnerWorkflows(unittest.TestCase):
    def test_the_owner_is_the_candidate_and_the_report_is_checked(self):
        for workflow, (name, label, _) in JOBS.items():
            with self.subTest(workflow=workflow):
                body = job(workflow, name)
                self.assertTrue(body, "the current-owner job is gone")
                self.assertEqual(body.count("actions/checkout@"), 1, "a second checkout would be another owner")
                self.assertRegex(body, r"--owner \.\s")
                self.assertRegex(body, rf"python3 platform/ci/current_owner\.py {label} ")

    def test_it_stays_out_of_the_required_tiers_until_the_owner_decides(self):
        """#1222 owner decision 1: beside the frozen jobs first. A tiered call is what Platform / Required reads."""
        contract = json.loads((ROOT / "platform/ci/merge-contract.json").read_text(encoding="utf-8"))["workflows"]
        for workflow, (name, _, artifact) in JOBS.items():
            with self.subTest(workflow=workflow):
                body = job(workflow, name)
                self.assertIn("    if: ${{ !inputs.tier }}\n", body)
                self.assertEqual(re.findall(r"(?m)^          name: (\S+?)-\$\{\{", body), [artifact],
                                 "its evidence needs its own name, or it would replace the frozen job's")
                self.assertEqual((contract[workflow]["jobs"][name]["decision"], contract[workflow]["jobs"][name]["gated_by_required"]),
                                 ("informational", False))

    def test_a_migration_change_starts_both_workflows(self):
        for workflow in JOBS:
            text = (WORKFLOWS / workflow).read_text(encoding="utf-8")
            for path in ("platform/packages/db/drizzle/**", "platform/packages/service-contracts/**"):
                self.assertIn(f"      - '{path}'\n", text.split("workflow_dispatch:")[0])


if __name__ == "__main__":
    unittest.main()
