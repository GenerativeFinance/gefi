"""Domains that the INT-08.04 and INT-08.05 references must refuse or handle (#1642, #1643)."""
from decimal import Decimal
from fractions import Fraction as F
import unittest

import int08_derivatives_oracle as options
import int08_portfolio_risk_oracle as risk


class DerivativesDomainTests(unittest.TestCase):
    def test_an_underflowing_deviation_prices_at_intrinsic(self):
        for t, vol in ((1e-300, 1e-200), (0.0, 0.2), (1.0, 0.0)):
            with self.subTest(t=t, vol=vol):
                self.assertEqual(options.black76_price(100.0, 80.0, 0.5, t, vol, "call"), 10.0)
                self.assertIsNone(options.black76_greeks(100.0, 80.0, 0.5, t, vol, "call"))

    def test_decimal_inputs_price_like_binary64(self):
        values = (100.0, 95.0, 0.5, 1.0)
        for vol in (0.0, 0.2):
            self.assertEqual(options.black76_price(*map(Decimal, values), Decimal(vol), "put"),
                             options.black76_price(*values, vol, "put"))

    def test_a_tree_without_a_step_is_refused(self):
        with self.assertRaises(options.OracleDomainError):
            options.crr_price(100.0, 100.0, 1.0, 1.0, 1e-17, "call", 10)


class ExpectedLossDomainTests(unittest.TestCase):
    SCENARIOS = {"a": (1, ["0.1", "0.1"], ["0.5", "0.5"])}

    def loss(self, rate, per_year, horizon):
        return risk.lifetime_expected_loss(self.SCENARIOS, [100, 100], rate, per_year, horizon)[0]

    def test_horizon_and_periods(self):
        self.assertEqual(self.loss(None, None, None), 10)  # 2 x 0.1 x 0.5 x 100
        self.assertEqual(self.loss(None, None, 1), 5)
        self.assertEqual(self.loss("0.12", 12, 1), F(500, 101))  # 5 / 1.01
        for horizon in (0, -1, 1.5, True, "1"):
            with self.subTest(horizon=horizon), self.assertRaises(risk.OracleRefusal):
                self.loss(None, None, horizon)
        for per_year in (0, -12, None, True, 1.5):
            with self.subTest(per_year=per_year), self.assertRaises(risk.OracleRefusal):
                self.loss("0.1", per_year, None)


if __name__ == "__main__":
    unittest.main()
