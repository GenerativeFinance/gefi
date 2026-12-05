"""Hand-audited model-local acceptance without rewriting registered observations."""

import copy
import json
from pathlib import Path
import unittest

from gefi_quant.carve_out import carve_out
from gefi_quant.cash import NumericalError
from gefi_quant.mbo import mbo, mbo_dated_vesting
from gefi_quant.recapitalization import recapitalization, recapitalization_funding_priority
from gefi_quant.spin_off import spin_off

TESTS = Path(__file__).parent


def config(model, index=0):
    return json.loads((TESTS / f"{model}-fixtures.json").read_text())["cases"][index]["input"]


class DatedManagementIncentiveTests(unittest.TestCase):
    def test_cliff_on_exit_counts_and_later_award_remains_unvested(self):
        legacy = config("mbo", 1)
        plan = [
            {"vestDate": "2026-06-30", "awardPpm": 250_000},
            {"vestDate": "2027-01-01", "awardPpm": 250_000},
            {"vestDate": "2027-01-02", "awardPpm": 500_000},
        ]
        candidate = {k: value for k, value in legacy.items() if k != "vestedPpm"}
        result = mbo_dated_vesting({**candidate, "vestingSchedule": list(reversed(plan))})
        self.assertEqual(result["modelVersion"], "mbo-1.1.0")
        self.assertEqual(result["vestingAsOfDate"], "2027-01-01")
        self.assertEqual(result["vestedPpm"], 500_000)
        self.assertEqual(result["vestingSchedule"], [dict(row, vestedAtExit=i < 2) for i, row in enumerate(plan)])
        # Exact 10% effective pool applied to 230 - 170 = 60 gives 6 to incentives.
        # The remaining 224 is allocated 80/20. The postings total 230.
        self.assertEqual(result["stakeholderPayouts"], {"sponsor": "179", "managementCommon": "45", "managementIncentive": "6"})
        self.assertEqual(result["stakeholderPayouts"], mbo(legacy)["stakeholderPayouts"])
        self.assertEqual(result["payoutResidualMinor"], "0")

    def test_ambiguous_or_incomplete_award_terms_are_refused(self):
        candidate = config("mbo", 1)
        candidate.pop("vestedPpm")
        for rows, code in [
            ([{"vestDate": "2027-01-01", "awardPpm": 500_000}], "MBO_VESTING_TOTAL"),
            ([{"vestDate": "2025-12-31", "awardPpm": 1_000_000}], "MBO_VESTING_DATE"),
            ([{"vestDate": "2027-01-01", "awardPpm": 500_000}] * 2, "MBO_VESTING_DATE"),
        ]:
            with self.subTest(code=code), self.assertRaisesRegex(NumericalError, code):
                mbo_dated_vesting({**candidate, "vestingSchedule": rows})


class RecapitalizationDistributionTests(unittest.TestCase):
    def test_proposed_unfunded_distribution_is_withheld_before_debt_service(self):
        candidate = config("recapitalization")
        candidate["proposedDebt"]["periods"][0]["operatingCashFlowMinor"] = "-50"
        baseline = recapitalization(candidate)
        result = recapitalization_funding_priority(candidate)
        self.assertEqual(baseline["distributionMinor"], "100")
        self.assertEqual(baseline["computationStatus"], "blocked_debt_funding")
        self.assertEqual(result["modelVersion"], "recapitalization-1.1.0")
        self.assertEqual(result["proposedDistributionFundingStatus"], "blocked_debt_funding")
        self.assertTrue(result["distributionWithheldForDebtFunding"])
        self.assertEqual((result["requestedDistributionMinor"], result["distributionMinor"],
                          result["unfulfilledDistributionMinor"]), ("100", "0", "100"))
        # Retained cash 105 funds operating outflow 50 and interest 20, leaving 35.
        self.assertEqual(result["retainedCashMinor"], "105")
        self.assertEqual(result["debtSchedule"]["periods"][0]["closingCashMinor"], "35")
        self.assertEqual(result["computationStatus"], "computed")

    def test_withholding_an_insufficient_distribution_keeps_the_funding_block(self):
        candidate = config("recapitalization")
        candidate["proposedDebt"]["periods"][0]["operatingCashFlowMinor"] = "-1000"
        result = recapitalization_funding_priority(candidate)
        self.assertTrue(result["distributionWithheldForDebtFunding"])
        self.assertEqual(result["distributionMinor"], "0")
        self.assertEqual(result["computationStatus"], "blocked_debt_funding")


class SeparationReconciliationPolicyTests(unittest.TestCase):
    def test_explicit_forecast_pool_reconciles_without_replacing_history(self):
        candidate = config("spin-off")
        pool = candidate["periods"][0]["poolOutcomes"][0]
        for field in pool.keys() - {"poolId"}:
            pool[field] = "0"
        result = spin_off(candidate)
        self.assertEqual(result["historicalAllocations"], [
            {"id": "it", "basis": "revenue", "parentAllocatedMinor": "60", "spinAllocatedMinor": "40"},
        ])
        self.assertEqual(result["forecastStatus"], "explicit_standalone_assumptions_not_historical_allocations")
        row = result["periods"][0]
        # Baseline 1000 - 300 - 200 = 500; incremental and one-time costs total 50.
        # TSA 20 is paid by SpinCo and received by ParentCo.
        self.assertEqual((row["parentOperatingCashMinor"], row["spinOperatingCashMinor"]), ("315", "135"))
        self.assertEqual((row["unseparatedOperatingCashMinor"], row["documentedSeparationAdjustmentMinor"],
                          row["combinedResidualMinor"]), ("500", "-50", "0"))
        candidate["periods"][0]["poolOutcomes"] = []
        with self.assertRaisesRegex(NumericalError, "MISSING_POOL_OUTCOME"):
            spin_off(candidate)

    def test_ledger_class_and_perimeter_reconcile_before_forecast_presentation(self):
        candidate = config("carve-out")
        result = carve_out(candidate)
        columns = result["columns"]
        self.assertEqual(columns["reportedHistory"], {"revenueMinor": "400", "directCostMinor": "200", "directContributionMinor": "200"})
        self.assertEqual(columns["allocatedHistory"], {"allocatedSharedCostMinor": "40", "allocatedContributionMinor": "160"})
        self.assertEqual(columns["standaloneForecast"][0]["operatingCashMinor"], "115")
        swapped = copy.deepcopy(candidate)
        costs = [line for line in swapped["ledgerLines"] if line["id"] in ("pc", "sc")]
        costs[0]["perimeter"], costs[1]["perimeter"] = costs[1]["perimeter"], costs[0]["perimeter"]
        with self.assertRaisesRegex(NumericalError, "LEDGER_PERIMETER_RECONCILIATION"):
            carve_out(swapped)
        unmapped = carve_out(config("carve-out", 1))
        self.assertEqual(unmapped["computationStatus"], "blocked_unmapped_ledger")
        self.assertIsNone(unmapped["columns"])
