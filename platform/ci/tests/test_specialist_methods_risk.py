"""Portfolio and risk specialist methods (#1653), against hand workings and the #1643 oracles."""
from fractions import Fraction as F
import random
import unittest

import int08_portfolio_risk_oracle as oracle
from int08_weighted_tail_oracle import weighted_loss_tail

from intelligence.local_runtime.common import Refusal, canonical
from intelligence.specialist_methods import risk as r


def value(raw):
    return F(int(raw["numerator"]), int(raw["denominator"]))


def problem(covariance, bounds=None):
    bounds = bounds or [("0", "1")] * len(covariance)
    return {"assets": [{"asset": f"a{i}", "minimum": low, "maximum": high} for i, (low, high) in enumerate(bounds)],
            "covariance": [[str(x) for x in row] for row in covariance]}


def weights(result):
    return [value(row["weight"]) for row in result["weights"]]


class Case(unittest.TestCase):
    def refuses(self, reason, method, args):
        with self.assertRaises(Refusal) as caught:
            method(args)
        self.assertEqual(caught.exception.reason, reason)


class MinimumVarianceTests(Case):
    def test_hand_worked_optima(self):
        # Uncorrelated variances 1 and 4: weights are inverse to variance, 4/5 and 1/5, and the variance is 4/5.
        got = r.minimum_variance(problem([[1, 0], [0, 4]]))
        canonical(got)
        self.assertEqual((got["state"], weights(got), value(got["variance"]), got["uniqueness"]), ("optimal", [F(4, 5), F(1, 5)], F(4, 5), "proven"))
        # A 0.6 cap on the first asset binds: 0.36*1 + 0.16*4 = 1.
        got = r.minimum_variance(problem([[1, 0], [0, 4]], [("0", "0.6"), ("0", "1")]))
        self.assertEqual((weights(got), value(got["variance"])), ([F(3, 5), F(2, 5)], 1))
        # Covariance 2 above the smaller variance 1: the long-only optimum is the corner, not a short hedge.
        got = r.minimum_variance(problem([[1, 2], [2, 9]]))
        self.assertEqual((weights(got), value(got["variance"])), ([1, 0], 1))

    def test_singular_covariance_is_solved_without_a_false_uniqueness_claim(self):
        same = r.minimum_variance(problem([[4, 4], [4, 4]]))  # one asset listed twice
        self.assertEqual((value(same["variance"]), same["uniqueness"]), (4, "not_proven"))
        hedge = r.minimum_variance(problem([[1, -1], [-1, 1]]))  # a perfect hedge has one zero-variance mix
        self.assertEqual((weights(hedge), value(hedge["variance"]), hedge["uniqueness"]), ([F(1, 2), F(1, 2)], 0, "proven"))
        zero = r.minimum_variance(problem([[0, 0, 0]] * 3))
        self.assertEqual((sum(weights(zero)), value(zero["variance"]), zero["uniqueness"]), (1, 0, "not_proven"))

    def test_infeasible_constraints_return_no_weights(self):
        for bounds, low, high in (([("0", "0.4"), ("0", "0.5")], 0, F(9, 10)), ([("0.6", "1"), ("0.5", "1")], F(11, 10), 2)):
            got = r.minimum_variance(problem([[1, 0], [0, 1]], bounds))
            self.assertEqual((got["state"], got["weights"], got["variance"], got["uniqueness"]), ("infeasible", None, None, None))
            self.assertEqual((value(got["sum_minimum"]), value(got["sum_maximum"])), (low, high))
        # Bounds that sum to exactly one leave a single point.
        got = r.minimum_variance(problem([[1, 0], [0, 1]], [("0.3", "0.3"), ("0", "0.7")]))
        self.assertEqual((got["state"], weights(got), got["uniqueness"]), ("optimal", [F(3, 10), F(7, 10)], "proven"))

    def test_optimum_matches_exhaustive_enumeration(self):
        rng, states = random.Random(1653), {"optimal": 0, "infeasible": 0, "singular": 0, "short": 0, "several": 0}
        for _ in range(400):
            size = rng.randrange(1, 5)
            rank = rng.randrange(1, size + 1)
            loads = [[rng.randrange(-3, 4) for _ in range(rank)] for _ in range(size)]
            covariance = [[sum(a * b for a, b in zip(x, y)) for y in loads] for x in loads]
            lows = [F(rng.randrange(-4, 5), 10) for _ in range(size)]
            bounds = [(low, low + F(rng.randrange(0, 9), 10)) for low in lows]
            got = r.minimum_variance(problem(covariance, [(f"{float(a):.1f}", f"{float(b):.1f}") for a, b in bounds]))
            low, high = [a for a, _ in bounds], [b for _, b in bounds]
            code = oracle.box_feasibility(low, high)
            self.assertEqual(got["state"], "infeasible" if code else "optimal")
            states[got["state"]] += 1
            if code:
                continue
            found = weights(got)
            self.assertEqual(oracle.kkt_certificate(covariance, [0] * size, 2, low, high, found), (True, "ok"))
            self.assertEqual(value(got["variance"]), oracle.quad(found, oracle.qmatrix(covariance)))
            try:
                best = oracle.bounded_optimum(covariance, [0] * size, 2, low, high)
            except oracle.OracleRefusal as refusal:  # the enumeration needs a corner optimum when covariance is singular
                self.assertEqual(refusal.code, "NO_CERTIFIED_POINT")
            else:
                self.assertEqual(value(got["variance"]), best["objective"])
                if got["uniqueness"] == "proven":
                    self.assertEqual(best["weights"], [found])
                states["several"] += len(best["weights"]) > 1
            states["singular"] += oracle.rank(covariance) < size
            states["short"] += any(w < 0 for w in found)
        self.assertTrue(all(count >= 5 for count in states.values()), states)

    def test_larger_problems_stay_certified(self):
        rng = random.Random(12)
        for rank in (2, 6, 12):
            loads = [[rng.randrange(-5, 6) for _ in range(rank)] for _ in range(12)]
            covariance = [[sum(a * b for a, b in zip(x, y)) for y in loads] for x in loads]
            got = r.minimum_variance(problem(covariance, [("0", "0.2")] * 12))
            self.assertEqual(oracle.kkt_certificate(covariance, [0] * 12, 2, [0] * 12, [F(1, 5)] * 12, weights(got)), (True, "ok"))

    def test_invalid_covariance_and_bounds_refuse(self):
        self.refuses("covariance_not_positive_semidefinite", r.minimum_variance, problem([[1, 2], [2, 1]]))
        self.refuses("covariance_not_positive_semidefinite", r.minimum_variance, problem([[0, 1], [1, 5]]))
        self.refuses("covariance_not_positive_semidefinite", r.minimum_variance, problem([[-1]]))
        self.refuses("covariance_not_symmetric", r.minimum_variance, problem([[1, "0.1"], ["0.2", 1]]))
        self.refuses("covariance_shape_invalid", r.minimum_variance, {**problem([[1, 0], [0, 1]]), "covariance": [["1"]]})
        self.refuses("weight_bounds_invalid", r.minimum_variance, problem([[1]], [("1", "0")]))
        self.refuses("exact_decimal_required", r.minimum_variance, {**problem([[1]]), "covariance": [[1.0]]})
        twice = problem([[1, 0], [0, 1]])
        twice["assets"][1]["asset"] = "a0"
        self.refuses("asset_duplicate", r.minimum_variance, twice)


