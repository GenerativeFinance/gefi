"""vol-arb-black76-residual-1.1.0 declaration (GF-M64, #176): schemas, worked example, pins and its relation to 1.0.0.

The declaration and example were written by tests/record_vol_arb_width_declaration.py. Floats in the example are
compared to 1e-12 relative, because Black76 Greeks go through math.erfc and math.log, which can differ by an ulp
between platform math libraries.
"""
import copy
import hashlib
import json
import unittest
from pathlib import Path

from jsonschema import Draft202012Validator

from gefi_quant import vol_arb as v100
from gefi_quant.vol_arb_width import VERSION, vol_arb_width
from test_m64_vol_arb_width import assert_close

Q = Path(__file__).resolve().parents[1]
PLATFORM = Q.parent.parent
D = json.loads((Q / 'declarations' / f'{VERSION}.json').read_bytes())
E = json.loads((Q / 'declarations' / f'{VERSION}-example.json').read_bytes())
BASE = json.loads((Q / 'declarations' / 'vol-arb-black76-residual-1.0.0.json').read_bytes())


def pins(value):
    if isinstance(value, list):
        for item in value:
            yield from pins(item)
    elif isinstance(value, dict):
        if isinstance(value.get('path'), str) and 'sha256' in value:
            yield value['path'], value['sha256']
        for child in value.values():
            yield from pins(child)


class VolArbWidthDeclaration(unittest.TestCase):
    def test_schemas_and_worked_example(self):
        for key in ('inputSchema', 'outputSchema'):
            Draft202012Validator.check_schema(D[key])
        Draft202012Validator(D['inputSchema']).validate(E['input'])
        out = vol_arb_width(copy.deepcopy(E['input']))
        assert_close(self, out, E['output'])
        Draft202012Validator(D['outputSchema']).validate(out)
        blocked = vol_arb_width({**copy.deepcopy(E['input']), 'requestedAssurance': 'proof_required'})
        Draft202012Validator(D['outputSchema']).validate(blocked)
        rows = {r['id']: (r['classification'], r['widthStatus']) for r in out['quotes']}
        self.assertEqual(rows, {'c45': ('model_inside_bid_ask', 'within_limit'), 'c50': ('excluded_spread_too_wide', 'too_wide'),
                                'p55': ('quote_cheap_model_above_ask', 'within_limit'), 'c60': ('excluded', 'not_priced')})

    def test_the_width_rule_is_required_by_the_input_schema(self):
        bare = copy.deepcopy(E['input'])
        del bare['widthRule']
        self.assertFalse(Draft202012Validator(D['inputSchema']).is_valid(bare))
        self.assertTrue(Draft202012Validator(BASE['inputSchema']).is_valid(bare))

    def test_identity_and_every_pin_matches_its_bytes(self):
        p = D['producer']
        self.assertEqual((p['version'], p['modelVersionId'], p['module'], D['experimentId'], D['modelDefinitionId']),
                         (VERSION, 'vol-arb-black76-residual-1_1_0', 'gefi_quant.vol_arb_width', 'GF-M64',
                          BASE['modelDefinitionId']))
        found = dict(pins(D))
        for path in ('services/quant-engine/gefi_quant/vol_arb_width.py', 'services/quant-engine/gefi_quant/vol_arb.py',
                     'services/quant-engine/declarations/vol-arb-black76-residual-1.0.0.json'):
            self.assertIn(path, found)
        for path, sha in found.items():
            self.assertEqual(hashlib.sha256((PLATFORM / path).read_bytes()).hexdigest(), sha, path)

    def test_it_does_not_borrow_the_1_0_0_admission(self):
        self.assertEqual(D['evidence']['admission']['status'], 'not_measured_for_this_version')
        self.assertNotIn('protocol', D['evidence'])
        self.assertEqual(BASE['producer']['version'], v100.VERSION)
        self.assertEqual(BASE['evidence']['admission']['status'], 'failed')


if __name__ == '__main__':
    unittest.main()
