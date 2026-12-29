"""cross-sectional-reversion-1.2.0 (#164): its hand-calculated study, and what differs from 1.1.0. Made-up returns only."""
import copy
from fractions import Fraction as F
import json
import unittest
from pathlib import Path
from unittest.mock import patch

from gefi_quant import cross_sectional_reversion_120 as module
from gefi_quant.cash import NumericalError
from gefi_quant.cross_sectional_reversion_110 import cross_sectional_reversion as reversion_110
from gefi_quant.cross_sectional_reversion_120 import cross_sectional_reversion
from reference_study import execute
from test_cross_sectional_reversion import config, pair_panel, synthetic

SPEC = json.loads((Path(__file__).parent / 'reference_studies/cross-sectional-reversion-120-2026-12-29-inputs.json').read_text())
CASES = {case['id']: case['input'] for case in SPEC['cases']}
WALK = {'candidates': [{'lookbackDates': k, 'holdingDates': h} for k in (1, 3) for h in (1, 3)], 'folds': [{'id': 'one', 'trainEndIndex': 20, 'testEndIndex': 39}]}


def both(name):
    return reversion_110(copy.deepcopy(CASES[name])), cross_sectional_reversion(copy.deepcopy(CASES[name]))


def shared(out):
    """What 1.1.0 also reports."""
    out = {k: v for k, v in out.items() if k not in ('modelVersion', 'shortRule')}
    out['dated'] = [{k: v for k, v in row.items() if k != 'notBorrowable'} for row in out['dated']]
    out['walkForward'] = {k: v for k, v in out['walkForward'].items() if k != 'selectionTolerance'}
    return out


