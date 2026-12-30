"""GF-M55: the registered outcome, the diary by hand, and a wrong engine that each criterion must catch."""
from copy import deepcopy
from fractions import Fraction as F
import json
from math import nextafter
from pathlib import Path
import unittest

from gefi_quant.macro_signal_110 import macro_signal as macro_110
from gefi_quant.macro_signal_120 import macro_signal
from gefi_quant.reference_common import NumericalError
from gfm_measures import gf_m55 as m
from wrong_engine import WrongEngineCase, changed

ROOT = Path(__file__).parents[2]
STUDY = json.loads((ROOT / 'services/quant-engine/tests/reference_studies/macro-signal-120-2026-12-28-inputs.json').read_text())
CASES = {case['id']: case['input'] for case in STUDY['cases']}
GRID = json.loads((ROOT / 'evaluation/gfm_protocols/plans/GF-M55.json').read_text())['population']['perturbationGrid']


def each(edit):
    return changed(lambda data, out: [edit(event) for event in out.get('events', [])])


def answer_to(change, engine=macro_signal):
    """the engine answers another question than the one it was asked"""
    def corrupt(data, out):
        if 'events' not in out:
            return out
        other = deepcopy(data)
        change(other)
        try:
            return {**engine(other), 'configurationSha256': out['configurationSha256'], 'modelVersion': out['modelVersion']}
        except NumericalError:
            return out
    return corrupt


def nudge(row, key):
    if row[key] is not None:
        row[key] = row[key] + 1e-9


class GfM55Tests(WrongEngineCase):
    EXPERIMENT = 'GF-M55'

    def test_registered_outcome(self):
        self.passes(268, reference_check_agreement=82, computed_executions=31, compared_signal_count=218, late_old_number_count=133, real_market_return=None)

    def test_the_diary_by_hand(self):
        pages, late = m.diary(CASES['a_late_number_for_an_older_month'])
        self.assertEqual((pages[0]['prices'], late), (('2025-02', '2025-03-12', F(29, 10), '2025-03-12'), 1))
        self.assertEqual([m.month_of(p) for p in ('2024-12', '2024-Q4', '2025-01')], [24299, 24297, 24300])

    def test_ranks_and_rounding_by_hand(self):
        self.assertEqual(m.rank_score([2, -2, 2], [1, -2, 3]), (1, F(3, 4)))
        self.assertIsNone(m.rank_score([1, 1, 1], [1, 2, 3]))
        third = 1 / 3
        self.assertEqual([m.close(third, F(1, 3)), m.close(nextafter(third, 1), F(1, 3)), m.close(third + 1e-15, F(1, 3))], [True, True, False])
        self.assertEqual([m.close_root(3 ** .5 / 2, 1, F(3, 4)), m.close_root(-3 ** .5 / 2, 1, F(3, 4)), m.close_root(.8660254, 1, F(3, 4)), m.close_root(0.0, 0, F(0))], [True, False, False, True])

    def test_the_first_attempt_is_kept(self):
        first = json.loads((ROOT / 'evaluation/results/gfm55-macro-signal-120/first-result.json').read_text())
        self.assertEqual(first['status'], 'failed')
        self.assertEqual([row['value'] for row in first['metrics'] if row['id'] == 'later-number-mismatch-count'], [6])

    def test_a_grid_case_that_stops_without_reason(self):
        self.fails(lambda data, out: {'errorCode': 'OTHER', 'field': 'x'} if data['policy']['maxStalenessDays'] == 9 else out, 'status-mismatch-count')

    def test_the_rule_of_version_1_1_0(self):
        self.fails(answer_to(lambda data: None, macro_110), 'release-mismatch-count')

    def test_a_changed_number_that_replaces_the_first_one(self):
        def change(data):
            for row in data['releases']:
                row['value'] = max((r for r in data['releases'] if (r['series'], r['period']) == (row['series'], row['period'])), key=lambda r: r['publishedOn'])['value']
        self.fails(answer_to(change), 'release-mismatch-count')

    def test_an_old_number_that_still_counts(self):
        self.fails(answer_to(lambda data: data['policy'].update(maxStalenessDays=data['policy']['maxStalenessDays'] + 1 if data['policy']['maxStalenessDays'] < 400 else 400)), 'release-mismatch-count')

    def test_positions_without_their_limit(self):
        self.fails(answer_to(lambda data: data['policy'].update(maxGrossPosition='100')), 'position-mismatch-count', 'return-mismatch-count')

    def test_a_theme_that_adds_instead_of_averaging(self):
        def edit(data, out):
            for event in out.get('events', []):
                for theme in event['themeScores']:
                    event['themeScores'][theme] *= max(1, sum(s['theme'] == theme and s['id'] in {u['series'] for u in event['inputsUsed']} for s in data['series']))
        self.fails(changed(edit), 'position-mismatch-count')

    def test_a_cost_that_is_forgotten(self):
        self.fails(each(lambda event: event.update(netReturn=event['grossReturn'])), 'return-mismatch-count')

    def test_equal_positions_that_do_not_share_a_rank(self):
        self.fails(each(lambda event: nudge(event, 'informationCoefficient')), 'rank-mismatch-count')

    def test_a_simple_rule_that_ignores_the_sign_of_its_series(self):
        def change(data):
            next(s for s in data['series'] if s['id'] == data['baselines']['simpleSurpriseSeries'])['sign'] *= -1
        self.fails(lambda data, out: out if 'events' not in out else {**out, 'events': [{**a, 'baselines': b['baselines']} for a, b in zip(out['events'], answer_to(change)(data, out)['events'])]}, 'comparison-mismatch-count')

    def test_each_number_of_the_summary(self):
        for edit in (lambda s: nudge(s, 'turnover'), lambda s: nudge(s, 'meanInformationCoefficient'), lambda s: nudge(s['signal'], 'maxDrawdown'), lambda s: nudge(s['simpleSurprise'], 'total'),
                     lambda s: nudge(s['unchangedExposure']['perEvent'], 'standardError'), lambda s: s['signal']['perEvent'].update(mean=0.5)):
            with self.subTest(edit=edit):
                self.fails(changed(lambda _, out, edit=edit: 'summary' in out and edit(out['summary'])), 'summary-mismatch-count')

    def test_a_replay_that_sees_later_numbers(self):
        self.fails(changed(lambda data, out: 'events' in out and out['events'][0].update(netExposure=float(max(r['publishedOn'] for r in data['releases']).replace('-', '')))), 'later-number-mismatch-count')

    def test_an_answer_that_depends_on_the_order_of_the_file(self):
        self.fails(changed(lambda data, out: 'events' in out and out['events'][0].update(coverage=float(data['releases'][0]['value']))), 'list-order-mismatch-count')

    def test_every_refusal_is_checked(self):
        other = self.fails(lambda _, out: {'errorCode': 'OTHER', 'field': 'x'} if 'errorCode' in out else out, 'controlled-refusal-mismatch-count')
        self.assertEqual(other['controlled-refusal-mismatch-count'], len(GRID['refusals']))


if __name__ == '__main__':
    unittest.main()
