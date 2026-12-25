"""GF-M68 splits, announcement dates and input limits, worked out by hand.

Tied scores, rows with the same date and repeated splits are left out: they wait for a decision in #1397.
"""
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.momentum_screener import momentum_screener
from test_m68_momentum_screener import base, earn, exp


def split(date, ratio="2", source="s"):
    return {"securityId": "C", "exDate": date, "splitRatio": ratio, "sourceId": source}


class ScreenerLimitTests(unittest.TestCase):
    def run_with(self, **change):
        c = base()
        c.update(change)
        return momentum_screener(c)

    def row(self, name, **change):
        return next(r for r in self.run_with(**change)["securities"] if r["id"] == name)

    def surprise(self, earnings, expectations, **change):
        """Surprise of B when only B has the supplied rows."""
        c = base()
        r = self.run_with(earnings=[e for e in c["earnings"] if e["securityId"] != "B"] + earnings,
                          expectations=[e for e in c["expectations"] if e["securityId"] != "B"] + expectations, **change)
        value = next(x for x in r["securities"] if x["id"] == "B")["earningsSurprise"]
        return None if value is None else value["value"], [e["reason"] for e in r["excluded"] if e["id"] == "B"]

    def refused(self, code, **change):
        with self.assertRaises(NumericalError) as raised:
            self.run_with(**change)
        self.assertEqual(raised.exception.code, code)

    def test_splits(self):
        # C goes from 200 to 110 between 1 March 2026 and 1 February 2027.
        for name, actions, expected in (("on the day of the first price", [split("2026-03-01")], 110 / 200 - 1),
                                        ("after both prices", [split("2027-02-15")], 110 / 200 - 1),
                                        ("two splits, 10 for 1", [split("2026-06-01"), split("2026-09-01", "5", "t")], 110 / 20 - 1)):
            with self.subTest(name):
                self.assertAlmostEqual(self.row("C", corporateActions=actions)["priceMomentum"]["value"], expected)

    def test_which_announcement_counts(self):
        old = earn("B", "2027-02-10", "0.9")
        before = [exp("B", "2026-10-01", "1", "0.1"), exp("B", "2026-10-01", "1", "0.1", "FY27Q1")]
        # The wait is one day: news from 28 February counts on 1 March, and it is newer.
        self.assertAlmostEqual(self.surprise([old, earn("B", "2027-02-28", "1.3", "FY27Q1")], before)[0], 3)
        self.assertAlmostEqual(self.surprise([earn("B", "2027-02-28", "1.3", "FY27Q1"), old], before)[0], 3)
        # 1 November 2026 is exactly 120 days earlier.
        self.assertAlmostEqual(self.surprise([earn("B", "2026-11-01", "1.1")], before)[0], 1)
        self.assertEqual(self.surprise([earn("B", "2026-10-31", "1.1")], before), (None, []))

    def test_newest_estimate_counts(self):
        rows = [exp("B", "2027-01-01", "2", "0.1"), exp("B", "2027-02-01", "1", "0.1")]
        self.assertAlmostEqual(self.surprise([earn("B", "2027-02-10", "1.2")], rows)[0], 2)

    def test_surprise_that_cannot_be_measured(self):
        news = [earn("B", "2027-02-10", "1")]
        self.assertEqual(self.surprise(news, [exp("B", "2027-02-01", "1", "0")]), (None, ["zero_dispersion"]))
        percent = {"surpriseConvention": "percent_of_abs_consensus"}
        self.assertEqual(self.surprise(news, [exp("B", "2027-02-01", "0", "0.1")], **percent), (None, ["zero_consensus"]))
        # A loss of 1 instead of 2 is better by half.
        self.assertEqual(self.surprise([earn("B", "2027-02-10", "-1")], [exp("B", "2027-02-01", "-2", "0.1")], **percent), (0.5, []))

    def test_only_one_high_measure_is_no_agreement(self):
        news = [e for e in base()["earnings"] if e["securityId"] != "D"] + [earn("D", "2027-02-10", "0.5")]
        d = self.row("D", earnings=news)
        self.assertEqual((d["pricePercentile"]["value"], d["surprisePercentile"]["value"], d["agreement"]), (1, 0, "disagree"))

    def test_market(self):
        market = {**base()["market"], "bearThreshold": "-0.2"}
        # The index falls by exactly 20%.
        self.assertEqual(self.run_with(market=market)["crashRegime"]["flag"], "no_bear_market_lookback_flag")
        self.assertEqual(self.run_with(market={**market, "prices": market["prices"][:1]})["crashRegime"],
                         {"status": "unavailable_missing_index_boundary"})

    def test_input_limits(self):
        self.refused("TOP_FRACTION", topFraction="0")
        self.refused("DUPLICATE_ID", securities=base()["securities"] * 2)
        self.refused("SPLIT_DOMAIN", corporateActions=[split("2026-09-01", "0")])
        self.refused("DISPERSION_DOMAIN", expectations=[exp("B", "2027-02-01", "1", "-0.1")])


if __name__ == "__main__":
    unittest.main()
