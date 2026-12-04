import copy
import json
import unittest
from datetime import date
from fractions import Fraction as F
from pathlib import Path
from gefi_quant.fixed_income_arb import fixed_income_arb, bond_state, dirty_price, days360, _bond
from gefi_quant.cash import NumericalError
from reference_study import execute, replay


def mark(d, ya='0.046', yb='0.045', repo='0.04', rrepo='0.038', ha='0.02', hb='0.02'):
    return {'date': d, 'longYield': ya, 'shortYield': yb, 'repoRate': repo, 'reverseRepoRate': rrepo,
            'longHaircut': ha, 'shortHaircut': hb}


def config():
    return {'long': {'id': 'cheap_2036', 'couponRate': '0.045', 'frequency': 2, 'maturity': '2036-02-15', 'dayCount': '30/360'},
            'short': {'id': 'rich_2035', 'couponRate': '0.0425', 'frequency': 2, 'maturity': '2035-11-15', 'dayCount': 'ACT/ACT_ICMA'},
            'settlement': '2026-03-02',
            'entry': {'longFace': '10000000', 'longYield': '0.046', 'shortYield': '0.045', 'repoRate': '0.04',
                      'reverseRepoRate': '0.038', 'longHaircut': '0.02', 'shortHaircut': '0.02', 'targetSpreadBps': '2'},
            'hedgeLotFace': '100000', 'costs': {'entryBpsOfPrice': '1', 'exitBpsOfPrice': '1'},
            'paths': [{'id': 'convergence', 'marks': [mark('2026-04-01', '0.0455', '0.0450'), mark('2026-06-01', '0.0451', '0.0450')]},
                      {'id': 'liquidity_widening', 'marks': [mark('2026-04-01', '0.0470', '0.0450', ha='0.05'),
                                                             mark('2026-06-01', '0.0490', '0.0450', ha='0.08')]},
                      {'id': 'funding_disruption', 'marks': [mark('2026-04-01', repo='0.09'), mark('2026-06-01', repo='0.09')]},
                      {'id': 'parallel_rally', 'marks': [mark('2026-06-01', '0.0410', '0.0400')]},
                      {'id': 'curve_twist', 'marks': [mark('2026-06-01', '0.0480', '0.0440')]},
                      {'id': 'unchanged', 'marks': [mark('2026-06-01')]}],
            'requestedAssurance': 'none'}


def bond(c):
    return _bond(c, 'b')


