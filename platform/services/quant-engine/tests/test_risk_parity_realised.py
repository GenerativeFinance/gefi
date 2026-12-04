import copy
import json
import math
from fractions import Fraction as F
from pathlib import Path
import unittest
from gefi_quant.risk_parity_realised import risk_parity_realised
from gefi_quant.cash import NumericalError
from reference_study import execute
from test_risk_parity import config as allocation

STUDIES = Path(__file__).with_name('reference_studies')


def fr(r):
    return F(int(r['numerator']), int(r['denominator']))


def returns(rows=(('0.1', '0.1'), ('-0.3', '-0.1'), ('0.1', '0.1')), dates=('2026-01-31', '2026-02-28', '2026-03-31')):
    return {'sourceId': 'synthetic-returns-v1', 'assetIds': ['a', 'b'], 'dates': list(dates),
            'returns': [list(r) for r in rows], 'returnUnit': 'decimal_simple_return_per_covariance_period'}


def config(**changes):
    a = allocation()
    a.update(changes)
    return {'allocation': a, 'realisedReturns': returns(), 'requestedAssurance': 'none'}


class RiskParityRealisedTests(unittest.TestCase):
    def test_equal_weight_hand_reference(self):
        # p = .5a+.5b = .1, -.2, .1: mean 0, sample var (.01+.04+.01)/2 = .03.
        # Wealth 1.1, .88, .968 -> max drawdown 1-.88/1.1 = .2, cumulative -.032.
        # Predicted var .25*.04 + .25*.09 = .0325.
        e = risk_parity_realised(config())['baselines']['equalWeight']
        self.assertEqual(e['status'], 'computed')
        self.assertEqual(fr(e['realisedVariance']), F(3, 100))
        self.assertEqual(fr(e['maxDrawdown']), F(1, 5))
        self.assertEqual(fr(e['cumulativeReturn']), F(-32, 1000))
        self.assertEqual(fr(e['predictedVariance']), F(325, 10000))
        self.assertAlmostEqual(e['realisedToPredictedVolatility'], math.sqrt(.03 / .0325), places=12)

    def test_realised_risk_contributions_hand_reference(self):
        # cov(a,p) = .08/2 = .04, cov(b,p) = .04/2 = .02; contributions .5*.04, .5*.02 = .02, .01.
        e = risk_parity_realised(config())['baselines']['equalWeight']
        self.assertEqual([fr(v) for v in e['realisedVarianceContributions']], [F(2, 100), F(1, 100)])
        self.assertEqual([fr(v) for v in e['realisedRiskShares']], [F(2, 3), F(1, 3)])
        self.assertEqual(fr(e['contributionIdentityResidual']), 0)

    def test_proposal_and_minimum_variance_evaluated_on_same_returns(self):
        # Proposal ~.6/.4 (rationalised solver output): p = .6a+.4b = .1, -.22, .1; sample variance from those values.
        r = risk_parity_realised(config())
        p = r['proposal']
        self.assertEqual(r['computationStatus'], 'computed_provisional')
        series = [float(fr(v)) for v in p['portfolioReturns']]
        for got, want in zip(series, (.1, -.22, .1)):
            self.assertAlmostEqual(got, want, places=9)
        mean = sum((.1, -.22, .1)) / 3
        var = sum((v - mean) ** 2 for v in (.1, -.22, .1)) / 2
        self.assertAlmostEqual(float(fr(p['realisedVariance'])), var, places=9)
        self.assertAlmostEqual(float(fr(p['predictedVariance'])), .0288, places=9)
        mv = r['baselines']['constrainedMinimumVariance']
        # Minimum variance 9/13, 4/13: p = .1, -31/130, .1.
        self.assertEqual(fr(mv['evaluation']['portfolioReturns'][1]), F(-31, 130))
        self.assertEqual(mv['status'], 'optimal')

    def test_single_period_has_no_dispersion(self):
        c = config()
        c['realisedReturns'] = returns(rows=(('0.1', '0'),), dates=('2026-01-31',))
        e = risk_parity_realised(c)['baselines']['equalWeight']
        self.assertEqual(e['status'], 'insufficient_returns_for_dispersion')
        self.assertIsNone(e['realisedVolatility'])
        self.assertEqual(fr(e['cumulativeReturn']), F(1, 20))

    def test_infeasible_proposal_keeps_baselines(self):
        c = config()
        c['allocation']['limits']['upper'][0] = '0.5'
        r = risk_parity_realised(c)
        self.assertEqual(r['computationStatus'], 'proposal_not_available_baselines_only')
        self.assertEqual(r['baseComputationStatus'], 'infeasible_exact_risk_budgets_under_limits')
        self.assertIsNone(r['proposal'])
        self.assertEqual(fr(r['baselines']['equalWeight']['realisedVariance']), F(3, 100))

    def test_look_ahead_and_invalid_returns(self):
        cases = [
            (dict(dates=('2025-12-31', '2026-02-28', '2026-03-31')), 'LOOK_AHEAD'),
            (dict(dates=('2026-02-28', '2026-01-31', '2026-03-31')), 'DATE_ORDER'),
            (dict(rows=(('0.1', '0.1'), ('-1.5', '0'), ('0', '0'))), 'SIMPLE_RETURN_RANGE'),
            (dict(rows=(('0.1',), ('0', '0'), ('0', '0'))), 'RETURN_DIMENSION'),
        ]
        for change, code in cases:
            c = config()
            c['realisedReturns'] = returns(**change)
            with self.subTest(code=code), self.assertRaises(NumericalError) as raised:
                risk_parity_realised(c)
            self.assertEqual(raised.exception.code, code)
        for key, value, code in [('assetIds', ['b', 'a'], 'ASSET_ALIGNMENT'), ('returnUnit', 'percent', 'RETURN_UNITS')]:
            c = config()
            c['realisedReturns'][key] = value
            with self.subTest(code=code), self.assertRaises(NumericalError) as raised:
                risk_parity_realised(c)
            self.assertEqual(raised.exception.code, code)

    def test_drawdown_total_loss_and_recovery(self):
        # Equal weight p = .5, -.5, .5: wealth 1.5, .75, 1.125 -> drawdown .5.
        c = config()
        c['realisedReturns'] = returns(rows=(('0.5', '0.5'), ('-0.5', '-0.5'), ('0.5', '0.5')))
        e = risk_parity_realised(c)['baselines']['equalWeight']
        self.assertEqual(fr(e['maxDrawdown']), F(1, 2))
        self.assertEqual(fr(e['cumulativeReturn']), F(1, 8))

    def test_proof_required_blocked_and_input_immutable(self):
        c = config()
        before = copy.deepcopy(c)
        risk_parity_realised(c)
        self.assertEqual(c, before)
        c['requestedAssurance'] = 'proof_required'
        self.assertEqual(risk_parity_realised(c)['code'], 'UNSUPPORTED_CAPABILITY')
        c = config()
        c['allocation']['requestedAssurance'] = 'proof_required'
        with self.assertRaises(NumericalError):
            risk_parity_realised(c)

    def test_versioned_reference_specs_execute(self):
        for name, count in [('risk-parity-costs-2026-12-04', 6), ('risk-parity-realised-2026-12-04', 6)]:
            spec = json.loads((STUDIES / f'{name}-inputs.json').read_text())
            self.assertEqual(spec['profile'], name)
            self.assertEqual(len(execute(spec)), count)


if __name__ == '__main__':
    unittest.main()
