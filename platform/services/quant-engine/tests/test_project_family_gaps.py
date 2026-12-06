"""Owner validation for GF-M44 (#156) and GF-M45 (#157): outages, terminal obligations, phased
inventory and slow sales.

Every expected value is derived by hand in the comments. The fixtures are the Session 03 reference
builders (wind_farm, three_home_scheme) with small edits.
"""
import unittest
from fractions import Fraction

from gefi_quant.cash import NumericalError
from gefi_quant.re_development import re_development
from gefi_quant.renewable import renewable, renewable_v1_1
from s03_reference_cases_infrastructure import three_home_scheme, wind_farm


def frac(value):
    return Fraction(int(value["numerator"]), int(value["denominator"]))


class RenewableTerminalAndOutage(unittest.TestCase):
    def test_debt_left_after_the_last_period_is_not_a_computed_result(self):
        # Loan 20,000,000 repaid 10,000,000 then 5,000,000 with maturity moved to 2029: a tail of
        # 20,000,000 - 15,000,000 = 5,000,000 remains after the final modelled period. GF-M43
        # already treats this as blocked_terminal_debt. GF-M44 reported "computed" before this fix.
        c = wind_farm()
        c["project"]["facilities"][0]["maturityDate"] = "2029-01-01"
        c["project"]["periods"][1]["debtActions"][0]["scheduledPrincipalMinor"] = "5000000"
        legacy = renewable(c)
        self.assertEqual(legacy["modelVersion"], "renewable-1.0.0")
        self.assertEqual(legacy["computationStatus"], "computed")
        r = renewable_v1_1(c)
        self.assertEqual(r["modelVersion"], "renewable-1.1.0")
        self.assertEqual(r["projectFinance"]["debtTailMinor"], "5000000")
        self.assertEqual(r["computationStatus"], "blocked_terminal_debt")

    def test_full_year_outage_produces_no_energy_and_cannot_service_debt(self):
        # 8760 outage hours in a 365-day year: generation 0, settlement 0, so CFADS is minus the
        # opex, -3,609,800. That cannot pay 1,000,000 interest plus 10,000,000 principal.
        c = wind_farm()
        c["intervals"][0]["outageHours"] = 8760
        r = renewable_v1_1(c)
        g = r["generation"][0]
        self.assertEqual(frac(g["generationMwh"]), 0)
        self.assertEqual(g["electricitySettlementMinor"], "0")
        self.assertEqual(r["projectFinance"]["periods"][0]["cfadsMinor"], "-3609800")
        self.assertEqual(r["computationStatus"], "blocked_default_terms_required")

    def test_credit_cash_is_refused_in_a_period_without_operation(self):
        c = wind_farm()
        c["commercialOperationDate"] = "2027-01-01"
        c["intervals"][0].update(realizedCreditCashMinor="100", outageHours=0)
        self.assertEqual(renewable(c)["generation"][0]["realizedCreditCashMinor"], "100")
        with self.assertRaisesRegex(NumericalError, "CREDIT_WITHOUT_OPERATION"):
            renewable_v1_1(c)


class DevelopmentInventoryAndSales(unittest.TestCase):
    def test_oversell_is_checked_cumulatively_across_months(self):
        # Phase a has 2 homes. One is sold in February; selling 2 more in March would make 3 of 2.
        # A per-contract check (units <= phase units) would accept the March contract.
        c = three_home_scheme()
        c["months"][2]["contracts"][0]["units"] = "2"
        with self.assertRaisesRegex(NumericalError, "SALE_BEFORE_AVAILABILITY_OR_OVERSELL"):
            re_development(c)

    def test_slow_sale_completing_later_carries_the_extra_cost(self):
        # b1 moves from March to an added April month with 10,000 more carry cost. Receipts are
        # still 2,800,000. Cost is land 300,000 + build 1,200,000 + other 20,000 + 50,000 + 10,000
        # = 1,580,000. Interest on 600,000 at 7.2% ACT/360 is 3,720 (Jan, 31d), 3,360 (Feb, 28d)
        # and 3,720 (Mar, 31d) = 10,800, with the loan repaid in March. Profit is
        # 2,800,000 - 1,580,000 - 10,800 = 1,209,200; distribution 600,000 + 1,209,200 = 1,809,200;
        # MOIC 1,809,200 / 600,000 = 4523/1500.
        c = three_home_scheme()
        c["debt"]["facilities"][0]["maturityDate"] = "2026-05-01"
        contract = c["months"][2]["contracts"].pop()
        receipt = c["months"][2]["receipts"].pop()
        c["months"].append({"landCostMinor": "0", "otherCashCostsMinor": "10000",
                            "phaseCosts": [{"phaseId": "a", "amountMinor": "0"}, {"phaseId": "b", "amountMinor": "0"}],
                            "equityContributionMinor": "0", "contracts": [contract], "receipts": [receipt]})
        c["debt"]["periods"].append({"startDate": "2026-04-01", "endExclusive": "2026-05-01",
                                     "operatingCashFlowMinor": "0",
                                     "actions": [{"facilityId": "loan", "drawMinor": "0",
                                                  "scheduledPrincipalMinor": "0", "fixedFeeMinor": "0"}]})
        r = re_development(c)
        self.assertEqual(r["developerProfitMinor"], "1209200")
        self.assertEqual(r["finalDistributionMinor"], "1809200")
        self.assertEqual(frac(r["developerMoic"]), Fraction(4523, 1500))

    def test_unrepaid_development_loan_leaves_the_result_incomplete(self):
        # Maturity moved to June and the March repayment removed: 600,000 is still owed after the
        # last month, so profit, distribution and MOIC must not be reported.
        c = three_home_scheme()
        c["debt"]["facilities"][0]["maturityDate"] = "2026-06-01"
        c["debt"]["periods"][2]["actions"][0]["scheduledPrincipalMinor"] = "0"
        r = re_development(c)
        self.assertIsNone(r["developerProfitMinor"])
        self.assertIsNone(r["finalDistributionMinor"])
        self.assertEqual(r["debtTailMinor"], "600000")
        self.assertNotEqual(r["realizationStatus"], "complete")
        self.assertIsNone(r["developerMoic"])


if __name__ == "__main__":
    unittest.main()
