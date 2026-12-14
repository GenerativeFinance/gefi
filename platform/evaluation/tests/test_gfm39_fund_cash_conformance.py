"""Keep the registered GF-M39 checks executable and sensitive to incorrect results."""

import json
import unittest

from frozen_owner_study import STUDIES
from gfm39_fund_cash_conformance import call_dates, gap_counts, run, stress_checks


def frozen_case(study, case_id):
    cases = json.loads((STUDIES / f"fund-cash-{study}-2026-12-04-observed.json").read_text())["cases"]
    return next(row for row in cases if row["id"] == case_id)


class FundCashConformanceTests(unittest.TestCase):
    def test_registered_populations_and_required_observations(self):
        result = run()
        self.assertEqual(result["status"], "passed", result["criterionOutcomes"])
        self.assertEqual(len(result["observations"]), 22)
        self.assertEqual({m["value"] for m in result["metrics"]}, {0})
        self.assertTrue(all(m["denominator"] > 0 for m in result["metrics"]))
        self.assertIn("forecast-error", result["unavailableMetrics"])

    def test_changed_recycling_check_and_excluded_stress_do_not_pass(self):
        row = frozen_case("stress", "recycling-limit-override")["observed"]
        self.assertEqual(stress_checks(row)[:2], ((0, 18), False))
        recycling = next(check for check in row["baselineReconciliation"]["checks"]
                         if check["check"] == "recycling_no_double_count")
        recycling["absoluteResidualMinor"] = "1"
        row["liquidityRequirement"]["excludedInfeasibleStressIds"] = []
        self.assertEqual(stress_checks(row)[:2], ((1, 18), True))

    def test_dropped_infeasible_call_and_fabricated_gap_are_detected(self):
        case = frozen_case("dispersion", "partially-infeasible")
        output = case["observed"]
        args = output["scenarios"], output["callDateDistributions"], case["input"]["timing"]["quantiles"]
        self.assertEqual(call_dates(*args)[0], 0)
        self.assertFalse(gap_counts(output))
        output["callDateDistributions"][0]["outcomes"].pop()
        output["firstFundingGapDateDistribution"]["outcomes"][0]["count"] += 1
        self.assertNotEqual(call_dates(*args)[0], 0)
        self.assertTrue(gap_counts(output))
