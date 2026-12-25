"""GF-M65 quote queue, limits and later prices, worked out by hand.

With no volatility, risk aversion 1 and liquidity 1.5 the spread is 2 ln(5/3) = 1.02. On a tick
of 1, every quote is therefore the middle price less 1 and plus 1, whatever the stock is.
"""
from fractions import Fraction
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.market_making import market_making


def mid(seq, t, price):
    return {"seq": seq, "time": t, "type": "mid", "price": price}


def trade(seq, t, side, price, qty=1):
    return {"seq": seq, "time": t, "type": "trade", "price": price, "side": side, "quantity": qty}


def request(events, latency="5", policy="touch", **change):
    return {"instrumentId": "synthetic", "tickSize": "1", "quoteSize": 1, "inventoryLimit": 2, "riskAversion": "1",
            "volatility": "0", "liquidityK": "1.5", "horizonSeconds": "10", "markoutSeconds": "1", "initialCash": "0",
            "initialInventory": 0, "events": events, "requestedAssurance": "none",
            "variants": [{"id": "v", "cancelLatencySeconds": latency, "fillPolicy": policy}], **change}


def run(*args, **change):
    return market_making(request(*args, **change))["variants"][0]


def exact(value):
    return Fraction(int(value["exact"]["numerator"]), int(value["exact"]["denominator"]))


def fills(result):
    return [(f["quoteId"], exact(f["price"]), f["quantity"]) for f in result["fills"]]


RISE = [mid(1, "0", "100"), mid(2, "1", "101")]  # sell quotes at 101 and 102, buy quotes at 99 and 100
FALL = [mid(1, "0", "100"), mid(2, "1", "99")]  # buy quotes at 99 and 98, sell quotes at 101 and 100


