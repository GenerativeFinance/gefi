"""value-low-vol-1.1.0: old prices are used and marked stale (#1238)."""

import copy
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.value_low_vol import compare_screen_history as compare_100
from gefi_quant.value_low_vol import value_low_vol_screen as screen_100
from gefi_quant.value_low_vol_110 import compare_screen_history, value_low_vol_screen
from test_value_low_vol import by_id, config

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
