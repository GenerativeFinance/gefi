"""GF-M54: the registered outcome, a small case by hand, and a wrong engine that each criterion must catch."""
from copy import deepcopy
from fractions import Fraction as F
import json
from pathlib import Path
import unittest
from unittest.mock import patch

from gefi_quant.cash import NumericalError
from gefi_quant.reversal_detector_110 import reversal_detector as detector_110
from gefi_quant.reversal_detector_120 import reversal_detector
from gfm_measures import gf_m54 as m
from wrong_engine import WrongEngineCase, changed, refused_as_other

STUDY = json.loads((Path(__file__).parents[2] / 'services/quant-engine/tests/reference_studies/reversal-detector-120-2026-12-29-inputs.json').read_text())
CASES = {case['id']: case['input'] for case in STUDY['cases']}
OWN, ANSWERED, recomputed = {}, {}, m.recomputed


def once(kept, function, data):
    key = json.dumps(data, sort_keys=True)
    if key not in kept:
        kept[key] = function(data)
    return deepcopy(kept[key])


def answer(data):
    try:
        return reversal_detector(data)
    except NumericalError as error:
        return {'errorCode': error.code, 'field': error.field}


def scored(edit):
    """a fault in answers that give scores"""
    return changed(lambda data, out: edit(data, out) if out['computationStatus'] == 'computed_provisional' else None)


def answer_to(change):
    """the engine answers another question than the one it was asked"""
    def corrupt(data, out):
        if 'errorCode' in out:
            return out
        other = deepcopy(data)
        change(other)
        return once(ANSWERED, answer, other)
    return corrupt