class CrossSectionalReversion120(unittest.TestCase):
    def test_every_hand_check_holds(self):
        self.assertEqual(len(execute(SPEC)), 11)

    def test_earlier_versions_sold_what_could_not_be_borrowed(self):
        old, new = both('not_borrowable_on_the_trade_date')
        self.assertEqual([out['dated'][2]['researchEquity'] for out in (old, new)], ['0.945000000000', '1.000000000000'])
        old, new = both('training_without_impossible_shorts')
        self.assertEqual([out['walkForward']['folds'][0]['selected']['lookbackDates'] for out in (old, new)], [2, 1])

    def test_nothing_else_changes(self):
        for change in ({}, {'signalToTradeLagDates': 3}, {'holdingDates': 7}):
            c = config(synthetic(40, 3, unborrowable={'S1_0'}), **{'lookbackDates': 3, 'holdingDates': 2, 'costBpsPerUnitTurnover': 5, 'borrowFeeBpsPerDate': 1, 'walkForward': WALK, **change})
            self.assertEqual(shared(cross_sectional_reversion(c)), shared(reversion_110(c)))
        # A delisting inside a holding period, a day without any difference, and factor numbers that some names lack.
        panel = synthetic(30, 6, groups=1, per_group=5)
        for snap in panel[13:]:
            snap['assets'].pop(0)
        panel[12]['assets'][0].update(status='delisted', returnSincePrior='-0.4')
        for asset in panel[5]['assets']:
            asset['returnSincePrior'] = '0'
        for snap in panel:
            snap['assets'][-1]['factorLoadings'] = {'size': '1'}
        c = config(panel, lookbackDates=1, holdingDates=4, costBpsPerUnitTurnover=5, borrowFeeBpsPerDate=1, walkForward=None)
        new = cross_sectional_reversion(c)
        self.assertEqual(shared(new), shared(reversion_110(c)))
        self.assertEqual((new['modelVersion'], [row['rankIc'] is None for row in new['rebalances']][:3]), ('cross-sectional-reversion-1.2.0', [False, True, False]))
        c = config(pair_panel(120, 1, 0.8), halfLife={'minimumObservations': 100, 'tStatisticThreshold': '-3.5'})
        self.assertEqual(shared(cross_sectional_reversion(c)), shared(reversion_110(c)))

    def test_no_short_grows_without_a_borrow(self):
        panel = synthetic(60, 8, groups=2, per_group=4)
        for t, snap in enumerate(panel):
            for k, asset in enumerate(snap['assets']):
                asset['borrowable'] = (t + k) % 3 > 0
        c = config(panel, lookbackDates=2, holdingDates=3, costBpsPerUnitTurnover=10, borrowFeeBpsPerDate=2)
        when, rows = module.base._panel(c)
        _, steps, _, _ = module._simulate(c, when, rows, 2, 3)
        short, refused = set(), 0
        for t, step in enumerate(steps):
            opened = {a for a, w in step['target'].items() if w < 0 and a not in step['blocked']}
            self.assertTrue(all(rows[t][a]['borrowable'] for a in opened))
            for a in step['scarce']:
                self.assertFalse(rows[t][a]['borrowable'])
                self.assertEqual(a in step['blocked'], a in short)
                refused += 1
            short = opened | {a for a in short if a in step['blocked']}
        self.assertGreater(refused, 20)

    def test_a_name_that_was_never_held_needs_no_return(self):
        for off in ({'status': 'unavailable'}, {'borrowable': False}, None):
            c = copy.deepcopy(CASES['always_borrowable'])
            if off is None:
                c['panel'][2]['assets'].pop(0)
            else:
                c['panel'][2]['assets'][0].update(off)
            c['panel'][3]['assets'][0]['returnSincePrior'] = None
            out = cross_sectional_reversion(c)
            self.assertEqual((out['dated'][2]['researchEquity'], out['dated'][3]['netExposure']), ('1.000000000000', '0.000000000000'))
            self.assertEqual((out['dated'][2]['notTraded'], out['dated'][2]['notBorrowable']), ([], ['A']) if off == {'borrowable': False} else (['A'], []))
            with self.assertRaises(NumericalError) as caught:
                reversion_110(c)
            self.assertEqual(caught.exception.code, 'HELD_RETURN_MISSING')

    def test_a_short_that_is_kept_is_not_a_name_without_trading(self):
        out = cross_sectional_reversion(copy.deepcopy(CASES['an_existing_short_is_not_enlarged_or_reduced']))
        self.assertEqual((out['dated'][3]['notTraded'], out['dated'][3]['notBorrowable']), ([], ['A']))

    def test_a_delisted_short_is_gone(self):
        c = copy.deepcopy(CASES['always_borrowable'])
        c['panel'][3]['assets'][0].update(status='delisted')
        for snap in c['panel'][4:]:
            snap['assets'].pop(0)
        out = cross_sectional_reversion(c)
        self.assertEqual((out['dated'][2]['delisted'], out['dated'][3]['notTraded'], out['dated'][3]['netExposure']), (['A'], [], '0.500000000000'))

    def test_the_first_of_equal_candidates_is_selected(self):
        c = config(synthetic(40, 3), lookbackDates=3, holdingDates=2, walkForward=WALK)
        real, returns = module._simulate, {(1, 1): F(1, 3) - F(1, 10 ** 11), (1, 3): F(1, 3), (3, 1): F(1, 3) + F(1, 10 ** 29), (3, 3): F(1, 4)}

        def simulated(request, when, rows, lookback, hold):
            formed, steps, acc, changed = real(request, when, rows, lookback, hold)
            return formed, steps, {**acc, 'netReturn': returns.get((lookback, hold), F(0))}, changed
        with patch.object(module, '_simulate', simulated):
            fold = cross_sectional_reversion(c)['walkForward']['folds'][0]
        self.assertEqual((fold['selected'], fold['trainNetReturn']), ({'lookbackDates': 1, 'holdingDates': 3}, '0.333333333333'))

    def test_walk_forward_does_not_see_later_dates_and_has_limits(self):
        c = config(synthetic(40, 3), lookbackDates=3, holdingDates=2, costBpsPerUnitTurnover=5, walkForward=WALK)
        fold = cross_sectional_reversion(c)['walkForward']['folds'][0]
        later = copy.deepcopy(c)
        for snap in later['panel'][21:]:
            for k, asset in enumerate(snap['assets']):
                asset['returnSincePrior'] = '0.03' if k % 2 else '-0.02'
        other = cross_sectional_reversion(later)['walkForward']['folds'][0]
        self.assertEqual((fold['selected'], fold['trainNetReturn']), (other['selected'], other['trainNetReturn']))
        self.assertNotEqual(fold['testNetReturn'], other['testNetReturn'])
        for change, code in (({'walkForward': {**WALK, 'candidates': WALK['candidates'] * 4}}, 'CANDIDATE_LIMIT'), ({'walkForward': {**WALK, 'folds': WALK['folds'] * 13}}, 'FOLD_LIMIT'), ({'neutralisation': 'none'}, 'NEUTRALISATION_POLICY')):
            with self.assertRaises(NumericalError) as caught:
                cross_sectional_reversion({**c, **change})
            self.assertEqual(caught.exception.code, code)

    def test_the_request_is_not_changed(self):
        for case in CASES.values():
            kept = copy.deepcopy(case)
            try:
                cross_sectional_reversion(case)
            except NumericalError:
                pass
            self.assertEqual(case, kept)


if __name__ == '__main__':
    unittest.main()
