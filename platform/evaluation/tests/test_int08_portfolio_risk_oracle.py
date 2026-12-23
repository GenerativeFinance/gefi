"""GEFI-INT-08.05 (#1643): independent verification of portfolio optimisation,
feasibility, covariance conditioning, discrete VaR/ES and PD/LGD/EAD expected loss.

The oracle (``int08_portfolio_risk_oracle``) is written independently of the
producers. Tests labelled "observation" pin what the producer does today so a
change is noticed; they do not endorse that behaviour as the right policy.
Everything here is mathematical correctness on synthetic fixtures, not
empirical model performance.
"""
import copy
from fractions import Fraction as F
import itertools
import math
import random
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "services" / "quant-engine"))

import int08_portfolio_risk_oracle as o  # noqa: E402
from gefi_quant.cash import NumericalError  # noqa: E402
from gefi_quant.ecl import ecl  # noqa: E402
from gefi_quant.execution_stress import _tail, evaluate_execution_stress  # noqa: E402
from gefi_quant.portfolio_optimiser import portfolio_optimiser  # noqa: E402


def dec(x):
    """Exact Fraction -> producer decimal text (inputs here have <= 12 fractional digits)."""
    x = F(x)
    for digits in range(13):
        scaled = x * 10 ** digits
        if scaled.denominator == 1:
            n = abs(scaled.numerator)
            whole, frac = divmod(n, 10 ** digits)
            text = str(whole) + ("." + str(frac).rjust(digits, "0") if digits else "")
            return ("-" if x < 0 else "") + text
    raise ValueError(f"{x} is not a <=12-digit decimal")


def portfolio_config(s, mu=None, lower=None, upper=None, objective="minimum_variance", risk="2",
                     ridge="0", groups=(), current=None, turnover=None):
    n = len(s)
    ids = [f"a{i}" for i in range(n)]
    period = {"start": "2026-01-01", "endExclusive": "2026-02-01", "returnType": "simple"}
    return {"market": {"currency": "USD", "minorDigits": 2, "asOfDate": "2026-01-01", "period": dict(period),
                       "covarianceAsOfDate": "2025-12-31", "covariancePeriod": dict(period),
                       "returnUnit": "decimal_return", "covarianceUnit": "decimal_return_squared",
                       "assetIds": ids, "assetCurrencies": ["USD"] * n,
                       "expectedReturns": [dec(x) for x in (mu or [0] * n)], "covarianceAssetIds": list(ids),
                       "covariance": [[dec(v) for v in row] for row in s],
                       "expectedReturnsSourceId": "synthetic-mu", "covarianceSourceId": "synthetic-cov",
                       "ridge": ridge},
            "capitalMinor": "100000", "objective": objective, "riskAversion": risk,
            "limits": {"lower": [dec(x) for x in (lower or [0] * n)], "upper": [dec(x) for x in (upper or [1] * n)],
                       "groups": list(groups), "currentWeights": current, "maxTurnover": turnover},
            "requestedAssurance": "none"}


def problem(c):
    """The oracle's (S + ridge I, mu, alpha, lower, upper) for a producer config."""
    m = c["market"]
    n = len(m["assetIds"])
    s = [[F(v) + (F(m["ridge"]) if i == j else 0) for j, v in enumerate(row)] for i, row in enumerate(m["covariance"])]
    if c["objective"] == "minimum_variance":
        mu, alpha = [F(0)] * n, F(2)
    else:
        mu, alpha = [F(x) for x in m["expectedReturns"]], F(c["riskAversion"])
    return s, mu, alpha, [F(x) for x in c["limits"]["lower"]], [F(x) for x in c["limits"]["upper"]]


def weights(r):
    return [o.from_ratio(x["weight"]) for x in r["weights"]]


def refusal(fn, *args):
    try:
        fn(*args)
    except (NumericalError, o.OracleRefusal) as e:
        return e.code
    return None


def psd_fixture(rng, n, k):
    """S = B B' / 100 with small integer B (n x k): exact 2-digit decimals, rank <= k."""
    b = [[rng.randint(-4, 4) for _ in range(k)] for _ in range(n)]
    return [[F(sum(b[i][t] * b[j][t] for t in range(k)), 100) for j in range(n)] for i in range(n)]


# ---------------------------------------------------------------------------
# Oracle self-checks (the reference must be right before it judges anything)
# ---------------------------------------------------------------------------

