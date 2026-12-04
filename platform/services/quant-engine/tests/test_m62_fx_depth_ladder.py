"""GF-M62 second slice: depth-ladder VWAP, capacity and exact profit-maximising notional."""
from fractions import Fraction as F
import unittest

from gefi_quant.fx_depth_ladder import _books, _cycle_out, fx_depth_ladder, inverse, forward, segments
from reference_study import execute


def lv(*rows):
    return [{"price": p, "size": s} for p, s in rows]


def book(i, base, quote, bids, asks, fee="0", ts=1_000):
    return {"id": i, "base": base, "quote": quote, "bids": lv(*bids), "asks": lv(*asks), "feeBps": fee, "timestampMs": ts, "sourceId": "synthetic-" + i}


def base():
    return {"startCurrency": "USD", "notionals": ["100", "1000", "2000"], "asOfTimestampMs": 1_100, "latencyMs": 0, "maxQuoteAgeMs": 500,
            "books": [book("eurusd", "EUR", "USD", [("1.19", "1000")], [("1.2", "500"), ("1.25", "1000")]),
                      book("eurgbp", "EUR", "GBP", [("0.8", "300"), ("0.76", "1000")], [("0.81", "1000")]),
                      book("gbpusd", "GBP", "USD", [("1.6", "10000")], [("1.61", "10000")])],
            "requestedAssurance": "none"}


def f(n, d=1):
    return {"numerator": str(n), "denominator": str(d)}


def cases():
    rows = []

    def add(key, supplied, reference, *checks):
        rows.append({"id": key, "input": supplied, "reference": reference, "checks": [{"path": p, "expected": e} for p, e in checks]})
    add("ladder-optimum", base(),
        "USD->EUR->GBP->USD. Top factor (1/1.2)(0.8)(1.6) = 16/15 => 2000/3 bps. Marginal factor 76/75 on (360, 600], then 0.8*0.76*1.6 = 0.9728 < 1 "
        "past 600 USD (EUR asks level 2). F(600): 500 EUR -> 240 + 200*0.76 = 392 GBP -> 627.2 USD; profit 136/5, 1360/3 bps. Capacity: EUR/GBP bids "
        "1300 EUR need 600 + 800*1.25 = 1600 USD (EUR asks hold 1850 USD). 1000 USD: 820 EUR, VWAP 50/41, slippage 20000/123 bps; 635.2 GBP; 1016.32 USD. 2000 exceeds the 1850 USD of EUR asks on leg 1.",
        ("cycles.0.path", ["USD", "EUR", "GBP", "USD"]), ("cycles.0.topOfBookMarginalNetBps.exact", f(2000, 3)),
        ("cycles.0.profitMaximisingExecution.startNotional.exact", f(600)), ("cycles.0.profitMaximisingExecution.profitStartCurrency.exact", f(136, 5)),
        ("cycles.0.profitMaximisingExecution.netBps.exact", f(1360, 3)), ("cycles.0.depthCapacityStartNotional.exact", f(1600)),
        ("cycles.0.notionals.0.netBps.exact", f(2000, 3)),
        ("cycles.0.notionals.1.legs.0.outputAmount.exact", f(820)), ("cycles.0.notionals.1.legs.0.vwap.exact", f(50, 41)),
        ("cycles.0.notionals.1.legs.0.adverseSlippageBps.exact", f(20000, 123)), ("cycles.0.notionals.1.legs.0.levelsConsumed", 2),
        ("cycles.0.notionals.1.legs.1.outputAmount.exact", f(3176, 5)), ("cycles.0.notionals.1.finalAmount.exact", f(25408, 25)),
        ("cycles.0.notionals.2.status", "insufficient_depth"), ("cycles.0.notionals.2.legs.0.status", "insufficient_depth"),
        ("cycles.0.status", "opportunity"), ("cycles.1.status", "no_opportunity"), ("cycles.1.profitMaximisingExecution", None),
        ("opportunityCount", 1))
    c = base(); c["books"][2]["timestampMs"] = 500
    add("stale-book", c, "GBPUSD is 600 ms old against a 500 ms limit.", ("cycles.0.status", "rejected_stale_quote"), ("cycles.0.staleBookIds", ["gbpusd"]))
    c = base(); c["books"][1]["bids"] = lv(("0.76", "1000"), ("0.8", "300"))
    add("level-order", c, "Bids must be strictly descending.", ("errorCode", "LEVEL_ORDER"))
    c = base(); c["books"][0]["bids"] = lv(("1.21", "1000"))
    add("crossed-book", c, "Best bid above best ask.", ("errorCode", "CROSSED_QUOTE"))
    c = base(); c["books"][0]["timestampMs"] = 2_000
    add("future-book", c, "Books after as-of are rejected.", ("errorCode", "QUOTE_AFTER_AS_OF"))
    return rows


class FxDepthLadderTests(unittest.TestCase):
    def test_reference_cases(self):
        self.assertEqual(len(execute({"module": "fx_depth_ladder", "entry": "fx_depth_ladder", "cases": cases()})), 5)

    def test_inverse_is_exact_inverse_of_forward(self):
        books = _books(base()["books"])
        _, segs = segments(books[frozenset(("EUR", "USD"))], "USD")
        for x in (F(1), F(600), F(601), F(1849)):
            out, _ = forward(segs, x)
            self.assertEqual(inverse(segs, out), x)
        self.assertIsNone(forward(segs, F(1851))[0])

    def test_optimum_dominates_a_fine_grid_with_fees(self):
        c = base()
        for b in c["books"]:
            b["feeBps"] = "7"
        r = fx_depth_ladder(c)["cycles"][0]
        books = _books(c["books"])
        path = r["path"]
        legs = [segments(books[frozenset((path[i], path[i + 1]))], path[i]) for i in range(3)]
        exact = lambda v: F(int(v["exact"]["numerator"]), int(v["exact"]["denominator"]))
        best, cap = exact(r["profitMaximisingExecution"]["profitStartCurrency"]), exact(r["depthCapacityStartNotional"])
        for i in range(1, 401):
            x = cap * i / 400
            self.assertLessEqual(_cycle_out(legs, x) - x, best)

    def test_single_level_matches_top_of_book_module(self):
        from gefi_quant.fx_triangular import fx_triangular
        c = base()
        for b in c["books"]:
            b["bids"], b["asks"] = b["bids"][:1], b["asks"][:1]
        depth = fx_depth_ladder(c)["cycles"][0]
        quotes = [{"id": b["id"], "base": b["base"], "quote": b["quote"], "bid": b["bids"][0]["price"], "ask": b["asks"][0]["price"],
                   "bidSize": b["bids"][0]["size"], "askSize": b["asks"][0]["size"], "timestampMs": b["timestampMs"], "feeBps": "0", "sourceId": b["sourceId"]}
                  for b in c["books"]]
        top = fx_triangular({"startCurrency": "USD", "startAmount": "100000", "asOfTimestampMs": 1_100, "latencyMs": 0, "maxQuoteAgeMs": 500,
                             "minNetBps": "0", "quotes": quotes, "latencyScenariosMs": [], "partialFillScenarios": [], "requestedAssurance": "none"})["cycles"][0]
        self.assertEqual(depth["depthCapacityStartNotional"]["exact"], top["limitingStartNotional"]["exact"])
        self.assertEqual(depth["topOfBookMarginalNetBps"]["exact"], top["netBps"]["exact"])


if __name__ == "__main__":
    unittest.main()
