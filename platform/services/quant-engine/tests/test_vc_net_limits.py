"""GF-M33 attribution and net result: limits, and residuals that show a wrong input (#1236)."""

import copy
import unittest
from fractions import Fraction as F
from unittest import mock

from gefi_quant.cash import NumericalError
from gefi_quant.vc_portfolio_attribution import vc_portfolio_attribution
from gefi_quant.vc_portfolio_net import vc_portfolio_net
from test_vc_portfolio_attribution import config as attribution_config
from test_vc_portfolio_net import FOUR, config, fee, portfolio, position


def value(r):
    return F(int(r["numerator"]), int(r["denominator"]))


def altered(change):
    """The attribution of a net report that `change` has altered."""
    def report(c):
        result = copy.deepcopy(vc_portfolio_net(c))
        change(result)
        return result
    with mock.patch("gefi_quant.vc_portfolio_attribution.vc_portfolio_net", report):
        return vc_portfolio_attribution(attribution_config())


class AttributionResiduals(unittest.TestCase):
    # The reference has paid in 1,500, cash of 270, values of 1,200 and a fund value of 1,470.

    def test_cash_and_values(self):
        found = altered(lambda r: r["gross"].update(fundCashMinor="277", holdingNavMinor="1205"))["fundLink"]
        self.assertEqual((found["cashIdentityResidualMinor"], found["holdingNavResidualMinor"]), ("7", "5"))

    def test_the_fund_value(self):
        # 15 more of 1,500.
        found = altered(lambda r: r["gross"].update(fundNavMinor="1485"))["fundLink"]
        self.assertEqual(value(found["gainDecompositionResidual"]), F(1, 100))
        self.assertEqual(value(found["deploymentIdentity"]["residual"]), F(1, 100))
        self.assertEqual(value(found["sliceOneTvpiResidual"]), F(1, 100))

    def test_a_position_multiple(self):
        def change(r):
            r["gross"]["positions"][0]["metrics"]["tvpi"] = {"numerator": "11", "denominator": "7"}
        self.assertEqual(value(altered(change)["positions"][0]["multiples"]["sliceOneTvpiResidual"]), F(1, 7))

    def test_the_net_multiple(self):
        def change(r):
            r["tvpiBridge"]["netTvpi"] = {"numerator": "221", "denominator": "105"}
        self.assertEqual(value(altered(change)["netChain"]["residual"]), 1)


class NetLimits(unittest.TestCase):
    def test_the_number_of_entries(self):
        many = [fee("e%d" % i, "2026-03-31", "fund_expense", "0") for i in range(2001)]
        self.assertEqual(vc_portfolio_net(config(many[:2000]))["amounts"]["fundExpensesMinor"], "0")
        with self.assertRaises(NumericalError) as caught:
            vc_portfolio_net(config(many))
        self.assertEqual(caught.exception.code, "FEE_LEDGER_LIMIT")

    def test_the_first_day(self):
        found = vc_portfolio_net(config([fee("a", "2026-01-01", "management_fee", "50")]))
        self.assertEqual(found["amounts"]["netPaidInMinor"], "1050")

    def test_entries_follow_their_dates_and_names(self):
        same_day = [fee("b", "2026-03-31", "fund_expense", "1"), fee("a", "2026-03-31", "fund_expense", "1")]
        found = vc_portfolio_net(config(FOUR[::-1] + same_day))
        self.assertEqual([row["id"] for row in found["feeLedger"]], ["a", "b", "mf", "ex", "ci", "cb"])

    def test_a_write_off_needs_no_amount(self):
        pf = portfolio()
        pf["positions"].append(position("B", [("b1", "2026-02-01", "invest", "10", "100"),
                                              ("b2", "2026-09-01", "write_off", "10", "0")], ("mB", "2027-01-01", "0", "100")))
        found = vc_portfolio_net(config(pf=pf))["cashFlowCoverage"]
        self.assertEqual((found["completePositions"], found["positions"][1]["reasons"]), (2, []))


if __name__ == "__main__":
    unittest.main()