class GfM54Tests(WrongEngineCase):
    EXPERIMENT = 'GF-M54'

    def setUp(self):
        # The right answer is the same for every fault, so it is calculated once.
        keep = patch.object(m, 'recomputed', lambda data: once(OWN, recomputed, data))
        keep.start()
        self.addCleanup(keep.stop)

    def test_registered_outcome(self):
        self.passes(5218, reference_check_agreement=85, computed_executions=977, unscored_executions=326, turning_point_count=6581, matched_signal_count=929, market_precision=None, realised_net_return=None)

    def test_turns_by_hand(self):
        prices = [F(p) for p in ('112', '111', '110', '121', '120', '108.9')]
        self.assertEqual([(t['bar'], t['direction'], t['confirmationBar']) for t in m.turning(prices, F('0.1'), 2, 2)], [(2, 'bottom', 3), (3, 'top', 5)])
        # One later day is too few for the second one. A price above the top ends the search.
        self.assertEqual([t['bar'] for t in m.turning(prices, F('0.1'), 2, 1)], [2])
        self.assertEqual(m.turning([F(v) for v in (1, 2, 3, 1)], F('0.5'), 1, 3), [{'bar': 2, 'direction': 'top', 'confirmationBar': 3, 'targetWindow': [1, 5]}])

    def test_periods_by_hand(self):
        rows, kept, window, both, overlap = m.periods(CASES['turns_of_exactly_ten_percent'])
        self.assertEqual((kept, window['firstBar'], window['lastBar'], both, overlap), ({'train': [2, 3, 4, 5], 'test': [10, 11, 12, 13]}, 2, 13, True, 0))
        near = deepcopy(CASES['turns_of_exactly_ten_percent'])
        near['partitions'] = [{'id': 'test', 'role': 'test', 'start': 2, 'end': 4}, {'id': 'train', 'role': 'train', 'start': 4, 'end': 14}]
        near['embargoBars'] = 6
        # The window of day 3 ends on day 5 and that of day 7 starts on it. Six days after day 3 end on day 9.
        rows, kept, *_ = m.periods(near)
        self.assertEqual((kept['train'], rows[1]['purgedBars'], rows[1]['embargoedBars']), ([10, 11, 12, 13], 4, 2))

    def test_the_earlier_version_fails(self):
        def older(data, out):
            return out if 'errorCode' in out else detector_110(data)
        self.fails(older, 'turn-mismatch-count', 'base-rate-mismatch-count', 'match-mismatch-count', 'partition-order-dependence-count')

    def test_another_status(self):
        self.fails(changed(lambda _, out: out.update(computationStatus='computed') if out['computationStatus'] == 'abstained_insufficient_data' else None), 'status-mismatch-count')

    def test_a_move_that_is_a_little_larger(self):
        self.fails(answer_to(lambda data: data['event'].update(minimumMove=m.text(F(data['event']['minimumMove']) + F(1, 10 ** 9)))), 'turn-mismatch-count')

    def test_a_turn_that_is_confirmed_later(self):
        self.fails(scored(lambda _, out: [row.update(confirmationBar=row['confirmationBar'] + 1) for row in out['labels'][:1]]), 'turn-mismatch-count')

    def test_no_embargo(self):
        self.fails(answer_to(lambda data: data.update(embargoBars=0)), 'partition-mismatch-count', 'base-rate-mismatch-count')

    def test_training_days_that_see_the_test(self):
        periods = m.periods

        def careless(data):
            rows, kept, window, both, _ = periods(data)
            return rows, kept, window, both, 1
        with patch.object(m, 'recomputed', recomputed), patch.object(m, 'periods', careless):
            self.fails(lambda _, out: out, 'training-overlap-count')

    def test_one_rate_for_both_directions(self):
        def edit(_, out):
            rate = out['trainingBaseRate']
            if rate:
                rate.update(top=rate['top'] + rate['bottom'], bottom=rate['top'] + rate['bottom'])
        self.fails(scored(edit), 'base-rate-mismatch-count')

    def test_an_error_that_is_not_squared(self):
        self.fails(scored(lambda _, out: out['evaluation'].update(brierScore=out['evaluation']['brierScore'] ** 0.5)), 'score-mismatch-count')

    def test_a_probability_on_an_edge_in_the_lower_bin(self):
        def edit(_, out):
            for low, high in zip(out['evaluation']['calibration'], out['evaluation']['calibration'][1:]):
                if high['count'] and high['meanProbability'] == high['lower']:
                    low['count'] += high['count']
                    high['count'] = 0
        self.fails(scored(edit), 'score-mismatch-count')

    def test_the_upper_of_two_middle_values(self):
        def edit(_, out):
            lag = out['evaluation']['leadLag']
            if lag['values']:
                lag['median'] = lag['values'][len(lag['values']) // 2]
        self.fails(scored(edit), 'match-mismatch-count')

    def test_a_trade_without_delay(self):
        self.fails(answer_to(lambda data: data['evaluation'].update(signalDelayBars=0)), 'trade-mismatch-count', 'summary-mismatch-count')

    def test_a_cost_that_is_paid_once(self):
        def edit(data, out):
            for trade in out['evaluation']['trades']:
                if trade['status'] == 'complete':
                    trade['netReturn'] += float(data['evaluation']['costPerTrade'])
        self.fails(scored(edit), 'trade-mismatch-count')

    def test_a_missed_turn_that_is_not_counted(self):
        self.fails(scored(lambda _, out: out['evaluation']['overall'].update(missedReversals=0)), 'summary-mismatch-count')

    def test_a_result_in_one_currency(self):
        self.fails(scored(lambda data, out: out['evaluation']['overall'].update(cumulativeNetReturn=out['evaluation']['overall']['cumulativeNetReturn'] + float(data['prices'][0]))),
                   'summary-mismatch-count', 'price-scale-mismatch-count')

    def test_a_turn_that_uses_a_later_price(self):
        def edit(data, out):
            if out['labels'] and F(data['prices'][-1]) * 4 > F(data['prices'][-4]) * 5:
                out['labels'].pop(0)
        self.fails(scored(edit), 'look-ahead-count')

    def test_a_result_that_depends_on_the_first_partition(self):
        self.fails(scored(lambda data, out: out['evaluation'].update(threshold=out['evaluation']['threshold'] + data['partitions'][0]['start'])), 'partition-order-dependence-count')

    def test_a_refusal_with_another_reason(self):
        self.fails(refused_as_other('PARTITION_OVERLAP'), 'controlled-refusal-mismatch-count')


if __name__ == '__main__':
    unittest.main()
