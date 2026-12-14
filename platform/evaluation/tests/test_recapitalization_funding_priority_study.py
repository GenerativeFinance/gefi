"""GF-M27-FP: the registered recapitalization-1.1.0 study, its preregistration order, replay and retention of v1."""
import copy
import hashlib
import json
import subprocess
import tempfile
import unittest
from fractions import Fraction
from pathlib import Path
from unittest.mock import patch

import recapitalization_funding_priority_study as study

PLATFORM = Path(__file__).resolve().parents[2]
ATTEMPT = study.RESULT
INPUTS = "platform/services/quant-engine/tests/reference_studies/recapitalization-funding-priority-2026-12-09-inputs.json"


def sha256(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def git(*args):
    return subprocess.run(["git", *args], cwd=PLATFORM, capture_output=True).returncode


class FundingPriorityStudy(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.attempt = json.loads(ATTEMPT.read_bytes())

    def test_registration_preceded_the_measure(self):
        rev = study.REGISTRATION
        if git("cat-file", "-e", f"{rev}^{{commit}}") == 0:  # a shallow CI checkout may not hold it; the attempt still names it
            self.assertEqual(git("cat-file", "-e", f"{rev}:platform/evaluation/protocols/gfm27-funding-priority-v1.json"), 0)
            self.assertEqual(git("cat-file", "-e", f"{rev}:{INPUTS}"), 0)
            self.assertNotEqual(git("cat-file", "-e", f"{rev}:platform/evaluation/recapitalization_funding_priority_study.py"), 0)
            self.assertNotEqual(git("cat-file", "-e", f"{rev}:platform/evaluation/results/gfm27-funding-priority/attempt-1.json"), 0)
        self.assertEqual(self.attempt["registrationCommit"], rev)
        self.assertEqual(sha256(study.PROTOCOL), study.PROTOCOL_SHA256)

    def test_attempt_replays_to_identical_bytes(self):
        self.assertEqual(study.encode(study.measure()), ATTEMPT.read_bytes())

    def test_recorded_outcome(self):
        a = self.attempt
        self.assertEqual((a["experimentId"], a["catalogueExperimentId"], a["status"]), ("GF-M27-FP", "GF-M27", "passed"))
        measured = {m["id"]: m["value"] for m in a["metrics"]}
        self.assertEqual(measured, {
            "reference-check-agreement": 79, "v1-reference-check-agreement": 23, "funding-balance-residual-max": 0,
            "distribution-excess-count": 0, "unfunded-distribution-count": 0, "withholding-rule-mismatch-count": 0,
            "refusal-parity-mismatch-count": 0, "withheld-execution-count": 3, "blocked-debt-funding-count": 2,
            "refused-execution-count": 2})
        self.assertEqual(set(a["criterionOutcomes"].values()), {"passed"})
        self.assertEqual(a["contract"]["states"]["computation"], a["status"])
        self.assertEqual(a["producer"]["version"], "recapitalization-1.1.0")

    def test_v1_is_retained(self):
        protocol = json.loads(study.PROTOCOL.read_bytes())
        self.assertEqual(sha256(study.V1_PROTOCOL), protocol["revisionOf"]["protocolSha256"])
        v1 = json.loads(study.V1_PROTOCOL.read_bytes())
        self.assertEqual((v1["version"], v1["experimentId"]), ("v1", "GF-M27"))
        observed = PLATFORM / "services/quant-engine/tests/reference_studies/recapitalization-2026-12-04-observed.json"
        self.assertEqual(sha256(observed), "0c391d858286e108ae61c50a7ae292280825fb9285d7ebc1a8bfbc7810e6b411")

    def test_independent_recomputation_of_the_recorded_executions(self):
        """Recompute the bridge, the withholding decision and the checks from the recorded rows, without the measure."""
        new_study = "recapitalization-funding-priority-2026-12-09"
        inputs = json.loads((PLATFORM / INPUTS.removeprefix("platform/")).read_bytes())
        expected = {c["id"]: c for c in inputs["cases"]}
        withheld = 0
        for row in self.attempt["executions"]:
            revised, proposed, zeroed = row["revised"], row["proposed"], row["zeroed"]
            if "errorCode" in revised:
                self.assertEqual((revised["errorCode"], revised["field"]), (proposed["errorCode"], proposed["field"]))
                continue
            if row["study"] == new_study:
                for check in expected[row["id"]]["checks"]:
                    value = revised
                    for part in check["path"].split("."):
                        value = value[int(part)] if isinstance(value, list) else value[part]
                    self.assertEqual(value, check["expected"], (row["id"], check["path"]))
            rule = proposed["computationStatus"] == "blocked_debt_funding" and proposed["distributionMinor"] != "0"
            self.assertIs(revised["distributionWithheldForDebtFunding"], rule, row["id"])
            basis = zeroed if rule else proposed
            for key in ("sourcesMinor", "payoffMinor", "fundingGapMinor", "retainedCashMinor", "distributionMinor",
                        "computationStatus", "debtSchedule", "netLeverage"):
                self.assertEqual(revised[key], basis[key], (row["id"], key))
            self.assertEqual(int(revised["sourcesMinor"]) + int(revised["fundingGapMinor"]),
                             int(revised["payoffMinor"]) + int(revised["transactionFeesMinor"])
                             + int(revised["distributionMinor"]) + int(revised["retainedCashMinor"]), row["id"])
            if int(revised["distributionMinor"]) > 0:
                self.assertEqual(revised["computationStatus"], "computed", row["id"])
            withheld += rule
        self.assertEqual(withheld, 3)

    def test_withheld_net_leverage_uses_retained_cash(self):
        row = next(r for r in self.attempt["executions"] if r["id"] == "fp-withholding-restores-coverage")
        self.assertEqual(Fraction(200 - int(row["revised"]["retainedCashMinor"]), 50), Fraction(19, 10))

    def test_a_producer_that_never_withholds_fails_the_registered_criteria(self):
        def never_withholds(c):
            proposed = study.recapitalization(c)
            return {**proposed, "modelVersion": "recapitalization-1.1.0", "requestedDistributionMinor": c["requestedDistributionMinor"],
                    "unfulfilledDistributionMinor": str(int(c["requestedDistributionMinor"]) - int(proposed["distributionMinor"])),
                    "proposedDistributionFundingStatus": proposed["computationStatus"], "distributionWithheldForDebtFunding": False}
        with patch.object(study, "recapitalization_funding_priority", never_withholds):
            report = study.measure()
        self.assertEqual(report["status"], "failed")
        failed = {k for k, v in report["criterionOutcomes"].items() if v == "failed"}
        self.assertEqual(failed, {"reference-check-agreement", "unfunded-distribution-count", "withholding-rule-mismatch-count"})

    def test_a_changed_protocol_or_input_is_refused(self):
        with patch.object(study, "PROTOCOL_SHA256", "0" * 64):
            with self.assertRaises(SystemExit):
                study.measure()
        altered = copy.deepcopy(json.loads(study.PROTOCOL.read_bytes()))
        altered["population"]["studies"][0]["inputSha256"] = "0" * 64
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "protocol.json"
            path.write_text(json.dumps(altered))
            with patch.object(study, "PROTOCOL", path), patch.object(study, "PROTOCOL_SHA256", sha256(path)):
                with self.assertRaisesRegex(SystemExit, "inputs recapitalization-funding-priority-2026-12-09 changed"):
                    study.measure()


if __name__ == "__main__":
    unittest.main()
