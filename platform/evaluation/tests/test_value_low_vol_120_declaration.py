"""The declaration of value-low-vol-1.2.0 (#181) describes what its producer returns."""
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

import build_value_low_vol_120_declaration as builder  # noqa: E402
from build_deal_model_declarations import text  # noqa: E402
from gefi_quant.cash import NumericalError  # noqa: E402
from gefi_quant.value_low_vol_120 import VERSION, value_low_vol_screen  # noqa: E402

DECLARATION = json.loads((ENGINE / f'declarations/{VERSION}.json').read_text())
STUDY = json.loads((ENGINE / 'tests/reference_studies/value-low-vol-120-2026-12-29-observed.json').read_text())


def errors(key, value):
    found = Draft202012Validator(DECLARATION[key], format_checker=FormatChecker()).iter_errors(value)
    return [f'{list(e.absolute_path)}: {e.message[:200]}' for e in found]


class ValueLowVol120Declaration(unittest.TestCase):
    def test_stored_files_are_what_the_builder_produces(self):
        for name, value in zip(('', '-example'), builder.build()):
            self.assertEqual((ENGINE / f'declarations/{VERSION}{name}.json').read_text(), text(value))

    def test_pins(self):
        evidence = DECLARATION['evidence']
        for pinned in (DECLARATION['producer'], *DECLARATION['producer']['dependencies'], evidence['independentInputs'], *evidence['revised']['tests']):
            self.assertEqual(sha256((PLATFORM / pinned['path']).read_bytes()).hexdigest(), pinned['sha256'])

    def test_every_frozen_case_conforms_or_is_a_declared_refusal(self):
        self.assertEqual((STUDY['status'], len(STUDY['cases'])), ('passed', 15))
        for case in STUDY['cases']:
            with self.subTest(case=case['id']):
                self.assertEqual(errors('inputSchema', case['input']), [])
                if 'errorCode' in case['observed']:
                    with self.assertRaises(NumericalError) as raised:
                        value_low_vol_screen(copy.deepcopy(case['input']))
                    self.assertEqual(raised.exception.code, case['observed']['errorCode'])
                else:
                    self.assertEqual(value_low_vol_screen(copy.deepcopy(case['input'])), case['observed'])
                    self.assertEqual(errors('outputSchema', case['observed']), [])

    def test_a_result_of_the_earlier_version_does_not_conform(self):
        observed = next(case['observed'] for case in STUDY['cases'] if case['id'] == 'equal_values_at_the_edge')
        screen = {k: v for k, v in observed['screens']['value'].items() if k not in ('wanted', 'tieGroups')}
        for change in ({'screens': {**observed['screens'], 'value': screen}}, {'securities': [{**row, 'bookToPriceDecimal': 0.1} for row in observed['securities']]}):
            self.assertNotEqual(errors('outputSchema', {**observed, **change}), [])


if __name__ == '__main__':
    unittest.main()
