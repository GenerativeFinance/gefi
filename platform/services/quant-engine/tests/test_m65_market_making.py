"""GF-M65 invariants: no self-crossing quotes, inventory limits, cash conservation."""
from fractions import Fraction as F
import math
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.market_making import market_making
from reference_study import execute


def mid(seq, t, price):
    return {"seq": seq, "time": t, "type": "mid", "price": price}


def trade(seq, t, side, price, qty=1):
    return {"seq": seq, "time": t, "type": "trade", "price": price, "side": side, "quantity": qty}


def base(events=None, latency="0"):
    return {"instrumentId": "synthetic", "tickSize": "0.01", "quoteSize": 1, "inventoryLimit": 2, "riskAversion": "0.1",
            "volatility": "1", "liquidityK": "1.5", "horizonSeconds": "10", "markoutSeconds": "1", "initialCash": "0", "initialInventory": 0,
            "events": events or [mid(1, "0", "100"), trade(2, "1", "buy", "101.2"), mid(3, "2", "100.5")],
            "variants": [{"id": "touch", "cancelLatencySeconds": latency, "fillPolicy": "touch"}], "requestedAssurance": "none"}


def reference_quotes(m, q, tau, gamma=0.1, sigma=1.0, k=1.5):
    """Independent AS evaluation and conservative tick rounding."""
    r = m - q * gamma * sigma ** 2 * tau
    d = gamma * sigma ** 2 * tau + 2 / gamma * math.log(1 + gamma / k)
    return math.floor(round((r - d / 2) * 100, 9)) / 100, math.ceil(round((r + d / 2) * 100, 9)) / 100


def cases():
    rows = []
    b0, a0 = reference_quotes(100, 0, 10)  # 98.85 / 101.15
    rows.append({"id": "first-quotes-and-fill", "input": base(),
                 "reference": f"t=0: r=100, delta=1+20ln(16/15)=2.29077 => bid {b0}, ask {a0}. Buy aggressor at 101.20 lifts ask 101.15: inventory -1, cash +101.15; "
                              "spread capture 1.15 vs mid 100; final mark 101.15-100.5 = 0.65; inventory P&L -0.5; markout mid 100.5 => adverse 0.5.",
                 "checks": [{"path": "variants.0.quotes.0.price.value", "expected": b0}, {"path": "variants.0.quotes.1.price.value", "expected": a0},
                            {"path": "variants.0.finalInventory", "expected": -1},
                            {"path": "variants.0.finalCash.exact", "expected": {"numerator": "2023", "denominator": "20"}},
                            {"path": "variants.0.pnl.total.exact", "expected": {"numerator": "13", "denominator": "20"}},
                            {"path": "variants.0.pnl.spreadCapture.exact", "expected": {"numerator": "23", "denominator": "20"}},
                            {"path": "variants.0.pnl.inventory.exact", "expected": {"numerator": "-1", "denominator": "2"}},
                            {"path": "variants.0.pnl.adverseSelectionCost.exact", "expected": {"numerator": "1", "denominator": "2"}}]})
    c = base(); c["variants"] = [{"id": "through", "cancelLatencySeconds": "0", "fillPolicy": "through"}]
    c["events"][1]["price"] = "101.15"
    rows.append({"id": "through-policy-no-touch-fill", "input": c, "reference": "Trade exactly at the ask does not fill under the through policy.",
                 "checks": [{"path": "variants.0.finalInventory", "expected": 0}, {"path": "variants.0.fills", "expected": []}]})
    return rows


class MarketMakingTests(unittest.TestCase):
    def assert_invariants(self, r, limit):
        for v in r["variants"]:
            self.assertEqual(v["cashConservationResidual"]["exact"], {"numerator": "0", "denominator": "1"})
            self.assertEqual(v["inventoryConservationResidual"], 0)
            self.assertLessEqual(v["tail"]["maxAbsInventory"], limit)
            total, parts = (F(int(x["exact"]["numerator"]), int(x["exact"]["denominator"])) for x in (v["pnl"]["total"], v["pnl"]["spreadCapture"]))
            inv = F(int(v["pnl"]["inventory"]["exact"]["numerator"]), int(v["pnl"]["inventory"]["exact"]["denominator"]))
            self.assertEqual(total, parts + inv)
            # Accepted quotes never cross an own live quote at posting time.
            live = []
            for q in v["quotes"]:
                if q["state"] in ("suppressed_inventory_limit", "rejected_invalid_price", "rejected_self_cross"):
                    continue
                posted = q["postedAt"]["value"]
                active = [o for o in live if o["side"] != q["side"] and (o["endedAt"] is None or o["endedAt"]["value"] > posted)]
                for o in active:
                    bid, ask = (q, o) if q["side"] == "bid" else (o, q)
                    self.assertLess(bid["price"]["value"], ask["price"]["value"])
                live.append(q)

    def test_reference_cases(self):
        self.assertEqual(len(execute({"module": "market_making", "entry": "market_making", "cases": cases()})), 2)

    def test_price_jump_with_delayed_cancel_rejects_self_cross_and_shows_stale_fill(self):
        c = base([mid(1, "0", "100"), mid(2, "1", "105"), trade(3, "2", "buy", "102"), mid(4, "3", "105")], latency="5")
        r = market_making(c); v = r["variants"][0]
        self.assertGreaterEqual(v["quoteStateCounts"]["rejected_self_cross"], 1)
        self.assertEqual(v["fills"][0]["price"]["exact"], {"numerator": "2023", "denominator": "20"})  # stale ask 101.15 lifted
        self.assertLess(F(int(v["pnl"]["spreadCapture"]["exact"]["numerator"]), int(v["pnl"]["spreadCapture"]["exact"]["denominator"])), 0)
        self.assert_invariants(r, 2)
        c["variants"][0]["cancelLatencySeconds"] = "0"
        self.assertEqual(market_making(c)["variants"][0]["fills"], [])

    def test_one_sided_fills_hit_inventory_saturation(self):
        events = [mid(1, "0", "100")] + [trade(2 + i, str(i + 1), "sell", "90") for i in range(5)] + [mid(10, "9", "100")]
        r = market_making(base(events)); v = r["variants"][0]
        self.assertEqual(v["finalInventory"], 2)
        self.assertGreater(v["quoteStateCounts"]["suppressed_inventory_limit"], 0)
        self.assert_invariants(r, 2)

    def test_variants_and_determinism(self):
        events = [mid(1, "0", "100"), trade(2, "1", "buy", "103"), mid(3, "1.5", "101"), trade(4, "2", "sell", "97"), mid(5, "4", "99")]
        c = base(events); c["variants"] = [{"id": "a", "cancelLatencySeconds": "0", "fillPolicy": "touch"}, {"id": "b", "cancelLatencySeconds": "1", "fillPolicy": "through"}]
        self.assertEqual(market_making(c), market_making(c))
        self.assert_invariants(market_making(c), 2)

    def test_validation(self):
        for events, code in [([trade(1, "0", "buy", "100")], "TRADE_BEFORE_FIRST_MID"), ([mid(2, "0", "100"), mid(1, "1", "100")], "EVENT_ORDER"),
                             ([mid(1, "0", "100.001")], "OFF_TICK_PRICE")]:
            with self.assertRaises(NumericalError) as ctx:
                market_making(base(events))
            self.assertEqual(ctx.exception.code, code)
        c = base(); c["requestedAssurance"] = "proof_required"
        self.assertEqual(market_making(c)["code"], "UNSUPPORTED_CAPABILITY")


if __name__ == "__main__":
    unittest.main()
