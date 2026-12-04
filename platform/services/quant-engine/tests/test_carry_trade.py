import copy
import json
import math
import unittest
from fractions import Fraction as F
from pathlib import Path
from gefi_quant.carry_trade import carry_trade, cip_forward, year_fraction
from gefi_quant.cash import NumericalError, day
from reference_study import execute, replay

N, S0, RB, RQ = F(1_000_000), F(100), F(5, 100), F(1, 100)
TB, TQ = F(90, 365), F(90, 360)


def config():
    return {'pair': {'base': 'AUD', 'quote': 'JPY'}, 'dayCounts': {'base': 'ACT/365F', 'quote': 'ACT/360'},
            'quote': {'asOf': '2026-01-01', 'quotedOn': '2026-01-01', 'maturity': '2026-04-01', 'spot': '100',
                      'forwardOutright': '99.028275', 'baseRate': '0.05', 'quoteRate': '0.01', 'maxQuoteAgeDays': 1,
                      'maxBasisBps': '1'},
            'position': {'baseNotional': '1000000', 'capitalQuote': '25000000', 'maxLeverage': '5', 'hedged': False,
                         'hedgeCostBps': '2', 'entryCostBps': '0', 'exitCostBps': '0'},
            'marks': [{'date': '2026-02-01', 'spot': '101', 'baseRate': '0.05', 'quoteRate': '0.01'},
                      {'date': '2026-04-01', 'spot': '99', 'baseRate': '0.05', 'quoteRate': '0.01'}],
            'scenarios': [{'id': 'spot_crash_funding_shock', 'spotMove': '-0.1', 'baseRateShiftBps': '0',
                           'quoteRateShiftBps': '200', 'volatilityMultiplier': '3'},
                          {'id': 'unchanged', 'spotMove': '0', 'baseRateShiftBps': '0', 'quoteRateShiftBps': '0',
                           'volatilityMultiplier': '1'}],
            'risk': {'annualVolatility': '0.12', 'tailZ': '2.326'}, 'minorDigits': 0, 'requestedAssurance': 'none'}


class CarryTradeTests(unittest.TestCase):
    def test_exact_day_counts_and_cip_forward(self):
        self.assertEqual(year_fraction(day('2026-01-01', 'a'), day('2026-04-01', 'b'), 'ACT/365F'), TB)
        self.assertEqual(year_fraction(day('2026-01-01', 'a'), day('2026-04-01', 'b'), 'ACT/360'), TQ)
        theory = S0 * (1 + RQ * TQ) / (1 + RB * TB)
        self.assertEqual(cip_forward(S0, RB, RQ, TB, TQ), theory)
        r = carry_trade(config())
        self.assertAlmostEqual(r['cip']['theoreticalForward'], float(theory), places=10)
        self.assertTrue(r['cip']['withinTolerance'])
        c = config()
        c['quote']['forwardOutright'] = '99.2'
        self.assertFalse(carry_trade(c)['cip']['withinTolerance'])

    def test_expected_carry_separates_deposit_and_funding(self):
        r = carry_trade(config())
        expected = N * RB * TB * S0 - N * S0 * RQ * TQ
        self.assertAlmostEqual(r['expected']['carryQuote'], float(expected), places=6)
        self.assertAlmostEqual(r['expected']['carryQuote'], 982876.7123287671, places=6)
        self.assertGreater(r['expected']['forwardImpliedCarryBps'], 0)
        self.assertEqual(r['leverage'], 4.0)

    def test_realised_path_currency_conversion_identity(self):
        r = carry_trade(config())['realised']
        deposit = N * RB * F(31, 365) + N * RB * F(59, 365)
        total = (N + deposit) * 99 - N * S0 - N * S0 * RQ * F(31, 360) - N * S0 * RQ * F(59, 360)
        self.assertAlmostEqual(r['totalNetPnl'], float(total), places=6)
        self.assertAlmostEqual(r['totalNetPnl'], -29452.054794520547, places=6)
        self.assertEqual(r['decompositionResidual'], {'numerator': '0', 'denominator': '1'})
        self.assertAlmostEqual(r['accruedCarry'] - r['fundingCost'] + r['markToMarket'], r['totalNetPnl'], places=6)
        self.assertEqual(r['totalNetPnlMinor'], '-29452')
        # Day one is a gain (spot 100 -> 101); the path then falls, so drawdown exceeds the final loss.
        self.assertGreater(r['maxDrawdown'], -r['totalNetPnl'])

    def test_hedged_case_pays_basis_and_cost_not_free(self):
        r = carry_trade(config())
        theory = S0 * (1 + RQ * TQ) / (1 + RB * TB)
        expected = N * (1 + RB * TB) * (F('99.028275') - theory) - N * S0 * 2 / 10000
        self.assertAlmostEqual(r['hedged']['netPnl'], float(expected), places=6)
        self.assertLess(r['hedged']['netPnl'], 0)
        self.assertLess(abs(r['hedged']['netPnl']), abs(r['expected']['carryQuote']))

    def test_preregistered_stress_scenarios_and_tail(self):
        r = carry_trade(config())
        crash = r['scenarios'][0]
        carry = N * RB * TB * 90 - N * S0 * F(3, 100) * TQ
        self.assertAlmostEqual(crash['carry'], float(carry), places=6)
        self.assertAlmostEqual(crash['markToMarket'], -10_000_000, places=6)
        self.assertAlmostEqual(crash['netPnl'], float(carry) - 10_000_000, places=6)
        self.assertAlmostEqual(crash['tailLossAtDeclaredZ'], 1e8 * 0.12 * math.sqrt(0.25) * 3 * 2.326, places=4)
        self.assertLess(crash['netReturn'], -0.38)

    def test_stale_quote_leverage_bound_invalid_and_proof(self):
        c = config()
        c['quote']['quotedOn'] = '2025-12-29'
        self.assertEqual(carry_trade(c)['computationStatus'], 'unavailable_stale_quote')
        c = config()
        c['position']['maxLeverage'] = '3'
        self.assertEqual(carry_trade(c)['computationStatus'], 'infeasible_leverage')
        for mutate in (lambda c: c['marks'].reverse(), lambda c: c['dayCounts'].update(base='30/360'),
                       lambda c: c['pair'].update(quote='AUD'), lambda c: c['quote'].update(spot='0'),
                       lambda c: c['marks'][1].update(date='2026-05-01')):
            c = config()
            mutate(c)
            with self.assertRaises(NumericalError):
                carry_trade(c)
        c = config()
        before = copy.deepcopy(c)
        carry_trade(c)
        self.assertEqual(c, before)
        c['requestedAssurance'] = 'proof_required'
        self.assertEqual(carry_trade(c)['code'], 'UNSUPPORTED_CAPABILITY')

    def test_independent_versioned_reference_outputs(self):
        spec = json.loads(Path(__file__).with_name('reference_studies').joinpath('carry-trade-2026-12-04-inputs.json').read_text())
        self.assertEqual(len(execute(spec)), len(spec['cases']))
        self.assertEqual(len(replay('carry-trade-2026-12-04')), len(spec['cases']))


if __name__ == '__main__':
    unittest.main()
