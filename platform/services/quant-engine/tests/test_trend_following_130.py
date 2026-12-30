"""trend-following-1.3.0 (#163): its hand-calculated study, and the rule that rounding must not decide. Made-up prices only."""
import copy
import json
import unittest
from pathlib import Path

from gefi_quant.cash import NumericalError
from gefi_quant.trend_following_120 import trend_following as trend_120
from gefi_quant.trend_following_130 import trend_following
from reference_study import execute

SPEC = json.loads((Path(__file__).parent / 'reference_studies/trend-following-130-2026-12-29-inputs.json').read_text())
CASES = {case['id']: case['input'] for case in SPEC['cases']}


def rule(slow):
    return {'rule': 'time_series_momentum', 'fastBars': 1, 'slowBars': slow}


def request(closes, candidates, test):
    """One fold that trains on the bars between the first and the two dates of `test`."""
    c = copy.deepcopy(CASES['equal_rules_take_the_first_in_the_list'])
    row = c['bars'][0]
    c['bars'] = [{**row, 'date': f'2026-03-{i + 2:02d}', 'close': close} for i, close in enumerate(closes)]
    c['decisionDate'] = c['bars'][-1]['date']
    c['walkForward'].update(candidates=[rule(n) for n in candidates],
                            folds=[{'id': 'one', 'trainStart': '2026-03-03', 'trainEnd': '2026-03-03', 'testStart': test[0], 'testEnd': test[1]}])
    return c


class TrendFollowing130(unittest.TestCase):
    def test_every_hand_check_holds(self):
        self.assertEqual(len(execute(SPEC)), 14)

    def test_the_earlier_version_took_the_second_of_two_equal_rules(self):
        c = CASES['equal_rules_take_the_first_in_the_list']
        chosen = [run(copy.deepcopy(c))['walkForward']['folds'][0]['selected']['slowBars'] for run in (trend_120, trend_following)]
        self.assertEqual(chosen, [2, 1])

    def test_a_better_rule_later_in_the_list_is_taken(self):
        c = copy.deepcopy(CASES['rules_are_chosen_on_earlier_days'])
        c['walkForward']['candidates'].reverse()
        folds = trend_following(c)['walkForward']['folds']
        self.assertEqual([fold['selected']['slowBars'] for fold in folds], [1, 2, 1])

    def test_the_test_period_uses_the_selected_rule(self):
        # On 5 March 99 rises to 108.9: one day back is long and two days back is short. On 7 March 99 falls to 89.1: one day
        # back is short and gains 10 percent. Two days back holds nothing, because the price of 6 March is that of 4 March.
        c = request(['100', '90', '99', '108.9', '99', '89.1'], [2, 1], ('2026-03-07', '2026-03-07'))
        c['walkForward']['folds'][0].update(trainStart='2026-03-05', trainEnd='2026-03-05')
        fold = trend_following(c)['walkForward']['folds'][0]
        self.assertEqual((fold['selected']['slowBars'], fold['trainNetReturn'], fold['testNetReturn']), (1, '0.100000000000', '0.100000000000'))

    def test_only_the_selection_differs_from_the_earlier_version(self):
        for name in ('long_after_a_rise', 'a_change_of_contract_trades_twice', 'an_old_price_is_marked', 'rules_are_chosen_on_earlier_days'):
            with self.subTest(case=name):
                new, old = trend_following(copy.deepcopy(CASES[name])), trend_120(copy.deepcopy(CASES[name]))
                self.assertEqual((new.pop('modelVersion'), old.pop('modelVersion')), ('trend-following-1.3.0', 'trend-following-1.2.0'))
                for out in (new, old):
                    out['walkForward'].pop('selectionTolerance', None)
                self.assertEqual(new, old)

    def test_a_flat_test_result_is_no_loss(self):
        # Long from the high to the low and back, so the exact result is zero. What rounding leaves over made it a loss before.
        for high, low in ((6, 2), (7, 3), (9, 4), (11, 3)):
            c = request([str(v) for v in (1, 1, high, low, high)], [2], ('2026-03-05', '2026-03-06'))
            c['exposurePolicy'] = 'long_only_unit'
            with self.subTest(high=high, low=low):
                before, now = (run(copy.deepcopy(c))['walkForward']['folds'][0] for run in (trend_120, trend_following))
                self.assertEqual((before['testNetReturn'], before['testOutcome']), ('0.000000000000', 'loss'))
                self.assertEqual((now['testNetReturn'], now['testOutcome']), ('0.000000000000', 'gain_or_flat'))

    def test_refusals(self):
        good = CASES['rules_are_chosen_on_earlier_days']

        def refused(code, change):
            c = copy.deepcopy(good)
            change(c['walkForward'])
            with self.subTest(code=code), self.assertRaises(NumericalError) as raised:
                trend_following(c)
            self.assertEqual(raised.exception.code, code)
        refused('INPUT_FIELDS', lambda wf: wf.update(extra=1))
        refused('SELECTION_CRITERION', lambda wf: wf.update(selectionCriterion='best_test_return'))
        for n in (0, 21):
            refused('CANDIDATE_LIMIT', lambda wf: wf.update(candidates=[rule(1)] * n))
            refused('FOLD_LIMIT', lambda wf: wf.update(folds=wf['folds'][:1] * n))
        refused('INPUT_FIELDS', lambda wf: wf['folds'][0].pop('testEnd'))
        refused('FOLD_OVERLAP_OR_ORDER', lambda wf: wf['folds'][0].update(testStart=wf['folds'][0]['trainEnd']))
        refused('FOLD_OVERLAP_OR_ORDER', lambda wf: wf['folds'][0].update(trainStart='2026-03-06'))
        refused('FOLD_OVERLAP_OR_ORDER', lambda wf: wf['folds'][0].update(testEnd='2026-03-05'))
        refused('EMPTY_TRAIN_WINDOW', lambda wf: wf['folds'][0].update(trainStart='2026-01-01', trainEnd='2026-01-02'))

    def test_limits_that_are_allowed(self):
        c = copy.deepcopy(CASES['rules_are_chosen_on_earlier_days'])
        c['walkForward'].update(candidates=[rule(1)] * 20, folds=c['walkForward']['folds'][:1] * 20)
        self.assertEqual(trend_following(c)['walkForward']['foldsRetainedIncludingLosses'], 20)

    def test_proof_is_refused_under_this_version(self):
        out = trend_following({**CASES['long_after_a_rise'], 'requestedAssurance': 'proof_required'})
        self.assertEqual((out['computationStatus'], out['modelVersion']), ('blocked', 'trend-following-1.3.0'))


if __name__ == '__main__':
    unittest.main()
