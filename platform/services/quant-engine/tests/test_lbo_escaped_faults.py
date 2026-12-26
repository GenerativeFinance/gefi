"""#1236: GF-M23 lbo-1.0.0 rules that no test protected.

Each test catches faults in ci/financial-faults/gfm23-lbo.json that every earlier test passed.
Expected values follow from the inputs by hand: a 200 loan at 10% for one year with 60 of
operating cash accrues 20 of interest and, with a full sweep, leaves 160 owed. The producer is
unchanged. The last test covers a rule
that only a stored study result noticed.
"""

import copy
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.lbo import lbo

CASE = json.loads(Path(__file__).with_name("lbo-fixtures.json").read_text())["cases"][0]["input"]


def deal(**changes):
    config = copy.deepcopy(CASE)
    config.update(changes)
    return config


class LboEscapedFaults(unittest.TestCase):
    def test_entry_debt_with_arrears_is_refused(self):
        for field in ("openingUnpaidInterestMinor", "openingUnpaidFeesMinor"):
            with self.subTest(field=field):
                config = deal()
                config["debt"]["facilities"][0][field] = "1"
                with self.assertRaises(NumericalError) as caught:
                    lbo(config)
                self.assertEqual(caught.exception.code, "ENTRY_DEBT_ARREARS")

    def test_uses_include_entry_fees_and_opening_cash(self):
        # 300 enterprise value + 7 fees + 5 cash = 200 debt + 112 equity.
        config = deal(entryFeesMinor="7", equityInvestmentMinor="112")
        config["debt"]["openingCashMinor"] = "5"
        result = lbo(config)
        self.assertEqual(result["usesMinor"], "312")
        self.assertEqual(result["entryFundingResidualMinor"], "0")
        self.assertEqual(result["computationStatus"], "computed")

    def test_an_entry_surplus_blocks_the_result(self):
        result = lbo(deal(equityInvestmentMinor="101"))
        self.assertEqual(result["entryFundingResidualMinor"], "1")
        self.assertEqual(result["computationStatus"], "blocked_entry_funding")
        self.assertIsNone(result["equityProceedsMinor"])

    def test_prepayment_fees_are_an_exit_cost(self):
        # 400 - (10 + 15) costs - 160 owed = 215.
        result = lbo(deal(exitPrepaymentFeesMinor="15"))
        self.assertEqual(result["exitCostsPaidMinor"], "25")
        self.assertEqual(result["equityProceedsMinor"], "215")

    def test_unpaid_exit_costs_alone_mean_insolvent(self):
        # No debt: 6 of exit value cannot pay 10 of exit costs, and no creditor is owed.
        config = deal(equityInvestmentMinor="300", exitEnterpriseValueMinor="6")
        config["debt"]["facilities"][0]["openingPrincipalMinor"] = "0"
        config["debt"]["periods"][0]["operatingCashFlowMinor"] = "0"
        result = lbo(config)
        self.assertEqual(result["unpaidCreditorMinor"], "0")
        self.assertEqual(result["unpaidExitCostsMinor"], "4")
        self.assertEqual(result["solvencyStatus"], "insolvent")

    def test_debt_service_is_interest_principal_and_fees(self):
        # 60 of cash flow over 20 interest + 6 scheduled principal + 4 fees.
        config = deal()
        config["debt"]["periods"][0]["actions"][0].update(scheduledPrincipalMinor="6", fixedFeeMinor="4")
        self.assertEqual(lbo(config)["debtServiceCoverage"], [{"numerator": "2", "denominator": "1"}])

    def test_an_early_exit_leaves_the_input_unchanged(self):
        config = deal()
        later = copy.deepcopy(config["debt"]["periods"][0])
        later.update(startDate="2027-01-01", endExclusive="2028-01-01")
        config["debt"]["periods"].append(later)
        before = copy.deepcopy(config)
        self.assertEqual(lbo(config)["exitDate"], "2027-01-01")
        self.assertEqual(config, before)

    def test_an_undeclared_transaction_policy_is_refused(self):
        with self.assertRaises(NumericalError) as caught:
            lbo(deal(transactionPolicy="interim_dividends"))
        self.assertEqual(caught.exception.code, "LBO_POLICY")


if __name__ == "__main__":
    unittest.main()
