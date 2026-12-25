import copy
from fractions import Fraction as F
import unittest

from gefi_quant.black_litterman_returns import black_litterman_returns
from gefi_quant.portfolio_math import NumericalError
from gefi_quant.portfolio_optimiser import portfolio_optimiser

PERIOD = {'start': '2026-01-01', 'endExclusive': '2027-01-01', 'returnType': 'simple'}


def config():
    """Two uncorrelated assets. Prior excess = 2 x (0.04, 0.01) x 1/2 = (4%, 1%). One view: A earns 8%."""
    return {'market': {'currency': 'USD', 'minorDigits': 2, 'asOfDate': '2026-01-01', 'period': dict(PERIOD),
                       'covarianceAsOfDate': '2026-01-01', 'covariancePeriod': dict(PERIOD), 'returnUnit': 'decimal_return',
                       'covarianceUnit': 'decimal_return_squared', 'assetIds': ['A', 'B'], 'assetCurrencies': ['USD', 'USD'],
                       'covarianceAssetIds': ['A', 'B'], 'covariance': [['0.04', '0'], ['0', '0.01']],
                       'covarianceSourceId': 'synthetic-covariance'},
            'equilibrium': {'weights': ['0.5', '0.5'], 'weightsAsOfDate': '2026-01-01', 'weightsSourceId': 'synthetic-weights',
                            'riskAversion': '2', 'priorScale': '0.25', 'riskFreeReturn': '0.02'},
            'views': {'items': [{'id': 'a-up', 'asOfDate': '2026-01-01', 'exposures': ['1', '0'], 'excessReturn': '0.08'}],
                      'covariance': [['0.01']]},
            'viewCovarianceScales': ['0.5', '2'], 'requestedAssurance': 'none'}


def correlated():
    c = config()
    c['market']['covariance'] = [['0.04', '0.01'], ['0.01', '0.02']]
    c['views'] = {'items': [{'id': 'a-up', 'asOfDate': '2025-12-31', 'exposures': ['1', '0'], 'excessReturn': '0.08'},
                            {'id': 'a-over-b', 'asOfDate': '2025-12-30', 'exposures': ['1', '-1'], 'excessReturn': '0.01'}],
                  'covariance': [['0.01', '0.004'], ['0.004', '0.02']]}
    return c


def exact(v):
    return F(int(v['numerator']), int(v['denominator']))


def values(result, key):
    return [exact(a[key]) for a in result['assets']]


def optimise(c, returns, limits=None):
    market = {**c['market'], 'expectedReturns': returns, 'expectedReturnsSourceId': 'black-litterman', 'ridge': '0'}
    n = len(returns)
    return portfolio_optimiser({'market': market, 'capitalMinor': '1000', 'objective': 'mean_variance', 'riskAversion': '2',
                                'limits': {'lower': ['0'] * n, 'upper': ['1'] * n, 'groups': [], 'currentWeights': None, 'maxTurnover': None},
                                'requestedAssurance': 'none'})


