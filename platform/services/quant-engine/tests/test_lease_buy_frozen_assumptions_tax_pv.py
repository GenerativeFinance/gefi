"""#159: GF-M47 frozen assumptions, refused tax inputs and an independent present-value comparison.

lease-buy-1.0.0 is an unlevered, pre-tax economic cash-cost comparison. The retained fixtures have one or two periods,
a 0% or 10% rate and no deposit together with a non-zero rate. These tests pin:
- frozen assumptions: a run never changes its input, never shares mutable objects with its output, and gives the
  same bytes on re-run; any field outside the declared assumption set (tax rate, jurisdiction, renewal option,
  per-period tax shield) is refused, so a tax or option assumption cannot be ignored silently;
- tax: every tax-bearing policy name is refused and the output states the pre-tax exclusion;
- present value: a three-period hand case with upfront, deposit, early termination fee, deposit refund, replacement
  service, maintenance on both sides and a terminal residual, at 5% per period, rebuilt with Fraction discounting;
  the break-even residual flips the ranking exactly; the per-unit residual sensitivity is 1/(1+r)^n; adding the same
  cash stream to both choices leaves the difference unchanged.
Arithmetic checks only; no accounting, tax or option-value claim.
"""
import copy
from fractions import Fraction
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.lease_buy import lease_vs_buy

HERE = Path(__file__).resolve().parent
FIXTURES = json.loads((HERE / "lease-buy-fixtures.json").read_text())["cases"]
STUDY = json.loads((HERE / "reference_studies/lease-buy-2026-12-04-inputs.json").read_text())["cases"]
R = Fraction(21, 20)  # 5% per period


def fr(r):
    return Fraction(int(r["numerator"]), int(r["denominator"]))


def hand():
    c = copy.deepcopy(FIXTURES[2]["input"])
    c.update(discountRatePpmPerPeriod=50_000, purchaseCostMinor="10000", purchaseResidualMinor="4000",
             leaseUpfrontMinor="1000", leaseDepositMinor="2000", leaseDepositRefundMinor="2000",
             terminationPeriodIndex=2, terminationFeeMinor="500", residualScenariosMinor=["37", "0", "4000", "36"])
    c["periods"] = [
        {"date": d, "leasePaymentMinor": pay, "leaseMaintenanceMinor": lm, "replacementServiceMinor": rep,
         "buyMaintenanceMinor": "200"}
        for d, pay, lm, rep in [("2027-01-01", "3000", "100", "0"), ("2028-01-01", "3000", "100", "0"),
                                ("2028-12-31", "0", "0", "3600")]]
    return c


class LeaseBuyFrozenAssumptions(unittest.TestCase):
    def inputs(self):
        return [c["input"] for c in FIXTURES + STUDY] + [hand()]

    def test_runs_do_not_mutate_or_alias_their_assumptions(self):
        ran = 0
        for inp in self.inputs():
            frozen = copy.deepcopy(inp)
            try:
                first = lease_vs_buy(inp)
            except NumericalError:
                self.assertEqual(inp, frozen)
                continue
            ran += 1
            self.assertEqual(inp, frozen)
            snapshot = json.dumps(first, sort_keys=True)
            inp["periods"][0]["leasePaymentMinor"] = "999999"   # caller edits after the run
            inp["residualScenariosMinor"].append("1")
            self.assertEqual(json.dumps(first, sort_keys=True), snapshot)
            self.assertEqual(json.dumps(lease_vs_buy(copy.deepcopy(frozen)), sort_keys=True), snapshot)
        self.assertGreaterEqual(ran, 5)

    def test_undeclared_tax_jurisdiction_and_option_assumptions_are_refused(self):
        self.assertEqual(lease_vs_buy(hand())["modelVersion"], "lease-buy-1.0.0")  # the unmodified hand case runs
        for key, value in [("taxRatePpm", 250_000), ("taxJurisdiction", "US"), ("renewalOptionPeriods", 2),
                           ("depreciationPolicy", "straight_line")]:
            c = hand()
            c[key] = value
            with self.subTest(key), self.assertRaisesRegex(NumericalError, "INPUT_FIELDS: leaseBuy"):
                lease_vs_buy(c)
        for key in ("taxShieldMinor", "leaseInterestDeductionMinor"):
            c = hand()
            c["periods"][1][key] = "100"
            with self.subTest(key), self.assertRaisesRegex(NumericalError, "INPUT_FIELDS: period"):
                lease_vs_buy(c)

    def test_tax_bearing_policies_are_refused_and_pre_tax_is_stated(self):
        for field, value in [("economicPolicy", "unlevered_after_tax_us"), ("economicPolicy", "unlevered_after_tax_gb"),
                             ("economicPolicy", "levered_pre_tax_no_accounting_policy"),
                             ("servicePolicy", "assume_renewal_at_market")]:
            c = hand()
            c[field] = value
            with self.subTest(value), self.assertRaisesRegex(NumericalError, "UNSUPPORTED_LEASE_TAX_FINANCING_POLICY"):
                lease_vs_buy(c)
        out = lease_vs_buy(hand())
        self.assertEqual(out["tax"], {"status": "excluded_by_explicit_pre_tax_policy"})
        self.assertEqual(out["accounting"]["status"], "unavailable")


