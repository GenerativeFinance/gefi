"""GF-M64 vol-arb contract, expiry and cost rules (model-local; Refs #176).

The reference study fixes 7 cases at a zero financing rate with every quote
priced before expiry. These tests cover the rest of the contract: European
exercise only, expiry on or before the valuation date, an expiry with no
calibrated surface, ACT/365F day-count mismatches and the financing-cost
term, and what the reported fit error measures. They exercise the producer that #1116 declares without changing it.
A crossed quote is excluded per quote, not refused for the whole request. That is the
measured behaviour behind the retained GF-M64 controlled-refusal failure,
and this file records it unchanged.
"""
from copy import deepcopy
import math
import unittest

from gefi_quant.vol_arb import vol_arb
from test_m64_vol_arb import ATM_1Y_20, base, black, quote


def raw(i, k, expiry, years, bid, ask, kind="call"):
    return {"id": i, "sourceId": "synthetic-known-vol", "contractType": "european_forward_option", "expiryDate": expiry,
            "yearFraction": years, "strike": str(k), "optionType": kind, "forward": "100", "discountFactor": "1", "bid": bid, "ask": ask}


def row(result, quote_id):
    return next(q for q in result["quotes"] if q["id"] == quote_id)


class VolArbContractRules(unittest.TestCase):
    def assert_excluded(self, extra, code):
        c = base(); c["quotes"].append(extra)
        before = deepcopy(c)
        r = vol_arb(c)
        self.assertEqual(c, before)
        self.assertEqual({k: row(r, extra["id"])[k] for k in ("role", "quoteStatus", "classification", "code")},
                         {"role": "holdout", "quoteStatus": "excluded_invalid_quote", "classification": "excluded", "code": code})
        # An excluded quote is never scored: the holdout population stays the one valid holdout quote.
        self.assertEqual((r["fit"]["calibrationCount"], r["fit"]["holdoutCount"]), (2, 1))
        self.assertNotIn("modelPrice", row(r, extra["id"]))

    def test_only_european_exercise_is_priced(self):
        q = quote("american", 100); q["contractType"] = "american_option"
        self.assert_excluded(q, "UNSUPPORTED_CONTRACT")

    def test_expiry_before_valuation_is_excluded(self):
        self.assert_excluded(raw("expired", 90, "2024-12-31", "0", "9.99", "10.01"), "EXPIRY_BEFORE_VALUATION")

    def test_supplied_year_fraction_must_equal_act365f(self):
        q = quote("dc", 100); q["yearFraction"] = "1.01"
        self.assert_excluded(q, "DAY_COUNT_MISMATCH")
        # 2026-07-02 is 547 days after valuation: 1.5 years is not ACT/365F.
        self.assert_excluded(quote("half", 100, expiry="2026-07-02", years="1.5"), "DAY_COUNT_MISMATCH")

    def test_crossed_quote_is_excluded_per_quote_as_measured(self):
        q = quote("crossed", 100); q["bid"], q["ask"] = q["ask"], q["bid"]
        self.assert_excluded(q, "CROSSED_QUOTE")

    def test_expiry_on_valuation_date_is_not_priced(self):
        c = base(); c["quotes"].append(raw("today", 90, "2025-01-01", "0", "9.99", "10.01"))
        c["surface"]["expiries"].append({"expiryDate": "2025-01-01", "volatility": "0.2"})
        r = row(vol_arb(c), "today")
        self.assertEqual((r["quoteStatus"], r["classification"]), ("expired_no_identifiable_volatility", "expired_excluded"))
        self.assertNotIn("modelPrice", r)

    def test_expiry_without_a_surface_volatility_is_not_priced(self):
        c = base(); c["quotes"].append(quote("y2", 100, expiry="2027-01-01", years="2"))
        r = row(vol_arb(c), "y2")
        self.assertEqual((r["role"], r["quoteStatus"], r["classification"]), ("holdout", "converged", "no_surface_for_expiry"))
        self.assertNotIn("modelPrice", r)


