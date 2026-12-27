"""The frozen study of fund-performance-1.0.1, with its text rates checked against closed forms (#152)."""
import unittest
from decimal import Decimal, localcontext

from reference_study import replay

STUDY = "fund-performance-101-2026-12-27"


class FundPerformance101Study(unittest.TestCase):
    def test_every_hand_check_holds_and_the_archive_replays(self):
        self.assertEqual(len(replay(STUDY)), 7)

    def test_one_payment_rates_equal_their_closed_forms(self):
        rows = {row["id"]: row["observed"] for row in replay(STUDY)}
        with localcontext() as context:
            context.prec = 60
            # The growth over one and two years of 365 days: 240/200, 220/200, sqrt(121/100) and sqrt(11/10).
            expected = {("one-year-gross-net", "gross"): Decimal("0.2"), ("one-year-gross-net", "net"): Decimal("0.1"),
                        ("two-year-stale-warning", "gross"): Decimal("0.1"), ("two-year-stale-warning", "net"): Decimal("1.1").sqrt() - 1}
            for (case, series), rate in expected.items():
                found = rows[case][series]["irr"]["annualRate"]
                self.assertIsInstance(found, str)
                self.assertLessEqual(abs(Decimal(found) - rate), Decimal("1e-12"), (case, series))


if __name__ == "__main__":
    unittest.main()
