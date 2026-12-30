"""The declaration of reversal-detector-1.2.0 (#166) describes what its producer returns."""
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

import build_reversal_detector_120_declaration as builder  # noqa: E402
from build_deal_model_declarations import text  # noqa: E402
from gefi_quant.cash import NumericalError  # noqa: E402
from gefi_quant.reversal_detector_120 import VERSION, reversal_detector  # noqa: E402

DECLARATION = json.loads((ENGINE / f'declarations/{VERSION}.json').read_text())
STUDY = json.loads((ENGINE / 'tests/reference_studies/reversal-detector-120-2026-12-29-observed.json').read_text())


def errors(key, value):
    found = Draft202012Validator(DECLARATION[key], format_checker=FormatChecker()).iter_errors(value)
    return [f'{list(e.absolute_path)}: {e.message[:200]}' for e in found]


class ReversalDetector120Declaration(unittest.TestCase):
    def test_stored_files_are_what_the_builder_produces(self):
        for name, value in zip(('', '-example'), builder.build()):
            self.assertEqual((ENGINE / f'declarations/{VERSION}{name}.json').read_text(), text(value))

    def test_pins(self):
        history = DECLARATION['evidence']['historical']
        for pinned in (DECLARATION['producer'], *DECLARATION['producer']['dependencies'], history['declaration'], *DECLARATION['evidence']['revised']['tests']):
            self.assertEqual(sha256((PLATFORM / pinned['path']).read_bytes()).hexdigest(), pinned['sha256'])

    def test_every_frozen_case_conforms_or_is_a_declared_refusal(self):
        self.assertEqual((STUDY['status'], len(STUDY['cases'])), ('passed', 10))
        for case in STUDY['cases']:
            with self.subTest(case=case['id']):
                self.assertEqual(errors('inputSchema', case['input']), [])
                if 'errorCode' in case['observed']:
                    with self.assertRaises(NumericalError) as raised:
                        reversal_detector(copy.deepcopy(case['input']))
                    self.assertEqual(raised.exception.code, case['observed']['errorCode'])
                else:
                    self.assertEqual(reversal_detector(copy.deepcopy(case['input'])), case['observed'])
                    self.assertEqual(errors('outputSchema', case['observed']), [])

    def test_every_status_conforms(self):
        base = next(case['input'] for case in STUDY['cases'] if case['id'] == 'turns_of_exactly_ten_percent')
        seen = {case['observed'].get('computationStatus') for case in STUDY['cases']} - {None}
        self.assertEqual(seen, {'computed_provisional', 'abstained_insufficient_data', 'unavailable_no_resolved_bars', 'blocked'})
        # With a window longer than the prices no bar can be used.
        request = copy.deepcopy(base)
        request['event'].update(priorBars=500, horizonBars=500)
        observed = reversal_detector(request)
        self.assertEqual((observed['computationStatus'], errors('outputSchema', observed)), ('unavailable_no_resolved_bars', []))

    def test_a_single_base_rate_does_not_conform(self):
        observed = copy.deepcopy(STUDY['cases'][0]['observed'])
        observed['trainingBaseRate'] = 0.5
        self.assertNotEqual(errors('outputSchema', observed), [])


if __name__ == '__main__':
    unittest.main()
