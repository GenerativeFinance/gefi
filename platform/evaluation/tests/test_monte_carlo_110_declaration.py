"""The declaration of monte-carlo-1.1.0 (#200) describes what its producer returns."""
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

import build_monte_carlo_110_declaration as builder  # noqa: E402
from gefi_quant.cash import NumericalError  # noqa: E402
from gefi_quant.monte_carlo_110 import VERSION, monte_carlo  # noqa: E402

DECLARATION = json.loads((ENGINE / f'declarations/{VERSION}.json').read_text())
EXAMPLE = json.loads((ENGINE / f'declarations/{VERSION}-example.json').read_text())
STUDY = json.loads((ENGINE / 'tests/reference_studies/monte-carlo-110-2027-01-01-observed.json').read_text())


def errors(key, value):
    found = Draft202012Validator(DECLARATION[key], format_checker=FormatChecker()).iter_errors(value)
    return [f'{list(e.absolute_path)}: {e.message[:200]}' for e in found]


class MonteCarlo110Declaration(unittest.TestCase):
    def same(self, got, expected):
        """Equal, except that the last digits of a level may differ on another computer."""
        if isinstance(expected, dict):
            self.assertEqual(list(got), list(expected))
            got, expected = list(got.values()), list(expected.values())
        if isinstance(expected, list):
            self.assertEqual(len(got), len(expected))
            for one, two in zip(got, expected):
                self.same(one, two)
        elif isinstance(expected, float):
            self.assertAlmostEqual(got, expected, delta=1e-9 * max(1, abs(expected)))
        else:
            self.assertEqual(got, expected)

    def test_stored_files_are_what_the_builder_produces(self):
        declaration, example = builder.build()
        self.assertEqual(DECLARATION, declaration)
        self.same(example, EXAMPLE)

    def test_pins(self):
        evidence = DECLARATION['evidence']
        for pinned in (DECLARATION['producer'], *DECLARATION['producer']['dependencies'], evidence['historical']['declaration'], *evidence['revised']['tests']):
            self.assertEqual(sha256((PLATFORM / pinned['path']).read_bytes()).hexdigest(), pinned['sha256'])

    def test_every_frozen_case_conforms_or_is_a_declared_refusal(self):
        self.assertEqual((STUDY['status'], len(STUDY['cases'])), ('passed', 14))
        not_accepted = []
        for case in STUDY['cases']:
            with self.subTest(case=case['id']):
                if errors('inputSchema', case['input']):
                    not_accepted.append(case['observed']['errorCode'])
                if 'errorCode' in case['observed']:
                    with self.assertRaises(NumericalError) as raised:
                        monte_carlo(copy.deepcopy(case['input']))
                    self.assertEqual(raised.exception.code, case['observed']['errorCode'])
                else:
                    self.same(monte_carlo(copy.deepcopy(case['input'])), case['observed'])
                    self.assertEqual(errors('outputSchema', case['observed']), [])
        self.assertEqual(sorted(not_accepted), ['INITIAL_INDEX_DOMAIN', 'UNSUPPORTED_SIMULATION_POLICY'])

    def test_facts_about_the_computer_do_not_conform(self):
        self.assertEqual(errors('outputSchema', EXAMPLE['output']), [])
        self.assertNotEqual(errors('outputSchema', {**EXAMPLE['output'], 'runtimeObservation': {}}), [])


if __name__ == '__main__':
    unittest.main()