class OracleSelfTests(unittest.TestCase):
    def test_exact_rank_and_determinant_against_hand_values(self):
        self.assertEqual(o.determinant([[1, 2], [3, 4]]), -2)
        self.assertEqual(o.determinant([["0.04", "0"], ["0", "0.09"]]), F(9, 2500))
        self.assertEqual(o.determinant([[0, 1], [1, 0]]), -1)  # needs a row swap
        self.assertEqual(o.determinant([[2, 0, 0], [0, 3, 0], [0, 0, F(1, 6)]]), 1)
        self.assertEqual((o.rank([[1, 1], [1, 1]]), o.determinant([[1, 1], [1, 1]])), (1, 0))
        rng = random.Random(1643)
        for _ in range(40):
            n = rng.randint(1, 4)
            m = [[F(rng.randint(-9, 9), rng.randint(1, 5)) for _ in range(n)] for _ in range(n)]
            # Leibniz expansion as a third, definition-level determinant
            leibniz = F(0)
            for perm in itertools.permutations(range(n)):
                inv = sum(1 for i in range(n) for j in range(i + 1, n) if perm[i] > perm[j])
                term = F(-1) ** inv
                for i in range(n):
                    term *= m[i][perm[i]]
                leibniz += term
            self.assertEqual(o.determinant(m), leibniz)
            self.assertEqual(o.rank(m) == n, leibniz != 0)

    def test_psd_test_agrees_with_all_principal_minors(self):
        rng = random.Random(8)
        for _ in range(200):
            n = rng.randint(1, 4)
            a = [[F(rng.randint(-2, 2)) for _ in range(n)] for _ in range(n)]
            s = [[a[i][j] + a[j][i] if i != j else abs(a[i][i]) * rng.randint(0, 2) for j in range(n)] for i in range(n)]
            minors = all(o.determinant([[s[i][j] for j in sub] for i in sub]) >= 0
                         for k in range(1, n + 1) for sub in itertools.combinations(range(n), k))
            self.assertEqual(o.is_psd(s), minors, s)

    def test_var_es_three_forms_agree_and_hand_values(self):
        # ties straddling the quantile: [1,2,2,2,5], alpha .5 -> lower quantile 2; ES = (.1*2+.2*2+.2*5)/.5
        r = o.var_es([5, 2, 1, 2, 2], "0.5")
        self.assertEqual((r["var"], r["es"], r["orderStatisticIndex"]), (2, F(16, 5), 3))
        rng = random.Random(5)
        for _ in range(300):
            xs = [F(rng.randint(-3, 3)) for _ in range(rng.randint(1, 7))]
            a = F(rng.randint(1, 19), 20)
            self.assertEqual(o.var_es(xs, a)["es"], o.es_acerbi_tasche(xs, a))

    def test_bounded_optimum_is_certified_and_beats_a_grid(self):
        rng = random.Random(3)
        for _ in range(15):
            s = psd_fixture(rng, 3, 3)
            ref = o.bounded_optimum(s, [0] * 3, 2, [0] * 3, [1] * 3)
            grid = min(o.objective([F(i, 20), F(j, 20), 1 - F(i + j, 20)], s, [0] * 3, 2)
                       for i in range(21) for j in range(21 - i))
            self.assertLessEqual(ref["objective"], grid)


# ---------------------------------------------------------------------------
# Portfolio: agreement on feasible problems (tolerance 0 for exact fields)
# ---------------------------------------------------------------------------

class PortfolioAgreementTests(unittest.TestCase):
    def assertAgree(self, c):
        r = portfolio_optimiser(c)
        raw = [[F(v) for v in row] for row in c["market"]["covariance"]]
        self.assertEqual(o.compare_portfolio(r, *problem(c), raw=raw), [])
        return r

    def test_interior_two_asset_matches_equality_kkt(self):
        c = portfolio_config([[F(4, 100), 0], [0, F(9, 100)]])
        r = self.assertAgree(c)
        w, _ = o.equality_kkt(*problem(c)[:3])
        self.assertEqual(weights(r), w)
        self.assertEqual(w, [F(9, 13), F(4, 13)])
        self.assertEqual(o.from_ratio(r["variance"]), F(9, 325))

    def test_correlated_three_asset_min_and_mean_variance(self):
        s = [[F(4, 100), F(1, 100), 0], [F(1, 100), F(9, 100), F(2, 100)], [0, F(2, 100), F(16, 100)]]
        for objective, mu in (("minimum_variance", None), ("mean_variance", [F(5, 100), F(6, 100), F(7, 100)])):
            c = portfolio_config(s, mu=mu, objective=objective, risk="4")
            r = self.assertAgree(c)
            w, _ = o.equality_kkt(*problem(c)[:3])
            if all(0 <= x <= 1 for x in w):  # interior: the box is not binding
                self.assertEqual(weights(r), w)

    def test_binding_upper_and_lower_bounds(self):
        s = [[F(4, 100), 0], [0, F(9, 100)]]
        for lower, upper, expected in (([0, 0], [F(6, 10), 1], [F(6, 10), F(4, 10)]),
                                       ([0, F(1, 2)], [1, 1], [F(1, 2), F(1, 2)]),
                                       ([F(3, 10), F(7, 10)], [F(3, 10), F(7, 10)], [F(3, 10), F(7, 10)])):
            r = self.assertAgree(portfolio_config(s, lower=lower, upper=upper))
            self.assertEqual(weights(r), expected)

    def test_deterministic_synthetic_sweep(self):
        rng = random.Random(20261219)
        checked = 0
        for _ in range(40):
            n = rng.randint(2, 4)
            s = psd_fixture(rng, n, rng.randint(1, n))
            mu = [F(rng.randint(-5, 10), 100) for _ in range(n)]
            lower = [F(rng.randint(0, 2), 20) for _ in range(n)]
            upper = [max(lo, F(rng.randint(6, 20), 20)) for lo in lower]
            if o.box_feasibility(lower, upper):
                continue
            for objective in ("minimum_variance", "mean_variance"):
                with self.subTest(s=s, objective=objective):
                    self.assertAgree(portfolio_config(s, mu, lower, upper, objective, risk="3"))
                    checked += 1
        self.assertGreaterEqual(checked, 50)

    def test_ridge_is_applied_to_objective_not_to_reported_variance(self):
        s = [[F(4, 100), F(4, 100)], [F(4, 100), F(4, 100)]]
        c = portfolio_config(s, ridge="0.01")
        r = self.assertAgree(c)
        self.assertEqual(weights(r), [F(1, 2), F(1, 2)])
        self.assertEqual(o.from_ratio(r["variance"]), F(4, 100))          # raw S
        self.assertEqual(o.from_ratio(r["effectiveVariance"]), F(45, 1000))  # S + ridge I

    def test_groups_and_turnover_solutions_are_feasible_by_fourier_motzkin_rows(self):
        # Observation: the oracle certifies optimality only for box+budget; with
        # group/turnover rows it checks primal feasibility of the producer output.
        s = [[F(4, 100), 0, 0], [0, F(9, 100), 0], [0, 0, F(16, 100)]]
        c = portfolio_config(s, groups=[{"id": "g", "assetIds": ["a0", "a1"], "maxWeight": "0.7"}],
                             current=["0.2", "0.3", "0.5"], turnover="0.25")
        r = portfolio_optimiser(c)
        self.assertEqual(r["computationStatus"], "optimal")
        w = weights(r)
        self.assertEqual(sum(w), 1)
        self.assertLessEqual(w[0] + w[1], F(7, 10))
        self.assertLessEqual(sum(abs(x - y) for x, y in zip(w, [F(2, 10), F(3, 10), F(5, 10)])) / 2, F(1, 4))
        self.assertTrue(all(o.from_ratio(x["slack"]) >= 0 for x in r["constraintReport"]))


