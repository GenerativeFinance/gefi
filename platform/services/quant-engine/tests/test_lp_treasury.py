from copy import deepcopy
import json
from pathlib import Path
import unittest

from gefi_quant.lp_treasury import lp_treasury
from gefi_quant.cash import NumericalError
from reference_study import execute
from treasury_reference_inputs import base, cases


class TreasuryTests(unittest.TestCase):
    def run_model(self, c):
        before = deepcopy(c)
        observed = lp_treasury(c)
        self.assertEqual(c, before)
        for scenario in observed.get("scenarios", []):
            for row in scenario["periods"]:
                self.assertEqual(int(row["openingAssetsMinor"]) + int(row["distributionsReceivedMinor"]) + int(row["maturityYieldMinor"]) - int(row["callsPaidMinor"]), int(row["closingAssetsMinor"]))
                self.assertEqual(row["assetReconciliationResidualMinor"], "0")
                self.assertTrue(all(int(value) >= 0 for account in row["accounts"].values() for value in account.values()))
            for commitment in scenario["commitments"]:
                self.assertEqual(int(commitment["openingUncalledMinor"]), int(commitment["calledMinor"]) + int(commitment["remainingUncalledMinor"]))
                self.assertEqual(int(commitment["calledMinor"]), int(commitment["paidMinor"]) + int(commitment["payableMinor"]))
        return observed

    def test_independent_references_and_exact_rollforwards(self):
        spec = {"module": "lp_treasury", "entry": "lp_treasury", "cases": cases()}
        rows = execute(spec)
        self.assertEqual(len(rows), 19)
        for case in cases():
            if "errorCode" not in {check["path"] for check in case["checks"]}:
                self.run_model(case["input"])

    def test_infeasible_floor_and_clustered_calls(self):
        c = base(); c["proposals"] = []; c["cashFloors"][0]["minimumAvailableMinor"] = "50"
        result = self.run_model(c)["scenarios"][0]
        self.assertFalse(result["feasible"])
        self.assertEqual(result["maximumCashFloorGapMinor"], "10")
        c = base(); c["proposals"] = []; c["commitments"][0]["uncalledMinor"] = "120"
        c["calls"].append({**c["calls"][0], "id": "call-b"})
        r = self.run_model(c)["scenarios"][0]
        self.assertEqual(r["firstUnmetObligation"]["gapMinor"], "20")
        self.assertEqual(r["commitments"][0]["remainingUncalledMinor"], "0")
        self.assertEqual(r["commitments"][0]["payableMinor"], "60")

    def test_outage_keeps_matured_claim_and_liability(self):
        c = base(); c["proposals"] = []; c["accounts"][0]["openingFreeMinor"] = "20"
        c["cashFloors"][0]["minimumAvailableMinor"] = "0"; c["calls"][0]["dueDate"] = "2028-03-02"
        c["positions"] = [{"id": "holding", "instrumentId": "bill", "accountId": "cash", "principalMinor": "80"}]
        c["instruments"][0]["maturityMultiplier"] = "1"
        c["scenarios"][0]["outages"] = [{"counterpartyId": "manager", "startDate": "2028-03-02", "endDateExclusive": "2028-03-04"}]
        r = self.run_model(c)["scenarios"][0]
        self.assertEqual(r["closingAssetsMinor"], "100")
        self.assertEqual(r["commitments"][0]["payableMinor"], "60")
        self.assertEqual(r["maturityExposure"][0]["state"], "matured_receivable_unavailable")
        self.assertEqual(r["maturityExposure"][0]["proceedsMinor"], "80")

    def test_half_even_payoffs_and_rounding_diagnostics(self):
        for principal, raw, adjustment in [("5", "11", "1"), ("15", "33", "-1")]:
            c = base(); c["calls"] = []; c["commitments"] = []; c["cashFloors"][0]["minimumAvailableMinor"] = "0"
            c["proposals"][0]["amountMinor"] = principal
            r = self.run_model(c)["scenarios"][0]
            self.assertEqual(r["closingAssetsMinor"], "101")
            event = next(e for p in r["periods"] for e in p["events"] if e["kind"] == "maturity")
            self.assertEqual(event["rawProceedsMinor"], {"numerator": raw, "denominator": "2"})
            self.assertEqual(event["roundingAdjustmentMinor"], {"numerator": adjustment, "denominator": "2"})

    def test_all_scenarios_required_and_weights_are_not_probabilities(self):
        c = base(); c["scenarios"][0]["weight"] = "0.25"
        stress = deepcopy(c["scenarios"][0]); stress["id"] = "cluster"; stress["weight"] = "0.75"
        stress["callDateOverrides"] = [{"callId": "call-a", "dueDate": "2028-02-28"}]
        c["scenarios"].append(stress)
        r = self.run_model(c)
        self.assertEqual(r["acceptedProposalIds"], ["sweep-20"])
        c["scenarios"][1]["outages"] = [{"counterpartyId": "bank", "startDate": "2028-02-28", "endDateExclusive": "2028-02-29"}]
        r = self.run_model(c)
        self.assertEqual(r["acceptedProposalIds"], [])
        self.assertEqual(r["weightedScenarioShortfallShare"], {"numerator": "3", "denominator": "4"})
        self.assertEqual(r["probabilityStatus"], "supplied_scenario_weights_not_calibrated")

    def test_unforecast_call_reserve_and_settlement_outage(self):
        c = base(); c["calls"][0]["dueDate"] = "2028-03-05"
        r = self.run_model(c)["scenarios"][0]
        self.assertEqual(r["forecastCoverage"]["reservedForUnforecastCallsMinor"], "60")
        self.assertEqual(r["commitments"][0]["calledMinor"], "0")
        self.assertEqual(r["pendingCalls"][0]["amountMinor"], "60")
        c = base(); c["instruments"][0]["settlementLagDays"] = 1
        c["scenarios"][0]["outages"] = [{"counterpartyId": "manager", "startDate": "2028-02-29", "endDateExclusive": "2028-03-01"}]
        r = self.run_model(c)
        self.assertEqual(r["acceptedProposalIds"], [])
        self.assertIn("SUBSCRIPTION_SETTLEMENT_UNAVAILABLE", r["proposalDecisions"][0]["reasons"][0]["codes"])

    def test_invalid_configuration_dates_ids_and_immutability(self):
        bad = []
        c = base(); c["calls"][0]["amountMinor"] = "61"; bad.append(c)
        c = base(); c["accounts"][0]["counterpartyId"] = []; bad.append(c)
        c = base(); c["proposals"][0]["id"] = "call-a"; bad.append(c)
        c = base(); c["accounts"][0]["openingFreeMinor"] = "-1"; bad.append(c)
        c = base(); c["scenarios"][0]["weight"] = "0.9"; bad.append(c)
        c = base(); c["scenarios"][0]["distributionMultiplier"] = "NaN"; bad.append(c)
        c = base(); c["scenarios"][0]["effectiveDate"] = "2028-03-01"; bad.append(c)
        c = base(); c["calls"][0]["dueDate"] = "2028-02-30"; bad.append(c)
        c = base(); c["cashFloors"] = []; bad.append(c)
        c = base(); c["accounts"][0]["openingFreeMinor"] = "9223372036854775807"; c["accounts"][0]["openingRestrictedMinor"] = "1"; bad.append(c)
        for c in [None, [], *bad]:
            original = deepcopy(c)
            with self.assertRaises(NumericalError): lp_treasury(c)
            self.assertEqual(c, original)

    def test_work_bound_and_unsupported_assurance(self):
        c = base(); c["horizonEndExclusive"] = "2029-02-28"
        c["calls"] = [{**c["calls"][0], "id": f"call-{i}", "amountMinor": "1"} for i in range(60)]
        c["proposals"] = [{**c["proposals"][0], "id": f"proposal-{i}"} for i in range(16)]
        with self.assertRaises(NumericalError) as error: lp_treasury(c)
        self.assertEqual(error.exception.code, "WORK_LIMIT")
        c = base(); c["requestedAssurance"] = "proof_required"
        r = self.run_model(c)
        self.assertEqual(r["computationStatus"], "blocked")
        self.assertEqual(r["code"], "UNSUPPORTED_CAPABILITY")


if __name__ == "__main__":
    unittest.main()
