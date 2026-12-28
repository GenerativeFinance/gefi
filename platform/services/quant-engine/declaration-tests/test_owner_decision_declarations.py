"""The four 1.1.0 declarations built for the owner decisions of 24 December 2026 describe what their producers return."""
import copy
from hashlib import sha256
import json
from pathlib import Path
import sys
import unittest

from jsonschema import Draft202012Validator, FormatChecker

ENGINE = Path(__file__).resolve().parents[1]
PLATFORM = ENGINE.parents[1]
sys.path[:0] = [str(ENGINE), str(ENGINE / 'tests')]

import build_owner_decision_declarations as builder  # noqa: E402
from gefi_quant.cross_sectional_reversion_110 import cross_sectional_reversion  # noqa: E402
from gefi_quant.fx_triangular_110 import fx_triangular  # noqa: E402
from gefi_quant.macro_signal_110 import macro_signal  # noqa: E402
from gefi_quant.trend_following_110 import trend_following  # noqa: E402

ENTRIES = {'trend-following-1.1.0': trend_following, 'cross-sectional-reversion-1.1.0': cross_sectional_reversion,
           'macro-signal-1.1.0': macro_signal, 'fx-triangular-cycle-1.1.0': fx_triangular}


def load(name):
    return json.loads((ENGINE / 'declarations' / name).read_text())


class OwnerDecisionDeclarationTests(unittest.TestCase):
    def assertValid(self, schema, value):
        errors = Draft202012Validator(schema, format_checker=FormatChecker()).iter_errors(value)
        self.assertEqual([f'{list(e.absolute_path)}: {e.message[:200]}' for e in errors], [])

    def test_stored_files_are_what_the_builder_produces(self):
        built = builder.build()
        self.assertEqual([d['producer']['version'] for d, _ in built], list(ENTRIES))
        for declaration, example in built:
            version = declaration['producer']['version']
            with self.subTest(version=version):
                self.assertEqual(load(f'{version}.json'), json.loads(json.dumps(declaration)))
                self.assertEqual(load(f'{version}-example.json'), json.loads(json.dumps(example)))

    def test_pins_and_status(self):
        for version in ENTRIES:
            with self.subTest(version=version):
                d = load(f'{version}.json')
                for pinned in (d['producer'], *d['producer']['dependencies'], d['evidence']['historical']['declaration']):
                    self.assertEqual(sha256((PLATFORM / pinned['path']).read_bytes()).hexdigest(), pinned['sha256'])
                self.assertEqual(d['evidence']['revised']['experimentStatus'], 'not_run')
                self.assertNotIn(version.replace('-1.1.0', '-1.0.0'), json.dumps(d['outputSchema']))

    def test_live_output_matches_the_contract(self):
        for version, entry in ENTRIES.items():
            with self.subTest(version=version):
                d, request = load(f'{version}.json'), load(f'{version}-example.json')['input']
                self.assertValid(d['inputSchema'], request)
                self.assertValid(d['outputSchema'], entry(copy.deepcopy(request)))
                self.assertValid(d['outputSchema'], entry({**copy.deepcopy(request), 'requestedAssurance': 'proof_required'}))

    def test_the_new_refusals_match_the_contract(self):
        request = load('fx-triangular-cycle-1.1.0-example.json')['input']
        for places in (None, max(len(q[side].partition('.')[2]) for q in request['quotes'] for side in ('bid', 'ask'))):
            for quote in request['quotes']:
                quote['roundedToDecimals'] = places
            self.assertValid(load('fx-triangular-cycle-1.1.0.json')['outputSchema'], fx_triangular(copy.deepcopy(request)))
        d, request = load('cross-sectional-reversion-1.1.0.json'), load('cross-sectional-reversion-1.1.0-example.json')['input']
        request['panel'][-1]['assets'][0]['returnSincePrior'] = '-1'
        for half in (None, {'minimumObservations': 10, 'tStatisticThreshold': '-3'}, {'minimumObservations': 1000, 'tStatisticThreshold': '-3'}):
            self.assertValid(d['outputSchema'], cross_sectional_reversion({**copy.deepcopy(request), 'halfLife': half}))
        d, request = load('macro-signal-1.1.0.json'), load('macro-signal-1.1.0-example.json')['input']
        request['releases'][0]['period'] = 'Dec-2025'
        self.assertFalse(Draft202012Validator(d['inputSchema']).is_valid(request))


if __name__ == '__main__':
    unittest.main()
