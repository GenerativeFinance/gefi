"""credit-oracle-bounded-1.0.0 declaration (#119): pins, closure, worked example, the 1.0.0 contract embedded unchanged."""
from copy import deepcopy
from hashlib import sha256
import importlib.util
import json
from pathlib import Path
import unittest
from jsonschema import Draft202012Validator
from gefi_quant.cash import NumericalError
from gefi_quant.credit_oracle_bounded import VERSION, score_borrower_bounded

PLATFORM = Path(__file__).resolve().parents[2]
QUANT = PLATFORM / 'services/quant-engine'


class CreditBoundedDeclarationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.d = json.loads((QUANT / 'declarations' / f'{VERSION}.json').read_bytes())
        cls.e = json.loads((QUANT / 'declarations' / f'{VERSION}-example.json').read_bytes())
        cls.up = json.loads((QUANT / 'declarations/credit-oracle-1.0.0.json').read_bytes())
        cls.iv, cls.ov = Draft202012Validator(cls.d['inputSchema']), Draft202012Validator(cls.d['outputSchema'])

    def test_pins_and_import_closure(self):
        p = self.d['producer']
        self.assertEqual((p['version'], p['modelVersionId']), (VERSION, VERSION.replace('.', '_')))
        for pin in [p, *p['dependencies'], self.d['upstreamContract'], self.d['historicalEvidence']['report']]:
            self.assertEqual(sha256((PLATFORM / pin['path']).read_bytes()).hexdigest(), pin['sha256'], pin['path'])
        spec = importlib.util.spec_from_file_location('credit_bounded_closure', PLATFORM / 'ci/import_closure.py')
        module = importlib.util.module_from_spec(spec); spec.loader.exec_module(module)
        self.assertEqual(module.closure(QUANT, PLATFORM / p['path']),
                         sorted(d['path'].removeprefix('services/quant-engine/') for d in p['dependencies']))

    def test_worked_example_replays(self):
        for k in ('inputSchema', 'outputSchema'):
            Draft202012Validator.check_schema(self.d[k])
        self.iv.validate(self.e['input']); self.ov.validate(self.e['output'])
        self.assertEqual(score_borrower_bounded(deepcopy(self.e['input'])), self.e['output'])

    def test_upstream_contract_and_evidence_preserved(self):
        self.assertEqual(self.d['inputSchema'], self.up['inputSchema'])
        for field in ('units', 'horizon', 'rounding', 'missingValues', 'permittedUse'):
            self.assertEqual(self.d[field], self.up[field], field)
        self.assertTrue(set(self.up['limitations']) <= set(self.d['limitations']))
        self.assertEqual(self.d['historicalEvidence']['outcome'], 'inconclusive')
        self.assertEqual(self.d['historicalEvidence']['report'], self.up['evidence']['finalAttempt'])
        # Output: 1.0.0's branches with only the version constant changed and the upstream version added.
        for old, new in zip(self.up['outputSchema']['oneOf'], self.d['outputSchema']['oneOf'], strict=True):
            new = deepcopy(new)
            self.assertEqual(new['properties'].pop('modelVersion'), {'const': VERSION})
            self.assertEqual(new['properties'].pop('upstreamModelVersion'), {'const': 'credit-oracle-1.0.0'})
            new['required'].remove('upstreamModelVersion')
            old = deepcopy(old); old['properties'].pop('modelVersion')
            self.assertEqual(new, old)

    def test_refused_domain_is_schema_valid_and_typed(self):
        # Each input is accepted by the declared (and 1.0.0) input schema, yet has no PD: the refusal is the contract.
        for path in (('scorecard', 'features', 2, 'reference'), ('applicant', 'features', 'dti', 'value')):
            c = deepcopy(self.e['input']); t = c
            for k in path[:-1]:
                t = t[k]
            t[path[-1]] = '100000000000000000' if path[0] == 'scorecard' else '-100000000000000000'
            self.iv.validate(c)
            with self.assertRaises(NumericalError) as raised:
                score_borrower_bounded(c)
            self.assertEqual(raised.exception.code, 'LOG_ODDS_OUT_OF_RANGE')
        self.assertIn('LOG_ODDS_OUT_OF_RANGE', self.d['refusals']['overflow'])

    def test_accountability_is_inline_and_no_result_is_claimed(self):
        self.assertTrue(self.d['owner'] and self.d['prohibitedUses'])
        self.assertEqual(self.d['dataRequirement'], 'none')
        self.assertNotIn('evidence', self.d)  # no GF-M06 attempt measured this version
        self.assertEqual(self.e['output']['experimentStatus'], 'not_run')


if __name__ == '__main__':
    unittest.main()
