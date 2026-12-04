import copy
import math
from fractions import Fraction as F
import unittest
from gefi_quant.risk_parity import risk_parity
from gefi_quant.risk_parity_costs import risk_parity_costs
from gefi_quant.cash import NumericalError
from test_risk_parity import config as allocation


def value(r):
    return float(F(int(r['numerator']), int(r['denominator'])))


def config(**allocation_changes):
    a = allocation()
    a.update(allocation_changes)
    return {'allocation': a, 'borrowingTerms': None, 'transactionCostRate': None,
            'stressCovariance': None, 'requestedAssurance': 'none'}


def terms(rate='0.05', start='2026-01-01', end='2026-02-01', day_count='ACT/365F'):
    return {'annualRate': rate, 'dayCount': day_count, 'start': start, 'endExclusive': end, 'sourceId': 'broker-terms-v1'}


def stress(cov=(('0.04', '0'), ('0', '0.36'))):
    return {'covariance': [list(row) for row in cov], 'sourceId': 'stress-cov-v1', 'scenarioId': 'b-vol-doubles'}


class RiskParityCostsTests(unittest.TestCase):
    def test_base_allocation_is_passed_through_unchanged(self):
        c = config()
        r = risk_parity_costs(c)
        self.assertEqual(r['base'], risk_parity(allocation()))
        self.assertEqual(r['baseModelVersion'], 'risk-parity-1.0.1')
        self.assertEqual(r['modelVersion'], 'risk-parity-costs-1.0.0')
        self.assertEqual(r['experimentStatus'], 'not_run')

    def test_financing_cost_hand_reference(self):
        # Diagonal .04/.09, equal budgets -> composition .6/.4, unlevered variance .0288.
        # Target vol .2 -> leverage .2/sqrt(.0288) = 1.1785113..., borrowed = 10000*(lev-1).
        # Jan 2026 holds 31 days: cost = borrowed * .05 * 31/365 (ACT/365F).
        c = config(targetVolatility='0.2')
        c['borrowingTerms'] = terms()
        r = risk_parity_costs(c)
        lev = .2 / math.sqrt(.0288)
        borrowed = 10000 * (lev - 1)
        self.assertAlmostEqual(value(r['financing']['borrowedMinor']), borrowed, places=6)
        self.assertEqual(r['financing']['days'], 31)
        self.assertEqual(r['financing']['yearFraction'], {'numerator': '31', 'denominator': '365'})
        self.assertAlmostEqual(value(r['financing']['financingCostMinor']), borrowed * .05 * 31 / 365, places=6)

    def test_borrowing_without_terms_stays_unavailable(self):
        r = risk_parity_costs(config(targetVolatility='0.2'))
        self.assertEqual(r['financing']['status'], 'unavailable_borrowing_terms_required')
        self.assertIsNone(r['financing']['financingCostMinor'])
        self.assertIsNone(r['totalCostMinor'])
        self.assertEqual(r['computationStatus'], 'partial_costs_unavailable')

    def test_no_borrowing_has_zero_financing(self):
        c = config(targetVolatility='0.1')  # leverage < 1 keeps cash, borrows nothing
        r = risk_parity_costs(c)
        self.assertEqual(r['financing']['status'], 'computed_no_borrowing')
        self.assertEqual(r['financing']['financingCostMinor'], {'numerator': '0', 'denominator': '1'})

    def test_turnover_cost_charged_once_and_total(self):
        # Current .5/.5 -> target ~.6/.4: traded notional = (.1 + .1) * 10000 = 2000; 10 bp -> 2.
        c = config()
        c['allocation']['limits']['currentWeights'] = ['0.5', '0.5']
        c['transactionCostRate'] = '0.001'
        r = risk_parity_costs(c)
        self.assertAlmostEqual(value(r['turnover']['tradedNotionalMinor']), 2000, places=5)
        self.assertAlmostEqual(value(r['turnover']['oneWayGrossTurnover']), .1, places=9)
        self.assertAlmostEqual(value(r['turnover']['transactionCostMinor']), 2, places=8)
        self.assertEqual(r['computationStatus'], 'computed_provisional')
        # No borrowing at leverage 1, so the total is the trading cost alone.
        self.assertEqual(r['financing']['financingCostMinor'], {'numerator': '0', 'denominator': '1'})
        self.assertEqual(r['totalCostMinor'], r['turnover']['transactionCostMinor'])
        # With borrowing, total = financing + trading, each charged once.
        c['allocation']['targetVolatility'] = '0.2'
        c['borrowingTerms'] = terms()
        r = risk_parity_costs(c)
        parts = value(r['financing']['financingCostMinor']) + value(r['turnover']['transactionCostMinor'])
        self.assertAlmostEqual(value(r['totalCostMinor']), parts, places=9)

    def test_turnover_requires_current_weights_and_rate(self):
        r = risk_parity_costs(config())
        self.assertEqual(r['turnover']['status'], 'unavailable_current_weights_required')
        c = config()
        c['allocation']['limits']['currentWeights'] = ['0.5', '0.5']
        r = risk_parity_costs(c)
        self.assertEqual(r['turnover']['status'], 'unavailable_transaction_cost_rate_required')
        self.assertIsNone(r['totalCostMinor'])

    def test_stress_concentration_hand_reference_and_baselines(self):
        # Weights .6/.4 under stressed diag .04/.36: contributions .0144/.0576, total .072,
        # shares .2/.8, Herfindahl .04+.64=.68. Equal weight: .01/.09 -> shares .1/.9, HHI .82.
        c = config()
        c['stressCovariance'] = stress()
        r = risk_parity_costs(c)
        s = r['stress']
        self.assertAlmostEqual(value(s['variance']), .072, places=9)
        self.assertAlmostEqual(value(s['riskShares'][1]), .8, places=9)
        self.assertAlmostEqual(value(s['maxRiskShare']), .8, places=9)
        self.assertAlmostEqual(value(s['riskShareHerfindahl']), .68, places=9)
        e = r['baselines']['equalWeight']['stress']
        self.assertEqual(e['riskShares'], [{'numerator': '1', 'denominator': '10'}, {'numerator': '9', 'denominator': '10'}])
        self.assertEqual(e['riskShareHerfindahl'], {'numerator': '41', 'denominator': '50'})
        mv = r['baselines']['constrainedMinimumVariance']
        self.assertEqual(mv['status'], 'optimal')
        # Min-variance 9/13, 4/13 under stress: 81/169*.04, 16/169*.36 -> shares 3.24/(3.24+5.76) = .36/.64
        self.assertEqual(mv['stress']['riskShares'][0], {'numerator': '9', 'denominator': '25'})
        self.assertEqual(r['stressScenario'], {'scenarioId': 'b-vol-doubles', 'sourceId': 'stress-cov-v1'})

    def test_zero_stress_variance_is_unavailable(self):
        c = config()
        c['stressCovariance'] = stress((('0', '0'), ('0', '0')))
        s = risk_parity_costs(c)['stress']
        self.assertEqual(s['status'], 'unavailable_zero_stress_variance')
        self.assertIsNone(s['riskShares'])

    def test_infeasible_base_infers_nothing(self):
        c = config()
        c['allocation']['limits']['upper'][0] = '0.5'
        c['borrowingTerms'] = terms()
        c['stressCovariance'] = stress()
        r = risk_parity_costs(c)
        self.assertEqual(r['computationStatus'], 'not_applicable_infeasible_exact_risk_budgets_under_limits')
        for key in ('weights', 'financing', 'turnover', 'stress'):
            self.assertIsNone(r[key])
        # Baselines from the same input are still reported, as distinct decision rules.
        self.assertIsNotNone(r['baselines']['equalWeight']['stress'])

    def test_invalid_terms_and_stress_inputs(self):
        cases = [
            ('borrowingTerms', terms(end='2026-03-01'), 'FINANCING_PERIOD_CONTEXT'),
            ('borrowingTerms', terms(day_count='ACT/360'), 'DAY_COUNT_POLICY'),
            ('borrowingTerms', terms(rate='1.5'), 'BORROWING_RATE_RANGE'),
            ('transactionCostRate', '0.2', 'TRANSACTION_COST_RANGE'),
            ('stressCovariance', stress((('0.04', '0.1'), ('0.1', '0.04'))), 'STRESS_COVARIANCE_NOT_PSD'),
            ('stressCovariance', stress((('0.04', '0.01'), ('0', '0.04'))), 'STRESS_COVARIANCE_ASYMMETRIC'),
            ('stressCovariance', stress((('0.04',),)), 'STRESS_COVARIANCE_DIMENSION'),
        ]
        for key, bad, code in cases:
            c = config()
            c[key] = bad
            with self.subTest(code=code), self.assertRaises(NumericalError) as raised:
                risk_parity_costs(c)
            self.assertEqual(raised.exception.code, code)
        c = config()
        c['allocation']['requestedAssurance'] = 'proof_required'
        with self.assertRaises(NumericalError):
            risk_parity_costs(c)

    def test_proof_required_blocked_and_input_immutable(self):
        c = config(targetVolatility='0.2')
        c['borrowingTerms'] = terms()
        c['stressCovariance'] = stress()
        before = copy.deepcopy(c)
        risk_parity_costs(c)
        self.assertEqual(c, before)
        c['requestedAssurance'] = 'proof_required'
        r = risk_parity_costs(c)
        self.assertEqual((r['computationStatus'], r['code']), ('blocked', 'UNSUPPORTED_CAPABILITY'))


if __name__ == '__main__':
    unittest.main()
