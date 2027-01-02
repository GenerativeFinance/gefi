"""The declaration of reserving-1.1.0 (#204) describes what its producer returns."""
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

import build_reserving_110_declaration as builder  # noqa: E402
from build_deal_model_declarations import text  # noqa: E402
from gefi_quant.cash import NumericalError  # noqa: E402
from gefi_quant.reserving_110 import VERSION, reserving  # noqa: E402

DECLARATION = json.loads((ENGINE / f'declarations/{VERSION}.json').read_text())
EXAMPLE = json.loads((ENGINE / f'declarations/{VERSION}-example.json').read_text())
STUDY = json.loads((ENGINE / 'tests/reference_studies/reserving-110-2027-01-01-observed.json').read_text())


def errors(key, value):
    found = Draft202012Validator(DECLARATION[key], format_checker=FormatChecker()).iter_errors(value)
    return [f'{list(e.absolute_path)}: {e.message[:200]}' for e in found]


class Reserving110Declaration(unittest.TestCase):
    def test_stored_files_are_what_the_builder_produces(self):
        for name, value in zip(('', '-example'), builder.build()):
            self.assertEqual((ENGINE / f'declarations/{VERSION}{name}.json').read_text(), text(value))

    def test_pins(self):
        evidence = DECLARATION['evidence']
        for pinned in (DECLARATION['producer'], *DECLARATION['producer']['dependencies'], *evidence['revised']['tests']):
            self.assertEqual(sha256((PLATFORM / pinned['path']).read_bytes()).hexdigest(), pinned['sha256'])

    def test_every_frozen_case_conforms_or_is_a_declared_refusal(self):
        self.assertEqual((STUDY['status'], len(STUDY['cases'])), ('passed', 20))
        not_accepted = []
        for case in STUDY['cases']:
            with self.subTest(case=case['id']):
                if errors('inputSchema', case['input']):
                    not_accepted.append(case['observed']['errorCode'])
                if 'errorCode' in case['observed']:
                    with self.assertRaises(NumericalError) as raised:
                        reserving(copy.deepcopy(case['input']))
                    self.assertEqual(raised.exception.code, case['observed']['errorCode'])
                else:
                    self.assertEqual(reserving(copy.deepcopy(case['input'])), case['observed'])
                    self.assertEqual(errors('outputSchema', case['observed']), [])
        self.assertEqual(sorted(not_accepted), [])

    def test_a_result_of_the_earlier_version_does_not_conform(self):
        self.assertEqual(errors('outputSchema', EXAMPLE['output']), [])
        self.assertNotEqual(errors('outputSchema', {k: v for k, v in EXAMPLE['output'].items() if k != 'cohortsBehindValuationDate'}), [])


if __name__ == '__main__':
    unittest.main()
