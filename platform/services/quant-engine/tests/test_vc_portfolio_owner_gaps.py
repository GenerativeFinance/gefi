"""Owner validation for GF-M33 VC Portfolio Tracker (#146): ownership, partial write-offs, stale-mark
boundaries, a written-off position's mark, and the fund cash path.

Expected values are derived by hand from fixture case 0: invest 100 units for 200, invest 50 more
for 150, sell 30 units for 120, mark 480 on 1,000 fully diluted units, opening fund cash 1,000.
"""
import copy, json, unittest
from fractions import Fraction
from pathlib import Path

from gefi_quant.cash import NumericalError
from gefi_quant.vc_portfolio import vc_portfolio

CASES = json.loads((Path(__file__).parent / "vc-portfolio-fixtures.json").read_text())["cases"]


def case(index):
    return copy.deepcopy(CASES[index]["input"])


def frac(value):
    return Fraction(int(value["numerator"]), int(value["denominator"]))


class VcPortfolioOwnerChecks(unittest.TestCase):
    def test_ownership_uses_units_still_held(self):
        # 100 + 50 - 30 = 120 units held of 1,000, so 3/25 (units bought would give 150/1000 = 3/20).
        self.assertEqual(frac(vc_portfolio(case(0))["positions"][0]["ownership"]), Fraction(3, 25))
        # After the full write-off of the remaining 120 units, ownership is 0.
        self.assertEqual(frac(vc_portfolio(case(2))["positions"][0]["ownership"]), 0)

    def test_partial_write_off_reduces_units_not_cash_or_cost(self):
        # Write off 60 of 120: 60 units left, ownership 60/1000 = 3/50, mark 240. Paid-in stays
        # 350 and distributions stay 120. Fund cash is 1000 - 350 + 120 = 770, fund NAV 770 + 240 =
        # 1010, and position TVPI (120 + 240) / 350 = 36/35.
        c = case(2)
        c["positions"][0]["events"][3]["shares"] = "60"
        c["positions"][0]["mark"]["valueMinor"] = "240"
        r = vc_portfolio(c)
        p = r["positions"][0]
        self.assertEqual((p["units"], p["paidInMinor"], p["distributedMinor"]), ("60", "350", "120"))
        self.assertEqual(frac(p["ownership"]), Fraction(3, 50))
        self.assertEqual((r["fundCashMinor"], r["fundNavMinor"]), ("770", "1010"))
        self.assertEqual(frac(p["metrics"]["tvpi"]), Fraction(36, 35))

    def test_stale_mark_boundary(self):
        # Mark dated 30 days before the as-of date: allowed at a 30-day limit, blocked at 29.
        c = case(0)
        c["positions"][0]["mark"]["date"] = "2026-12-02"
        c["maxMarkAgeDays"] = 30
        self.assertFalse(vc_portfolio(c)["positions"][0]["stale"])
        c["maxMarkAgeDays"] = 29
        with self.assertRaisesRegex(NumericalError, "STALE_MARK"):
            vc_portfolio(c)

    def test_fully_written_off_position_is_not_blocked_as_stale(self):
        # Sell on 2026-11-01, then write off the rest and mark it at 0 on 2026-12-01; the as-of date
        # is 31 days later. Zero units valued at 0 need no new mark. Before the fix, this raised
        # STALE_MARK under the block policy. Fund cash 1000 - 350 + 120 = 770, holding NAV 0.
        c = case(2)
        events = c["positions"][0]["events"]
        events[2]["date"] = "2026-11-01"
        events[3]["date"] = "2026-12-01"
        c["positions"][0]["mark"]["date"] = "2026-12-01"
        c["maxMarkAgeDays"] = 30
        r = vc_portfolio(c)
        self.assertFalse(r["positions"][0]["stale"])
        self.assertEqual((r["holdingNavMinor"], r["fundCashMinor"]), ("0", "770"))
        # Units still held with the same 31-day-old mark remain blocked.
        held = case(0)
        held["positions"][0]["mark"]["date"] = "2026-12-01"
        held["maxMarkAgeDays"] = 30
        with self.assertRaisesRegex(NumericalError, "STALE_MARK"):
            vc_portfolio(held)

    def test_fund_cash_path_posts_in_date_order_with_signs(self):
        # 1000 opening; -200 on 01-01 -> 800; -150 on 06-01 -> 650; +120 on 12-01 -> 770.
        points = [(p["date"], p["cashMinor"]) for p in vc_portfolio(case(0))["cashPoints"]]
        self.assertEqual(points, [("2026-01-01", "1000"), ("2026-01-01", "800"),
                                  ("2026-06-01", "650"), ("2026-12-01", "770")])


if __name__ == "__main__":
    unittest.main()
