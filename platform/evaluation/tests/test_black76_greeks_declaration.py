"""Closed GF-M64 numerical derivative interface and independent reference pins."""
import copy
import hashlib
import importlib.util
import json
import math
from pathlib import Path
import unittest
from jsonschema import Draft202012Validator, ValidationError

from frozen_owner_study import OWNER_TESTS
from gefi_quant.black76_greeks import VERSION,black76_greeks

PLATFORM=Path(__file__).resolve().parents[2];QUANT=OWNER_TESTS.parent


def equal(case,a,b):
    if isinstance(a,float) and isinstance(b,(int,float)):
        case.assertTrue(math.isclose(a,b,rel_tol=1e-12,abs_tol=1e-300),(a,b))
    elif isinstance(a,dict):
        case.assertEqual(set(a),set(b))
        for k in a:equal(case,a[k],b[k])
    elif isinstance(a,list):
        case.assertEqual(len(a),len(b))
        for x,y in zip(a,b):equal(case,x,y)
    else:case.assertEqual(a,b)


class Black76GreekDeclarationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.d=json.loads((QUANT/'declarations'/f'{VERSION}.json').read_bytes())
        cls.example=json.loads((QUANT/'declarations'/f'{VERSION}-example.json').read_bytes())
        cls.iv=Draft202012Validator(cls.d['inputSchema']);cls.ov=Draft202012Validator(cls.d['outputSchema'])

    def test_observed_closed_example_and_unsupported_proof(self):
        for key in ('inputSchema','outputSchema'):Draft202012Validator.check_schema(self.d[key])
        c=copy.deepcopy(self.example['input']);self.iv.validate(c)
        out=black76_greeks(c);self.ov.validate(out);equal(self,self.example['output'],out)
        c['requestedAssurance']='proof_required';self.ov.validate(black76_greeks(c))

    def test_missing_null_bool_extra_and_fabricated_success_refused(self):
        for mutate in (lambda c:c.pop('discountFactor'),lambda c:c.update(quantity=None),lambda c:c.update(forward=True),
            lambda c:c['scenarios'][0].update(liveOrder=True)):
            c=copy.deepcopy(self.example['input']);mutate(c)
            with self.assertRaises(ValidationError):self.iv.validate(c)
        for mutate in (lambda r:r.update(experimentStatus='passed'),lambda r:r.update(executionStatus='live'),
            lambda r:r['scenarios'][0].update(profitProbability=.9),lambda r:r['greeksPerUnit'].update(spotRho=1)):
            r=copy.deepcopy(self.example['output']);mutate(r)
            with self.assertRaises(ValidationError):self.ov.validate(r)

    def test_boundary_and_normal_underflow_shapes_keep_scope(self):
        c=copy.deepcopy(self.example['input']);c['yearFraction']='0'
        out=black76_greeks(c);self.ov.validate(out)
        self.assertIsNone(out['scenarios'][0]['hedgedNetPnl']);self.assertEqual(out['experimentStatus'],'not_run')
        c.update(yearFraction='1',forward='1000000',volatility='0.000001',scenarios=[])
        out=black76_greeks(c);self.ov.validate(out)
        self.assertEqual(out['precisionWarnings'],['binary64_normal_tail_underflow'])

    def test_exact_import_closure_independent_oracle_and_catalogue_pins(self):
        p=self.d['producer']
        for pin in [p,*p['dependencies'],*self.d['evidence'].values()]:
            self.assertEqual(hashlib.sha256((PLATFORM/pin['path']).read_bytes()).hexdigest(),pin['sha256'])
        spec=importlib.util.spec_from_file_location('greek_closure',PLATFORM/'ci/import_closure.py')
        closure=importlib.util.module_from_spec(spec);spec.loader.exec_module(closure)
        self.assertEqual(closure.closure(QUANT,PLATFORM/p['path']),sorted(pin['path'].removeprefix('services/quant-engine/') for pin in p['dependencies']))
        import ast
        builder=ast.parse((PLATFORM/self.d['evidence']['independentBuilder']['path']).read_text())
        imports=[n.module for n in ast.walk(builder) if isinstance(n,ast.ImportFrom)]
        self.assertFalse(any(n and n.startswith('gefi_quant') for n in imports))
        registry=json.loads((PLATFORM/'packages/schemas/src/domain/catalogue.v1.json').read_bytes())
        self.assertEqual(next(m for m in registry if m['id']==self.d['modelDefinitionId'])['experimentId'],'GF-M64')


if __name__=='__main__':unittest.main()
