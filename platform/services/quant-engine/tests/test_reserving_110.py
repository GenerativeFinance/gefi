"""reserving-1.1.0 (#204) keeps every amount of 1.0.1 and says where the claims data is old or thin."""
import copy
import json
import unittest
from pathlib import Path

from gefi_quant.cash import NumericalError
from gefi_quant.reserving import reserving as version_101
from gefi_quant.reserving_110 import reserving

CASES = json.loads((Path(__file__).parent / 'reference_studies/reserving-gap-2026-12-03-inputs.json').read_text())['cases']
BASE = CASES[0]['input']
NEW = ('modelVersion', 'cohortsBehindValuationDate', 'factorsFromOneYear')


class Reserving110(unittest.TestCase):
    def test_every_amount_is_that_of_the_earlier_version(self):
        for case in CASES:
            with self.subTest(case=case['id']):
                out, before = reserving(copy.deepcopy(case['input'])), version_101(case['input'])
                self.assertEqual({k: v for k, v in out.items() if k not in NEW}, {k: v for k, v in before.items() if k not in NEW})

    def test_an_age_that_was_not_supplied_is_not_missing(self):
        out = reserving({**BASE, 'valuationDate': '2030-12-31', 'triangle': [['100', '150', '180']] * 3, 'paidToDateMinor': ['180'] * 3, 'reportedToDateMinor': ['180'] * 3})
        self.assertEqual((out['cohortsBehindValuationDate'], out['factorsFromOneYear']), ([], []))

    def test_the_last_day_of_a_year_counts(self):
        def behind(day):
            return [row['accidentYear'] for row in reserving({**BASE, 'valuationDate': day})['cohortsBehindValuationDate']]
        self.assertEqual([behind(day) for day in ('2025-12-31', '2026-12-30', '2026-12-31')], [[], [], [2024, 2025]])

    def test_refusals_stay(self):
        for change, code in (({'requestedAssurance': 'some'}, 'ASSURANCE_POLICY'), ({'extra': 1}, 'INPUT_FIELDS'), ({'method': 'other'}, 'RESERVING_POLICY')):
            with self.subTest(change), self.assertRaises(NumericalError) as raised:
                reserving({**BASE, **change})
            self.assertEqual(raised.exception.code, code)
        self.assertEqual(reserving({**BASE, 'requestedAssurance': 'proof_required'})['computationStatus'], 'blocked')


if __name__ == '__main__':
    unittest.main()