class StressTests(Case):
    def book(self, **changes):
        exposures = [{"position": "bond", "factor": "rates", "exposure_minor": "-500"}, {"position": "fund", "factor": "equity", "exposure_minor": "2000"},
                     {"position": "fund", "factor": "rates", "exposure_minor": "100"}]
        scenarios = [{"scenario": "crash", "shocks": {"rates": "-0.01", "equity": "-0.4"}},
                     {"scenario": "rates-up", "shocks": {"rates": "2", "equity": "0"}}]
        return {"currency": "USD", "exposures": exposures, "scenarios": scenarios, "loss_limit_minor": "800", **changes}

    def test_hand_worked_losses_and_limit(self):
        # crash: -(-500*-0.01 + 2000*-0.4 + 100*-0.01) = -(5 - 800 - 1) = 796.  rates-up: -(-1000 + 200) = 800.
        got = r.stress_loss(self.book())
        canonical(got)
        self.assertEqual([value(row["loss"]) for row in got["losses"]], [796, 800])
        self.assertEqual((got["state"], got["worst_scenarios"], value(got["worst_loss"])), ("within_limit", ["rates-up"], 800))
        self.assertEqual(r.stress_loss(self.book(loss_limit_minor="799"))["state"], "limit_breached")

    def test_a_missing_shock_is_never_read_as_zero(self):
        self.refuses("scenario_shock_missing", r.stress_loss, self.book(scenarios=[{"scenario": "crash", "shocks": {"equity": "-0.4"}}]))
        self.refuses("scenario_shock_missing", r.stress_loss, self.book(scenarios=[{"scenario": "crash", "shocks": None}]))
        self.refuses("exact_decimal_required", r.stress_loss, self.book(scenarios=[{"scenario": "crash", "shocks": {"rates": None, "equity": "0"}}]))

    def test_duplicates_and_negative_limits_refuse(self):
        book = self.book()
        self.refuses("exposure_duplicate", r.stress_loss, self.book(exposures=book["exposures"] + book["exposures"][:1]))
        self.refuses("scenario_duplicate", r.stress_loss, self.book(scenarios=book["scenarios"][:1] * 2))
        self.refuses("loss_limit_negative", r.stress_loss, self.book(loss_limit_minor="-1"))
        self.refuses("population_size_invalid", r.stress_loss, self.book(scenarios=[]))


