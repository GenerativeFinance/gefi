"""GF-M62 invariants: round-trip conservation, executable sides, staleness, sizes.

Rates are chosen to be exactly representable decimals so references are exact.
"""
from copy import deepcopy
from fractions import Fraction as F
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.fx_triangular import fx_triangular, leg, _quotes
from reference_study import execute


def q(i, base, quote, bid, ask, bid_size="10000", ask_size="10000", ts=1_000, fee="0"):
    return {"id": i, "base": base, "quote": quote, "bid": bid, "ask": ask, "bidSize": bid_size, "askSize": ask_size,
            "timestampMs": ts, "feeBps": fee, "sourceId": "synthetic-" + i}


def base():
    return {"startCurrency": "USD", "startAmount": "1000", "asOfTimestampMs": 1_100, "latencyMs": 0, "maxQuoteAgeMs": 500, "minNetBps": "0",
            "quotes": [q("eurusd", "EUR", "USD", "1.2", "1.2"), q("gbpusd", "GBP", "USD", "1.6", "1.6"), q("eurgbp", "EUR", "GBP", "0.75", "0.75")],
            "latencyScenariosMs": [], "partialFillScenarios": [], "requestedAssurance": "none"}


def one(n, d=1):
    return {"numerator": str(n), "denominator": str(d)}


def cases():
    rows = []

    def add(key, supplied, reference, *checks):
        rows.append({"id": key, "input": supplied, "reference": reference, "checks": [{"path": p, "expected": e} for p, e in checks]})

    add("consistent-round-trip", base(), "USD->EUR at 1/1.2, EUR->GBP at 0.75, GBP->USD at 1.6: (1/1.2)*0.75*1.6 = 1; reverse 1.2/(1.6*0.75) = 1.",
        ("cycles.0.path", ["USD", "EUR", "GBP", "USD"]), ("cycles.0.grossFactorAfterFees.exact", one(1)), ("cycles.0.netBps.exact", one(0)),
        ("cycles.1.grossFactorAfterFees.exact", one(1)), ("opportunityCount", 0))
    c = base(); c["quotes"][2].update(bid="0.76", ask="0.76")
    c["quotes"][0]["askSize"] = "1000"; c["quotes"][2]["bidSize"] = "500"
    add("opportunity-and-size-limit", c, "0.76*1.6/1.2 = 76/75, net 10000/75 = 400/3 bps. EUR ask size 1000 => 1200 USD; EURGBP bid size 500 EUR => 600 USD; limit 600; final 600*76/75 = 608.",
        ("cycles.0.netBps.exact", one(400, 3)), ("cycles.0.limitingStartNotional.exact", one(600)),
        ("cycles.0.finalAmount.exact", one(608)), ("cycles.0.netPnLStartCurrency.exact", one(8)), ("cycles.0.status", "opportunity"),
        ("cycles.1.status", "no_opportunity"), ("opportunityCount", 1))
    c = base(); c["quotes"][2].update(bid="0.75", ask="0.76")
    add("mid-inconsistency-not-executable", c, "Mid 0.755 looks profitable but bid side gives exactly 1 and ask side 1.2/(1.6*0.76) = 75/76.",
        ("cycles.0.netBps.exact", one(0)), ("cycles.1.grossFactorAfterFees.exact", one(75, 76)), ("opportunityCount", 0))
    c = base(); c["quotes"][2].update(bid="0.76", ask="0.76"); [x.update(feeBps="50") for x in c["quotes"]]
    add("fees-remove-edge", c, "76/75 * 0.995^3 = 149731381/150000000 < 1.",
        ("cycles.0.grossFactorAfterFees.exact", one(149731381, 150000000)),
        ("cycles.0.status", "no_opportunity"))
    c = base(); c["quotes"][2].update(bid="0.76", ask="0.76"); c["quotes"][1]["timestampMs"] = 500
    add("stale-leg-rejected", c, "GBPUSD age 600 ms > 500 ms limit rejects both cycles using it.",
        ("cycles.0.status", "rejected_stale_quote"), ("cycles.0.staleQuoteIds", ["gbpusd"]), ("staleRejectionCount", 2), ("opportunityCount", 0))
    c = base(); c["quotes"][2].update(bid="0.76", ask="0.76"); c["quotes"][0]["askSize"] = "1000"; c["quotes"][2]["bidSize"] = "500"
    c["partialFillScenarios"] = [{"id": "half-middle", "legFillFractions": ["1", "0.5", "1"]}]
    add("partial-fill-residual", c, "600 USD->500 EUR; 250 EUR->190 GBP leaves 250 EUR; 190*1.6=304 USD; PnL excluding residual -296.",
        ("cycles.0.partialFills.0.finalStartCurrencyAmount.exact", one(304)), ("cycles.0.partialFills.0.residualInventory.EUR.exact", one(250)),
        ("cycles.0.partialFills.0.startCurrencyPnLExcludingResidual.exact", one(-296)))
    c = base(); c["quotes"] = c["quotes"][:2] + [q("usdjpy", "USD", "JPY", "150", "150")]
    add("no-inverse-synthesis", c, "No EUR/GBP pair: no supported cycle is formed.", ("errorCode", "NO_SUPPORTED_CYCLE"))
    return rows