class BlackLittermanTests(unittest.TestCase):
    def test_hand_worked_single_view(self):
        r = black_litterman_returns(config())
        self.assertEqual(values(r, 'priorExcessReturn'), [F(4, 100), F(1, 100)])
        # Prior uncertainty of A is 0.25 x 0.04 = 0.01, equal to the view's, so the answer is halfway: 6%.
        self.assertEqual(values(r, 'posteriorExcessReturn'), [F(6, 100), F(1, 100)])
        self.assertEqual(values(r, 'posteriorTotalReturn'), [F(8, 100), F(3, 100)])
        self.assertEqual([[exact(x) for x in row] for row in r['meanEstimateCovariance']], [[F(5, 1000), 0], [0, F(25, 10000)]])
        # Half the view variance: 2/3 of the way. Twice: 1/3 of the way.
        self.assertEqual([exact(s['posteriorExcessReturns'][0]) for s in r['viewCovarianceSensitivity']],
                         [F(4, 100) + F(4, 100) * F(2, 3), F(4, 100) + F(4, 100) * F(1, 3)])
        self.assertEqual(r['optimiserExpectedReturns'], ['0.080000000000', '0.030000000000'])

    def test_correlated_views_satisfy_the_independent_precision_equation(self):
        """The posterior minimises (m-pi)'(tS)^-1(m-pi) + (Pm-Q)'O^-1(Pm-Q); its gradient must be exactly zero."""
        def inverse(a):
            d = a[0][0] * a[1][1] - a[0][1] * a[1][0]
            return [[a[1][1] / d, -a[0][1] / d], [-a[1][0] / d, a[0][0] / d]]
        def times(a, x): return [sum(u * v for u, v in zip(row, x)) for row in a]
        r = black_litterman_returns(correlated())
        prior, mean = values(r, 'priorExcessReturn'), values(r, 'posteriorExcessReturn')
        self.assertEqual(prior, [F(5, 100), F(3, 100)])
        ts = [[F(1, 100), F(1, 400)], [F(1, 400), F(1, 200)]]; omega = [[F(1, 100), F(4, 1000)], [F(4, 1000), F(2, 100)]]
        p, q = [[F(1), F(0)], [F(1), F(-1)]], [F(8, 100), F(1, 100)]
        pull = times(inverse(omega), [x - y for x, y in zip(times(p, mean), q)])
        gradient = [a + b for a, b in zip(times(inverse(ts), [m - x for m, x in zip(mean, prior)]), times(list(zip(*p)), pull))]
        self.assertEqual(gradient, [0, 0])
        precision = inverse(ts); wo = inverse(omega)
        for i in range(2):
            for j in range(2):
                precision[i][j] += sum(p[a][i] * wo[a][b] * p[b][j] for a in range(2) for b in range(2))
        self.assertEqual([[exact(x) for x in row] for row in r['meanEstimateCovariance']], inverse(precision))

    def test_view_changes_add_up_exactly(self):
        r = black_litterman_returns(correlated())
        for asset in r['assets']:
            self.assertEqual(exact(asset['priorExcessReturn']) + sum(exact(v['change']) for v in asset['changeByView']),
                             exact(asset['posteriorExcessReturn']))

    def test_without_views_the_optimiser_returns_the_equilibrium_weights(self):
        c = correlated(); c['views'] = {'items': [], 'covariance': []}; c['viewCovarianceScales'] = []
        c['equilibrium']['weights'] = ['0.3', '0.7']
        r = black_litterman_returns(c)
        self.assertEqual(values(r, 'priorExcessReturn'), values(r, 'posteriorExcessReturn'))
        solved = optimise(c, r['optimiserExpectedReturns'])
        self.assertEqual([exact(w['weight']) for w in solved['weights']], [F(3, 10), F(7, 10)])

    def test_a_positive_view_raises_that_weight_in_the_unchanged_optimiser(self):
        c = config(); solved = optimise(c, black_litterman_returns(c)['optimiserExpectedReturns'])
        # Two assets, risk aversion 2: w = (muA - muB + 2 x 0.01) / (2 x 0.05) = 0.07 / 0.1.
        self.assertEqual([exact(w['weight']) for w in solved['weights']], [F(7, 10), F(3, 10)])

    def test_certain_view_is_met_and_a_repeated_certain_view_is_refused(self):
        c = config(); c['views']['covariance'] = [['0']]
        r = black_litterman_returns(c)
        self.assertEqual(exact(r['views'][0]['posteriorExcessReturn']), F(8, 100))
        c['views']['items'].append({**c['views']['items'][0], 'id': 'again', 'excessReturn': '0.09'})
        c['views']['covariance'] = [['0', '0'], ['0', '0']]
        with self.assertRaises(NumericalError) as caught: black_litterman_returns(c)
        self.assertEqual(caught.exception.code, 'VIEW_SYSTEM_SINGULAR')

    def test_rounding_to_twelve_places_is_half_even_and_signed(self):
        from gefi_quant.black_litterman_returns import _decimal_string
        self.assertEqual([_decimal_string(F(x, 2 * 10 ** 12)) for x in (1, 3, -1, -3)],
                         ['0.000000000000', '0.000000000002', '0.000000000000', '-0.000000000002'])

    def test_typed_refusals_and_unchanged_input(self):
        def eq(**kw): return lambda c: c['equilibrium'].update(kw)
        def view(**kw): return lambda c: c['views']['items'][0].update(kw)
        def om(v): return lambda c: c['views'].update(covariance=v)
        cases = [('EQUILIBRIUM_BUDGET', eq(weights=['0.5', '0.4'])), ('EQUILIBRIUM_BUDGET', eq(weights=['1.5', '-0.5'])),
                 ('EQUILIBRIUM_DIMENSION', eq(weights=['1'])), ('FUTURE_EQUILIBRIUM', eq(weightsAsOfDate='2026-01-02')),
                 ('EQUILIBRIUM_RISK_AVERSION', eq(riskAversion='0')), ('PRIOR_SCALE_RANGE', eq(priorScale='0')),
                 ('PRIOR_SCALE_RANGE', eq(priorScale='1.1')), ('FUTURE_VIEW', view(asOfDate='2026-01-02')),
                 ('VIEW_WITHOUT_EXPOSURE', view(exposures=['0', '0'])), ('VIEW_DIMENSION', view(exposures=['1'])),
                 ('VIEW_COVARIANCE_NOT_PSD', om([['-0.01']])), ('VIEW_COVARIANCE_DIMENSION', om([])),
                 ('VIEW_SCALE_ORDER', lambda c: c.update(viewCovarianceScales=['2', '1'])),
                 ('VIEW_SCALE_ORDER', lambda c: c.update(viewCovarianceScales=['0'])),
                 ('SIMPLE_RETURN_RANGE', view(excessReturn='-9')), ('POSTERIOR_RETURN_RANGE', lambda c: (view(excessReturn='1000000')(c), om([['0']])(c))),
                 ('COVARIANCE_NOT_PSD', lambda c: c['market'].update(covariance=[['0.01', '0.1'], ['0.1', '0.01']])),
                 ('FUTURE_COVARIANCE', lambda c: c['market'].update(covarianceAsOfDate='2026-01-02')),
                 ('INPUT_FIELDS', lambda c: c['market'].update(expectedReturns=['0', '0']))]
        for code, change in cases:
            c = config(); change(c)
            with self.subTest(code=code), self.assertRaises(NumericalError) as caught: black_litterman_returns(c)
            self.assertEqual(caught.exception.code, code)
        c = correlated(); c['views']['covariance'][0][1] = '0.005'
        with self.assertRaises(NumericalError) as caught: black_litterman_returns(c)
        self.assertEqual(caught.exception.code, 'VIEW_COVARIANCE_ASYMMETRIC')
        c = correlated(); c['views']['items'][1]['id'] = 'a-up'
        with self.assertRaises(NumericalError) as caught: black_litterman_returns(c)
        self.assertEqual(caught.exception.code, 'VIEW_ID')
        c = config(); before = copy.deepcopy(c); black_litterman_returns(c); self.assertEqual(c, before)
        c['requestedAssurance'] = 'proof_required'
        self.assertEqual(black_litterman_returns(c)['computationStatus'], 'blocked')


if __name__ == '__main__':
    unittest.main()
