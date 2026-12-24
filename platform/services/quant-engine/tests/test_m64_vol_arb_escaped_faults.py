"""GF-M64 rules that no quant-engine test checked before (#1236). Faults: ci/financial-faults/gfm64-vol-arb.json.

Many cases use a call struck at 50 on a forward of 100 with volatility 0.01. Exercise is then certain to the last bit,
so the model price is exactly 50 and every edge and cost can be worked out by hand.
"""
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.vol_arb import greeks, vol_arb
from gefi_quant.vol_arb_width import vol_arb_width
from test_m64_vol_arb import ATM_1Y_20, base, black, quote
from test_m64_vol_arb_rules import raw, row

ONE, TWO, FOUR = ("2026-01-01", "1"), ("2027-01-01", "2"), ("2028-12-31", "4")


def book(*quotes, vols=((ONE[0], "0.01"),), cost="0", rate="0", scenarios=()):
    c = base()
    c.update(quotes=list(quotes), hedgeScenarios=[{"id": f"s{i}", "forwardShift": f, "volShift": v} for i, (f, v) in enumerate(scenarios)],
             costs={"transactionCostPerUnit": cost, "financingRateAnnual": rate})
    c["surface"].update(calibrationQuoteIds=[], expiries=[{"expiryDate": e, "volatility": v} for e, v in vols])
    return c


def certain(bid, ask, term=ONE):
    return raw("q", 50, *term, bid, ask)


class Refusals(unittest.TestCase):
    def refused(self, code, change):
        c = base(); change(c)
        with self.assertRaises(NumericalError) as raised:
            vol_arb(c)
        self.assertEqual(raised.exception.code, code)
        return raised.exception.field

    def test_surface_limits(self):
        def expiries(rows):
            return lambda c: c["surface"].update(expiries=rows)
        days = [{"expiryDate": f"2026-01-{i:02}", "volatility": "0.2"} for i in range(1, 32)] + [{"expiryDate": "2026-02-01", "volatility": "0.2"}]
        self.refused("SURFACE_LIMIT", expiries([]))
        self.refused("SURFACE_LIMIT", expiries([*days, {"expiryDate": "2026-02-02", "volatility": "0.2"}]))
        c = base(); c["surface"]["expiries"] = days
        self.assertEqual(row(vol_arb(c), "c100")["modelVolatility"], 0.2)  # 32 expiries are allowed
        for volatility in ("0", "-0.2", "5.000000000001"):
            self.refused("SURFACE_DOMAIN", expiries([{"expiryDate": "2026-01-01", "volatility": volatility}]))
        c = base(); c["surface"]["expiries"][0]["volatility"] = "5"
        self.assertEqual(row(vol_arb(c), "c100")["modelVolatility"], 5.0)
        self.refused("SURFACE_DOMAIN", expiries([{"expiryDate": "2026-01-01", "volatility": v} for v in ("0.2", "0.3")]))
        field = self.refused("INVALID_DATE", expiries([*days[:1], {"expiryDate": "2026-02-30", "volatility": "0.2"}]))
        self.assertEqual(field, "surface.expiryDate")

    def test_surface_identity_and_calibration_list(self):
        self.refused("INVALID_ID", lambda c: c["surface"].update(calibrationId=""))
        self.refused("INVALID_ID", lambda c: c["surface"].update(sourceId=""))
        self.refused("FITTING_OBJECTIVE", lambda c: c["surface"].update(fittingObjective="best_looking"))
        self.refused("CALIBRATION_IDS", lambda c: c["surface"].update(calibrationQuoteIds=["c90", "c90"]))
        self.refused("CALIBRATION_IDS", lambda c: c["surface"].update(calibrationQuoteIds="c90"))
        self.refused("QUOTE_LIMIT", lambda c: c.update(quotes=None))

    def test_scenario_limits(self):
        def scenarios(n, **change):
            return lambda c: c.update(hedgeScenarios=[{"id": f"s{i}", "forwardShift": "0", "volShift": "0", **change} for i in range(n)])
        self.refused("SCENARIO_LIMIT", scenarios(17))
        c = base(); scenarios(16)(c)
        self.assertEqual(len(row(vol_arb(c), "c100")["hedgeScenarios"]), 16)
        self.refused("SCENARIO_LIMIT", lambda c: c.update(hedgeScenarios=()))
        self.refused("INVALID_ID", scenarios(1, id=""))
        self.refused("SCENARIO_DOMAIN", scenarios(1, forwardShift="-1"))  # the forward would be zero

    def test_greeks_need_time_and_volatility(self):
        for years, vol in ((0, .2), (1, 0)):
            with self.assertRaises(NumericalError) as raised:
                greeks(100, 100, 1, years, vol, "call")
            self.assertEqual(raised.exception.code, "GREEKS_DOMAIN")

    def test_a_known_crash_on_a_malformed_calibration_list(self):
        # Both versions raise a bare TypeError here, not a refusal. Recorded, not endorsed: a successor should refuse it.
        c = base(); c["surface"]["calibrationQuoteIds"] = [["c90"]]
        self.assertRaises(TypeError, vol_arb, c)


