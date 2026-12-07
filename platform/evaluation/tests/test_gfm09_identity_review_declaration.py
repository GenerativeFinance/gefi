import ast
import hashlib
import json
from pathlib import Path
import sys
import unittest
from jsonschema import Draft202012Validator
ROOT=Path(__file__).resolve().parents[2];Q=ROOT/'services/quant-engine';sys.path.insert(0,str(Q))
from gefi_quant.vendor_identity_review import VERSION,build_identity_review

class VendorIdentityDeclaration(unittest.TestCase):
    def test_closed_example_complete_pins_and_planned_availability(self):
        d=json.loads((Q/'declarations'/f'{VERSION}.json').read_bytes());e=json.loads((Q/'declarations'/f'{VERSION}-example.json').read_bytes())
        for s in (d['inputSchema'],d['outputSchema']):Draft202012Validator.check_schema(s)
        Draft202012Validator(d['inputSchema']).validate(e['input'])
        r=build_identity_review(e['input']);self.assertEqual(r,e['output']);Draft202012Validator(d['outputSchema']).validate(r)
        pins={p['path']:p['sha256'] for p in [d['producer'],*d['producer']['dependencies']]};visited=set()
        def walk(n):
            p=f'services/quant-engine/gefi_quant/{n}.py'
            if p in visited:return
            visited.add(p);b=(ROOT/p).read_bytes();self.assertEqual(hashlib.sha256(b).hexdigest(),pins[p])
            for x in ast.walk(ast.parse(b)):
                if isinstance(x,ast.ImportFrom) and x.level==1:
                    if x.module:walk(x.module.split('.')[0])
                    else:
                        for name in x.names:walk(name.name)
        walk('vendor_identity_review');walk('__init__');self.assertEqual(set(pins),visited)
        self.assertEqual(d['evidence']['productAvailability'],'planned')
        old=d['evidence']['historicalIncidentStudy']
        self.assertEqual(hashlib.sha256((ROOT/old['path']).read_bytes()).hexdigest(),old['sha256'])
        self.assertEqual(r['mergesApplied'],0)