class ScenarioTailTests(Case):
    def tail(self, confidence, *outcomes):
        return r.scenario_tail({"currency": "USD", "confidence": confidence,
                                "scenarios": [{"loss_minor": str(loss), "probability": p} for loss, p in outcomes]})

    def test_hand_worked_tail_with_part_of_the_mass_at_var(self):
        # 95%: the worst 5% is 2% at 1000 and 3% of the 8% at 100, so ES = (20 + 3) / 0.05 = 460 and VaR = 100.
        got = self.tail("0.95", (1000, "0.02"), (100, "0.08"), (-10, "0.9"))
        canonical(got)
        self.assertEqual((value(got["var"]), value(got["expected_shortfall"])), (100, 460))
        # 98%: the tail is exactly the worst scenario; the lower quantile is still 100.
        got = self.tail("0.98", (1000, "0.02"), (100, "0.08"), (-10, "0.9"))
        self.assertEqual((value(got["var"]), value(got["expected_shortfall"])), (100, 1000))

    def test_tail_matches_both_independent_oracles(self):
        rng, atoms = random.Random(5), 0
        for _ in range(300):
            size = rng.randrange(1, 9)
            cuts = sorted(rng.sample(range(1, 40), size - 1))
            mass = [F(b - a, 40) for a, b in zip([0, *cuts], [*cuts, 40])]
            losses = [rng.randrange(-3, 6) * 10 for _ in mass]
            confidence = F(rng.randrange(1, 40), 40)
            got = self.tail(f"{float(confidence):.3f}", *((x, f"{float(p):.3f}") for x, p in zip(losses, mass)))
            want = weighted_loss_tail([(F(x), p) for x, p in zip(losses, mass)], confidence)
            self.assertEqual((value(got["var"]), value(got["expected_shortfall"])), (want.value_at_risk, want.expected_shortfall))
            expanded = oracle.var_es([x for x, p in zip(losses, mass) for _ in range(int(p * 40))], confidence)
            var, es = (expanded["var"], expanded["es"]) if isinstance(expanded, dict) else expanded[:2]
            self.assertEqual((value(got["var"]), value(got["expected_shortfall"])), (var, es))
            atoms += len(set(losses)) < size
        self.assertGreater(atoms, 50)

    def test_probabilities_are_never_rescaled(self):
        self.refuses("scenario_probabilities_do_not_sum_to_one", self.tail_args, ("0.95", (1, "0.5"), (2, "0.499999999999")))
        self.refuses("scenario_probability_not_positive", self.tail_args, ("0.95", (1, "1"), (2, "0")))
        self.refuses("confidence_outside_profile", self.tail_args, ("1", (1, "1")))

    def tail_args(self, args):
        return self.tail(*args)


if __name__ == "__main__":
    unittest.main()
