"""Boundaries and refusals of the value and low-volatility screens (#1236).

The inputs come from `test_value_low_vol.py`. Expected values follow from the
changes made here.
"""

import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.value_low_vol import compare_screen_history, value_low_vol_screen
from test_value_low_vol import by_id, config, frac, history, screen


class ScreenLimits(unittest.TestCase):
    def security(self, name="A", settings=None, **changes):
        """One security after a change to its first report or to its own fields."""
        c = config()
        c.update(settings or {})
        s = next(s for s in c["securities"] if s["id"] == name)
        for key, value in changes.items():
            (s if key in s else s["filings"][0])[key] = value
        return by_id(value_low_vol_screen(c))[name]

    def refused(self, code, run, *args, **kwargs):
        with self.assertRaises(NumericalError) as caught:
            run(*args, **kwargs)
        self.assertEqual(caught.exception.code, code)

    def test_refused_securities(self):
        s = config()["securities"][0]
        split = {"effectiveDate": "2026-06-01", "splitRatio": "2"}
        price = s["closes"][0]
        for change, code in (
            ({"periodEnd": "2026-05-11"}, "FILING_DATES"),
            ({"sharesAsOf": "2026-05-11"}, "FILING_DATES"),
            ({"sharesOutstanding": "0"}, "NONPOSITIVE_SHARES"),
            ({"filings": s["filings"] * 2}, "DUPLICATE_FILING_PUBLICATION"),
            ({"corporateActions": [split, split]}, "DUPLICATE_CORPORATE_ACTION"),
            ({"closes": [price, price]}, "PRICE_DATES_ORDER"),
            ({"closes": [price] * 5001}, "INVALID_LIST"),
        ):
            with self.subTest(change=list(change)):
                self.refused(code, self.security, **change)
        c = config()
        c["securities"].append(c["securities"][0])
        self.refused("DUPLICATE_ID", value_low_vol_screen, c)

    def test_share_of_securities_selected(self):
        self.refused("SELECTION_FRACTION", value_low_vol_screen, {**config(), "selectionFraction": "1.1"})
        result = value_low_vol_screen({**config(), "selectionFraction": "1"})
        self.assertEqual(result["screens"]["value"]["selected"], 4)

    def test_report_dates_and_currency(self):
        self.assertEqual(self.security(periodEnd="2026-05-10")["valueStatus"], "eligible")
        # The period of A ended on 31 March, 91 days before the screen.
        self.assertEqual(self.security(settings={"maxFilingAgeDays": 91})["valueStatus"], "eligible")
        self.assertEqual(self.security(settings={"maxFilingAgeDays": 90})["valueStatus"], "stale_filing")
        c = config()
        c["securities"][0]["filings"][0]["currency"] = "EUR"
        self.assertEqual(by_id(value_low_vol_screen(c))["A"]["valueStatus"], "fx_required")

    def test_a_split_on_the_screen_date(self):
        split = {"effectiveDate": "2026-06-30", "splitRatio": "2"}
        row = self.security(corporateActions=[split])
        self.assertEqual(frac(row["adjustedShares"]), 2000000)

    def test_price_window(self):
        prices = config()["securities"][0]["closes"][:5]
        status = self.security(closes=prices[1:])["realisedVolatility"]["status"]
        self.assertEqual(status, "insufficient_price_history")
        for first, status in (
            ("2026-06-20", "computed"),  # five days before 25 June
            ("2026-06-19", "price_spacing_inconsistent_with_frequency"),
        ):
            row = self.security(closes=[{**prices[0], "date": first}, *prices[1:]])
            self.assertEqual(row["realisedVolatility"]["status"], status)

    def test_option_quotes(self):
        def status(observed, tenor):
            quote = {"observedOn": observed, "tenorDays": tenor, "annualisedVol": "0.2"}
            return self.security(impliedVolatility=quote)["impliedVolatility"]["status"]

        self.assertEqual(status("2026-07-01", 30), "implied_quote_after_as_of")
        # The target is 30 days, give or take 2.
        found = [status("2026-06-30", days) for days in (27, 28, 32, 33)]
        wrong = "implied_tenor_mismatch"
        self.assertEqual(found, [wrong, "computed", "computed", wrong])

    def test_equal_values_follow_the_name(self):
        c = config()
        first = c["securities"][0]
        c["securities"] = [{**first, "id": "Z"}, first]
        rows = by_id(value_low_vol_screen(c))
        self.assertEqual((rows["A"]["valueRank"], rows["Z"]["valueRank"]), (1, 2))


class HistoryLimits(unittest.TestCase):
    def refused(self, code, c):
        with self.assertRaises(NumericalError) as caught:
            compare_screen_history(c)
        self.assertEqual(caught.exception.code, code)

    def test_refusals(self):
        def forward(row, **changes):
            c = history()
            c["forwardReturns"][row].update(changes)
            return c

        for cost in ("1", "2"):
            self.refused("COST_RATE", {**history(), "costRate": cost})
        self.refused("FORWARD_RETURN_ALIGNMENT", forward(0, screenAsOf="2026-01-30"))
        self.refused("INVALID_PERIOD", forward(1, startDate="2026-03-31"))
        self.refused("RETURN_DOMAIN", forward(0, returns={"a": "-1.01"}))
        c = history()
        c["screens"][1]["asOf"] = c["screens"][0]["asOf"]
        self.refused("SCREEN_DATES_ORDER", c)

    def test_total_loss(self):
        c = history()
        c["forwardReturns"][0]["returns"].update(a="-1", b="-1")
        value = compare_screen_history(c)["aggregate"]["value"]
        self.assertEqual(frac(value["cumulativeGrossReturn"]), -1)

    def test_rank_changes_among_common_names(self):
        # Only a and d are in both screens. They were first and last, and swap places.
        c = history()
        c["screens"][1] = screen("2026-02-28", {"d": 1, "a": 2}, {"d": 1, "a": 2}, "d", "d")
        rules = compare_screen_history(c)["periods"][1]["rules"]
        self.assertEqual(frac(rules["value"]["rankStability"]), -1)
        self.assertEqual(frac(rules["lowVolatility"]["rankStability"]), 1)


if __name__ == "__main__":
    unittest.main()
