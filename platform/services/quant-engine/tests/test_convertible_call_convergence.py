"""With a call and a credit spread, the value of a GF-M59 tree depends on its number of steps (#171).

This keeps a known fault visible. It is no acceptance test: a version that settles belongs in a test of its own.
"""
import unittest

from gefi_quant.convertible_arb import _terms, price as price_100
from gefi_quant.convertible_arb_101 import price as price_101

STEPS = (100, 200, 250, 251, 300)


def values(price, call, spread, coupons=(), steps=STEPS):
    side = None if call is None else {"price": "110", "fromYears": call}
    terms = _terms({"face": "100", "conversionRatio": "1.25", "maturityYears": "5", "coupons": [{"timeYears": t, "amount": "2.5"} for t in coupons], "call": side, "put": None})
    return [price(terms, 72, 0.32, 0.03, spread, 0.01, n)["value"] for n in steps]


def spread_of(numbers):
    return max(numbers) - min(numbers)


class ConvertibleCallConvergence(unittest.TestCase):
    def test_a_call_with_a_credit_spread_does_not_settle(self):
        for price in (price_100, price_101):
            self.assertGreater(spread_of(values(price, "3", 0.025)), 1.0)

    def test_without_a_call_or_without_a_spread_it_does(self):
        for price in (price_100, price_101):
            self.assertLess(spread_of(values(price, None, 0.025)), 0.4)
            self.assertLess(spread_of(values(price, "3", 0.0)), 0.25)

    def test_a_call_that_starts_on_a_coupon_day_takes_the_coupon_in_some_trees_only(self):
        # The step of year 3 exists in a tree of 100 steps and not in one of 102.
        years = ("1", "2", "3", "4", "5")
        self.assertGreater(spread_of(values(price_101, "3", 0.025, years, (100, 102))), 1.0)
        self.assertLess(spread_of(values(price_101, "3.02", 0.025, years, (100, 102))), 0.4)


if __name__ == "__main__":
    unittest.main()