class FxTriangularTests(unittest.TestCase):
    def test_reference_cases(self):
        self.assertEqual(len(execute({"module": "fx_triangular", "entry": "fx_triangular", "cases": cases()})), 7)

    def test_rejects_unsupported_inverse_leg(self):
        pairs = _quotes(base()["quotes"])
        with self.assertRaises(NumericalError) as ctx:
            leg(pairs, "USD", "JPY")
        self.assertEqual(ctx.exception.code, "UNSUPPORTED_CONVERSION")

    def test_round_trip_conservation_over_many_consistent_rates(self):
        for eurusd, gbpusd in [("1.25", "1.5625"), ("0.8", "1.6"), ("1.0625", "1.25")]:
            c = base(); cross = F(eurusd) / F(gbpusd)
            c["quotes"] = [q("a", "EUR", "USD", eurusd, eurusd), q("b", "GBP", "USD", gbpusd, gbpusd), q("c", "EUR", "GBP", str(float(cross)), str(float(cross)))]
            self.assertEqual(F(str(float(cross))), cross)
            r = fx_triangular(c)
            self.assertTrue(all(row["grossFactorAfterFees"]["exact"] == one(1) for row in r["cycles"]))

    def test_latency_sensitivity(self):
        c = base(); c["latencyScenariosMs"] = [0, 450]
        r = fx_triangular(c)
        self.assertEqual([s["eligible"] for s in r["cycles"][0]["latencySensitivity"]], [True, False])

    def test_input_rejections(self):
        for mutate, code in [(lambda c: c["quotes"][0].update(bid="1.3"), "CROSSED_QUOTE"),
                             (lambda c: c["quotes"].append(q("dup", "USD", "EUR", "0.8", "0.8")), "AMBIGUOUS_PAIR_QUOTE"),
                             (lambda c: c["quotes"][0].update(timestampMs=2_000), "QUOTE_AFTER_AS_OF"),
                             (lambda c: c.update(startCurrency="CHF"), "START_CURRENCY_NOT_QUOTED")]:
            c = deepcopy(base()); mutate(c)
            with self.assertRaises(NumericalError) as ctx:
                fx_triangular(c)
            self.assertEqual(ctx.exception.code, code)

    def test_simulated_label_and_proof_block(self):
        self.assertEqual(fx_triangular(base())["executionStatus"], "simulated_only")
        c = base(); c["requestedAssurance"] = "proof_required"
        self.assertEqual(fx_triangular(c)["code"], "UNSUPPORTED_CAPABILITY")


if __name__ == "__main__":
    unittest.main()