class Edges(unittest.TestCase):
    def test_a_model_price_on_the_bid_or_ask_has_no_edge(self):
        # A call struck at 200 is certain not to be exercised, so its model price is exactly 0.
        for priced, model in ((certain("50", "51"), 50.0), (raw("q", 200, *ONE, "0", "0"), 0.0)):
            r = row(vol_arb(book(priced)), "q")
            self.assertEqual((r["modelPrice"], r["classification"], r["grossEdgePerUnit"]), (model, "model_inside_bid_ask", 0.0))

    def test_an_edge_equal_to_its_cost_does_not_survive(self):
        r = row(vol_arb(book(certain("51", "52"), cost="1")), "q")
        self.assertEqual((r["grossEdgePerUnit"], r["netEdgePerUnit"], r["classification"]), (1.0, 0.0, "quote_rich_model_below_bid_not_surviving_costs"))

    def test_financing_runs_for_the_whole_term(self):
        # 50 at 10% a year for two years.
        r = row(vol_arb(book(certain("70", "71", TWO), vols=[(TWO[0], "0.01")], rate="0.1")), "q")
        self.assertAlmostEqual(r["financingCostPerUnit"], 10.0, places=12)
        self.assertAlmostEqual(r["netEdgePerUnit"], 10.0, places=12)  # 70 less 50, less 10

    def test_volatility_scenarios(self):
        c = book(quote("q", 100), vols=[(ONE[0], "0.2")], scenarios=[("0", "0.05"), ("0", "-0.5")])
        up, floored = row(vol_arb(c), "q")["hedgeScenarios"]
        self.assertAlmostEqual(up["optionPnL"], black(100, 100, 1, 1, .25, "call") - ATM_1Y_20, places=9)
        # 0.2 less 0.5 stops at zero, where an at-the-money option is worth nothing.
        self.assertAlmostEqual(floored["optionPnL"], -ATM_1Y_20, places=9)
        self.assertEqual((up["hedgePnL"], floored["hedgePnL"]), (0.0, 0.0))

    def test_duplicate_contracts_and_mixed_tenors_are_not_scored(self):
        twice = [raw(i, 50, *ONE, "49", "51") for i in ("a", "b")]
        r = vol_arb(book(*twice))
        self.assertEqual([(q["classification"], q["code"]) for q in r["quotes"]], [("excluded", "duplicate_contract_quote")] * 2)
        mixed = [raw("a", 50, *ONE, "49", "51"), {**raw("b", 60, *ONE, "41", "43"), "forward": "101"}]
        r = vol_arb(book(*mixed))
        self.assertEqual([(q["classification"], q["code"]) for q in r["quotes"]], [("excluded", "inconsistent_tenor_market_context")] * 2)
        self.assertEqual((r["fit"]["holdoutCount"], r["fit"]["holdoutRmse"]), (0, None))

    def test_the_echoed_input_is_a_copy(self):
        c = base(); r = vol_arb(c)
        c["quotes"].clear()
        self.assertEqual(len(r["input"]["quotes"]), 3)


