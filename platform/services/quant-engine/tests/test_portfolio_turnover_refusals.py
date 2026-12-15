"""GF-M02 (#115) turnover-context refusals and exact budget/bounds/turnover residuals of portfolio-optimiser-1.0.0.

Read-only checks of the pinned producer: no behaviour is changed here. A turnover cap needs current weights and must
lie in [0, 1]; current weights must match the asset count, be non-negative and sum to 1. A cap that cannot be met
together with the bounds is reported as infeasible, never normalised or partially filled. Every optimal fixture has
an exact zero budget residual, every constraint row satisfies lhs + slack = upper exactly, and the one-way turnover
sum |w - current| / 2 is re-derived from the weights and held to the cap.
"""
from fractions import Fraction as F
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.portfolio_optimiser import portfolio_optimiser
from test_portfolio_optimiser import base, weights


def fr(r):
    return F(int(r['numerator']), int(r['denominator']))


def with_limits(**limits):
    c = base()
    c['limits'].update(limits)
    return c


class PortfolioTurnoverRefusalTests(unittest.TestCase):
    def assertRefuses(self, config, code, field):
        with self.assertRaises(NumericalError) as raised:
            portfolio_optimiser(config)
        self.assertEqual((raised.exception.code, raised.exception.field), (code, field))

    def test_turnover_cap_without_current_weights_or_outside_unit_interval_is_refused(self):
        cases = [
            ('no current weights', dict(currentWeights=None, maxTurnover='0.1')),
            ('cap above one', dict(currentWeights=['0.5', '0.5'], maxTurnover='1.1')),
            ('negative cap', dict(currentWeights=['0.5', '0.5'], maxTurnover='-0.1')),
        ]
        for name, limits in cases:
            with self.subTest(name):
                self.assertRefuses(with_limits(**limits), 'TURNOVER_CONTEXT', 'maxTurnover')

    def test_malformed_current_weights_are_refused(self):
        cases = [
            ('wrong length', dict(currentWeights=['1']), 'CURRENT_DIMENSION'),
            ('not a list', dict(currentWeights='1'), 'CURRENT_DIMENSION'),
            ('negative entry summing to one', dict(currentWeights=['1.2', '-0.2']), 'CURRENT_BUDGET'),
            ('sum below one', dict(currentWeights=['0.5', '0.4']), 'CURRENT_BUDGET'),
            ('sum above one', dict(currentWeights=['0.6', '0.5']), 'CURRENT_BUDGET'),
        ]
        for name, limits, code in cases:
            for cap in (None, '0.1'):
                with self.subTest(name, maxTurnover=cap):
                    self.assertRefuses(with_limits(maxTurnover=cap, **limits), code, 'currentWeights')

    def test_cap_infeasible_with_bounds_is_reported_not_normalised(self):
        # From 0.5/0.5 a cap of 0.05 allows a in [0.45, 0.55]; the lower bound a >= 0.7 cannot be met.
        c = with_limits(currentWeights=['0.5', '0.5'], maxTurnover='0.05', lower=['0.7', '0'])
        r = portfolio_optimiser(c)
        self.assertEqual(r['computationStatus'], 'infeasible')
        self.assertEqual(r['reason'], 'no_feasible_vertex_or_stationary_face')
        self.assertEqual(r['feasibleCandidatesEvaluated'], 0)
        for key in ('weights', 'objective', 'constraintReport'):
            self.assertIsNone(r[key], key)
        for key in ('oneWayTurnover', 'budgetResidual', 'variance', 'expectedReturn'):
            self.assertNotIn(key, r)
        # The same bound with a cap wide enough to reach it is optimal at the bound: the infeasibility is the cap's.
        r = portfolio_optimiser(with_limits(currentWeights=['0.5', '0.5'], maxTurnover='0.2', lower=['0.7', '0']))
        self.assertEqual(r['computationStatus'], 'optimal')
        self.assertEqual(weights(r), [F(7, 10), F(3, 10)])
        self.assertEqual(fr(r['oneWayTurnover']), F(1, 5))

    def test_reported_variances_use_the_supplied_covariance_and_explicit_ridge_exactly(self):
        # Two-asset minimum variance: w_a = (q22 - q12) / (q11 + q22 - 2 q12) on the effective covariance Q + ridge I.
        cases = [
            ('correlated, no ridge', [['0.04', '0.01'], ['0.01', '0.09']], '0', [F(8, 11), F(3, 11)]),
            ('diagonal, ridge 0.1', [['0.04', '0'], ['0', '0.09']], '0.1', [F(19, 33), F(14, 33)]),
        ]
        for name, covariance, ridge, expected in cases:
            with self.subTest(name):
                c = base()
                c['market'].update(covariance=covariance, ridge=ridge)
                r = portfolio_optimiser(c)
                q = [[F(x) for x in row] for row in covariance]
                w = weights(r)
                self.assertEqual(w, expected)
                quad = sum(w[i] * q[i][j] * w[j] for i in range(2) for j in range(2))
                self.assertEqual(fr(r['variance']), quad)
                self.assertEqual(fr(r['effectiveVariance']), quad + F(ridge) * sum(x * x for x in w))
                self.assertEqual((r['regularization'], r['psdTolerance'], r['symmetryTolerance']), (ridge, '0', '0'))
                self.assertEqual(fr(r['budgetResidual']), 0)

    def test_unit_cap_is_not_binding(self):
        r = portfolio_optimiser(with_limits(currentWeights=['0.5', '0.5'], maxTurnover='1'))
        self.assertEqual(weights(r), [F(9, 13), F(4, 13)])
        self.assertEqual(fr(r['oneWayTurnover']), F(5, 26))
        rows = [x for x in r['constraintReport'] if x['id'].startswith('turnover:')]
        self.assertEqual(len(rows), 4)
        for row in rows:
            self.assertGreater(fr(row['slack']), 0)
            self.assertFalse(row['binding'])

    def test_optimal_fixtures_have_exact_budget_bounds_and_turnover_residuals(self):
        fixtures = {
            'upper': (dict(upper=['0.6', '1']), None, None),
            'group': (dict(groups=[{'id': 'sector', 'assetIds': ['a'], 'maxWeight': '0.6'}]), None, None),
            'turnover': (dict(currentWeights=['0.5', '0.5'], maxTurnover='0.1'), [F(1, 2)] * 2, F(1, 10)),
            'zero_turnover': (dict(currentWeights=['0.5', '0.5'], maxTurnover='0'), [F(1, 2)] * 2, F(0)),
            'current_without_cap': (dict(currentWeights=['0.5', '0.5']), [F(1, 2)] * 2, None),
            'unconstrained': ({}, None, None),
        }
        for name, (limits, current, cap) in fixtures.items():
            with self.subTest(name):
                c = with_limits(**limits)
                r = portfolio_optimiser(c)
                self.assertEqual(r['computationStatus'], 'optimal')
                w = weights(r)
                self.assertEqual(fr(r['budgetResidual']), 0)
                self.assertEqual(sum(w), 1)
                lower = [F(x) for x in c['limits']['lower']]
                upper = [F(x) for x in c['limits']['upper']]
                self.assertTrue(all(lo <= x <= up for lo, x, up in zip(lower, w, upper)))
                report = r['constraintReport']
                for row in report:
                    lhs, slack, bound = fr(row['lhs']), fr(row['slack']), fr(row['upper'])
                    self.assertEqual(lhs + slack, bound, row['id'])
                    self.assertGreaterEqual(slack, 0, row['id'])
                    self.assertEqual(row['binding'], slack == 0, row['id'])
                turnover_rows = [x for x in report if x['id'].startswith('turnover:')]
                self.assertEqual(len(turnover_rows), 4 if cap is not None else 0)
                # 2 lower + 2 upper rows, one row per group, 2^n sign rows for a turnover cap.
                self.assertEqual(len(report), 4 + len(c['limits']['groups']) + len(turnover_rows))
                if current is None:
                    self.assertIsNone(r['oneWayTurnover'])
                    continue
                derived = sum(abs(x - y) for x, y in zip(w, current)) / 2
                self.assertEqual(fr(r['oneWayTurnover']), derived)
                if cap is not None:
                    self.assertLessEqual(derived, cap)
                    self.assertTrue(any(x['binding'] for x in turnover_rows))
                capital = F(c['capitalMinor'])
                self.assertEqual([fr(x['exposureMinor']) for x in r['weights']], [capital * x for x in w])


if __name__ == '__main__':
    unittest.main()
