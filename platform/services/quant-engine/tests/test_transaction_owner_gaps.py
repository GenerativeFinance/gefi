"""Owner validation for GF-M28 PPA (#141), GF-M21 merger (#134), GF-M22 accretion/dilution (#135),
GF-M23 LBO (#136), GF-M24 MBO (#137) and GF-M27 recapitalization (#140).

These are the cases where the existing suite has no test that fails under a plausible error:
- contingent consideration and deferred tax in the merger closing balance sheet;
- fractional share issuance;
- a bargain purchase that includes contingent consideration;
- scheduled amortization over more than one period;
- revolver repayment under a priority sweep;
- unfunded debt service;
- return metrics with no investment outflow.

Expected values are derived by hand in the comments, never copied from producer output.
"""
import copy, json, math, unittest
from fractions import Fraction
from pathlib import Path

from gefi_quant.accretion_dilution import accretion_dilution
from gefi_quant.lbo import lbo
from gefi_quant.merger import merger
from gefi_quant.purchase_allocation import purchase_allocation
from gefi_quant.recapitalization import recapitalization

TESTS = Path(__file__).parent


def fixture(name, index=0):
    return copy.deepcopy(json.loads((TESTS / f"{name}-fixtures.json").read_text())["cases"][index]["input"])


def frac(value):
    return Fraction(int(value["numerator"]), int(value["denominator"]))


class PurchaseAccounting(unittest.TestCase):
    def test_merger_books_contingent_consideration_and_deferred_tax(self):
        # Mixed deal: cash 150 + stock 150 + contingent 30 = 330 against net identifiable assets
        # 200 - 50 - DTL 20 = 130, so goodwill is 200 (150 without them). Other assets rise by 50,
        # other liabilities by 20 + 30 = 50 (100 -> 150). Cash, debt and equity are unchanged:
        # 475 + 860 = 350 + 150 + 835. Neither item moves net income (1237/10).
        c = fixture("merger", 2)
        c["allocation"].update(contingentFairValueMinor="30", deferredTaxLiabilityMinor="20")
        bs = merger(c)["closingBalanceSheet"]
        self.assertEqual((bs["cashMinor"], bs["otherAssetsMinor"], bs["debtMinor"], bs["otherLiabilitiesMinor"],
                          bs["equityMinor"], bs["residualMinor"]), ("475", "860", "350", "150", "835", "0"))
        self.assertEqual(frac(merger(c)["proFormaNetIncomeExactMinor"]), Fraction(1237, 10))

    def test_fractional_share_issuance_is_exact(self):
        # Stock 150 at a unit price of 7: 150/7 new units, weighted 100 + 150/7 = 850/7. Pro forma
        # EPS 123.7 / (850/7) = 8659/8500; standalone 1, so the relative change is 159/8500.
        # Flooring to 21 units would give 123.7/121.
        a = fixture("accretion-dilution", 2)
        a["transaction"]["buyer"]["unitPriceNumerator"] = "7"
        eps = accretion_dilution(a)["eps"]
        self.assertEqual(frac(eps["proForma"]), Fraction(8659, 8500))
        self.assertEqual(frac(eps["relativeChange"]), Fraction(159, 8500))

    def test_bargain_purchase_includes_contingent_consideration(self):
        # Cash 30 + contingent 20 = 50 against net identifiable assets 100 - 20 - DTL 10 = 70:
        # residual -20, so goodwill 0 and a bargain of 20 for review (40 if contingent were dropped).
        p = fixture("purchase-allocation")
        p.update(cashConsiderationMinor="30", stockFairValueMinor="0", contingentFairValueMinor="20")
        r = purchase_allocation(p)
        self.assertEqual((r["signedResidualMinor"], r["goodwillMinor"], r["bargainAmountRequiringReviewMinor"]),
                         ("-20", "0", "20"))


