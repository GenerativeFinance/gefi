"""Verify the treasury declaration against independent, retained reference cases."""

import hashlib
import json
from pathlib import Path
import unittest

from jsonschema import Draft202012Validator, FormatChecker

from gefi_quant.lp_treasury import lp_treasury

ENGINE = Path(__file__).resolve().parents[1]
PLATFORM = ENGINE.parents[1]
DECLARATION = json.loads((ENGINE / "declarations/lp-treasury-1.0.0.json").read_text())
STUDY = ENGINE / "tests/reference_studies" / DECLARATION["evidence"]["referenceStudy"]


def worked_result(case_id):
    cases = json.loads(STUDY.with_name(STUDY.name + "-inputs.json").read_text())["cases"]
    return lp_treasury(next(row["input"] for row in cases if row["id"] == case_id))


class TreasuryDeclarationTests(unittest.TestCase):
    def test_binds_source_protocol_and_retained_study(self):
        engine = DECLARATION["producer"]
        evidence = DECLARATION["evidence"]
        self.assertEqual(engine["entry"], f"{lp_treasury.__module__}.{lp_treasury.__name__}")
        for path, digest in (
            (PLATFORM / engine["path"], engine["sha256"]),
            (PLATFORM / evidence["protocol"], evidence["protocolSha256"]),
            (STUDY.with_name(STUDY.name + "-inputs.json"), evidence["referenceStudyInputSha256"]),
            (STUDY.with_name(STUDY.name + "-observed.json"), evidence["referenceStudyObservedSha256"]),
        ):
            self.assertEqual(hashlib.sha256(path.read_bytes()).hexdigest(), digest)

    def test_all_computed_and_blocked_archived_cases_fit_and_replay(self):
        checks = FormatChecker()
        for key in ("inputSchema", "outputSchema"):
            Draft202012Validator.check_schema(DECLARATION[key])
        inputs = Draft202012Validator(DECLARATION["inputSchema"], format_checker=checks)
        outputs = Draft202012Validator(DECLARATION["outputSchema"], format_checker=checks)
        cases = json.loads(STUDY.with_name(STUDY.name + "-observed.json").read_text())["cases"]
        valid = [case for case in cases if "errorCode" not in case["observed"]]
        self.assertEqual(len(valid), 16)
        for case in valid:
            with self.subTest(case=case["id"]):
                inputs.validate(case["input"])
                actual = lp_treasury(case["input"])
                outputs.validate(actual)
                self.assertEqual(actual, case["observed"])

    def test_account_reservation_restriction_and_policy_reserve_are_distinct(self):
        reserved = worked_result("reserved-before-settlement")["scenarios"][0]["periods"][0]
        self.assertEqual(reserved["accounts"]["cash"], {
            "freeMinor": "80", "restrictedMinor": "0", "reservedMinor": "20",
        })
        self.assertEqual(reserved["availableFreeMinor"], "80")
        self.assertEqual(reserved["closingAssetsMinor"], "100")
        restricted = worked_result("restricted-is-not-cash")["scenarios"][0]["periods"][0]
        self.assertEqual(restricted["accounts"]["cash"], {
            "freeMinor": "0", "restrictedMinor": "100", "reservedMinor": "0",
        })
        self.assertEqual(restricted["availableFreeMinor"], "0")
        self.assertEqual(restricted["closingAssetsMinor"], "100")
        policy = worked_result("reserve-unscheduled-commitment")["scenarios"][0]["periods"][0]
        self.assertEqual(policy["accounts"]["cash"]["reservedMinor"], "0")
        self.assertEqual(
            (policy["availableFreeMinor"], policy["commitmentReserveMinor"], policy["availableAfterReservesMinor"]),
            ("80", "60", "20"),
        )

    def test_paid_late_preserves_the_missed_deadline_and_funding_gap(self):
        result = worked_result("delayed-distribution")
        scenario = result["scenarios"][0]
        self.assertEqual(result["computationStatus"], "infeasible_scenario_constraints")
        self.assertEqual(scenario["firstUnmetObligation"], {
            "id": "call-a", "date": "2028-02-29", "accountId": "cash",
            "requiredMinor": "60", "availableMinor": "20", "gapMinor": "40",
        })
        paid_day = next(p for p in scenario["periods"] if p["date"] == "2028-03-01")
        self.assertIn({"kind": "call_paid", "id": "call-a", "amountMinor": "60", "late": True},
                      paid_day["events"])
        self.assertEqual(scenario["unpaidCalls"], [])

    def test_feasible_and_rejected_sweeps_stay_proposals(self):
        accepted = worked_result("feasible-leap-sweep")
        self.assertEqual(accepted["acceptedProposalIds"], ["sweep-20"])
        self.assertEqual(accepted["scenarios"][0]["closingAssetsMinor"], "42")
        declined = worked_result("floor-rejects-sweep")
        self.assertEqual(declined["acceptedProposalIds"], [])
        self.assertFalse(declined["proposalDecisions"][0]["accepted"])
        self.assertEqual(declined["scenarios"], declined["baseline"])
        for result in (accepted, declined):
            self.assertEqual(result["transferExecution"], "not_executed_proposals_only")
            self.assertEqual(result["probabilityStatus"], "supplied_scenario_weights_not_calibrated")
            self.assertIsNone(result["opportunityCostMinor"])
            self.assertIsNone(result["callCorrelationSensitivity"])