class Diagnostics(unittest.TestCase):
    def found(self, *prices, kind="call"):
        quotes = [raw(f"k{k}", k, *ONE, p, p, kind) for k, p in prices]
        return [(d["type"], d["quoteIds"]) for d in vol_arb(book(*quotes, vols=[(ONE[0], "0.2")]))["arbitrageDiagnostics"]]

    def test_prices_must_move_the_right_way_with_strike(self):
        self.assertEqual(self.found((100, "12"), (110, "11"), kind="put"), [("strike_monotonicity", ["k100", "k110"])])
        self.assertEqual(self.found((100, "12"), (110, "13"), kind="put"), [])
        self.assertEqual(self.found((100, "8"), (110, "8")), [])  # equal prices are allowed

    def test_quotes_are_compared_in_strike_order(self):
        self.assertEqual(self.found((110, "4"), (100, "8")), [])

    def test_butterfly_weights_follow_the_strikes(self):
        # Strikes 100, 110, 140 priced 12, x, 4. The line between the outer two is 0.75 * 12 + 0.25 * 4 = 10 at 110.
        self.assertEqual(self.found((100, "12"), (110, "9"), (140, "4")), [])
        self.assertEqual(self.found((100, "12"), (110, "10"), (140, "4")), [])
        self.assertEqual(self.found((100, "12"), (110, "10.005"), (140, "4")), [("butterfly_convexity", ["k100", "k110", "k140"])])

    def test_total_variance_uses_time(self):
        def variance(*vols):
            return [d["expiries"] for d in vol_arb(book(certain("49", "51"), vols=vols))["arbitrageDiagnostics"]]
        self.assertEqual(variance((ONE[0], "0.2"), (TWO[0], "0.15")), [])          # 0.04, then 0.045
        self.assertEqual(variance((TWO[0], "0.15"), (ONE[0], "0.2")), [])          # the same, supplied in reverse
        self.assertEqual(variance((ONE[0], "0.2"), (FOUR[0], "0.1")), [])          # 0.04 both times
        self.assertEqual(variance((ONE[0], "0.2"), (TWO[0], "0.14")), [[ONE[0], TWO[0]]])  # 0.04, then 0.0392


class WidthRule(unittest.TestCase):
    def fit(self, *quotes, vols=((ONE[0], "0.01"),)):
        c = {**book(*quotes, vols=vols), "widthRule": {"basis": "relative_to_mid", "maxRelativeSpread": "2"}}
        r = vol_arb_width(c)
        return r, r["fit"]["holdout"]

    def test_a_zero_mid_is_left_out_and_labelled(self):
        r, fit = self.fit(raw("q", 200, *ONE, "0", "0"))
        q = row(r, "q")
        self.assertEqual((q["widthStatus"], q["relativeSpread"], q["classification"]), ("mid_zero", None, "excluded_spread_too_wide"))
        self.assertEqual((fit["priceCount"], fit["excludedSpreadTooWide"], fit["pricedWithoutImpliedVolatility"]), (0, 1, 0))

    def test_a_price_with_no_implied_volatility_is_counted(self):
        # A mid of 50 is the option's lower bound, so no volatility can be read from it.
        r, fit = self.fit(certain("50", "50"))
        self.assertIsNone(row(r, "q")["volPointResidual"])
        self.assertEqual((fit["priceCount"], fit["volCount"], fit["pricedWithoutImpliedVolatility"]), (1, 0, 1))

    def test_a_quote_that_was_not_priced_is_not_scored(self):
        r, fit = self.fit(certain("49", "51"), quote("later", 100, expiry=TWO[0], years=TWO[1]))
        self.assertEqual((row(r, "later")["widthStatus"], row(r, "later")["classification"]), ("not_priced", "no_surface_for_expiry"))
        self.assertEqual(fit["priceCount"], 1)


if __name__ == "__main__":
    unittest.main()
