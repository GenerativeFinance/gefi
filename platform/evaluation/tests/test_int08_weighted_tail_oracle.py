"""Hand results and independent variational checks for discrete weighted loss tails."""

from fractions import Fraction as F
import unittest

from int08_weighted_tail_oracle import WeightedLossTail, weighted_loss_tail


SCENARIOS = ((F(0), F(".50")), (F(10), F(".20")), (F(10), F(".20")), (F(40), F(".10")))


class TestWeightedLossTail(unittest.TestCase):
    def test_tied_var_includes_only_required_probability_mass(self):
        self.assertEqual(
            weighted_loss_tail(SCENARIOS, F(".8")),
            WeightedLossTail(F(".8"), F(10), F(25), F(".1"), F(".1")),
        )

    def test_cdf_boundary_uses_lower_quantile_and_the_whole_strict_tail(self):
        self.assertEqual(
            weighted_loss_tail(SCENARIOS, F(".9")),
            WeightedLossTail(F(".9"), F(10), F(40), F(".1"), F(0)),
        )

    def test_expected_shortfall_equals_independent_convex_objective_minimum(self):
        # Piecewise-linear objective with knots at the distinct scenario losses.
        def objective(threshold, c):
            return threshold + sum(p * max(0, loss - threshold) for loss, p in SCENARIOS) / (1 - c)

        for confidence in map(F, (".1", ".5", ".8", ".9", ".99")):
            with self.subTest(confidence=confidence):
                result = weighted_loss_tail(SCENARIOS, confidence)
                self.assertEqual(
                    result.expected_shortfall,
                    min(objective(F(knot), confidence) for knot in (0, 10, 40)),
                )
                self.assertEqual(
                    result.probability_strictly_above_var + result.probability_at_var_used,
                    1 - confidence,
                )

    def test_zero_mass_and_splitting_equal_scenarios_do_not_change_the_tail(self):
        merged = ((F(40), F(".1")), (F(10), F(".4")), (F(0), F(".5")), (F(9000), F(0)))
        self.assertEqual(weighted_loss_tail(merged, F(".8")), weighted_loss_tail(SCENARIOS, F(".8")))

    def test_stress_scale_shift_and_negative_loss(self):
        stressed = tuple((2 * loss - 29, mass) for loss, mass in SCENARIOS)
        observed = weighted_loss_tail(stressed, F(".8"))
        self.assertEqual((observed.value_at_risk, observed.expected_shortfall), (F(-9), F(21)))
        degenerate = weighted_loss_tail(((F(-5), F(1)),), F(".999"))
        self.assertEqual((degenerate.value_at_risk, degenerate.expected_shortfall), (F(-5), F(-5)))

    def test_refuses_invalid_values_mass_and_confidence(self):
        for invalid in ((), ((F(1), F(".9")),), ((F(1), F("1.1")), (F(2), F("-.1"))),
                        ((float("nan"), F(1)),), ((F(1), 1.0),)):
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                weighted_loss_tail(invalid, F(".8"))
        for level in (F(0), F(1), .8):
            with self.subTest(level=level), self.assertRaises(ValueError):
                weighted_loss_tail(SCENARIOS, level)
