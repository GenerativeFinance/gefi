"""GF-M18 esg-materiality-1.2.0: the hand study, and that no name and no list order decides."""
from copy import deepcopy
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.esg_materiality_110 import esg_materiality as version_110
from gefi_quant.esg_materiality_120 import esg_materiality
from reference_study import execute

STUDY = json.loads((Path(__file__).parent / 'reference_studies/esg-materiality-120-2026-12-29-inputs.json').read_text())
CASES = {case['id']: case['input'] for case in STUDY['cases']}


def of(case, **change):
    return {**deepcopy(CASES[case]), **change}


def code(request):
    try:
        esg_materiality(request)
    except NumericalError as error:
        return error.code
    return None


class EsgMateriality120(unittest.TestCase):
    def test_every_hand_check_holds(self):
        self.assertEqual(len(execute(STUDY)), 14)

    def test_in_earlier_versions_a_name_decided(self):
        request = of('two_topics_with_equal_scores')
        renamed = json.loads(json.dumps(request).replace('"air', '"zinc'))
        places = lambda engine, data: engine(data)['compositeScore']['ranks']  # noqa: E731
        self.assertEqual((places(version_110, request)['air'], places(version_110, renamed)['zinc']), (2, 3))
        self.assertEqual((places(esg_materiality, request)['air'], places(esg_materiality, renamed)['zinc']), (2, 2))

    def test_in_earlier_versions_a_source_could_contradict_itself(self):
        self.assertEqual(version_110(of('one_source_contradicts_itself'))['flags'], [])

    def test_the_order_of_every_list_has_no_meaning(self):
        for case in CASES:
            if code(of(case)) is None:
                request = of(case)
                turned = {**request, 'taxonomy': {**request['taxonomy'], 'topics': request['taxonomy']['topics'][::-1]}, **{key: request[key][::-1] for key in ('evidence', 'assessments', 'unitConversions')}}
                self.assertEqual({**esg_materiality(request), 'configurationSha256': ''}, {**esg_materiality(turned), 'configurationSha256': ''}, case)

    def test_everything_else_is_the_earlier_version(self):
        for case in CASES:
            if code(of(case)) is None and case != 'proof_required_blocked':
                old, new = version_110(of(case)), esg_materiality(of(case))
                for key in ('topics', 'sourceCoverage', 'interReviewerAgreement', 'applicableTopics', 'framework', 'configurationSha256'):
                    self.assertEqual(old[key], new[key], (case, key))

    def test_a_value_that_is_left_out_is_no_conflict(self):
        request = of('one_source_contradicts_itself')
        request['evidence'][-1]['unit'] = 'barrel'
        self.assertEqual(esg_materiality(request)['flags'], [])

    def test_conflicts_are_about_one_measure(self):
        request = of('one_source_contradicts_itself')
        request['taxonomy']['metrics'].append({'id': 'dust', 'topic': 'air', 'canonicalUnit': 't'})
        request['evidence'][-1]['metric'] = 'dust'
        self.assertEqual(esg_materiality(request)['flags'], [])

    def test_the_largest_move_can_be_upwards(self):
        # Air has 5 and 0, the others 3 and 3. With half and half air has 2.5 and place 4, with 0.75 for money 3.75 and place 1.
        request = of('equal_at_every_weight')
        request['assessments'][0]['score'], request['assessments'][1]['score'] = 5, 0
        self.assertEqual(esg_materiality(request)['compositeScore']['sensitivity'][1], {
            'financialWeight': {'numerator': '3', 'denominator': '4'}, 'rankChanges': {'air': -3, 'pay': 1, 'rules': 1, 'water': 1}, 'maxAbsoluteRankShift': 3})

    def test_flags_are_in_the_order_of_their_evidence(self):
        request = of('one_source_contradicts_itself')
        request['evidence'].append({**request['evidence'][-1], 'id': 'm3', 'sourceId': 'survey'})
        flags = esg_materiality(request)['flags']
        self.assertEqual([(flag['evidenceIds'], flag['sameSource']) for flag in flags], [(['m1', 'm2'], True), (['m1', 'm3'], False)])

    def test_refusals(self):
        base = of('one_source_contradicts_itself')
        framework = lambda **change: {**base, 'framework': {**base['framework'], **change}}  # noqa: E731
        evidence = lambda **change: {**base, 'evidence': [*base['evidence'][:-1], {**base['evidence'][-1], **change}]}  # noqa: E731
        assessed = lambda **change: {**base, 'assessments': [{**base['assessments'][0], **change}, *base['assessments'][1:]]}  # noqa: E731
        for expected, request in (
            ('INPUT_FIELDS', []), ('INPUT_FIELDS', {**base, 'note': ''}), ('INPUT_FIELDS', {**base, 'evidence': None}), ('INPUT_FIELDS', {**base, 'assessments': [{}]}),
            ('INPUT_FIELDS', {key: value for key, value in base.items() if key != 'evidence'}), ('ASSURANCE_POLICY', {**base, 'requestedAssurance': 'some'}),
            ('INVALID_PERIOD', {**base, 'boundary': {**base['boundary'], 'periodEnd': '2025-12-31'}}), ('COMBINATION_RULE', framework(combination='average')),
            ('WEIGHTS_SUM', framework(weights={'financial': '0.5', 'impact': '0.6'})), ('SENSITIVITY_DELTA', framework(sensitivityDelta='1')), ('SENSITIVITY_WITHOUT_WEIGHTS', framework(weights=None)),
            ('INVALID_INTEGER', framework(materialityThreshold=6)), ('EVIDENCE_TERMS', evidence(kind='rumour')), ('EVIDENCE_TERMS', evidence(id='m1')), ('METRIC_NOT_IN_TAXONOMY', evidence(metric='noise')),
            ('MEASUREMENT_TERMS', evidence(claimDirection='increase')), ('CLAIM_TERMS', evidence(kind='claim')), ('STATEMENT_TERMS', evidence(kind='statement')), ('INVALID_DECIMAL', evidence(value='1e3')),
            ('ASSESSMENT_SCOPE', assessed(topic='mines')), ('ASSESSMENT_EVIDENCE_REQUIRED', assessed(evidenceIds=[])), ('ASSESSMENT_EVIDENCE_MISMATCH', assessed(evidenceIds=['pay-f'])),
            ('DUPLICATE_ASSESSMENT', {**base, 'assessments': base['assessments'][:1] * 2}), ('CONVERSION_FACTOR', {**base, 'unitConversions': [{'from': 'kt', 'to': 't', 'factor': '0'}]}),
            ('DUPLICATE_TOPIC', {**base, 'taxonomy': {**base['taxonomy'], 'topics': base['taxonomy']['topics'][:1] * 2}}), ('METRIC_TERMS', {**base, 'taxonomy': {**base['taxonomy'], 'metrics': base['taxonomy']['metrics'] * 2}}),
        ):
            self.assertEqual(code(request), expected, expected)

    def test_the_request_is_not_changed(self):
        request = of('two_sources_contradict_each_other')
        esg_materiality(request)
        self.assertEqual(request, CASES['two_sources_contradict_each_other'])


if __name__ == '__main__':
    unittest.main()
