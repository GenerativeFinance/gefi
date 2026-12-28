import copy
from fractions import Fraction
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.growth_equity_exit import growth_equity_exit_scenarios
from gefi_quant.growth_equity_sensitivity import growth_equity_sensitivity

EXIT = json.loads((Path(__file__).parents[1] / 'declarations/growth-equity-exit-1.0.0-example.json').read_text())['input']


def config():
    """The published exit example's base case: 1,000 revenue, 20% growth, 20% margin, 5x, net bridge -100, 200 invested."""
    case = copy.deepcopy(EXIT['cases']['base']); case.pop('weightPpm')
    return {'entry': copy.deepcopy(EXIT['entry']), 'openingRevenueMinor': '1000', 'case': case, 'requestedAssurance': 'none',
            'shifts': {'growthPerStepPpm': [-200_000, 300_000], 'ebitdaMarginPpm': [-250_000, 100_000], 'exitDateDays': [-365, 366]}}


def exact(v):
    return Fraction(int(v['numerator']), int(v['denominator']))


class OneFactorTests(unittest.TestCase):
    def test_hand_worked_rows(self):
        r = growth_equity_sensitivity(config()); g = r['oneFactorChanges']
        self.assertEqual((r['base']['exitRevenueMinor'], r['base']['signedEquityMinor'], exact(r['base']['investorMoic'])), ('1200', '1100', 1))
        # Growth 0%: 1,000*20%*5-100 = 900. Growth 50%: 1,500*20%*5-100 = 1,400; converting takes 20/120 of it, 233 of 200.
        self.assertEqual([x['signedEquityMinor'] for x in g['growthPerStepPpm']], ['900', '1400'])
        self.assertEqual([x['investorExitProceedsMinor'] for x in g['growthPerStepPpm']], ['200', '233'])
        self.assertEqual(exact(g['growthPerStepPpm'][1]['moicChangeFromBase']), Fraction(33, 200))
        # Margin 30%: 1,200*30%*5-100 = 1,700, of which 283. Margin -5% has no value under a multiple.
        self.assertEqual((g['ebitdaMarginPpm'][1]['signedEquityMinor'], g['ebitdaMarginPpm'][1]['investorExitProceedsMinor']), ('1700', '283'))
        self.assertEqual((g['ebitdaMarginPpm'][0]['status'], g['ebitdaMarginPpm'][0]['investorMoic'], g['ebitdaMarginPpm'][0]['moicChangeFromBase']),
                         ('unavailable_negative_ebitda', None, None))

    def test_exit_timing_moves_only_the_date_and_annual_return(self):
        c = config(); c['case']['ebitdaMarginPpm'] = 300_000
        r = growth_equity_sensitivity(c); early, late = r['oneFactorChanges']['exitDateDays']
        self.assertEqual((early['exitDate'], r['base']['exitDate'], late['exitDate']), ('2027-01-01', '2028-01-01', '2029-01-01'))
        self.assertEqual({x['investorExitProceedsMinor'] for x in (early, r['base'], late)}, {'283'})
        self.assertEqual({exact(x['moicChangeFromBase']) for x in (early, late)}, {0})
        self.assertNotEqual(early['investorIrr'], late['investorIrr'])

    def test_every_row_equals_the_exit_producer_with_that_one_input(self):
        c = config(); r = growth_equity_sensitivity(c)
        for factor, rows in r['oneFactorChanges'].items():
            for row in rows:
                changed = copy.deepcopy(EXIT); case = changed['cases']['base']
                if factor == 'growthPerStepPpm': case['revenueSteps'][0][factor] += row['change']
                elif factor == 'ebitdaMarginPpm': case[factor] += row['change']
                else: case['revenueSteps'][0]['asOfDate'] = row['exitDate']
                expected = growth_equity_exit_scenarios(changed)['cases']['base']
                with self.subTest(factor=factor, change=row['change']):
                    self.assertEqual((row['status'], row['exitEbitdaMinorExact'], row['exitDate']),
                                     (expected['status'], expected['exitEbitdaMinorExact'], expected['exitDate']))
                    if expected['transaction']:
                        self.assertEqual((row['investorMoic'], row['investorIrr']),
                                         (expected['transaction']['investorMoic'], expected['transaction']['investorIrr']))

    def test_blocked_funding_gives_no_return(self):
        c = config(); c['entry']['issuerFeesMinor'] = '1000'
        r = growth_equity_sensitivity(c)
        self.assertEqual((r['base']['status'], r['base']['investorMoic']), ('blocked_issuer_funding', None))
        self.assertTrue(all(x['moicChangeFromBase'] is None for rows in r['oneFactorChanges'].values() for x in rows))

    def test_typed_refusals_and_unchanged_input(self):
        def shift(k, v): return lambda c: c['shifts'].update({k: v})
        cases = [('SENSITIVITY_GRID_ORDER', shift('ebitdaMarginPpm', [2, 1])), ('SENSITIVITY_GRID_ORDER', shift('ebitdaMarginPpm', [1, 1])),
                 ('SENSITIVITY_GRID_ORDER', shift('exitDateDays', [0])), ('SENSITIVITY_GRID_LIMIT', shift('growthPerStepPpm', [])),
                 ('OPERATING_DATE_ORDER', shift('exitDateDays', [-730])), ('INVALID_INTEGER', shift('growthPerStepPpm', [900_000])),
                 ('INPUT_FIELDS', lambda c: c['shifts'].pop('exitDateDays')), ('INPUT_FIELDS', lambda c: c['case'].update(weightPpm=1)),
                 ('EXIT_ASSUMPTIONS_MUST_BE_SCOPED_TO_CASE', lambda c: c['entry'].update(exitDate='2028-01-01'))]
        for code, change in cases:
            c = config(); change(c)
            with self.subTest(code=code), self.assertRaises(NumericalError) as caught:
                growth_equity_sensitivity(c)
            self.assertEqual(caught.exception.code, code)
        c = config(); before = copy.deepcopy(c); growth_equity_sensitivity(c)
        self.assertEqual(c, before)
        c['requestedAssurance'] = 'proof_required'
        self.assertEqual(growth_equity_sensitivity(c)['computationStatus'], 'blocked')


if __name__ == '__main__':
    unittest.main()