class FixedIncomeArbTests(unittest.TestCase):
    def test_exact_accrued_interest_hand_references(self):
        b = bond({'id': 'x', 'couponRate': '0.06', 'frequency': 2, 'maturity': '2031-05-15', 'dayCount': '30/360'})
        s = bond_state(b, date(2026, 8, 1))
        self.assertEqual((s['previousCoupon'], s['futureCoupons'][0]), (date(2026, 5, 15), date(2026, 11, 15)))
        self.assertEqual(s['accruedPer100'], F(19, 15))          # 3 * 76/180
        b['dayCount'] = 'ACT/ACT_ICMA'
        self.assertEqual(bond_state(b, date(2026, 8, 1))['accruedPer100'], F(117, 92))  # 3 * 78/184
        self.assertEqual(days360(date(2026, 1, 31), date(2026, 3, 31)), 60)
        self.assertEqual(days360(date(2026, 2, 28), date(2026, 3, 31)), 33)
        self.assertEqual(bond_state(b, date(2026, 5, 15))['accruedPer100'], 0)

    def test_par_bond_on_coupon_date_and_clean_dirty_identity(self):
        b = bond({'id': 'x', 'couponRate': '0.06', 'frequency': 2, 'maturity': '2031-05-15', 'dayCount': '30/360'})
        self.assertAlmostEqual(dirty_price(b, date(2026, 5, 15), 0.06), 100.0, places=10)
        r = fixed_income_arb(config())
        for leg in r['legs'].values():
            acc = F(int(leg['accruedPer100']['numerator']), int(leg['accruedPer100']['denominator']))
            self.assertAlmostEqual(leg['cleanPrice'] + float(acc), leg['dirtyPrice'], places=12)

    def test_dv01_neutral_hedge_units_and_cash_flow_signs(self):
        r = fixed_income_arb(config())
        long, short = r['legs']['long'], r['legs']['short']
        self.assertAlmostEqual(short['exactHedgeFace'], 1e7 * long['dv01Per100'] / short['dv01Per100'], places=6)
        self.assertEqual(short['face'], short['lots'] * 100000)
        self.assertLessEqual(abs(short['face'] - short['exactHedgeFace']), 50000)
        self.assertLessEqual(abs(r['hedge']['residualDv01']), 50000 * short['dv01Per100'] / 100 + 1e-9)
        flows = r['paths'][0]['cashFlows']
        # Long pays Feb/Aug (next 08-15, after the path); the short leg pays its 05-15 coupon: 4.25%/2 per 100 face.
        self.assertEqual(flows, [{'date': '2026-05-15', 'leg': 'short', 'amount': -short['face'] * 2.125 / 100}])
        for p in r['paths']:
            for f in p['cashFlows']:
                self.assertEqual(f['amount'] > 0, f['leg'] == 'long')

    def test_paths_convergence_widening_funding_and_margin(self):
        r = fixed_income_arb(config())
        by = {p['id']: p for p in r['paths']}
        self.assertAlmostEqual(r['entrySpreadBps'], 10, places=9)
        self.assertEqual(by['convergence']['convergence'], 'converged')
        self.assertGreater(by['convergence']['netOutcome'], by['unchanged']['netOutcome'])
        w = by['liquidity_widening']
        self.assertEqual(w['convergence'], 'non_convergence_widened')
        self.assertLess(w['netOutcome'], 0)
        # Long haircut 2% -> 8% (short stays 2%): margin roughly 0.8m + 0.2m against 0.4m at entry.
        self.assertGreater(w['peakMarginDemand'], r['initialMarginDemand'] * 2)
        self.assertGreater(w['marks'][-1]['marginCall'], 0)
        self.assertGreater(w['maxDrawdown'], 0)
        f = by['funding_disruption']
        self.assertLess(f['decomposition']['repoFinancing'], by['unchanged']['decomposition']['repoFinancing'])
        self.assertEqual(f['convergence'], 'non_convergence_partial')
        # A parallel 50bp rally on a DV01-neutral book leaves only residual (convexity, lot rounding) risk:
        # versus the unchanged path, price + coupon P&L moves by under 1% of the unhedged 50bp move.
        move = lambda p: p['decomposition']['dirtyPriceChange'] + p['decomposition']['couponCarry']
        unhedged = 1e7 * r['legs']['long']['dv01Per100'] / 100 * 50
        self.assertLess(abs(move(by['parallel_rally']) - move(by['unchanged'])), 0.01 * unhedged)
        # A twist (long end +20bp, short end -10bp) is a 30bp spread widening the hedge does not cover.
        self.assertLess(move(by['curve_twist']) - move(by['unchanged']), -0.5 * 1e7 * r['legs']['long']['dv01Per100'] / 100 * 30)
        self.assertEqual(by['curve_twist']['convergence'], 'non_convergence_widened')
        for p in r['paths']:
            d = p['decomposition']
            self.assertAlmostEqual(p['netOutcome'], sum(d.values()), places=6)

    def test_coupon_crossing_is_continuous_after_coupon_cash(self):
        c = config()
        c['paths'] = [{'id': 'around_coupon', 'marks': [mark('2026-08-14'), mark('2026-08-16')]}]
        p = fixed_income_arb(c)['paths'][0]
        before, after = p['marks']
        self.assertEqual([(f['date'], f['leg']) for f in p['cashFlows']], [('2026-05-15', 'short'), ('2026-08-15', 'long')])
        self.assertAlmostEqual(p['cashFlows'][1]['amount'], 1e7 * 0.0225, places=6)
        # The long dirty price drops by the coupon; adding coupon cash keeps P&L continuous.
        self.assertGreater(before['dirtyLong'] - after['dirtyLong'], 2.2)
        self.assertLess(abs(after['cumulativePnl'] - before['cumulativePnl']), 1e7 * 0.0002)

    def test_invalid_inputs_proof_and_immutability(self):
        for mutate in (lambda c: c['long'].update(dayCount='ACT/365F'), lambda c: c['long'].update(frequency=3),
                       lambda c: c['paths'][0]['marks'].reverse(), lambda c: c['entry'].update(longHaircut='1'),
                       lambda c: c.update(settlement='2036-03-01')):
            c = config()
            mutate(c)
            with self.assertRaises(NumericalError):
                fixed_income_arb(c)
        c = config()
        before = copy.deepcopy(c)
        fixed_income_arb(c)
        self.assertEqual(c, before)
        c['requestedAssurance'] = 'proof_required'
        self.assertEqual(fixed_income_arb(c)['code'], 'UNSUPPORTED_CAPABILITY')

    def test_independent_versioned_reference_outputs(self):
        spec = json.loads(Path(__file__).with_name('reference_studies').joinpath('fixed-income-arb-2026-12-04-inputs.json').read_text())
        self.assertEqual(len(execute(spec)), len(spec['cases']))
        self.assertEqual(len(replay('fixed-income-arb-2026-12-04')), len(spec['cases']))


if __name__ == '__main__':
    unittest.main()