# ---------------------------------------------------------------------------
# Portfolio: infeasible and invalid problems (exact codes)
# ---------------------------------------------------------------------------

class PortfolioInfeasibilityTests(unittest.TestCase):
    S2 = [[F(4, 100), 0], [0, F(9, 100)]]

    def assertInfeasible(self, c):
        r = portfolio_optimiser(c)
        self.assertEqual((r["computationStatus"], r["weights"], r["objective"], r["constraintReport"], r["reason"]),
                         ("infeasible", None, None, None, "no_feasible_vertex_or_stationary_face"))
        self.assertEqual(r["feasibleCandidatesEvaluated"], 0)

    def test_bounds_cannot_meet_budget(self):
        for lower, upper in (([0, 0], [F(4, 10), F(4, 10)]), ([F(7, 10), F(7, 10)], [1, 1])):
            self.assertEqual(o.box_feasibility(lower, upper), "BUDGET_UNREACHABLE")
            self.assertEqual(refusal(o.bounded_optimum, self.S2, [0, 0], 2, lower, upper), "BUDGET_UNREACHABLE")
            self.assertInfeasible(portfolio_config(self.S2, lower=lower, upper=upper))

    def test_inverted_bounds(self):
        # observation: the producer does not refuse lower > upper as an input error;
        # it reports the problem as infeasible.
        lower, upper = [F(6, 10), 0], [F(5, 10), 1]
        self.assertEqual(o.box_feasibility(lower, upper), "BOUNDS_INVERTED")
        self.assertInfeasible(portfolio_config(self.S2, lower=lower, upper=upper))

    def test_contradictory_group_and_turnover_constraints(self):
        # lower(a0) = .8 but group cap {a0} <= .5; group over every asset capped below the budget;
        # zero turnover from (.5,.5) with lower(a0) = .6.
        cases = [
            (dict(lower=[F(8, 10), 0], groups=[{"id": "g", "assetIds": ["a0"], "maxWeight": "0.5"}]),
             [((-1, 0), F(-8, 10)), ((1, 0), F(1, 2))]),
            (dict(groups=[{"id": "all", "assetIds": ["a0", "a1"], "maxWeight": "0.9"}]),
             [((1, 1), F(9, 10))]),
            (dict(lower=[F(6, 10), 0], current=["0.5", "0.5"], turnover="0"),
             [((-1, 0), F(-6, 10))] + [((s0, s1), F(s0 + s1, 2)) for s0 in (-1, 1) for s1 in (-1, 1)]),
        ]
        for kwargs, rows in cases:
            with self.subTest(kwargs=kwargs):
                self.assertEqual(o.box_feasibility(kwargs.get("lower", [0, 0]), [1, 1]), None)
                self.assertEqual(o.fourier_motzkin_feasible(rows, 2), "CONSTRAINTS_CONTRADICTORY")
                self.assertInfeasible(portfolio_config(self.S2, **kwargs))
        self.assertIsNone(o.fourier_motzkin_feasible([((1, 1), 1), ((-1, 0), F(-1, 2))], 2))

    def test_invalid_policy_inputs_raise_exact_codes(self):
        cases = [
            (dict(upper=[F(3, 2), 1]), "WEIGHT_RANGE"),
            (dict(lower=[F(-1, 10), 0]), "WEIGHT_RANGE"),
            (dict(risk="0", objective="mean_variance"), "OBJECTIVE_POLICY"),
            (dict(ridge="-0.01"), "NEGATIVE_DOMAIN"),
            (dict(current=["0.5", "0.4"], turnover="0.1"), "CURRENT_BUDGET"),
            (dict(turnover="0.1"), "TURNOVER_CONTEXT"),
        ]
        for kwargs, code in cases:
            with self.subTest(kwargs=kwargs):
                self.assertEqual(refusal(portfolio_optimiser, portfolio_config(self.S2, **kwargs)), code)


# ---------------------------------------------------------------------------
# Covariance: singular, ill-conditioned, non-symmetric, non-PSD
# ---------------------------------------------------------------------------

