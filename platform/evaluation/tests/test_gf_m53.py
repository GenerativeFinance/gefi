"""GF-M53: the registered outcome, the observer by hand, and a wrong engine that each criterion must catch."""
from copy import deepcopy
from decimal import Decimal as D
from fractions import Fraction as F
import json
from pathlib import Path
import unittest

from gefi_quant.breakout_freshness import breakout_signals_with_freshness
from gefi_quant.reference_common import NumericalError
from gfm_measures import gf_m53 as m
from wrong_engine import WrongEngineCase, changed

ROOT = Path(__file__).parents[2]
STUDY = json.loads((ROOT / 'services/quant-engine/tests/reference_studies/breakout-freshness-2026-12-28-inputs.json').read_text())
CASES = {case['id']: case['input'] for case in STUDY['cases']}
GRID = json.loads((ROOT / 'evaluation/gfm_protocols/plans/GF-M53.json').read_text())['population']['perturbationGrid']


def each(edit):
    return changed(lambda data, out: [edit(event) for event in out.get('events', [])])


def answer_to(change):
    """the engine answers another question than the one it was asked"""
    def corrupt(data, out):
        if 'events' not in out:
            return out
        other = deepcopy(data)
        change(other)
        try:
            return {**breakout_signals_with_freshness(other), 'configurationSha256': out['configurationSha256']}
        except NumericalError:
            return out
    return corrupt


class GfM53Tests(WrongEngineCase):
    EXPERIMENT = 'GF-M53'

    def test_registered_outcome(self):
        self.passes(230, reference_check_agreement=79, computed_executions=84, compared_breakout_count=440, failed_breakout_count=206, real_market_return=None)

    def test_the_observer_by_hand(self):
        days, found, again = m.watch(CASES['a_new_breakout_after_a_failed_one'])
        self.assertEqual((len(days), again, [(e['date'], e['level'], e['state'], e['known']) for e in found]),
                         (8, 1, [('2025-03-04', 101, 'failed', '2025-03-05'), ('2025-03-06', 111, 'confirmed', '2025-03-08')]))

    def test_the_variance_and_the_rounding_by_hand(self):
        self.assertEqual(m.swing([F(100), F(100), F(120)]), F(1, 50))  # returns 0 and 0.2: 0.2^2 / 2
        self.assertEqual([m.written(F(1, 2 * 10 ** 12)), m.written(F(3, 2 * 10 ** 12)), m.written(F(-1, 3)), m.written(F(-1, 10 ** 13)), m.written(None)],
                         ['0.000000000000', '0.000000000002', '-0.333333333333', '0.000000000000', None])

    def test_a_grid_case_that_stops_without_reason(self):
        self.fails(lambda data, out: {'errorCode': 'OTHER', 'field': 'x'} if data['lookbackBars'] == 13 else out, 'status-mismatch-count')

    def test_an_answer_for_another_day(self):
        self.fails(changed(lambda _, out: 'asOf' in out and out.update(asOf='2024-02-02')), 'status-mismatch-count')

    def test_a_level_that_includes_the_day_itself(self):
        self.fails(answer_to(lambda data: data.update(lookbackBars=data['lookbackBars'] + 1)), 'event-mismatch-count')

    def test_a_repeated_crossing_that_is_not_counted(self):
        self.fails(changed(lambda _, out: 'events' in out and out.update(suppressedDuplicateCrossings=0)), 'event-mismatch-count')

    def test_a_distance_without_its_sign(self):
        self.fails(each(lambda event: event.update(distance=event['distance'].lstrip('-'))), 'event-mismatch-count')

    def test_a_confirmation_that_comes_a_day_early(self):
        self.fails(answer_to(lambda data: data.update(confirmationBars=max(1, data['confirmationBars'] - 1))), 'state-mismatch-count', 'rate-mismatch-count')

    def test_a_state_that_is_known_on_the_day_of_the_breakout(self):
        self.fails(each(lambda event: event['stateObservedAt'] and event.update(stateObservedAt=event['eventDate'])), 'state-mismatch-count')

    def test_a_return_that_ignores_the_direction(self):
        def edit(event):
            if event['outcome'] and event['direction'] == 'down':
                event['outcome']['directionalReturn'] = str(-D(event['outcome']['directionalReturn']))
        self.fails(each(edit), 'outcome-mismatch-count')

    def test_an_open_return_that_is_called_zero(self):
        self.fails(each(lambda event: event['outcome'] is None and event.update(outcome={'availableAt': event['eventDate'], 'directionalReturn': '0.000000000000', 'costAdjustedReturn': '0.000000000000'})), 'outcome-mismatch-count')

    def test_a_cost_that_is_paid_twice(self):
        self.fails(answer_to(lambda data: data.update(costBpsRoundTrip=min(10000, 2 * data['costBpsRoundTrip']))), 'outcome-mismatch-count', 'rate-mismatch-count')

    def test_a_missing_volume_that_counts_as_enough(self):
        self.fails(each(lambda event: event['volumeQualified'] is None and event.update(volumeQualified=True)), 'volume-swing-mismatch-count')

    def test_groups_that_begin_at_one(self):
        self.fails(each(lambda event: event.update(volatilityRegimeIndex=event['volatilityRegimeIndex'] + 1)), 'volume-swing-mismatch-count')

    def test_a_rate_over_all_breakouts_and_not_over_the_settled_ones(self):
        def edit(_, out):
            row = out.get('metrics', {}).get('all')
            if row and row['resolved']:
                row['precision'] = m.written(F(row['precision']) * row['resolved'] / row['events'])
        self.fails(changed(edit), 'rate-mismatch-count')

    def test_a_missing_rate_that_is_called_zero(self):
        self.fails(changed(lambda _, out: 'metrics' in out and out['metrics']['all']['precision'] is None and out['metrics']['all'].update(precision='0.000000000000')), 'rate-mismatch-count')

    def test_an_old_price_without_its_mark(self):
        self.fails(changed(lambda _, out: 'warnings' in out and out.update(warnings=[])), 'age-mismatch-count')

    def test_a_limit_that_is_one_day_longer(self):
        self.fails(answer_to(lambda data: data.update(maxAgeDays=data['maxAgeDays'] + 1)), 'age-mismatch-count')

    def test_a_replay_that_sees_later_prices(self):
        self.fails(changed(lambda data, out: 'metrics' in out and out['metrics']['all'].update(meanCostAdjustedReturn=data['bars'][-1]['close'])), 'later-price-mismatch-count')

    def test_an_answer_that_depends_on_the_price_unit(self):
        self.fails(each(lambda event: event.update(distance=m.written(F(event['closePrice']) - F(event['levelPrice'])))), 'price-unit-mismatch-count')

    def test_every_refusal_is_checked(self):
        other = self.fails(lambda _, out: {'errorCode': 'OTHER', 'field': 'x'} if 'errorCode' in out else out, 'controlled-refusal-mismatch-count')
        self.assertEqual(other['controlled-refusal-mismatch-count'], len(GRID['refusals']))


if __name__ == '__main__':
    unittest.main()
