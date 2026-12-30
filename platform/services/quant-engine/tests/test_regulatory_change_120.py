"""GF-M17 regulatory-change-1.2.0: the hand study, and that a change of the whole document asks for a review."""
from copy import deepcopy
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.regulatory_change_110 import regulatory_change as version_110
from gefi_quant.regulatory_change_120 import regulatory_change
from reference_study import execute

STUDY = json.loads((Path(__file__).parent / 'reference_studies/regulatory-change-120-2026-12-29-inputs.json').read_text())
CASES = {case['id']: case['input'] for case in STUDY['cases']}


def of(case, **change):
    return {**deepcopy(CASES[case]), **change}


def code(request):
    try:
        regulatory_change(request)
    except NumericalError as error:
        return error.code
    return None


def reasons(result):
    return [(task.get('reason'), task['passageId']) for task in result['reviewTasks']]


COMPUTED = [case for case in CASES if case != 'proof_required_blocked' and code(of(case)) is None]


class RegulatoryChange120(unittest.TestCase):
    def test_every_hand_check_holds(self):
        self.assertEqual(len(execute(STUDY)), 16)

    def test_the_number_of_tasks(self):
        counts = {case: len(regulatory_change(of(case))['reviewTasks']) for case in COMPUTED}
        self.assertEqual(counts, {
            'draft_becomes_final_with_the_same_text': 2, 'draft_becomes_final_with_a_new_text': 2, 'the_effective_date_moves': 2, 'a_final_rule_is_withdrawn': 3, 'a_final_rule_is_replaced': 2,
            'a_draft_is_withdrawn': 0, 'a_draft_changes': 1, 'nothing_changes': 0, 'changed_under_the_same_version_name': 1, 'passages_get_new_numbers': 4, 'one_passage_gets_a_new_number': 3,
            'two_removed_passages_with_one_text': 1, 'first_capture': 3})

    def test_in_earlier_versions_nobody_was_asked(self):
        for case in ('draft_becomes_final_with_the_same_text', 'the_effective_date_moves', 'a_final_rule_is_replaced'):
            self.assertEqual(version_110(of(case))['reviewTasks'], [], case)

    def test_events_are_those_of_the_earlier_version(self):
        for case in COMPUTED:
            if case not in ('two_removed_passages_with_one_text', 'a_final_rule_is_withdrawn'):
                old, new = version_110(of(case)), regulatory_change(of(case))
                for key in ('events', 'dates', 'dateFindings', 'daysUntilEffective', 'comparison', 'configurationSha256', 'status'):
                    self.assertEqual(old[key], new[key], (case, key))

    def test_a_known_event_asks_nobody_again(self):
        for case in COMPUTED:
            keys = [event['eventKey'] for event in regulatory_change(of(case))['events']]
            again = regulatory_change(of(case, emittedEventKeys=keys))
            self.assertEqual((again['events'], again['reviewTasks'], again['suppressedDuplicateEventKeys']), ([], [], keys), case)

    def test_a_known_text_does_not_hide_that_the_rule_became_final(self):
        case = 'draft_becomes_final_with_a_new_text'
        events = {event['kind']: event['eventKey'] for event in regulatory_change(of(case))['events']}
        known = regulatory_change(of(case, emittedEventKeys=[events['passage_modified']]))
        self.assertEqual(reasons(known), [('became_final', 'p1'), ('became_final', 'p2')])
        self.assertEqual({task['eventKey'] for task in known['reviewTasks']}, {events['status_changed']})
        known = regulatory_change(of(case, emittedEventKeys=[events['passage_modified'], events['status_changed']]))
        self.assertEqual(reasons(known), [('effective_date_changed', 'p1'), ('effective_date_changed', 'p2')])
        self.assertEqual({task['eventKey'] for task in known['reviewTasks']}, {events['effective_date_changed']})

    def test_a_new_date_of_a_draft_asks_nobody(self):
        request = of('a_draft_changes')
        request['current'] = {**request['predecessor'], 'snapshotId': 'other', 'retrievedAt': '2026-06-10', 'effectiveDate': '2027-01-01'}
        result = regulatory_change(request)
        self.assertEqual(([event['kind'] for event in result['events']], result['reviewTasks']), (['effective_date_changed'], []))

    def test_a_removed_passage_ends_with_a_withdrawn_rule(self):
        # Its removal was reported before. The end of the rule still concerns its obligation.
        request = of('a_final_rule_is_withdrawn')
        request['current']['passages'] = request['predecessor']['passages'][1:]
        removed = regulatory_change(request)['events'][0]
        self.assertEqual(removed['kind'], 'passage_removed')
        self.assertEqual(reasons(regulatory_change({**request, 'emittedEventKeys': [removed['eventKey']]})), [('rule_no_longer_applies', 'p1'), ('rule_no_longer_applies', 'p2')])

    def test_the_order_of_every_list_has_no_meaning(self):
        for case in COMPUTED:
            request = of(case)
            turned = {**request, 'obligationCatalogue': {**request['obligationCatalogue'], 'entries': request['obligationCatalogue']['entries'][::-1]},
                      **{side: request[side] and {**request[side], 'passages': request[side]['passages'][::-1]} for side in ('predecessor', 'current')}}
            self.assertEqual({**regulatory_change(request), 'configurationSha256': ''}, {**regulatory_change(turned), 'configurationSha256': ''}, case)

    def test_refusals(self):
        base = of('draft_becomes_final_with_the_same_text')
        catalogue = lambda **change: {**base, 'obligationCatalogue': {**base['obligationCatalogue'], **change}}  # noqa: E731
        current = lambda **change: {**base, 'current': {**base['current'], **change}}  # noqa: E731
        for expected, request in (
            ('INPUT_FIELDS', {**base, 'note': ''}), ('INPUT_FIELDS', {**base, 'obligationCatalogue': None}), ('INPUT_FIELDS', catalogue(entries=None)), ('INPUT_FIELDS', catalogue(entries=[{}])),
            ('INPUT_FIELDS', {**base, 'current': None}), ('INPUT_FIELDS', current(passages=[{}])), ('PASSAGE_LIMIT', current(passages=None)), ('PASSAGE_LIMIT', current(passages=[])),
            ('PASSAGE_TERMS', current(passages=base['current']['passages'][:1] * 2)), ('EMITTED_KEYS', {**base, 'emittedEventKeys': [{}]}), ('EMITTED_KEYS', {**base, 'emittedEventKeys': ['a', 'a']}),
            ('EMITTED_KEYS', {**base, 'emittedEventKeys': None}), ('ASSURANCE_POLICY', {**base, 'requestedAssurance': 'some'}), ('DOCUMENT_STATUS', current(status='draft')), ('INVALID_DATE', current(effectiveDate='2027-02-30')),
            ('SNAPSHOT_AFTER_ASOF', {**base, 'asOfDate': '2026-05-31'}), ('SNAPSHOT_ORDER', current(snapshotId='snap-1')), ('PUBLICATION_AFTER_RETRIEVAL', current(publicationDate='2026-09-01')),
            ('ADOPTION_BEFORE_PUBLICATION', current(adoptionDate='2026-03-01')), ('CONSULTATION_HAS_NO_ADOPTION', current(status='consultation')), ('INVALID_ID', {**base, 'sourceId': ''}),
        ):
            self.assertEqual(code(request), expected, expected)

    def test_the_request_is_not_changed(self):
        request = of('two_removed_passages_with_one_text')
        regulatory_change(request)
        self.assertEqual(request, CASES['two_removed_passages_with_one_text'])


if __name__ == '__main__':
    unittest.main()