class CovarianceTests(unittest.TestCase):
    def test_duplicate_assets(self):
        s = [[F(4, 100), F(4, 100)], [F(4, 100), F(4, 100)]]
        rep = o.covariance_report(s)
        self.assertEqual((rep["rank"], rep["determinant"], rep["psd"], rep["condition2"]), (1, 0, True, math.inf))
        self.assertEqual(refusal(o.equality_kkt, s, [0, 0], 2), "KKT_SINGULAR")
        ref = o.bounded_optimum(s, [0, 0], 2, [0, 0], [1, 1])
        self.assertEqual(ref["objective"], F(4, 100))  # every budget-feasible w has variance .04
        r = portfolio_optimiser(portfolio_config(s))
        self.assertEqual(o.compare_portfolio(r, s, [0, 0], 2, [0, 0], [1, 1]), [])
        # observation: the producer's tie policy picks the lexicographically smallest optimum
        self.assertEqual((weights(r), r["weightTiePolicy"]),
                         ([0, 1], "lexicographically_smallest_enumerated_optimum"))

    def test_zero_variance_asset(self):
        s = [[0, 0], [0, F(9, 100)]]
        self.assertEqual(o.covariance_report(s)["rank"], 1)
        # singular S but nonsingular KKT: the equality-constrained optimum is unique
        self.assertEqual(o.equality_kkt(s, [0, 0], 2)[0], [1, 0])
        r = portfolio_optimiser(portfolio_config(s))
        self.assertEqual(o.compare_portfolio(r, s, [0, 0], 2, [0, 0], [1, 1]), [])
        self.assertEqual((weights(r), o.from_ratio(r["variance"]), r["volatility"]), ([1, 0], 0, 0.0))

    def test_rank_deficient_three_and_four_asset(self):
        rng = random.Random(77)
        for n, k in ((3, 1), (3, 2), (4, 2), (4, 3)):
            for _ in range(4):
                s = psd_fixture(rng, n, k)
                self.assertLessEqual(o.rank(s), k)
                self.assertEqual(o.determinant(s), 0)
                c = portfolio_config(s, mu=[F(i, 100) for i in range(n)], objective="mean_variance", risk="2")
                with self.subTest(s=s):
                    self.assertEqual(o.compare_portfolio(portfolio_optimiser(c), *problem(c)), [])

    def test_all_zero_covariance(self):
        s = [[0, 0], [0, 0]]
        r = portfolio_optimiser(portfolio_config(s))
        self.assertEqual(o.compare_portfolio(r, s, [0, 0], 2, [0, 0], [1, 1]), [])
        self.assertEqual((weights(r), r["volatility"]), ([0, 1], 0.0))  # observation: tie policy

    def test_ill_conditioned_nonsingular_is_exact_and_float_loss_is_measured(self):
        eps = F(1, 10 ** 12)  # the smallest step the producer's 12-digit decimals allow
        s = [[1, 1], [1, 1 + eps]]
        rep = o.covariance_report(s)
        self.assertEqual((rep["rank"], rep["determinant"]), (2, eps))
        self.assertGreater(rep["condition2"], 1e12)
        mu = [F(1, 10), F(2, 10)]
        # Unbounded equality optimum is huge and exact; float64 loses about 4 of ~16 digits.
        loss = o.float_solve_loss(s, mu, 2)
        self.assertEqual(loss["exact"], [-49999999999, 50000000000])
        self.assertGreater(loss["relError"], F(1, 10 ** 8))
        self.assertLess(loss["relError"], F(1, 10 ** 2))
        self.assertGreater(loss["kktCondition"], 1e12)
        # Observation: the producer does not refuse ill-conditioned input; with the
        # box it solves exactly and agrees with the oracle to tolerance 0.
        for objective in ("minimum_variance", "mean_variance"):
            c = portfolio_config(s, mu=mu, objective=objective)
            r = portfolio_optimiser(c)
            self.assertEqual(o.compare_portfolio(r, *problem(c)), [])
        self.assertEqual(weights(portfolio_optimiser(portfolio_config(s))), [1, 0])
        self.assertEqual(weights(portfolio_optimiser(portfolio_config(s, mu=mu, objective="mean_variance"))), [0, 1])

    def test_non_symmetric_refused(self):
        for s in ([[1, F(1, 10)], [0, 1]], [[1, F(1, 10 ** 12)], [0, 1]]):
            self.assertEqual(refusal(o.check_covariance, s), "NOT_SYMMETRIC")
            self.assertEqual(refusal(portfolio_optimiser, portfolio_config(s)), "COVARIANCE_ASYMMETRIC")

    def test_non_psd_refused_including_leading_minor_trap(self):
        cases = [
            [[F(4, 100), F(2, 10)], [F(2, 10), F(9, 100)]],   # |corr| > 1
            [[F(-1, 10 ** 12), 0], [0, 1]],                    # tiny negative variance
            [[0, 0, 0], [0, 1, 2], [0, 2, 1]],                 # every leading minor is 0, still indefinite
            [[1, 1, 0], [1, 1, 1], [0, 1, 1]],                 # leading minors 1, 0, -1
        ]
        for s in cases:
            with self.subTest(s=s):
                self.assertEqual(refusal(o.check_covariance, s), "NOT_PSD")
                self.assertEqual(refusal(portfolio_optimiser, portfolio_config(s)), "COVARIANCE_NOT_PSD")
        # Sylvester's leading-minor test alone would wrongly accept case 3
        s = cases[2]
        self.assertTrue(all(o.determinant([row[:k] for row in s[:k]]) >= 0 for k in (1, 2, 3)))


# ---------------------------------------------------------------------------
# Discrete VaR / ES (producer execution_stress._tail and end-to-end)
# ---------------------------------------------------------------------------

def producer_tail(xs, alpha):
    return _tail([F(x) for x in xs], F(alpha))


