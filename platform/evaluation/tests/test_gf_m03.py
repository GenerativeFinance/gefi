"""GF-M03: the registered outcome, texts read by hand, and a wrong engine that each criterion must catch."""
from copy import deepcopy
from fractions import Fraction
import json
from pathlib import Path
import unittest

from gefi_quant.filing_sentiment import analyse_filing as analyse_filing_100
from gefi_quant.filing_sentiment_110 import analyse_filing
from gefi_quant.reference_common import NumericalError
from gfm_measures import gf_m03 as m
from wrong_engine import WrongEngineCase, changed

ROOT = Path(__file__).parents[2]
STUDY = json.loads((ROOT / 'services/quant-engine/tests/reference_studies/filing-language-110-2026-12-28-inputs.json').read_text())
CASES = {case['id']: case['input'] for case in STUDY['cases']}
GRID = json.loads((ROOT / 'evaluation/gfm_protocols/plans/GF-M03.json').read_text())['population']['perturbationGrid']
ALL = [m.grid_input(CASES['three_sentences'], GRID, filing, setting) for filing in GRID['filings'] for setting in GRID['settings']]


def answer_to(change):
    """the engine answers another question than the one it was asked"""
    def corrupt(data, out):
        if 'spans' not in out:
            return out
        other = deepcopy(data)
        change(other)
        try:
            return {**analyse_filing(other), 'filing': out['filing'], 'lexicon': out['lexicon']}
        except NumericalError:
            return out
    return corrupt


def edit(change):
    """change every answer that holds passages"""
    return changed(lambda data, out: 'spans' in out and change(data, out))


class GfM03Tests(WrongEngineCase):
    EXPERIMENT = 'GF-M03'

    def test_registered_outcome(self):
        self.passes(120, reference_check_agreement=114, computed_executions=56, passage_count=376, term_count=451, negated_term_count=30, agreement_with_human_readers=None)

    def test_texts_by_hand(self):
        text = 'Up $3.5 now. (No?) U.S. x\n \nEnd'
        self.assertEqual([text[a:b] for a, b in m.passages(text)], ['Up $3.5 now.', '(No?)', 'U.S.', 'x', 'End'])
        self.assertEqual([word for _, _, word in m.words("It\u2019s a non-U caf\u00e9 3x", 0, 20)], ["it's", 'a', 'non-u', 'caf', 'x'])
        self.assertEqual([m.rounded(value) for value in (Fraction(1000, 7), Fraction(-1, 3), Fraction(5, 10 ** 13), Fraction(15, 10 ** 13), None)], ['142.857142857143', '-0.333333333333', '0.000000000000', '0.000000000002', None])

    def test_the_grid_reaches_every_state(self):
        reasons, labels, relations = set(), set(), set()
        for data in ALL:
            now, against, _ = m.expected(data)
            reasons |= {section.get('reason') for section in now['sections']}
            labels |= {passage['label'] for passage, _ in now['shown']}
            relations.add(against and (against['relation'], against['status'], against['netToneChange'] is None))
        self.assertLessEqual({None, 'UNSUPPORTED_LANGUAGE', 'MALFORMED_TEXT'}, reasons)
        self.assertEqual(labels, {'tone_positive', 'tone_negative', 'risk', 'forward_looking'})
        self.assertLessEqual({None, ('amendment', 'measured', False), ('prior_filing', 'measured', False), ('prior_filing', 'abstained', True)}, relations)

    def test_a_grid_case_that_stops_without_reason(self):
        self.fails(lambda data, out: {'errorCode': 'OTHER', 'field': 'x'} if data.get('filing', {}).get('id') == 'amendment' else out, 'status-mismatch-count')

    def test_a_probability_that_nobody_measured(self):
        self.fails(edit(lambda _, out: out.update(classProbabilities={'positive': 0.9})), 'status-mismatch-count')

    def test_version_1_0_0_cuts_sentences_at_decimal_points(self):
        self.fails(lambda data, out: analyse_filing_100(data) if 'spans' in out else out, 'reference-check-agreement', 'passage-mismatch-count', 'count-mismatch-count')

    def test_a_damaged_section_that_is_used(self):
        def change(data):
            for section in data['filing']['sections']:
                section['text'] = section['text'].replace('\ufffd', ' ')
        self.fails(answer_to(change), 'section-mismatch-count', 'share-mismatch-count')

    def test_a_negation_that_is_not_seen(self):
        self.fails(answer_to(lambda data: data['lexicon'].update(negations=[])), 'term-mismatch-count', 'count-mismatch-count')

    def test_one_word_more_is_looked_at(self):
        self.fails(answer_to(lambda data: data.update(negationWindow=min(10, data['negationWindow'] + 1))), 'term-mismatch-count')

    def test_places_one_sign_too_far(self):
        self.fails(edit(lambda _, out: [span.update(start=span['start'] + 1) for span in out['spans']]), 'passage-mismatch-count')

    def test_a_tone_that_leaves_out_the_negative_words(self):
        self.fails(edit(lambda _, out: out['aggregates']['netTone'] and out['aggregates'].update(netTone='1.000000000000')), 'share-mismatch-count')

    def test_words_that_are_counted_once(self):
        self.fails(edit(lambda _, out: out['aggregates'].update(words=len({hit['term'] for span in out['spans'] for hit in span['evidence']}))), 'count-mismatch-count')

    def test_a_filing_that_came_later_and_is_compared(self):
        self.fails(answer_to(lambda data: data['filing'].update(publishedAt='2027-01-01T00:00:00Z')), 'comparison-mismatch-count', 'later-filing-mismatch-count')

    def test_a_change_from_a_filing_that_could_not_be_read(self):
        def change(_, out):
            against = out['previousComparison']
            if against and against['termCountChange'] is None:
                against['termCountChange'] = out['aggregates']['termCounts']
        self.fails(edit(change), 'comparison-mismatch-count')

    def test_an_answer_that_depends_on_the_order_of_the_lists(self):
        self.fails(edit(lambda data, out: data['previousFilings'] and out.update(assurance=data['previousFilings'][0]['id'])), 'list-order-mismatch-count')

    def test_every_refusal_is_checked(self):
        other = self.fails(lambda _, out: {'errorCode': 'OTHER', 'field': 'x'} if 'errorCode' in out else out, 'controlled-refusal-mismatch-count')
        self.assertEqual(other['controlled-refusal-mismatch-count'], len(GRID['refusals']))


if __name__ == '__main__':
    unittest.main()