class LeaseBuyPresentValue(unittest.TestCase):
    def test_hand_three_period_present_costs(self):
        out = lease_vs_buy(hand())
        # Lease: t0 1000 upfront + 2000 deposit; t1 3000 + 100; t2 3000 + 100 + 500 fee - 2000 refund; t3 3600 replacement.
        # Buy:   t0 10000; t1 200; t2 200; t3 200 - 4000 residual.
        self.assertEqual([(r["leaseCostMinor"], r["buyCostMinor"]) for r in out["cashFlows"]],
                         [("3000", "10000"), ("3100", "200"), ("1600", "200"), ("3600", "-3800")])
        lease = 3000 + 3100 / R + 1600 / R**2 + 3600 / R**3
        buy = 10000 + 200 / R + 200 / R**2 - 3800 / R**3
        self.assertEqual((lease, buy), (Fraction(32455000, 3087), Fraction(65654000, 9261)))
        self.assertEqual((fr(out["leasePresentCostExactMinor"]), fr(out["buyPresentCostExactMinor"])), (lease, buy))
        self.assertEqual((out["leasePresentCostMinor"], out["buyPresentCostMinor"]), ("10513", "7089"))
        self.assertEqual(fr(out["leaseMinusBuyExactMinor"]), lease - buy)
        self.assertEqual(out["lowerPresentCost"], "buy")

    def test_break_even_residual_flips_the_ranking_exactly(self):
        out = lease_vs_buy(hand())
        self.assertEqual(fr(out["breakEvenTerminalResidualExactMinor"]), Fraction(289, 8))  # 36.125
        self.assertEqual([r["residualMinor"] for r in out["residualSensitivities"]], ["37", "0", "4000", "36"])  # input order
        rows = {r["residualMinor"]: fr(r["leaseMinusBuyExactMinor"]) for r in out["residualSensitivities"]}
        self.assertLess(rows["36"], 0)
        self.assertGreater(rows["37"], 0)
        self.assertEqual(rows["4000"], fr(out["leaseMinusBuyExactMinor"]))
        self.assertEqual(rows["37"] - rows["36"], 1 / R**3)
        self.assertEqual(rows["0"] + Fraction(289, 8) / R**3, 0)
        for residual, rank in [("36", "lease"), ("37", "buy")]:
            c = hand()
            c["purchaseResidualMinor"] = residual
            self.assertEqual(lease_vs_buy(c)["lowerPresentCost"], rank)

    def test_a_cash_stream_common_to_both_choices_cancels(self):
        base = lease_vs_buy(hand())
        c = hand()
        # The same 700 / 0 / 1234 on both sides; after termination the lease side carries it as replacement service.
        for p, extra, lease_key in zip(c["periods"], (700, 0, 1234),
                                       ("leaseMaintenanceMinor", "leaseMaintenanceMinor", "replacementServiceMinor")):
            p[lease_key] = str(int(p[lease_key]) + extra)
            p["buyMaintenanceMinor"] = str(int(p["buyMaintenanceMinor"]) + extra)
        out = lease_vs_buy(c)
        self.assertNotEqual(out["leasePresentCostExactMinor"], base["leasePresentCostExactMinor"])
        self.assertEqual(out["leaseMinusBuyExactMinor"], base["leaseMinusBuyExactMinor"])
        self.assertEqual(out["breakEvenTerminalResidualExactMinor"], base["breakEvenTerminalResidualExactMinor"])

    def test_zero_rate_is_the_undiscounted_sum_and_signs_are_cost_positive(self):
        c = hand()
        c["discountRatePpmPerPeriod"] = 0
        out = lease_vs_buy(c)
        self.assertEqual(fr(out["leasePresentCostExactMinor"]), 3000 + 3100 + 1600 + 3600)
        self.assertEqual(fr(out["buyPresentCostExactMinor"]), 10000 + 200 + 200 - 3800)
        self.assertEqual(fr(out["breakEvenTerminalResidualExactMinor"]), 10000 + 600 - 11300)  # -700: buy is cheaper even with no residual
        self.assertEqual(out["lowerPresentCost"], "buy")


if __name__ == "__main__":
    unittest.main()
