"""GF-M72: the registered outcome, texts compared by hand, and a wrong engine that each criterion must catch."""
from copy import deepcopy
import json
from pathlib import Path
import unittest

from gefi_quant import sentiment_signal as old
from gefi_quant.reference_common import NumericalError
from gefi_quant.sentiment_signal_110 import sentiment_signal
from gfm_measures import gf_m72 as m
from wrong_engine import WrongEngineCase, changed

ROOT = Path(__file__).parents[2]
STUDY = json.loads((ROOT / 'services/quant-engine/tests/reference_studies/news-signal-110-2026-12-28-inputs.json').read_text())
CASES = {case['id']: case['input'] for case in STUDY['cases']}
GRID = json.loads((ROOT / 'evaluation/gfm_protocols/plans/GF-M72.json').read_text())['population']['perturbationGrid']
ALL = [m.grid_input(CASES['six_documents_and_three_companies'], GRID, collection, setting) for collection in GRID['collections'] for setting in GRID['settings']]


def answer_to(change):
    """the engine answers another question than the one it was asked"""
    def corrupt(data, out):
        if 'signals' not in out:
            return out
        other = deepcopy(data)
        change(other)
        try:
            return {**sentiment_signal(other), **{key: out[key] for key in ('decisionTime', 'lookbackHours', 'maxStaleHours', 'agreementThreshold', 'classifier')}}
        except NumericalError:
            return out
    return corrupt


def edit(change):
    """change every answer that holds signals"""
    return changed(lambda data, out: 'signals' in out and change(data, out))


class GfM72Tests(WrongEngineCase):
    EXPERIMENT = 'GF-M72'

    def test_registered_outcome(self):
        self.passes(132, reference_check_agreement=114, computed_executions=56, report_count=750, group_count=210, copy_count=135, signal_count=84, macro_f1=None, information_coefficient=None)

    def test_the_first_attempt_is_kept(self):
        first = json.loads((ROOT / 'evaluation/results/gfm72-news-signal-110/first-result.json').read_text())
        self.assertEqual(first['status'], 'failed')
        self.assertEqual([name for name, outcome in first['criterionOutcomes'].items() if outcome != 'passed'], ['status-mismatch-count'])

    def test_texts_by_hand(self):
        same = lambda a, b: m.signs(a) == m.signs(b)
        for a, b in (('Up 5.', 'up  5'), ('a \u2212 5', 'A - 5'), ('Caf\u00e9', 'CAFE\u0301'), ('a - b', 'a b'), ('"5"', '5')):
            self.assertTrue(same(a, b), (a, b))
        for a, b in (('+5', '-5'), ('1.5', '15'), ('5%', '5'), ('(5)', '5'), ('!', '?'), ('- 5', '5'), ('ab', 'a b')):
            self.assertFalse(same(a, b), (a, b))

    def test_the_grid_reaches_every_state(self):
        states, flags, reasons = set(), set(), set()
        for data in ALL:
            _, groups, left_out = m.expected(data)
            states |= {group['status'] for group in groups}
            reasons |= {row['reason'] for row in left_out}
            flags |= {flag for company in data['issuerIds'] for flag in m.signal_of(company, groups, data)[1]['flags']}
        self.assertEqual(states, {'included', 'outside_lookback', 'missing_representative_label'})
        self.assertEqual(flags, {'stale', 'contradictory', 'no_sources'})
        self.assertEqual(reasons, {'unlicensed', 'not_yet_published'})

    def test_a_day_without_its_zeros(self):
        self.fails(edit(lambda _, out: out.update(decisionTime=out['decisionTime'].lstrip('0'))), 'status-mismatch-count')

    def test_version_1_0_0_merges_opposite_reports(self):
        def corrupt(data, out):
            if 'signals' not in out or data['decisionTime'] < '1':
                return out
            plain = deepcopy(data)
            for item in plain['documents']:
                for version in item['versions']:
                    version['text'] = old.normalise(version['text']) or 'nothing'
            return sentiment_signal(plain)
        self.fails(corrupt, 'reference-check-agreement', 'group-mismatch-count', 'signal-mismatch-count')

    def test_copies_that_count_twice(self):
        def change(data):
            for n, item in enumerate(data['documents']):
                for version in item['versions']:
                    version['text'] += f' {n}'
        self.fails(answer_to(change), 'group-mismatch-count', 'signal-mismatch-count')

    def test_a_group_with_another_first_time(self):
        self.fails(edit(lambda _, out: [row.update(firstPublishedAt='2026-01-01T00:00:00Z') for row in out['clusters']]), 'group-mismatch-count')

    def test_a_window_that_is_one_hour_longer(self):
        self.fails(answer_to(lambda data: data.update(lookbackHours=min(8784, data['lookbackHours'] + 1))), 'group-mismatch-count')

    def test_a_limit_that_belongs_to_the_other_side(self):
        self.fails(answer_to(lambda data: data.update(maxStaleHours=max(1, data['maxStaleHours'] - 1))), 'signal-mismatch-count')

    def test_a_signal_that_adds_instead_of_averaging(self):
        def change(_, out):
            for row in out['signals']:
                if row['signal'] and row['clusterCount'] > 1:
                    row['signal'] = m.fraction(m.F(int(row['signal']['numerator']) * row['clusterCount'], int(row['signal']['denominator'])))
        self.fails(edit(change), 'signal-mismatch-count', 'attribution-mismatch-count')

    def test_a_report_that_is_missing_behind_a_signal(self):
        self.fails(edit(lambda _, out: [row.update(attribution=row['attribution'][1:]) for row in out['signals']]), 'attribution-mismatch-count')

    def test_a_report_without_a_licence_that_is_not_listed(self):
        self.fails(edit(lambda _, out: out.update(excludedDocuments=[row for row in out['excludedDocuments'] if row['reason'] != 'unlicensed'])), 'exclusion-mismatch-count')

    def test_an_answer_that_depends_on_the_order_of_the_lists(self):
        self.fails(edit(lambda data, out: data['documents'] and out.update(assurance=data['documents'][0]['documentId'])), 'list-order-mismatch-count')

    def test_reports_that_came_later_and_count(self):
        self.fails(answer_to(lambda data: data.update(decisionTime='2027-01-01T00:00:00Z', lookbackHours=8784)), 'later-text-mismatch-count', 'exclusion-mismatch-count')

    def test_every_refusal_is_checked(self):
        other = self.fails(lambda _, out: {'errorCode': 'OTHER', 'field': 'x'} if 'errorCode' in out else out, 'controlled-refusal-mismatch-count')
        self.assertEqual(other['controlled-refusal-mismatch-count'], len(GRID['refusals']))


if __name__ == '__main__':
    unittest.main()
