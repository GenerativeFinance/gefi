"""value-low-vol-1.1.0: old prices are used and marked stale (#1238)."""

import copy
import unittest
from fractions import Fraction as F

from gefi_quant.cash import NumericalError
from gefi_quant.value_low_vol import compare_screen_history as compare_100
from gefi_quant.value_low_vol import value_low_vol_screen as screen_100
from gefi_quant.value_low_vol_110 import compare_screen_history, value_low_vol_screen
from test_value_low_vol import by_id, config, frac, history as two_periods

NEW = ("priceFreshness", "staleSecurities", "warnings", "staleScreens")


def request(as_of="2026-06-30", limit=5):
    return {**config(), "asOf": as_of, "maxFilingAgeDays": 3650, "maxPriceAgeDays": limit}


def without_age(result):
    """The result without anything that version 1.1.0 adds."""
    result = {k: v for k, v in copy.deepcopy(result).items() if k not in NEW}
    for key in ("modelVersion", "configurationSha256"):
        result.pop(key)
    result.get("policy", {}).pop("maxPriceAgeDays", None)
    for row in result.get("securities", []):
        row.pop("priceFreshness", None)
    if "aggregate" in result:
        result["policy"].pop("cumulative")
        for row in result["aggregate"].values():
            row.pop("capitalExhaustion", None)
    return result


class PriceAgeTests(unittest.TestCase):
    def test_age_and_limit(self):
        # The last price is from 30 June, except for F (26 June).
        result = value_low_vol_screen(request(limit=3))
        self.assertEqual((result["staleSecurities"], result["warnings"]), (["F"], ["stale_source_observation"]))
        rows = by_id(result)
        fresh = {"status": "fresh", "newestPrice": "2026-06-30", "ageDays": 0}
        self.assertEqual(rows["B"]["priceFreshness"], fresh)
        old = {"status": "stale", "newestPrice": "2026-06-26", "ageDays": 4}
        self.assertEqual(rows["F"]["priceFreshness"], old)
        result = value_low_vol_screen(request(limit=4))
        self.assertEqual((result["staleSecurities"], result["warnings"]), ([], []))

    def test_a_later_price_does_not_make_a_security_fresh(self):
        # A also has a price from 1 July, the day after the screen.
        self.assertEqual(by_id(value_low_vol_screen(request()))["A"]["priceFreshness"]["ageDays"], 0)

    def test_old_prices_are_still_ranked(self):
        c = request("2028-06-30", 30)
        result = value_low_vol_screen(c)
        self.assertEqual(result["staleSecurities"], list("ABCDEFG"))
        chosen = [r["id"] for r in result["securities"] if r["valueSelected"]]
        self.assertTrue(chosen)
        c.pop("maxPriceAgeDays")
        self.assertEqual(without_age(result), without_age(screen_100(c)))

    def test_no_price(self):
        c = request()
        c["securities"][0]["closes"] = c["securities"][0]["closes"][-1:]  # only 1 July
        row = by_id(value_low_vol_screen(c))["A"]
        self.assertEqual(row["priceFreshness"], {"status": "no_price", "newestPrice": None, "ageDays": None})
        self.assertEqual(row["valueStatus"], "missing_price")

    def test_history(self):
        def history(run, screens):
            periods = [("2026-06-30", "2026-07-15"), ("2026-07-15", "2026-07-31")]
            forward = [
                {"screenAsOf": a, "startDate": a, "endDate": b, "returns": dict.fromkeys("ABCDEFG", "0.01")}
                for a, b in periods
            ]
            c = {"screens": screens, "forwardReturns": forward, "costRate": "0", "requestedAssurance": "none"}
            return run(c)

        requests = [request(), request("2026-07-15")]
        new = history(compare_screen_history, [value_low_vol_screen(c) for c in requests])
        self.assertEqual(new["modelVersion"], "value-low-vol-1.1.0")
        self.assertEqual(new["staleScreens"], ["2026-07-15"])
        self.assertEqual(new["warnings"], ["stale_source_observation"])
        for c in requests:
            c.pop("maxPriceAgeDays")
        screens = [screen_100(c) for c in requests]
        self.assertEqual(without_age(new), without_age(history(compare_100, screens)))
        with self.assertRaises(NumericalError) as caught:  # 1.0.0 does not say how old a price is
            history(compare_screen_history, screens)
        self.assertEqual(caught.exception.code, "SCREEN_RESULT")

    def cumulative(self, *returns, cost="0.001"):
        """The value rule holds a and b, then a and c; each number is the return of every security in a period."""
        c = {**two_periods(), "costRate": cost}
        for screen, forward, value in zip(c["screens"], c["forwardReturns"], returns):
            screen.update(modelVersion="value-low-vol-1.1.0", staleSecurities=[])
            forward["returns"] = {} if value is None else dict.fromkeys("abcd", value)
        found = compare_screen_history(c)["aggregate"]["value"]
        returns = [found["cumulativeGrossReturn"], found["cumulativeCostAdjustedReturn"]]
        return [r and frac(r) for r in returns], found["cumulativeStatus"], found["capitalExhaustion"]

    def test_a_loss_of_all_capital_ends_the_cumulative_returns(self):
        # Both periods trade the whole portfolio at 0.001: the first loses 100.1%.
        loss = {"numerator": "-1001", "denominator": "1000"}
        for second in ("-1", "5", None):
            returns, status, lost = self.cumulative("-1", second)
            self.assertEqual((returns, status), ([-1, F(-1001, 1000)], "capital_exhausted"))
            self.assertEqual(lost, {"screenAsOf": "2026-01-31", "endDate": "2026-02-28", "costAdjustedReturn": loss,
                                    "periodsNotCompounded": 1})
        # 10% less 0.1%, then the loss: 1.099 times -0.001 is left.
        returns, status, lost = self.cumulative("0.1", "-1")
        self.assertEqual((returns, status), ([-1, F(-1001099, 1000000)], "capital_exhausted"))
        self.assertEqual((lost["screenAsOf"], lost["periodsNotCompounded"]), ("2026-02-28", 0))
        # The cost alone can take the rest, and a loss of exactly 100% counts.
        self.assertEqual(self.cumulative("-0.999", "5")[1], "capital_exhausted")
        self.assertEqual(self.cumulative("-1", "5", cost="0")[1], "capital_exhausted")

    def test_without_such_a_loss_nothing_changes(self):
        returns, status, lost = self.cumulative("-0.998", "0")
        self.assertEqual((returns, status, lost), ([F("-0.998"), F("0.001") * F("0.999") - 1], "computed", None))
        # A missing return before the loss leaves the capital unknown.
        self.assertEqual(self.cumulative(None, "-1"), ([None, None], "unavailable_incomplete_periods", None))

    def test_refusals(self):
        for limit in (-1, 3661, "5", None):
            with self.assertRaises(NumericalError) as caught:
                value_low_vol_screen(request(limit=limit))
            self.assertEqual(caught.exception.code, "INVALID_INTEGER")
        with self.assertRaises(NumericalError) as caught:
            value_low_vol_screen(config())
        self.assertEqual(caught.exception.code, "INPUT_FIELDS")
        c = {**request(), "requestedAssurance": "proof_required"}
        self.assertEqual(value_low_vol_screen(c)["code"], "UNSUPPORTED_CAPABILITY")
        c = {"screens": [], "forwardReturns": [], "costRate": "0", "requestedAssurance": "proof_required"}
        self.assertEqual(compare_screen_history(c)["code"], "UNSUPPORTED_CAPABILITY")


if __name__ == "__main__":
    unittest.main()
