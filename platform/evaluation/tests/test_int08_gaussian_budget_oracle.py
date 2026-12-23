"""Reference arithmetic tests with no accountant, sampler or mechanism invocation."""

from dataclasses import replace
from decimal import Decimal, localcontext
from fractions import Fraction as F
import unittest

from int08_gaussian_budget_oracle import GaussianRelease, gaussian_budget


RELEASES = (GaussianRelease("round-a", F(1), F(2)), GaussianRelease("round-b", F(3), F(4)))


def assess(releases=RELEASES, *, delta=F(".01"), orders=(2, 4, 8, 16), budget=F(3),
           adjacency="add_remove_one_participant"):
    return gaussian_budget(releases, adjacency=adjacency, orders=orders, delta=delta, epsilon_budget=budget)


class TestGaussianBudget(unittest.TestCase):
    def test_heterogeneous_release_terms_and_directed_rounded_bound(self):
        result = assess()
        self.assertEqual((result.rho, result.release_ids), (F(13, 32), ("round-a", "round-b")))
        self.assertEqual(tuple(row.rdp for row in result.bounds), (F(13, 16), F(13, 8), F(13, 4), F(13, 2)))
        self.assertEqual(result.selected.order, 4)
        # Hand reduction: epsilon at order 4 = 13/8 + 2*ln(10)/3.
        # This independent bracket comes from the common-logarithm constant.
        with localcontext() as ctx:
            ctx.prec = 60
            ln10_lower = Decimal("2.302585092994045684017991454684364207601101488628772976")
            exact_lower = Decimal(13) / 8 + 2 * ln10_lower / 3
            self.assertGreater(result.selected.epsilon_upper, exact_lower)
            self.assertLess(result.selected.epsilon_upper, exact_lower + Decimal("1e-48"))
        self.assertEqual(result.assessment, "bound_exceeds_budget")
        self.assertEqual(assess(budget=F("3.161")).assessment, "within_bound")

    def test_budget_at_rounded_upper_bound_and_ambient_precision(self):
        result = assess()
        with localcontext() as ctx:
            ctx.prec = 6
            self.assertEqual(assess(), result)
        at_bound = F(result.selected.epsilon_upper)
        self.assertEqual(assess(budget=at_bound).assessment, "within_bound")
        self.assertEqual(assess(budget=at_bound - F(1, 10**50)).assessment, "bound_exceeds_budget")

    def test_reordering_and_unit_changes_keep_the_numerical_bound(self):
        scaled = replace(RELEASES[1], sensitivity=F(300), noise_stddev=F(400))
        first, second = assess(), assess((scaled, RELEASES[0]))
        self.assertEqual((first.rho, first.bounds), (second.rho, second.bounds))
        self.assertEqual(second.release_ids, ("round-b", "round-a"))

    def test_additional_release_and_smaller_delta_increase_bound(self):
        self.assertGreater(assess().selected.epsilon_upper, assess(RELEASES[:1]).selected.epsilon_upper)
        self.assertGreater(assess(delta=F(".001")).selected.epsilon_upper, assess().selected.epsilon_upper)

    def test_empty_or_zero_sensitivity_transcript_has_zero_bound(self):
        for releases in ((), (replace(RELEASES[0], sensitivity=F(0)),)):
            with self.subTest(releases=releases):
                result = assess(releases, budget=F(0))
                self.assertEqual((result.selected.epsilon_upper, result.rho), (Decimal(0), F(0)))
                self.assertEqual(result.assessment, "within_bound")

    def test_refuses_duplicate_release_ids_invalid_parameters_and_unknown_adjacency(self):
        for kwargs in (
            {"releases": (RELEASES[0], RELEASES[0])},
            {"releases": (replace(RELEASES[0], noise_stddev=F(0)),)},
            {"releases": (replace(RELEASES[0], sensitivity=F(-1)),)},
            {"releases": (replace(RELEASES[0], noise_stddev=2.0),)},
            {"orders": (2, 2)}, {"orders": (1, 3)}, {"orders": (3, 2)},
            {"delta": F(1)}, {"delta": .01}, {"budget": F(-1)}, {"adjacency": "unspecified"},
        ):
            with self.subTest(kwargs=kwargs), self.assertRaises(ValueError):
                assess(**kwargs)