class TailRiskTests(unittest.TestCase):
    def assertTailAgrees(self, xs, alpha):
        t = producer_tail(xs, alpha)
        self.assertEqual(o.compare_tail(t, xs, alpha), [], (xs, alpha))
        return t, o.var_es(xs, alpha)

    def test_ties_at_the_quantile(self):
        t, ref = self.assertTailAgrees([1, 2, 2, 2, 5], "0.5")
        self.assertEqual((ref["var"], ref["es"]), (2, F(16, 5)))
        # alpha N = 2 is an integer and falls inside a run of ties
        t, ref = self.assertTailAgrees([1, 2, 2, 2, 5, 9, 9, 9, 9, 9], "0.2")
        self.assertEqual((ref["var"], t["orderStatisticIndex"]), (2, 2))
        self.assertEqual(ref["es"], F(2 * 2 + 5 + 9 * 5, 8))  # mean of x_(3..10)

    def test_all_equal_losses(self):
        for alpha in ("0.01", "0.5", "0.95", "0.999"):
            t, ref = self.assertTailAgrees([7] * 6, alpha)
            self.assertEqual((ref["var"], ref["es"]), (7, 7))

    def test_alpha_n_integer_versus_not(self):
        xs = [4, 1, 3, 2]
        _, ref = self.assertTailAgrees(xs, "0.75")   # alpha N = 3: lower quantile x_(3), not x_(4)
        self.assertEqual((ref["var"], ref["es"]), (3, 4))
        _, ref = self.assertTailAgrees(xs, "0.6")    # alpha N = 2.4: x_(3)
        self.assertEqual((ref["var"], ref["es"]), (3, F(29, 8)))  # (.15*3 + .25*4) / .4
        _, ref = self.assertTailAgrees(xs, "0.5")    # alpha N = 2: x_(2); ES = mean of the top half
        self.assertEqual((ref["var"], ref["es"]), (2, F(7, 2)))

    def test_single_scenario(self):
        for alpha in ("0.01", "0.5", "0.99"):
            t, ref = self.assertTailAgrees([F(-3, 7)], alpha)
            self.assertEqual((ref["var"], ref["es"], t["orderStatisticIndex"], t["tailResolution"]),
                             (F(-3, 7), F(-3, 7), 1, "worst_scenario_only"))

    def test_exhaustive_small_samples(self):
        alphas = [F(i, 10) for i in range(1, 10)] + [F(1, 3), F(2, 3), F(95, 100), F(99, 100)]
        count = 0
        for n in range(1, 6):
            for xs in itertools.product([-1, 0, 1, 3], repeat=n):
                for a in alphas:
                    self.assertEqual(o.compare_tail(producer_tail(xs, a), xs, a), [], (xs, a))
                    count += 1
        self.assertEqual(count, 13 * sum(4 ** n for n in range(1, 6)))

    def test_coherence_properties(self):
        rng = random.Random(1643)
        for _ in range(200):
            n = rng.randint(1, 8)
            xs = [F(rng.randint(-20, 20), rng.randint(1, 4)) for _ in range(n)]
            ys = [x + F(rng.randint(0, 5)) for x in xs]       # ys >= xs scenario-wise
            zs = [F(rng.randint(-20, 20)) for _ in range(n)]
            a = F(rng.randint(1, 99), 100)
            rx, ry = o.var_es(xs, a), o.var_es(ys, a)
            px = producer_tail(xs, a)
            self.assertGreaterEqual(px["_cvar"], px["_var"])                  # ES >= VaR
            self.assertLessEqual(rx["var"], ry["var"])                        # monotone
            self.assertLessEqual(rx["es"], ry["es"])
            for c in (F(-5), F(3, 7)):                                       # translation
                p = producer_tail([x + c for x in xs], a)
                self.assertEqual((p["_var"], p["_cvar"]), (px["_var"] + c, px["_cvar"] + c))
            for lam in (F(1, 3), F(4)):                                      # positive homogeneity
                p = producer_tail([lam * x for x in xs], a)
                self.assertEqual((p["_var"], p["_cvar"]), (lam * px["_var"], lam * px["_cvar"]))
            # ES is subadditive scenario-wise; VaR need not be
            s = [x + z for x, z in zip(xs, zs)]
            self.assertLessEqual(o.var_es(s, a)["es"], rx["es"] + o.var_es(zs, a)["es"])

    def test_var_is_not_subadditive_mathematical_fact(self):
        # Two independent-looking scenario sets where VaR(X+Y) > VaR(X)+VaR(Y);
        # a property of the measure, not a producer defect.
        x = [0] * 9 + [10] + [0] * 10
        y = [0] * 19 + [10]
        a = F(92, 100)
        self.assertGreater(o.var_es([p + q for p, q in zip(x, y)], a)["var"],
                           o.var_es(x, a)["var"] + o.var_es(y, a)["var"])

    def test_end_to_end_stress_tail_matches_oracle_and_alpha_range(self):
        def market(mid, volumes, mids):
            return {"id": mid, "buckets": [{"bucket": i, "marketVolume": v, "midPriceMinor": m}
                                           for i, (v, m) in enumerate(zip(volumes, mids))],
                    "temporaryImpact": "0", "permanentImpact": "0", "impactFamily": "linear"}
        c = {"order": {"side": "buy", "quantity": 100, "arrivalPriceMinor": "1000", "currency": "USD", "minorDigits": 2},
             "forecastVolumes": [100, 300], "participationCap": "1",
             "markets": [market("A", [100, 300], ["1000", "1010"]), market("B", [50, 50], ["1000", "990"])],
             "cases": [{"id": "A-base", "market": "A", "kind": "base"},
                       {"id": "B-base", "market": "B", "kind": "base"},
                       {"id": "A-shock", "market": "A", "kind": "market_shock", "startBucket": 1,
                        "priceShockMinor": "40", "volumeMultiplier": "0.1"},
                       {"id": "A-gap", "market": "A", "kind": "missing_liquidity", "missingBuckets": [0]}],
             "policies": [{"id": "wait", "schedule": [0, 100]}],
             "learnedPolicy": None, "completionPenaltyBps": "100", "tailQuantile": "0.5", "requestedAssurance": "none"}
        for alpha in ("0.5", "0.75", "0.3", "0.9"):
            c["tailQuantile"] = alpha
            r = evaluate_execution_stress(c)
            for name, p in r["policies"].items():
                for field in ("totalShortfallBps", "penalisedShortfallBps"):
                    xs = [o.from_ratio(run[field]) for run in p["runs"]]
                    with self.subTest(alpha=alpha, policy=name, field=field):
                        self.assertEqual(o.compare_tail(p["summary"]["tail"][field], xs, alpha), [])
        for alpha in ("0", "1", "-0.1"):
            c["tailQuantile"] = alpha
            self.assertEqual(refusal(evaluate_execution_stress, c), "TAIL_QUANTILE_RANGE")
            self.assertEqual(refusal(o.var_es, [1], alpha), "ALPHA_RANGE")
        # Stress shift: a larger price shock cannot lower any policy's tail cost here
        c["tailQuantile"] = "0.5"
        base = evaluate_execution_stress(c)
        c["cases"][2]["priceShockMinor"] = "80"
        worse = evaluate_execution_stress(c)
        for name in base["policies"]:
            b = o.from_ratio(base["policies"][name]["summary"]["tail"]["totalShortfallBps"]["conditionalValueAtRiskBps"])
            w = o.from_ratio(worse["policies"][name]["summary"]["tail"]["totalShortfallBps"]["conditionalValueAtRiskBps"])
            self.assertGreaterEqual(w, b, name)