class LeveragedStructures(unittest.TestCase):
    def two_period_amortizing(self):
        c = fixture("lbo")
        debt = c["debt"]
        debt["sweepPpm"] = 0
        first = debt["periods"][0]
        first["actions"][0]["scheduledPrincipalMinor"] = "40"
        second = copy.deepcopy(first)
        second.update(startDate="2027-01-01", endExclusive="2028-01-01")
        debt["periods"].append(second)
        c["exitPeriodCount"] = 2
        return c

    def test_scheduled_amortization_over_two_periods(self):
        # P1: interest 200 x 10% = 20; 60 - 20 - 40 = 0 cash; principal 160.
        # P2: interest on 160 = 16; 60 - 16 - 40 = 4 cash; principal 120.
        # Exit: 400 + 4 - 10 fees - 120 to creditors = 274. Over 730 days ACT/365F = 2 years, the
        # IRR is sqrt(2.74) - 1.
        r = lbo(self.two_period_amortizing())
        f1, f2 = (p["facilities"][0] for p in r["debtSchedule"]["periods"])
        self.assertEqual((f1["interestPaidMinor"], f1["closingPrincipalMinor"]), ("20", "160"))
        self.assertEqual((f2["interestPaidMinor"], f2["closingPrincipalMinor"]), ("16", "120"))
        self.assertEqual(r["debtSchedule"]["periods"][1]["closingCashMinor"], "4")
        self.assertEqual(r["equityProceedsMinor"], "274")
        self.assertEqual(r["irr"]["status"], "unique")
        self.assertAlmostEqual(r["irr"]["annualRate"], math.sqrt(2.74) - 1, places=9)

    def test_sweep_repays_the_senior_revolver_before_the_term_loan(self):
        # Revolver (priority 0) draws 50; the term loan (priority 1) is 150; equity 150 keeps
        # sources = uses = 300. Interest 5 + 15 = 20, so 60 + 50 - 20 = 90 is swept: revolver 50
        # (closing 0), then term 40 (closing 110). Exit 400 - 10 - 110 = 280. Total repayment is
        # the same under a reversed or pro-rata sweep, so the per-facility amounts are what matter.
        c = fixture("lbo")
        debt = c["debt"]
        term = debt["facilities"][0]
        term.update(priority=1, commitmentMinor="150", openingPrincipalMinor="150")
        revolver = copy.deepcopy(term)
        revolver.update(id="rcf", kind="revolver", priority=0, commitmentMinor="100", openingPrincipalMinor="0",
                        drawPolicy="up_to_commitment")
        debt["facilities"].insert(0, revolver)
        debt["periods"][0]["actions"].insert(0, {"facilityId": "rcf", "drawMinor": "50",
                                                 "scheduledPrincipalMinor": "0", "fixedFeeMinor": "0"})
        c["equityInvestmentMinor"] = "150"
        r = lbo(c)
        facilities = {f["facilityId"]: f for f in r["debtSchedule"]["periods"][0]["facilities"]}
        self.assertEqual((facilities["rcf"]["sweepPrincipalPaidMinor"], facilities["rcf"]["closingPrincipalMinor"]),
                         ("50", "0"))
        self.assertEqual((facilities["loan"]["sweepPrincipalPaidMinor"], facilities["loan"]["closingPrincipalMinor"]),
                         ("40", "110"))
        self.assertEqual(r["equityProceedsMinor"], "280")

    def test_unfunded_debt_service_blocks_the_exit_and_the_recap(self):
        # Operating cash -50 cannot pay the 20 of interest. No exit or IRR may be computed on
        # negative cash.
        c = fixture("lbo")
        c["debt"]["periods"][0]["operatingCashFlowMinor"] = "-50"
        r = lbo(c)
        self.assertEqual(r["computationStatus"], "blocked_debt_funding")
        self.assertIsNone(r["irr"])
        # Recap: opening cash 5 after the transaction, then -50, so closing -45. The shortfall is
        # 20 unpaid interest + 45 = 65.
        x = fixture("recapitalization")
        x["proposedDebt"]["periods"][0]["operatingCashFlowMinor"] = "-50"
        rx = recapitalization(x)
        self.assertEqual(rx["computationStatus"], "blocked_debt_funding")
        period = rx["debtSchedule"]["periods"][0]
        self.assertEqual((period["closingCashMinor"], period["fundingShortfallMinor"]), ("-45", "65"))

    def test_no_investment_outflow_has_no_irr_or_moic(self):
        # Entry value 200 is fully debt funded (equity 0), so the sponsor flows are 0 then +230.
        # With no sign change, IRR is undefined and MOIC has a zero denominator.
        c = fixture("lbo")
        c.update(equityInvestmentMinor="0", entryEnterpriseValueMinor="200")
        r = lbo(c)
        self.assertEqual(r["equityProceedsMinor"], "230")
        self.assertEqual(r["irr"]["status"], "undefined")
        self.assertIsNone(r["irr"]["annualRate"])
        self.assertIsNone(r["moic"])


if __name__ == "__main__":
    unittest.main()
