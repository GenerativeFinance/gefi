import json
import copy
from pathlib import Path
import tempfile
import unittest

import main_protection as mp

WORKFLOW = """name: Canonical platform CI
on:
  pull_request:
  push:
    branches: [main]
jobs:
  build:
    runs-on: ubuntu-24.04
  required:
    name: Platform / Required
    if: always()
    needs: [build]
    runs-on: ubuntu-24.04
"""


def live_copy(definition):
    """The shape GET repos/{owner}/{repo}/rulesets/{id} returns: the definition plus server fields."""
    live = copy.deepcopy(definition)
    live.update(id=42, source_type="Repository", source="GenerativeFinance/gefi", node_id="RRS_x", created_at="t", updated_at="t",
                current_user_can_bypass="pull_requests_only", _links={"self": {"href": "x"}})
    live["bypass_actors"] = list(reversed(live["bypass_actors"]))
    live["rules"] = list(reversed(live["rules"]))
    return live


class MainProtectionTests(unittest.TestCase):
    def setUp(self):
        self.definition = mp.load_definition()

    def producers(self, text, extra=None):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        Path(folder.name, "platform-ci.yml").write_text(text)
        if extra:
            Path(folder.name, "other.yml").write_text(extra)
        return mp.producer_problems("Platform / Required", folder.name)

    def test_repository_definition_and_real_workflows_pass(self):
        self.assertEqual(mp.static_problems(), [])
        self.assertEqual([c["context"] for c in mp.required_contexts(self.definition)], ["Platform / Required"])

    def test_required_check_must_report_on_every_pull_request(self):
        self.assertEqual(self.producers(WORKFLOW), [])
        filtered = WORKFLOW.replace("  pull_request:\n", "  pull_request:\n    paths: ['platform/**']\n")
        self.assertIn("filtered by ['paths']", self.producers(filtered)[0])
        self.assertIn("does not run on pull_request", self.producers(WORKFLOW.replace("  pull_request:\n", ""))[0])
        # Without always() a failed or skipped dependency leaves the required check missing, not failed.
        self.assertIn("if: always()", self.producers(WORKFLOW.replace("    if: always()\n", ""))[0])
        self.assertIn("no workflow job", self.producers(WORKFLOW.replace("Platform / Required", "Other"))[0])
        self.assertIn("several workflows", self.producers(WORKFLOW, WORKFLOW)[0])

    def contract_problems(self, edit=None, contract_edit=None):
        """Copy the real workflows (optionally edited) and check them against the real (optionally edited) contract."""
        import json, shutil
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        for path in mp.WORKFLOWS.glob("*.y*ml"):
            shutil.copy(path, Path(folder.name, path.name))
        if edit:
            name, old, new = edit
            text = Path(folder.name, name).read_text()
            self.assertIn(old, text)
            Path(folder.name, name).write_text(text.replace(old, new, 1))
        contract = json.loads(mp.CONTRACT.read_text())
        if contract_edit:
            contract_edit(contract)
        return mp.contract_problems(contract, folder.name)

    def test_merge_contract_classifies_every_workflow_and_job(self):
        self.assertEqual(self.contract_problems(), [])
        contract = json.loads(mp.CONTRACT.read_text())
        gated = {(name, job) for name, entry in contract["workflows"].items() for job, decided in entry["jobs"].items() if decided["gated_by_required"]}
        self.assertIn(("platform-ci.yml", "required"), gated)
        self.assertTrue(all(name == "platform-ci.yml" for name, _ in gated), "only canonical CI lanes are gated today")
        self.assertEqual(contract["workflows"]["deploy-cloudflare.yml"]["jobs"]["deploy"]["decision"], "never")

    def test_unclassified_workflow_or_job_fails(self):
        problems = self.contract_problems(contract_edit=lambda c: c["workflows"].pop("playground-ci.yml"))
        self.assertEqual(problems, ["playground-ci.yml: unclassified workflow; add it to ci/merge-contract.json"])
        problems = self.contract_problems(("playground-ci.yml", "jobs:\n", "jobs:\n  lint:\n    runs-on: ubuntu-24.04\n    timeout-minutes: 5\n    steps:\n      - run: true\n"))
        self.assertEqual(problems, ["playground-ci.yml: unclassified job lint"])
        problems = self.contract_problems(contract_edit=lambda c: c["workflows"]["service-contracts.yml"]["jobs"]["contracts"].update(reason=" "))
        self.assertEqual(problems, ["service-contracts.yml: job contracts needs a known decision and a reason"])
        problems = self.contract_problems(contract_edit=lambda c: c["workflows"]["playground-ci.yml"]["jobs"]["ci"].update(gated_by_required=True))
        self.assertIn("gated_by_required disagrees", problems[0])

    def test_paths_or_trigger_drift_fails(self):
        problems = self.contract_problems(("playground-ci.yml", '"playground/**"', '"playground/src/**"'))
        self.assertEqual(len(problems), 1)
        self.assertTrue(problems[0].startswith("playground-ci.yml: pull_request paths drift"), problems)
        problems = self.contract_problems(("platform-docker.yml", 'paths: ["platform/**", ".github/workflows/platform-docker.yml"]\n  push:',
                                           'paths: ["platform/apps/**", ".github/workflows/platform-docker.yml"]\n  push:'))
        self.assertEqual(problems, ["platform-docker.yml: pull_request paths drift: contract ['platform/**', '.github/workflows/platform-docker.yml'], "
                                    "workflow ['platform/apps/**', '.github/workflows/platform-docker.yml']"])
        problems = self.contract_problems(("service-contracts.yml", "  push:\n", "  workflow_dispatch:\n  push:\n"))
        self.assertIn("trigger drift", problems[0])
        self.assertIn("merge contract lists gone.yml", self.contract_problems(
            contract_edit=lambda c: c["workflows"].update({"gone.yml": {"triggers": [], "paths": {}, "jobs": {}}}))[0])

    def test_definition_invariants(self):
        def problems(change):
            data = copy.deepcopy(self.definition)
            change(data)
            return mp.definition_problems(data)

        rules = lambda d: {r["type"]: r for r in d["rules"]}
        self.assertEqual(mp.definition_problems(self.definition), [])
        self.assertIn("enforcement must be active", problems(lambda d: d.update(enforcement="evaluate")))
        self.assertIn("missing rule non_fast_forward",
                      problems(lambda d: d.update(rules=[r for r in d["rules"] if r["type"] != "non_fast_forward"])))
        self.assertIn("bypass must be limited to auditable pull-request merges",
                      problems(lambda d: d["bypass_actors"][0].update(bypass_mode="always")))
        self.assertIn("strict up-to-date policy would serialize concurrent session merges",
                      problems(lambda d: rules(d)["required_status_checks"]["parameters"].update(strict_required_status_checks_policy=True)))
        self.assertIn("Platform / Required must be pinned to the GitHub Actions app",
                      problems(lambda d: rules(d)["required_status_checks"]["parameters"]["required_status_checks"][0].pop("integration_id")))
        self.assertIn("ruleset must target only the default branch",
                      problems(lambda d: d["conditions"]["ref_name"].update(include=["~ALL"])))

    def test_live_read_back_comparison(self):
        live = live_copy(self.definition)
        self.assertEqual(mp.live_problems(live, self.definition), [])
        for change, message in [
            (lambda l: l.update(enforcement="disabled"), "enforcement"),
            (lambda l: l["bypass_actors"][0].update(bypass_mode="always"), "bypass_actors"),
            (lambda l: l["rules"].append({"type": "creation"}), "unexpected live rules"),
            (lambda l: l.update(rules=[r for r in l["rules"] if r["type"] != "required_status_checks"]), "rules.required_status_checks"),
            (lambda l: next(r for r in l["rules"] if r["type"] == "required_status_checks")["parameters"]
             ["required_status_checks"][0].update(context="Platform / TypeScript"), "context"),
        ]:
            broken = live_copy(self.definition)
            change(broken)
            self.assertTrue(any(message in p for p in mp.live_problems(broken, self.definition)), message)

    def test_effective_branch_rules(self):
        present = [{"type": r["type"], "ruleset_id": 42} for r in self.definition["rules"]]
        self.assertEqual(mp.effective_problems(present, self.definition), [])
        self.assertEqual(mp.effective_problems([], self.definition)[0], "main is missing effective rule deletion")


if __name__ == "__main__":
    unittest.main()