# ---------------------------------------------------------------------------
# PD / LGD / EAD expected loss (producer gefi_quant.ecl)
# ---------------------------------------------------------------------------

def ecl_config(exposures, framework="cecl", scenarios=(("base", "1"),), per_year=1, discounting="undiscounted",
               forecast=None, stage_policy="supplied"):
    life = max(len(e["eadMinor"]) for e in exposures)
    if framework == "cecl":
        policy = {"forecastPeriods": forecast or life, "reversionPeriods": 0, "reversion": "immediate",
                  "historicalLossRate": "0.5", "discounting": discounting}
    else:
        policy = {"stageAssignment": stage_policy, "sicrLifetimePdRatio": "2", "dpdBackstop": 30}
    return {"requestedAssurance": "none", "framework": framework, "currency": "USD", "minorDigits": 2,
            "reportingDate": "2026-12-31", "periodsPerYear": per_year, "policy": policy,
            "scenarios": [{"id": s, "weight": w} for s, w in scenarios], "exposures": exposures, "priorAllowances": []}


def exposure(eid, ead, pd, lgd, eir=0, framework="cecl", stage=1):
    e = {"id": eid, "eadMinor": [str(x) for x in ead], "eirPpm": eir,
         "marginalPd": {s: list(v) for s, v in pd.items()}, "lgd": {s: list(v) for s, v in lgd.items()}}
    if framework == "ifrs9":
        e.update(stage=stage, originationLifetimePd=None, daysPastDue=0, creditImpaired=stage == 3)
    return e


def oracle_ecl(e, scenarios, per_year=1, discount=False, horizon=None):
    sc = {s: (w, e["marginalPd"][s], e["lgd"][s]) for s, w in scenarios}
    rate = F(e["eirPpm"], 10 ** 6) if discount else None
    return o.lifetime_expected_loss(sc, e["eadMinor"], rate, per_year, horizon)[0]


class LifetimeLossTerms(unittest.TestCase):
    def test_the_period_length_is_stated_and_changes_the_discounting(self):
        scenarios = {"base": (F(1), [F(1, 2)], [F(1)])}
        # Expected loss 50 one period ahead at 12% a year: 50/1.12 for a year, 50/1.01 for a month.
        self.assertEqual(o.lifetime_expected_loss(scenarios, [100], F(12, 100), 1, None)[0], F(1250, 28))
        self.assertEqual(o.lifetime_expected_loss(scenarios, [100], F(12, 100), 12, None)[0], F(5000, 101))
        with self.assertRaises(TypeError):
            o.lifetime_expected_loss(scenarios, [100], F(12, 100))