class QuoteLifecycleTests(unittest.TestCase):
    def refused(self, code, body):
        with self.assertRaises(NumericalError) as raised:
            market_making(body)
        self.assertEqual(raised.exception.code, code)

    def test_buyer_takes_the_cheapest_quote_first(self):
        r = run(RISE + [trade(3, "2", "buy", "102")])
        self.assertEqual(fills(r), [("v-q2", 101, 1)])
        self.assertEqual((exact(r["finalCash"]), r["finalInventory"]), (101, -1))
        # One sold and one more sell quote live: a third would pass the limit of 2. Four of the other five stay open.
        self.assertEqual({k: v for k, v in r["quoteStateCounts"].items() if v},
                         {"filled": 1, "suppressed_inventory_limit": 1, "unfilled_at_end": 4})
        self.assertEqual(exact(r["fillRate"]), Fraction(1, 5))

    def test_seller_takes_the_highest_quote_first(self):
        r = run(FALL + [trade(3, "2", "sell", "98")])
        self.assertEqual(fills(r), [("v-q1", 99, 1)])
        self.assertEqual((exact(r["finalCash"]), r["finalInventory"]), (-99, 1))
        # Holding one, two live sell quotes and a third may bring the stock to exactly -2.
        self.assertEqual({k: v for k, v in r["quoteStateCounts"].items() if v},
                         {"filled": 1, "suppressed_inventory_limit": 1, "unfilled_at_end": 4})

    def test_equal_price_fills_only_under_the_touch_rule(self):
        for events, price, both, one in ((RISE + [trade(3, "2", "buy", "102", 2)], 101, 203, 101),
                                         (FALL + [trade(3, "2", "sell", "98", 2)], 99, -197, -99)):
            with self.subTest(price):
                self.assertEqual(exact(run(events)["finalCash"]), both)
                through = run(events, policy="through")
                self.assertEqual(([f[1] for f in fills(through)], exact(through["finalCash"])), ([price], one))

    def test_older_of_two_equal_quotes_fills_first(self):
        r = run([mid(1, "0", "100"), mid(2, "1", "100"), trade(3, "2", "buy", "101")])
        self.assertEqual(fills(r), [("v-q2", 101, 1)])

    def test_trade_smaller_than_the_quote(self):
        r = run([mid(1, "0", "100"), trade(2, "1", "buy", "101", 2)], quoteSize=5, inventoryLimit=20)
        self.assertEqual((r["finalInventory"], r["quotes"][1]["unfilled"]), (-2, 3))

    def test_quote_ends_at_its_cancel_time(self):
        late = [mid(1, "0", "100"), mid(2, "1", "110"), trade(3, "2", "buy", "101")]
        self.assertEqual(run(late, latency="1")["fills"], [])
        r = run([mid(1, "0", "100"), mid(2, "1", "100"), mid(3, "2", "100"), mid(4, "8", "100")], inventoryLimit=20)
        # Replaced at second 1 with a delay of 5. The refresh at second 2 does not extend that.
        self.assertEqual([exact(q["endedAt"]) for q in r["quotes"][:4]], [6, 6, 7, 7])

    def test_new_buy_quote_never_meets_an_own_sell_quote(self):
        r = run([mid(1, "0", "100"), mid(2, "1", "102")])
        self.assertEqual((exact(r["quotes"][2]["price"]), r["quotes"][2]["state"]), (101, "rejected_self_cross"))

    def test_no_quote_at_a_price_of_zero(self):
        self.assertEqual(run([mid(1, "0", "1")])["quotes"][0]["state"], "rejected_invalid_price")

    def test_no_new_quotes_at_the_horizon(self):
        r = run([mid(1, "0", "100"), mid(2, "10", "100")])
        self.assertEqual([q["state"] for q in r["quotes"]], ["unfilled_at_end"] * 2)

    def test_starting_stock_follows_the_price(self):
        r = run([mid(1, "0", "100"), mid(2, "1", "110"), mid(3, "2", "105"), mid(4, "3", "107")], initialInventory=1)
        self.assertEqual((exact(r["pnl"]["total"]), exact(r["tail"]["maxMarkToMidDrawdown"])), (7, 5))

    def test_later_price_is_taken_after_exactly_the_set_time(self):
        sold = RISE + [trade(3, "2", "buy", "101")]
        r = run(sold + [mid(4, "3", "104"), mid(5, "9", "90")])
        self.assertEqual((exact(r["pnl"]["adverseSelectionCost"]), r["pnl"]["markoutsUnavailable"]), (3, 0))
        r = run(sold + [mid(4, "2.5", "104")])
        self.assertEqual((exact(r["pnl"]["adverseSelectionCost"]), r["pnl"]["markoutsUnavailable"]), (0, 1))

    def test_input_limits(self):
        start = [mid(1, "0", "100")]
        self.refused("INITIAL_INVENTORY_LIMIT", request(start, initialInventory=3))
        self.refused("PARAMETER_DOMAIN", request(start, markoutSeconds="-1"))
        self.refused("EVENT_LIMIT", request([None] * 20_001))
        self.refused("EVENT_TYPE", request([None] * 20_000))
        self.refused("TRADE_SIDE", request(start + [trade(2, "1", "hold", "100")]))
        self.refused("EVENT_ORDER", request([mid(1, "1", "100"), mid(2, "0", "100")]))
        self.refused("EVENT_ORDER", request([mid(1, "0", "100"), mid(1, "1", "100")]))
        self.refused("OFF_TICK_PRICE", request([mid(1, "0", "-100")]))

    def test_variant_limits(self):
        def variants(*rows):
            return request([mid(1, "0", "100")], variants=[
                {"id": name, "cancelLatencySeconds": delay, "fillPolicy": policy} for name, delay, policy in rows])
        self.assertEqual(len(market_making(variants(*((f"v{i}", "0", "touch") for i in range(8))))["variants"]), 8)
        self.refused("VARIANT_LIMIT", variants(*((f"v{i}", "0", "touch") for i in range(9))))
        for rows in ([("a", "0", "touch")] * 2, [("a", "0", "always")], [("a", "-1", "touch")]):
            self.refused("VARIANT_DOMAIN", variants(*rows))


if __name__ == "__main__":
    unittest.main()