class VolArbFinancingCost(unittest.TestCase):
    GROSS = black(100, 100, 1, 1, .25, "call") - 0.05 - ATM_1Y_20  # rich holdout quote, edge = bid - model

    def priced(self, rate, cost="0.01"):
        c = base(); c["quotes"][1] = quote("c100", 100, vol=0.25)
        c["costs"] = {"transactionCostPerUnit": cost, "financingRateAnnual": rate}
        return row(vol_arb(c), "c100")

    def test_financing_is_model_price_times_rate_times_years(self):
        r = self.priced("0.05")
        self.assertAlmostEqual(r["financingCostPerUnit"], ATM_1Y_20 * 0.05 * 1, places=10)
        self.assertAlmostEqual(r["grossEdgePerUnit"], self.GROSS, places=9)
        self.assertAlmostEqual(r["netEdgePerUnit"], self.GROSS - 0.01 - ATM_1Y_20 * 0.05, places=9)
        self.assertEqual(r["classification"], "quote_rich_model_below_bid")

    def test_net_edge_falls_with_financing_and_does_not_survive_past_break_even(self):
        breakeven = (self.GROSS - 0.01) / ATM_1Y_20  # about 0.241 per year
        nets = [self.priced(rate)["netEdgePerUnit"] for rate in ("0", "0.05", "0.1", "0.2")]
        self.assertEqual(nets, sorted(nets, reverse=True))
        self.assertEqual(self.priced("0.24")["classification"], "quote_rich_model_below_bid")
        above = self.priced("0.25")
        self.assertGreater(0.25, breakeven)
        self.assertEqual(above["classification"], "quote_rich_model_below_bid_not_surviving_costs")
        # The shortfall stays visible as a negative net edge; it is not floored at zero.
        self.assertAlmostEqual(above["netEdgePerUnit"], self.GROSS - 0.01 - ATM_1Y_20 * 0.25, places=9)
        self.assertLess(above["netEdgePerUnit"], 0)
        # The gross edge and the model price do not depend on costs.
        self.assertAlmostEqual(above["grossEdgePerUnit"], self.GROSS, places=9)
        self.assertAlmostEqual(above["modelPrice"], ATM_1Y_20, places=11)

    def test_inside_spread_quote_has_no_edge_whatever_the_cost(self):
        c = base(); c["costs"] = {"transactionCostPerUnit": "0", "financingRateAnnual": "1"}
        r = row(vol_arb(c), "c100")
        self.assertEqual((r["classification"], r["grossEdgePerUnit"], r["netEdgePerUnit"]), ("model_inside_bid_ask", 0.0, 0.0))

    def test_cost_domain_is_refused(self):
        from gefi_quant.cash import NumericalError
        for costs in ({"transactionCostPerUnit": "-0.01", "financingRateAnnual": "0"},
                      {"transactionCostPerUnit": "0", "financingRateAnnual": "1.01"},
                      {"transactionCostPerUnit": "0", "financingRateAnnual": "-0.01"}):
            c = base(); c["costs"] = costs
            with self.assertRaises(NumericalError) as e:
                vol_arb(c)
            self.assertEqual(e.exception.code, "COST_DOMAIN")


class VolArbFitError(unittest.TestCase):
    """What fit.calibrationRmse / fit.holdoutRmse measure, as the producer computes them.

    Each residual is mid minus model price in currency per underlying unit. That holds for every
    fittingObjective, so an implied-volatility objective is not reported in volatility units.
    Costs and financing change edges only, never the fit error. Quotes excluded for invalid
    fields are not scored. A wide but valid quote is scored at its mid.
    """

    RICH = black(100, 100, 1, 1, .25, "call") - ATM_1Y_20  # holdout mid minus model, price units

    def rich(self, **costs):
        c = base(); c["quotes"][1] = quote("c100", 100, vol=0.25)
        if costs:
            c["costs"] = costs
        return c

    def test_holdout_error_is_a_price_residual_that_execution_costs_do_not_move(self):
        cheap = vol_arb(self.rich())["fit"]
        costly = vol_arb(self.rich(transactionCostPerUnit="0.5", financingRateAnnual="0.2"))["fit"]
        self.assertEqual(cheap, costly)
        self.assertEqual((cheap["calibrationCount"], cheap["holdoutCount"]), (2, 1))
        self.assertAlmostEqual(cheap["holdoutRmse"], self.RICH, places=9)
        self.assertAlmostEqual(cheap["calibrationRmse"], 0.0, places=11)

    def test_fit_error_units_do_not_follow_the_fitting_objective(self):
        fits = set()
        for objective in ("vega_weighted_price_least_squares", "implied_volatility_least_squares", "supplied_external"):
            c = self.rich(); c["surface"]["fittingObjective"] = objective
            r = vol_arb(c)
            self.assertEqual(r["surface"]["fittingObjective"], objective)
            self.assertEqual(r["priceUnit"], "currency_per_one_underlying_unit_unrounded")
            fits.add(tuple(sorted(r["fit"].items())))
            # The same quote is 5 vol points rich, which is not the reported fit error.
            self.assertAlmostEqual(row(r, "c100")["volPointResidual"], 5.0, places=6)
        self.assertEqual(len(fits), 1)
        self.assertNotAlmostEqual(dict(fits.pop())["holdoutRmse"], 0.05, places=3)

    def test_missing_bid_or_ask_keeps_an_excluded_disposition(self):
        for side in ("bid", "ask"):
            c = base(); q = quote("w", 105); q.pop(side); c["quotes"].append(q)
            r = vol_arb(c)
            self.assertEqual({k: row(r, "w").get(k) for k in ("role", "quoteStatus", "classification", "code")},
                             {"role": "holdout", "quoteStatus": "excluded_invalid_quote", "classification": "excluded", "code": "INPUT_FIELDS"})
            self.assertNotIn("modelPrice", row(r, "w"))
            self.assertEqual((r["fit"]["calibrationCount"], r["fit"]["holdoutCount"]), (2, 1))

    def test_wide_valid_quote_is_inside_bid_ask_and_scored_at_its_mid(self):
        c = base(); q = quote("w", 105); q["bid"], q["ask"] = "0.01", "90"; c["quotes"].append(q)
        r = vol_arb(c)
        w = row(r, "w")
        self.assertEqual((w["quoteStatus"], w["classification"], w["grossEdgePerUnit"], w["netEdgePerUnit"]),
                         ("converged", "model_inside_bid_ask", 0.0, 0.0))
        # No spread-width rule: the 45.005 mid enters the holdout error beside the ~0 ATM residual.
        model = black(100, 105, 1, 1, .2, "call")
        self.assertAlmostEqual(w["priceResidualMidMinusModel"], 45.005 - model, places=9)
        self.assertEqual(r["fit"]["holdoutCount"], 2)
        self.assertAlmostEqual(r["fit"]["holdoutRmse"], math.sqrt((45.005 - model) ** 2 / 2), places=9)


if __name__ == "__main__":
    unittest.main()