class ExpectedLossTests(unittest.TestCase):
    def test_single_period_el_is_pd_lgd_ead(self):
        rows = [("0.02", "0.45", 1_000_000), ("0.1", "0.6", 250_000), ("0", "1", 99), ("1", "0", 99)]
        expected = o.expected_loss(rows)
        self.assertEqual(expected, F(2, 100) * F(45, 100) * 1_000_000 + F(1, 10) * F(6, 10) * 250_000)
        exps = [exposure(f"e{i}", [ead], {"base": [pd]}, {"base": [lgd]}) for i, (pd, lgd, ead) in enumerate(rows)]
        r = ecl(ecl_config(exps))
        self.assertEqual(o.compare_expected_loss(r, {f"e{i}": o.expected_loss([row]) for i, row in enumerate(rows)}), [])
        self.assertEqual(o.from_ratio(r["exactWeightedEcl"]), expected)

    def test_boundaries_zero_and_one(self):
        cases = [("0", "1", 0), ("1", "0", 0), ("1", "1", 777), ("0", "0", 0)]
        for pd, lgd, want in cases:
            r = ecl(ecl_config([exposure("e", [777], {"base": [pd]}, {"base": [lgd]})]))
            self.assertEqual((o.from_ratio(r["exactWeightedEcl"]), o.expected_loss([(pd, lgd, 777)])), (want, want))
        # PD = 1 in period 1 and 0 afterwards is allowed (cumulative PD exactly 1)
        e = exposure("e", [100, 100], {"base": ["1", "0"]}, {"base": ["1", "1"]})
        self.assertEqual(o.from_ratio(ecl(ecl_config([e]))["exactWeightedEcl"]), 100)
        # EAD = 0 everywhere -> 0
        e = exposure("e", [0, 0], {"base": ["0.5", "0.5"]}, {"base": ["1", "1"]})
        self.assertEqual(o.from_ratio(ecl(ecl_config([e]))["exactWeightedEcl"]), 0)

    def test_out_of_range_refusals(self):
        good = dict(ead=[100, 100], pd={"base": ["0.1", "0.1"]}, lgd={"base": ["0.5", "0.5"]})
        cases = [
            (dict(pd={"base": ["1.000000000001", "0"]}), "PROBABILITY_RANGE", "PD_RANGE"),
            (dict(pd={"base": ["-0.1", "0"]}), "PROBABILITY_RANGE", "PD_RANGE"),
            (dict(lgd={"base": ["1.5", "0.5"]}), "PROBABILITY_RANGE", "LGD_RANGE"),
            (dict(lgd={"base": ["-0.000000000001", "0.5"]}), "PROBABILITY_RANGE", "LGD_RANGE"),
            (dict(pd={"base": ["0.6", "0.5"]}), "CUMULATIVE_PD", "CUMULATIVE_PD"),
            (dict(ead=[-1, 100]), "NEGATIVE_DOMAIN", "EAD_NEGATIVE"),
        ]
        for change, producer_code, oracle_code in cases:
            kw = {**good, **change}
            with self.subTest(change=change):
                self.assertEqual(refusal(ecl, ecl_config([exposure("e", kw["ead"], kw["pd"], kw["lgd"])])), producer_code)
                sc = {"base": (F(1), kw["pd"]["base"], kw["lgd"]["base"])}
                self.assertEqual(refusal(o.lifetime_expected_loss, sc, kw["ead"], None, 1, None), oracle_code)
        c = ecl_config([exposure("e", [1], {"base": ["0.1"], "down": ["0.2"]}, {"base": ["1"], "down": ["1"]})],
                       scenarios=(("base", "0.6"), ("down", "0.5")))
        self.assertEqual(refusal(ecl, c), "SCENARIO_WEIGHTS_SUM")
        self.assertEqual(refusal(o.lifetime_expected_loss,
                                 {"base": ("0.6", ["0.1"], ["1"]), "down": ("0.5", ["0.2"], ["1"])}, [1], None, 1, None), "WEIGHTS_SUM")

    def test_multi_period_scenarios_and_discounting_exact(self):
        scenarios = (("base", "0.7"), ("down", "0.3"))
        e = exposure("loan-1", [1_000_000, 600_000, 300_000],
                     {"base": ["0.01", "0.015", "0.02"], "down": ["0.04", "0.05", "0.06"]},
                     {"base": ["0.4", "0.4", "0.45"], "down": ["0.55", "0.6", "0.6"]}, eir=60_000)
        for per_year in (1, 4, 12):
            for discounting in ("undiscounted", "eir"):
                c = ecl_config([e], scenarios=scenarios, per_year=per_year, discounting=discounting)
                want = oracle_ecl(e, scenarios, per_year, discounting == "eir")
                with self.subTest(per_year=per_year, discounting=discounting):
                    self.assertEqual(o.compare_expected_loss(ecl(c), {"loan-1": want}), [])
        # spot value of the discount factor: (1 + .06/4)^-2 for quarterly period 2
        self.assertEqual(o.discount_factor(F(6, 100), 4, 2), 1 / (1 + F(6, 400)) ** 2)

    def test_ifrs9_stage_horizons(self):
        scenarios = (("base", "1"),)
        life = 18
        pd = {"base": ["0.01"] * life}
        lgd = {"base": ["0.5"] * life}
        ead = [10_000 - 500 * t for t in range(life)]
        exps = [exposure(f"s{k}", ead, pd, lgd, eir=120_000, framework="ifrs9", stage=k) for k in (1, 2, 3)]
        r = ecl(ecl_config(exps, framework="ifrs9", scenarios=scenarios, per_year=12))
        expected = {"s1": oracle_ecl(exps[0], scenarios, 12, True, horizon=12),
                    "s2": oracle_ecl(exps[1], scenarios, 12, True),
                    # stage 3 (credit-impaired): LGD_1 * EAD_1, undiscounted, no PD
                    "s3": F(1, 2) * 10_000}
        self.assertEqual(o.compare_expected_loss(r, expected), [])
        self.assertEqual([x["horizonPeriods"] for x in r["exposures"]], [12, 18, 0])

    def test_rounding_to_minor_units_is_half_even(self):
        # EL = .5 and 1.5 and 2.5 minor units -> 0, 2, 2
        exps = [exposure(f"e{i}", [ead], {"base": ["0.5"]}, {"base": ["1"]}) for i, ead in enumerate((1, 3, 5))]
        r = ecl(ecl_config(exps))
        self.assertEqual([x["allowanceMinor"] for x in r["exposures"]], ["0", "2", "2"])
        self.assertEqual(o.compare_expected_loss(r, {"e0": F(1, 2), "e1": F(3, 2), "e2": F(5, 2)}), [])

    def test_stress_scaling(self):
        scenarios = (("base", "0.5"), ("down", "0.5"))
        base = exposure("e", [1000, 800], {"base": ["0.02", "0.03"], "down": ["0.05", "0.05"]},
                        {"base": ["0.4", "0.4"], "down": ["0.6", "0.6"]})
        el = o.from_ratio(ecl(ecl_config([base], scenarios=scenarios))["exactWeightedEcl"])
        scaled = copy.deepcopy(base)
        scaled["eadMinor"] = [str(int(x) * 3) for x in base["eadMinor"]]
        self.assertEqual(o.from_ratio(ecl(ecl_config([scaled], scenarios=scenarios))["exactWeightedEcl"]), 3 * el)
        halved = copy.deepcopy(base)
        halved["lgd"] = {s: [o.q(x) / 2 for x in v] for s, v in base["lgd"].items()}
        halved["lgd"] = {s: [dec(x) for x in v] for s, v in halved["lgd"].items()}
        self.assertEqual(o.from_ratio(ecl(ecl_config([halved], scenarios=scenarios))["exactWeightedEcl"]), el / 2)
        # shifting scenario weight toward the downturn raises EL linearly
        down = ecl(ecl_config([base], scenarios=(("base", "0.2"), ("down", "0.8"))))
        per = {s: o.from_ratio(v) for s, v in down["scenarioOnlyEcl"].items()}
        self.assertEqual(o.from_ratio(down["exactWeightedEcl"]), F(2, 10) * per["base"] + F(8, 10) * per["down"])
        self.assertGreater(o.from_ratio(down["exactWeightedEcl"]), el)


