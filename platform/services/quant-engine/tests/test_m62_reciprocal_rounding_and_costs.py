"""GF-M62 (#174): reciprocal rounding, bid/ask direction, stale legs and execution costs, against exact references.

`fx-triangular-cycle-1.0.0` computes exactly in Fractions over the decimal quotes it is given. Real quotes are
rounded to a quoting precision, and a currency pair can be quoted in either orientation (USD/JPY or JPY/USD). This
file derives, independently with Fractions, how much net basis points rounding alone can create:

    a quote q rounded to d decimals has |q_rounded - q| <= 1/2 * 10^-d, a relative error eps <= 10^-d / (2 q);
    a three-leg cycle of consistent (arbitrage-free) mid rates has true gross factor exactly 1, so the rounded cycle
    satisfies |gross - 1| <= prod(1 + eps_i) - 1 =: B.

Checks:
- rounding-only cycles stay within B in both directions and for both quote orientations, and the bound is reached
  in order of magnitude (it is not vacuous);
- the same market quoted the reciprocal way (JPY/USD instead of USD/JPY) at the same number of decimals gives a far
  larger B, because a small quote carries a large relative rounding error;
- OBSERVATION: with `minNetBps` below B, a pure rounding artefact is reported as `opportunity`. The producer has no
  quoting-precision input, so a caller must set `minNetBps >= B` to avoid phantom cycles; at `minNetBps = B` the
  same cycle is `no_opportunity`. Whether the producer should take quoting precision as an input is the GF-M62
  owner's decision (successor version);
- bid/ask direction: with a positive spread on consistent mids, both directions lose exactly prod(bid/ask-side
  rates) - 1, never gain;
- stale legs: a leg is stale when asOf + latency - timestamp > maxQuoteAgeMs (exactly equal is fresh);
- execution costs: per-leg fees multiply the gross factor by prod(1 - fee_i) exactly.
"""
from fractions import Fraction as F
import unittest

from gefi_quant.fx_triangular import fx_triangular

BPS = F(10_000)


def q(i, base, quote, bid, ask, ts=1_000, fee="0", size="1000000"):
    return {"id": i, "base": base, "quote": quote, "bid": bid, "ask": ask, "bidSize": size, "askSize": size,
            "timestampMs": ts, "feeBps": fee, "sourceId": "synthetic-" + i}


def config(quotes, min_bps="0", as_of=1_100, latency=0, max_age=500):
    return {"startCurrency": "USD", "startAmount": "1000", "asOfTimestampMs": as_of, "latencyMs": latency, "maxQuoteAgeMs": max_age,
            "minNetBps": min_bps, "quotes": quotes, "latencyScenariosMs": [], "partialFillScenarios": [], "requestedAssurance": "none"}


def exact(value):
    return F(int(value["numerator"]), int(value["denominator"]))


def rounded(value, digits):
    """Round half-up to `digits` decimals, exactly, returning the decimal string the producer receives."""
    scale = 10 ** digits
    n = (value * scale * 2 + 1) // 2  # floor(x + 1/2)
    text = str(n).rjust(digits + 1, "0")
    return f"{text[:-digits]}.{text[-digits:]}" if digits else text


# Consistent synthetic mids (exact rationals): EUR/USD 1.0837, USD/JPY 151.4321, so EUR/JPY = their product.
EURUSD, USDJPY = F(10837, 10000), F(1514321, 10000)
EURJPY = EURUSD * USDJPY


def bound(rates, digits):
    """B = prod(1 + 10^-d / (2 r)) - 1 over the quoted rates (each quote's relative rounding error bound)."""
    total = F(1)
    for r in rates:
        total *= 1 + F(1, 2 * 10 ** digits) / r
    return total - 1


def cycles_by_path(out):
    return {"-".join(c["path"]): c for c in out["cycles"]}


