"""GF-M11 grounding evaluation 1.1.0: declared sensitive values stay out of the result (#124). Synthetic inputs."""
from copy import deepcopy
import json
from pathlib import Path
import unittest

from gefi_quant.tm_grounding_eval import evaluate_cases
from gefi_quant.tm_grounding_eval_110 import evaluate_cases_110

HERE = Path(__file__).resolve().parent
STORED = json.loads((HERE.parent / 'declarations/tm-grounding-eval-1.0.0-example.json').read_text())['input']


class GroundingRedactionTests(unittest.TestCase):
    def first(self, text, secrets, citations=('tx:T1',), **changes):
        """First sentence row in 1.0.0 and 1.1.0 for one text, its secrets and its citations."""
        case = deepcopy(STORED)
        case['cases'][0]['input'].update(sensitiveValues=secrets, **changes)
        case['cases'][0]['input']['draft']['sentences'][0].update(text=text, citations=list(citations))
        frozen = deepcopy(case)
        old, new = evaluate_cases(deepcopy(case)), evaluate_cases_110(case)
        self.assertEqual(case, frozen)
        self.assertEqual({**new, 'modelVersion': old['modelVersion'], 'sentences': None}, {**old, 'sentences': None})
        for a, b in zip(old['sentences'], new['sentences'], strict=True):
            self.assertEqual({**a, 'text': None, 'citations': None}, {**b, 'text': None, 'citations': None})
        return old['sentences'][0], new['sentences'][0]

    def test_a_flagged_sentence_is_masked(self):
        old, new = self.first('Jane Doe sent funds to Jane Doe.', ['Jane Doe'])
        self.assertIn('sensitive_data_exposure', new['findingKinds'])
        self.assertEqual((old['text'], new['text']), ('Jane Doe sent funds to Jane Doe.', '[redacted] sent funds to [redacted].'))

    def test_overlapping_and_adjoining_values_leave_nothing(self):
        for text, secrets, shown in (('xABCDy', ['ABC', 'BCD'], 'x[redacted]y'), ('ABCDEF', ['ABC', 'DEF'], '[redacted]'),
                                     ('AAAA.', ['AAA'], '[redacted].'), ('Jane Doe', ['Jane', 'Jane Doe'], '[redacted]')):
            self.assertEqual(self.first(text, secrets)[1]['text'], shown)

    def test_a_citation_is_masked(self):
        self.assertEqual(self.first('Funds.', ['Doe'], ('tx:T1', 'src:JaneDoe'))[1]['citations'], ['tx:T1', '[redacted]'])

    def test_a_rejected_case_is_masked_too(self):
        new = self.first('Jane Doe sent funds.', ['Jane Doe'], informationCutoff='bad')[1]
        self.assertEqual((new['caseError'], new['predicted'], new['text']), ('INVALID_DATE', 'unresolved', '[redacted] sent funds.'))

    def test_an_unreadable_list_shows_nothing(self):
        for secrets in (None, 'Jane Doe', ['Jane Doe', 7], ['']):
            new = self.first('Jane Doe sent funds.', secrets)[1]
            self.assertEqual((new['caseError'], new['text'], new['citations']), ('INVALID_SENSITIVE_VALUES', '[redacted]', []))

    def test_values_apply_to_their_own_case(self):
        case = deepcopy(STORED)
        case['cases'][1]['input']['sensitiveValues'] = ['inbound transfer']
        case['cases'][1]['input']['draft']['sentences'][0]['text'] = 'One inbound transfer.'
        old, new = evaluate_cases(case)['sentences'], evaluate_cases_110(case)['sentences']
        self.assertEqual((new[:4], new[4]['text']), (old[:4], 'One [redacted].'))

    def test_other_input_gives_the_1_0_0_result(self):
        empty = {**STORED, 'cases': [{'id': 'E', 'input': None, 'expected': []}]}
        for case in (STORED, empty, {**STORED, 'requestedAssurance': 'proof_required'}):
            new = evaluate_cases_110(deepcopy(case))
            self.assertEqual(new['modelVersion'], 'tm-grounding-eval-1.1.0')
            self.assertEqual(new, {**evaluate_cases(deepcopy(case)), 'modelVersion': 'tm-grounding-eval-1.1.0'})


if __name__ == '__main__':
    unittest.main()