# ---------------------------------------------------------------------------
# Portfolio stress: scaling and shifting
# ---------------------------------------------------------------------------

class PortfolioStressTests(unittest.TestCase):
    def test_scaling_covariance_and_shifting_returns(self):
        s = [[F(4, 100), F(1, 100), 0], [F(1, 100), F(9, 100), F(2, 100)], [0, F(2, 100), F(16, 100)]]
        mu = [F(5, 100), F(6, 100), F(7, 100)]
        base = portfolio_optimiser(portfolio_config(s, mu=mu, objective="mean_variance", risk="4"))
        w0, obj0 = weights(base), o.from_ratio(base["objective"])
        # min-variance weights are invariant to S -> kS; variance scales by k
        mv = portfolio_optimiser(portfolio_config(s))
        mv3 = portfolio_optimiser(portfolio_config([[3 * v for v in row] for row in s]))
        self.assertEqual(weights(mv3), weights(mv))
        self.assertEqual(o.from_ratio(mv3["variance"]), 3 * o.from_ratio(mv["variance"]))
        # mu -> mu + c leaves mean-variance weights unchanged (budget) and shifts the objective by -c
        c = F(2, 100)
        shifted = portfolio_optimiser(portfolio_config(s, mu=[m + c for m in mu], objective="mean_variance", risk="4"))
        self.assertEqual((weights(shifted), o.from_ratio(shifted["objective"])), (w0, obj0 - c))
        # (S, mu, alpha) -> (kS, k mu, alpha) leaves weights unchanged
        k = 2
        scaled = portfolio_optimiser(portfolio_config([[k * v for v in row] for row in s], mu=[k * m for m in mu],
                                                      objective="mean_variance", risk="4"))
        self.assertEqual(weights(scaled), w0)


# ---------------------------------------------------------------------------
# Negative controls: the comparators must flag corrupted outputs
# ---------------------------------------------------------------------------

class NegativeControlTests(unittest.TestCase):
    def test_portfolio_comparator_flags_corruption(self):
        s = [[F(4, 100), 0], [0, F(9, 100)]]
        good = portfolio_optimiser(portfolio_config(s))
        self.assertEqual(o.compare_portfolio(good, s, [0, 0], 2, [0, 0], [1, 1]), [])
        corruptions = []
        bad = copy.deepcopy(good)
        bad["weights"][0]["weight"], bad["weights"][1]["weight"] = (
            {"numerator": "8", "denominator": "13"}, {"numerator": "5", "denominator": "13"})
        corruptions.append(bad)  # feasible but suboptimal
        bad = copy.deepcopy(good)
        bad["weights"][0]["weight"] = {"numerator": "10", "denominator": "13"}
        corruptions.append(bad)  # budget broken
        bad = copy.deepcopy(good)
        bad["variance"] = {"numerator": "9", "denominator": "326"}
        corruptions.append(bad)
        bad = copy.deepcopy(good)
        bad["volatility"] = good["volatility"] * (1 + 1e-9)
        corruptions.append(bad)
        bad = copy.deepcopy(good)
        bad["computationStatus"] = "infeasible"
        corruptions.append(bad)
        for bad in corruptions:
            self.assertNotEqual(o.compare_portfolio(bad, s, [0, 0], 2, [0, 0], [1, 1]), [])

    def test_tail_comparator_flags_corruption(self):
        xs = [1, 2, 2, 2, 5]
        t = producer_tail(xs, "0.5")
        self.assertEqual(o.compare_tail(t, xs, "0.5"), [])
        for key, value in (("valueAtRiskBps", {"numerator": "5", "denominator": "1"}),
                           ("conditionalValueAtRiskBps", {"numerator": "3", "denominator": "1"}),
                           ("orderStatisticIndex", 2)):
            bad = {**t, key: value}
            self.assertNotEqual(o.compare_tail(bad, xs, "0.5"), [], key)
        # the "upper quantile" convention x_(floor(alpha N)+1) is a different number at alpha N = 2
        self.assertNotEqual(o.compare_tail({**t, "valueAtRiskBps": {"numerator": "2", "denominator": "1"},
                                            "conditionalValueAtRiskBps": {"numerator": "4", "denominator": "1"}},
                                           [1, 2, 3, 4], "0.5"), [])

    def test_expected_loss_comparator_flags_corruption(self):
        e = exposure("e", [1000], {"base": ["0.1"]}, {"base": ["0.5"]})
        r = ecl(ecl_config([e]))
        self.assertEqual(o.compare_expected_loss(r, {"e": F(50)}), [])
        bad = copy.deepcopy(r)
        bad["exactWeightedEcl"] = {"numerator": "51", "denominator": "1"}
        self.assertNotEqual(o.compare_expected_loss(bad, {"e": F(50)}), [])
        bad = copy.deepcopy(r)
        bad["exposures"][0]["allowanceMinor"] = "49"
        self.assertNotEqual(o.compare_expected_loss(bad, {"e": F(50)}), [])


if __name__ == "__main__":
    unittest.main()
