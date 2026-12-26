"""Direct tests of the shared dated return solver (#1236). Every expected value has a closed form."""
from datetime import date, timedelta
from decimal import Decimal
import unittest

from gefi_quant.dated_returns import dated_irr

START = date(2026, 1, 1)


def flows(*rows):
    return {START + timedelta(days=days): amount for days, amount in rows}


class DatedReturnTests(unittest.TestCase):
    def test_one_payment_back_has_a_closed_form(self):
        # (1 + r) ** (days / 365) = received / paid
        for days, received, expected in ((365, 110, 0.10), (730, 121, 0.10), (365, 50, -0.50), (365, 1000, 9.0)):
            with self.subTest(days=days, received=received):
                result = dated_irr(flows((0, -100), (days, received)))
                self.assertEqual(result["status"], "unique")
                self.assertAlmostEqual(result["annualRate"], expected, delta=1e-11)

    def test_dates_are_ordered_and_a_zero_flow_changes_nothing(self):
        expected = dated_irr(flows((0, -100), (365, 110)))
        self.assertEqual(dated_irr(flows((365, 110), (0, -100))), expected)
        self.assertEqual(dated_irr(flows((0, -100), (100, 0), (365, 110))), expected)

    def test_cash_without_a_single_rate_says_why(self):
        for rows, status, reason in (
            ((), "undefined", "identically_zero_cashflows"),
            (((0, 0), (365, 0)), "undefined", "identically_zero_cashflows"),
            (((0, -100), (365, -10)), "undefined", "no_opposite_sign_cashflows"),
            (((0, -100), (365, 230), (730, -132)), "unavailable", "nonconventional_cashflows_require_all_root_method"),
            # A gain of 10**18 in one year is a log rate of 41.4, above the declared bound of 32.
            (((0, -1), (365, 10**18)), "inconclusive", "root_outside_declared_log_rate_bounds"),
        ):
            with self.subTest(reason=reason, rows=rows):
                result = dated_irr(flows(*rows))
                self.assertEqual((result["status"], result["reason"], result["annualRate"]), (status, reason, None))

    def test_large_amounts_meet_the_stated_residual(self):
        # At 10**18 minor units a rate accurate to 1e-12 still leaves a residual near 10**6, so the residual is tested too.
        result = dated_irr(flows((0, -(10**18)), (365, 11 * 10**17)))
        self.assertEqual(result["status"], "unique")
        self.assertLessEqual(abs(Decimal(result["npvResidualMinor"])), Decimal("1e-8"))
        self.assertTrue(Decimal(result["lowerAnnualRate"]) <= Decimal("0.1") <= Decimal(result["upperAnnualRate"]))


if __name__ == "__main__":
    unittest.main()
