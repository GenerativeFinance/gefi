import copy
import json
import math
import unittest
from pathlib import Path
from gefi_quant.convertible_arb import convertible_arb
from gefi_quant.cash import NumericalError
from reference_study import execute, replay


def config(ratio='1', spot='80'):
    return {'bond': {'face': '100', 'conversionRatio': ratio,
                     'coupons': [{'timeYears': str(t), 'amount': '5'} for t in range(1, 6)],
                     'maturityYears': '5', 'call': None, 'put': None},
            'market': {'spot': spot, 'volatility': '0.3', 'riskFreeRate': '0.03', 'creditSpread': '0.02',
                       'dividendYield': '0', 'marketPrice': '110'},
            'model': {'steps': 200, 'finiteDifferenceBump': '0.05'},
            'hedge': {'stockCostBps': '5', 'convertibleCostBps': '10'},
            'tolerances': {'deltaRelative': '0.03', 'gammaRelative': '0.05', 'continuitySlack': '0.02'},
            'scenarios': [{'id': 'jump_down', 'stockMove': '-0.2', 'spreadShiftBps': '0', 'elapsedYears': '0'},
                          {'id': 'jump_up', 'stockMove': '0.2', 'spreadShiftBps': '0', 'elapsedYears': '0'},
                          {'id': 'credit_widening', 'stockMove': '0', 'spreadShiftBps': '300', 'elapsedYears': '0'},
                          {'id': 'quarter_with_jump_and_widening', 'stockMove': '-0.3', 'spreadShiftBps': '200',
                           'elapsedYears': '0.25'}],
            'requestedAssurance': 'none'}


def bond_pv(y):
    return sum(5 * math.exp(-y * t) for t in range(1, 6)) + 100 * math.exp(-y * 5)


class ConvertibleArbTests(unittest.TestCase):
    def test_zero_conversion_reproduces_straight_bond(self):
        r = convertible_arb(config(ratio='0'))
        self.assertAlmostEqual(r['value'], bond_pv(0.05), places=9)
        self.assertAlmostEqual(r['checks']['bondFloor'], bond_pv(0.05), places=12)
        self.assertEqual(r['equityComponent'], 0.0)
        self.assertAlmostEqual(r['checks']['treeDelta'], 0.0, places=12)

    def test_deep_in_the_money_tends_to_parity_and_value_dominates_floor_and_parity(self):
        r = convertible_arb(config(spot='5000'))
        self.assertTrue(r['checks']['valueAtLeastParity'])
        self.assertLess(r['value'] / r['checks']['parity'], 1.01)
        self.assertAlmostEqual(r['checks']['treeDelta'], 1.0, places=3)
        r = convertible_arb(config())
        self.assertGreaterEqual(r['value'], max(r['checks']['bondFloor'], r['checks']['parity']))
        self.assertGreater(r['equityComponent'], 0)
        self.assertGreater(r['debtComponent'], 0)

    def test_payoff_continuity_and_finite_difference_sensitivities(self):
        for spot in ('60', '80', '100', '140'):
            r = convertible_arb(config(spot=spot))
            with self.subTest(spot=spot):
                self.assertTrue(r['checks']['continuity'])
                self.assertTrue(r['checks']['deltaConsistent'], (r['checks']['treeDelta'], r['checks']['finiteDifferenceDelta']))
                self.assertTrue(r['checks']['gammaConsistent'], (r['checks']['treeGamma'], r['checks']['finiteDifferenceGamma']))
                self.assertTrue(0 <= r['checks']['treeDelta'] <= 1)

    def test_scenario_decomposition_hedge_error_credit_and_costs(self):
        r = convertible_arb(config())
        by = {s['id']: s for s in r['scenarios']}
        for s in r['scenarios']:
            self.assertAlmostEqual(s['decompositionResidual'], 0.0, places=9)
            self.assertAlmostEqual(s['hedgedPnlAfterCosts'], s['hedgedPnlBeforeCosts'] + s['decomposition']['transactionCosts'], places=12)
        # Long convexity: a delta-hedged instantaneous jump either way earns positive hedge error.
        self.assertGreater(by['jump_down']['decomposition']['equityHedgeError'], 0)
        self.assertGreater(by['jump_up']['decomposition']['equityHedgeError'], 0)
        self.assertLess(by['credit_widening']['decomposition']['credit'], 0)
        self.assertEqual(by['credit_widening']['decomposition']['equityHedgeError'], 0.0)
        q = by['quarter_with_jump_and_widening']
        self.assertLess(q['decomposition']['credit'], 0)
        costs = r['value'] * 10 / 10000 + abs(r['checks']['treeDelta']) * 80 * 5 / 10000
        self.assertAlmostEqual(q['decomposition']['transactionCosts'], -costs, places=12)
        self.assertAlmostEqual(r['pricingResidual'], 110 - r['value'], places=12)

    def test_issuer_call_caps_and_holder_put_floors_value(self):
        plain = convertible_arb(config())['value']
        c = config()
        c['bond']['call'] = {'price': '105', 'fromYears': '0'}
        called = convertible_arb(c)['value']
        self.assertLess(called, plain)
        self.assertLessEqual(called, max(105, 80) + 1e-9)
        c = config()
        c['bond']['put'] = {'price': '120', 'fromYears': '0'}
        self.assertGreaterEqual(convertible_arb(c)['value'], 120)

    def test_invalid_inputs_proof_and_immutability(self):
        for mutate in (lambda c: c['model'].update(steps=2), lambda c: c['market'].update(volatility='0'),
                       lambda c: c['bond']['coupons'].append({'timeYears': '6', 'amount': '5'}),
                       lambda c: c['scenarios'][0].update(elapsedYears='5'),
                       lambda c: c['scenarios'][0].update(spreadShiftBps='-300')):
            c = config()
            mutate(c)
            with self.assertRaises(NumericalError):
                convertible_arb(c)
        c = config()
        before = copy.deepcopy(c)
        convertible_arb(c)
        self.assertEqual(c, before)
        c['requestedAssurance'] = 'proof_required'
        self.assertEqual(convertible_arb(c)['code'], 'UNSUPPORTED_CAPABILITY')

    def test_independent_versioned_reference_outputs(self):
        spec = json.loads(Path(__file__).with_name('reference_studies').joinpath('convertible-arb-2026-12-04-inputs.json').read_text())
        self.assertEqual(len(execute(spec)), len(spec['cases']))
        self.assertEqual(len(replay('convertible-arb-2026-12-04')), len(spec['cases']))


if __name__ == '__main__':
    unittest.main()
