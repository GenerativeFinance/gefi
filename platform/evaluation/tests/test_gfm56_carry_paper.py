from copy import deepcopy
from fractions import Fraction as F
import json
import unittest

from gfm56_carry_paper import (canonical, entry_forward, evaluate_case, load_registered, posted, reference)


class CarryPaperTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.spec, cases = load_registered()
        cls.cases = {case["id"]: case for case in cases}

    def test_independent_exact_flat_cip_and_fee_baseline(self):
        c = self.cases["flat_forward_consistent"]["input"]
        ref = reference(c)
        self.assertEqual(entry_forward(c)["theoreticalForward"], F("98.828125"))
        self.assertEqual(ref["depositInterestBase"], 24000)
        self.assertEqual(ref["fundingQuote"], 1200000)
        self.assertEqual(ref["unhedgedNetQuote"], 1100000)
        self.assertEqual(ref["frozenForwardNetQuote"], -70000)
        self.assertEqual(ref["frozenHedgeBase"], 1024000)
        self.assertEqual(ref["currencyConversionResidual"], 0)

    def test_frozen_forward_does_not_remove_future_funding_or_interest_risk(self):
        flat = self.cases["flat_forward_consistent"]["input"]
        funding = self.cases["funding_shock"]["input"]
        cut = self.cases["floating_base_cut"]["input"]
        self.assertEqual(entry_forward(flat), entry_forward(funding))
        self.assertEqual(entry_forward(flat), entry_forward(cut))
        self.assertEqual(reference(funding)["fundingQuote"] - reference(flat)["fundingQuote"], 1500000)
        self.assertEqual(reference(funding)["frozenForwardNetQuote"], -1570000)
        self.assertEqual(reference(cut)["residualBaseAfterFrozenForward"], -15000)
        self.assertEqual(reference(cut)["frozenForwardNetQuote"], F("-1795862.5"))

    def test_independent_drawdown_keeps_immediate_and_exit_cost_debits(self):
        ref = reference(self.cases["cost_only_drawdown"]["input"])
        self.assertEqual(ref["allInDrawdownQuote"], 100000)
        self.assertEqual(ref["legacyPreExitDrawdownQuote"], 50000)
        self.assertEqual(ref["drawdownScopeGapQuote"], 50000)
        self.assertEqual(ref["unhedgedNetQuote"], -100000)

    def test_tail_only_spike_is_not_a_forecast_or_cashflow_change(self):
        flat = reference(self.cases["flat_forward_consistent"]["input"])
        spike = reference(self.cases["volatility_spike"]["input"])
        self.assertEqual(flat["unhedgedNetQuote"], spike["unhedgedNetQuote"])
        self.assertEqual(spike["scenarios"][0]["tailLossAtDeclaredZ"], 3 * flat["scenarios"][0]["tailLossAtDeclaredZ"])

    def test_freshness_leverage_boundaries_and_truncated_horizon(self):
        for name in ("quote_age_boundary", "stale_quote", "leverage_just_over_bound", "truncated_marks", "zero_spot_refused", "negative_notional_refused"):
            case = self.cases[name]
            row = evaluate_case(case)
            self.assertEqual(sum(row["errors"].values()), 0, (name, row["checks"]))
        truncated = reference(self.cases["truncated_marks"]["input"])
        self.assertFalse(truncated["maturityObserved"])
        self.assertIsNone(truncated["frozenForwardNetQuote"])

    def test_leap_day_interval_conventions_and_negative_funding(self):
        leap = reference(self.cases["leap_mixed_daycount"]["input"])
        self.assertEqual(leap["frozenForward"]["baseYearFraction"], F(30, 365))
        self.assertEqual(leap["frozenForward"]["quoteYearFraction"], F(30, 360))
        negative = reference(self.cases["negative_funding_rate"]["input"])
        self.assertEqual(negative["fundingQuote"], -500000)
        self.assertEqual(negative["unhedgedNetQuote"], 2800000)

    def test_all_frozen_cases_reconcile_and_do_not_mutate_inputs(self):
        for case in self.cases.values():
            original = canonical(case)
            row = evaluate_case(case)
            self.assertEqual(sum(row["errors"].values()), 0, (case["id"], [c for c in row["checks"] if not c["matches"]]))
            self.assertEqual(canonical(case), original)

    def test_coordinated_zero_residual_corruption_is_still_rejected(self):
        from gefi_quant.carry_trade import carry_trade
        def wrong(c):
            out = carry_trade(c)
            out["realised"]["fundingCost"] += 100
            out["realised"]["totalNetPnl"] -= 100
            # Declared decomposition residual stays zero; independent inputs,
            # not that verdict, must catch the forged money and return.
            return out
        row = evaluate_case(self.cases["flat_forward_consistent"], wrong)
        self.assertGreater(row["errors"]["accounting-errors"], 0)

    def test_independent_posting_half_even_and_currency_conversion(self):
        for value, expected in [("0.5", "0"), ("1.5", "2"), ("-0.5", "0"), ("-1.5", "-2")]:
            self.assertEqual(posted(F(value)), expected)
        ref = reference(self.cases["spot_crash"]["input"])
        total = ref["accruedCarryQuote"] - ref["fundingQuote"] + ref["principalSpotMovementQuote"] + ref["accruedInterestFxQuote"]
        self.assertEqual(total - ref["entryCostQuote"] - ref["exitCostQuote"], ref["unhedgedNetQuote"])


if __name__ == "__main__":
    unittest.main()
