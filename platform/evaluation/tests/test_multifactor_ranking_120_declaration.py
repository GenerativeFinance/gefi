"""The declaration of multifactor-ranking-1.2.0 (#179) describes what its producer returns."""
import copy
from hashlib import sha256
import json
from pathlib import Path
import sys
import unittest

from jsonschema import Draft202012Validator, FormatChecker

PLATFORM = Path(__file__).resolve().parents[2]
ENGINE = PLATFORM / 'services/quant-engine'
sys.path[:0] = [str(ENGINE), str(ENGINE / 'tests')]

import build_multifactor_ranking_120_declaration as builder  # noqa: E402
from build_deal_model_declarations import text  # noqa: E402
from gefi_quant.cash import NumericalError  # noqa: E402
from gefi_quant.multifactor_ranking_120 import VERSION, multifactor_ranking  # noqa: E402

DECLARATION = json.loads((ENGINE / f'declarations/{VERSION}.json').read_text())
STUDY = json.loads((ENGINE / 'tests/reference_studies/multifactor-ranking-120-2026-12-29-observed.json').read_text())


def errors(key, value):
    found = Draft202012Validator(DECLARATION[key], format_checker=FormatChecker()).iter_errors(value)
    return [f'{list(e.absolute_path)}: {e.message[:200]}' for e in found]


class MultifactorRanking120Declaration(unittest.TestCase):
    def test_stored_files_are_what_the_builder_produces(self):
        for name, value in zip(('', '-example'), builder.build()):
            self.assertEqual((ENGINE / f'declarations/{VERSION}{name}.json').read_text(), text(value))

    def test_pins(self):
        history = DECLARATION['evidence']['historical']
        for pinned in (DECLARATION['producer'], *DECLARATION['producer']['dependencies'], history['declaration'], *DECLARATION['evidence']['revised']['tests']):
            self.assertEqual(sha256((PLATFORM / pinned['path']).read_bytes()).hexdigest(), pinned['sha256'])

    def test_every_frozen_case_conforms_or_is_a_declared_refusal(self):
        self.assertEqual((STUDY['status'], len(STUDY['cases'])), ('passed', 15))
        for case in STUDY['cases']:
            with self.subTest(case=case['id']):
                self.assertEqual(errors('inputSchema', case['input']), [])
                if 'errorCode' in case['observed']:
                    with self.assertRaises(NumericalError) as raised:
                        multifactor_ranking(copy.deepcopy(case['input']))
                    self.assertEqual(raised.exception.code, case['observed']['errorCode'])
                else:
                    self.assertEqual(multifactor_ranking(copy.deepcopy(case['input'])), case['observed'])
                    self.assertEqual(errors('outputSchema', case['observed']), [])

    def test_a_result_of_the_earlier_version_does_not_conform(self):
        observed = copy.deepcopy(next(case['observed'] for case in STUDY['cases'] if case['id'] == 'equal_scores_inside_a_bucket'))
        for change in ({'evaluation': {k: v for k, v in observed['evaluation'].items() if k != 'withoutOutcome'}}, {'ranking': [{**row, 'score': float(row['score'])} for row in observed['ranking']]}):
            self.assertNotEqual(errors('outputSchema', {**observed, **change}), [])


if __name__ == '__main__':
    unittest.main()