class ReciprocalRoundingTests(unittest.TestCase):
    def run_rounded(self, digits, reciprocal_jpy=False, min_bps="0"):
        quotes = [q("eurusd", "EUR", "USD", rounded(EURUSD, digits), rounded(EURUSD, digits)),
                  q("eurjpy", "EUR", "JPY", rounded(EURJPY, digits), rounded(EURJPY, digits))]
        if reciprocal_jpy:
            inv = 1 / USDJPY
            quotes.append(q("jpyusd", "JPY", "USD", rounded(inv, digits), rounded(inv, digits)))
            rates = [EURUSD, EURJPY, inv]
        else:
            quotes.append(q("usdjpy", "USD", "JPY", rounded(USDJPY, digits), rounded(USDJPY, digits)))
            rates = [EURUSD, EURJPY, USDJPY]
        return fx_triangular(config(quotes, min_bps)), bound(rates, digits)

    def test_rounding_only_cycles_stay_within_the_analytic_bound(self):
        for digits in (2, 3, 4, 5, 6):
            for reciprocal in (False, True):
                with self.subTest(digits=digits, reciprocal=reciprocal):
                    out, b = self.run_rounded(digits, reciprocal)
                    self.assertEqual(len(out["cycles"]), 2)
                    for cycle in out["cycles"]:
                        gross = exact(cycle["grossFactorAfterFees"]["exact"])
                        # The producer's gross equals the exact product of the rounded legs it was given ...
                        self.assertLessEqual(abs(gross - 1), b, cycle["path"])
                        self.assertEqual(exact(cycle["netBps"]["exact"]), (gross - 1) * BPS)

    def test_the_bound_is_not_vacuous(self):
        # At 4 decimals with the reciprocal JPY quote (0.0066 has relative error up to ~7.6e-3), rounding alone
        # can move the cycle by tens of basis points (bound) and here moves it ~5.5; with the direct quote, well under one.
        out_direct, b_direct = self.run_rounded(4, reciprocal_jpy=False)
        out_recip, b_recip = self.run_rounded(4, reciprocal_jpy=True)
        worst = lambda out: max(abs(exact(c["netBps"]["exact"])) for c in out["cycles"])
        self.assertLess(b_direct * BPS, 1)
        self.assertGreater(b_recip * BPS, 50)
        # Observed: about 5.5 bps from rounding alone with the reciprocal quote, over 50x the direct-quote artefact.
        self.assertGreater(worst(out_recip), 1)
        self.assertGreater(worst(out_recip), 50 * worst(out_direct))
        self.assertLessEqual(worst(out_direct), b_direct * BPS)

    def test_rounding_artefacts_are_reported_as_opportunities_unless_the_threshold_covers_the_bound(self):
        out, b = self.run_rounded(4, reciprocal_jpy=True, min_bps="0")
        phantom = [c for c in out["cycles"] if c["status"] == "opportunity"]
        self.assertEqual(len(phantom), 1)  # OBSERVATION: one direction of a consistent market is "an opportunity"
        threshold = b * BPS
        text = str(-(-threshold.numerator * 10**6 // threshold.denominator) / 10**6)  # ceil to 6 dp, as a decimal string
        out2, _ = self.run_rounded(4, reciprocal_jpy=True, min_bps=text)
        self.assertEqual(out2["opportunityCount"], 0)


class DirectionCostAndStalenessTests(unittest.TestCase):
    def market(self, spread_bps=F(2), fee="0", ts=(1_000, 1_000, 1_000)):
        def side(mid):
            half = mid * spread_bps / BPS / 2
            return str(float(mid - half)), str(float(mid + half))
        quotes = []
        for (i, b, qq, mid), t in zip((("eurusd", "EUR", "USD", F(6, 5)), ("gbpusd", "GBP", "USD", F(8, 5)), ("eurgbp", "EUR", "GBP", F(3, 4))), ts):
            bid, ask = side(mid)
            quotes.append(q(i, b, qq, bid, ask, ts=t, fee=fee))
        return quotes

    def test_a_positive_spread_on_consistent_mids_loses_in_both_directions(self):
        out = fx_triangular(config(self.market()))
        for cycle in out["cycles"]:
            legs = {r["quoteId"]: r for r in cycle["legs"]}
            quotes = {x["id"]: x for x in out["input"]["quotes"]}
            gross = F(1)
            for row in cycle["legs"]:
                quote = quotes[row["quoteId"]]
                # Independent orientation: selling the base uses the bid, buying the base pays the ask.
                gross *= F(quote["bid"]) if row["side"] == "sell_base_at_bid" else 1 / F(quote["ask"])
                self.assertEqual(row["side"], "sell_base_at_bid" if quote["base"] == row["from"] else "buy_base_at_ask")
            self.assertEqual(exact(cycle["grossFactorAfterFees"]["exact"]), gross)
            self.assertLess(gross, 1)
            self.assertEqual(cycle["status"], "no_opportunity")

    def test_fees_multiply_the_gross_factor_exactly(self):
        plain = fx_triangular(config(self.market(spread_bps=F(0))))
        feed = fx_triangular(config(self.market(spread_bps=F(0), fee="3.5")))
        for a, b in zip(plain["cycles"], feed["cycles"]):
            self.assertEqual(exact(b["grossFactorAfterFees"]["exact"]), exact(a["grossFactorAfterFees"]["exact"]) * (1 - F(35, 100000)) ** 3)

    def test_staleness_boundary_including_latency(self):
        # Ages = asOf + latency - timestamp. max 500: 1100 + 0 - 600 = 500 is fresh; a timestamp of 599 is stale.
        fresh = fx_triangular(config(self.market(ts=(600, 1_000, 1_000))))
        stale = fx_triangular(config(self.market(ts=(599, 1_000, 1_000))))
        late = fx_triangular(config(self.market(ts=(600, 1_000, 1_000)), latency=1))
        self.assertTrue(all(c["status"] != "rejected_stale_quote" for c in fresh["cycles"]))
        self.assertTrue(all(c["status"] == "rejected_stale_quote" and c["staleQuoteIds"] == ["eurusd"] for c in stale["cycles"]))
        self.assertTrue(all(c["status"] == "rejected_stale_quote" for c in late["cycles"]))
        self.assertEqual(stale["staleRejectionCount"], 2)

    def test_a_stale_leg_hides_even_a_large_edge(self):
        quotes = self.market(spread_bps=F(0), ts=(100, 1_000, 1_000))
        quotes[2].update(bid="0.80", ask="0.80")  # a 6.7% edge on one direction, but the EUR/USD leg is 1000 ms old
        out = fx_triangular(config(quotes))
        self.assertEqual(out["opportunityCount"], 0)
        self.assertTrue(any(exact(c["netBps"]["exact"]) > 600 for c in out["cycles"]))


if __name__ == "__main__":
    unittest.main()
