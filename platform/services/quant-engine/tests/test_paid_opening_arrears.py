"""GF-M42 and GF-M31: interest and fees that are unpaid at the start are paid once (#1236).

Both models run debt_schedule one period at a time and hand its closing balances to the next period. If a balance were
not cleared after its payment, the next period would charge it again. The loans here owe 7 of interest and 5 of fees at
the start, bear no interest and repay no principal, so the only debt payment is 12 in the first period.
"""

import copy
import json
import unittest
from pathlib import Path

from gefi_quant.financed_startup import financed_startup_model
from gefi_quant.project_finance import project_finance

ARREARS = {"openingUnpaidInterestMinor": "7", "openingUnpaidFeesMinor": "5"}


def fixture(name):
    return json.loads(Path(__file__).with_name(f"{name}-fixtures.json").read_text())["cases"][0]["input"]


def debt_payments(result):
    return [row["debt"]["cashPaidMinor"] for row in result["periods"]]


class PaidOpeningArrears(unittest.TestCase):
    def test_project_finance(self):
        config = fixture("project-finance")
        config["facilities"][0].update(ARREARS, openingPrincipalMinor="80", maturityDate="2031-01-01")
        operation = config["periods"][1]
        operation.update(revenueMinor="100", permittedDistributionMinorMax="0")
        operation["debtActions"][0]["scheduledPrincipalMinor"] = "0"
        years = ["2027-01-01", "2028-01-01", "2028-12-31", "2029-12-31"]
        config.update(openingCashMinor="0", reserveCashMinor="0", periods=[
            {**copy.deepcopy(operation), "startDate": a, "endExclusive": b} for a, b in zip(years, years[1:])])
        result = project_finance(config)
        self.assertEqual(result["computationStatus"], "computed")
        self.assertEqual(debt_payments(result), ["12", "0", "0"])
        # 100 a year, less 12 once.
        self.assertEqual([row["closingCashMinor"] for row in result["periods"]], ["88", "188", "288"])

    def test_financed_startup(self):
        config = fixture("financed-startup")
        config["operating"]["openingCashMinor"] = "1000"
        config["facilities"][0].update(ARREARS)
        for (action,) in config["debtActionsByPeriod"]:
            action.update(drawMinor="0", scheduledPrincipalMinor="0")
        result = financed_startup_model(config)
        self.assertEqual(result["computationStatus"], "computed")
        self.assertEqual(debt_payments(result), ["12", "0", "0"])
        # 1,000 less 50 of operating cost a month, and 12 once.
        self.assertEqual([row["closingCashMinor"] for row in result["periods"]], ["938", "888", "838"])
        self.assertEqual([row["closingTotalDebtLiabilitiesMinor"] for row in result["periods"]], ["0", "0", "0"])


if __name__ == "__main__":
    unittest.main()
