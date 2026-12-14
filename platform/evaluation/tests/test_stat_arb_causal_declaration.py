"""Closed model contract and source closure; synthetic observed examples are not performance oracles."""
import copy
import hashlib
import importlib.util
import json
import math
from pathlib import Path
import unittest
from jsonschema import Draft202012Validator, ValidationError

from frozen_owner_study import OWNER_TESTS
from gefi_quant.stat_arb_causal import VERSION, stat_arb_causal

QUANT=OWNER_TESTS.parent
PLATFORM=Path(__file__).resolve().parents[2]


def assert_close(case, a, b):
    if isinstance(a,float) and isinstance(b,(int,float)):
        case.assertTrue(math.isclose(a,b,rel_tol=1e-12,abs_tol=1e-14),(a,b))
    elif isinstance(a,dict):
        case.assertEqual(set(a),set(b))
        for key in a:assert_close(case,a[key],b[key])
    elif isinstance(a,list):
        case.assertEqual(len(a),len(b))
        for x,y in zip(a,b):assert_close(case,x,y)
    else:case.assertEqual(a,b)


class StatArbCausalDeclarationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.declaration=json.loads((QUANT/'declarations'/f'{VERSION}.json').read_bytes())
        cls.example=json.loads((QUANT/'declarations'/f'{VERSION}-example.json').read_bytes())

    def test_shapes_observed_example_and_blocked_capability(self):
        d=self.declaration;c=self.example['input']
        for key in ['inputSchema','outputSchema']:Draft202012Validator.check_schema(d[key])
        Draft202012Validator(d['inputSchema']).validate(c)
        out=stat_arb_causal(c)
        Draft202012Validator(d['outputSchema']).validate(out)
        assert_close(self,self.example['output'],out)
        c=copy.deepcopy(c);c['requestedAssurance']='proof_required'
        blocked=stat_arb_causal(c)
        Draft202012Validator(d['outputSchema']).validate(blocked)
        self.assertEqual(blocked['code'],'UNSUPPORTED_CAPABILITY')
        self.assertEqual(out['experimentStatus'],'not_run')

    def test_closed_nested_fields_and_missing_zero_null_are_distinct(self):
        schema=Draft202012Validator(self.declaration['inputSchema'])
        for mutate in [lambda c:c.update(unregisteredPolicy=True),lambda c:c['assets'][0].update(extra=1),
                       lambda c:c['assets'][0].pop('borrowAvailable'),lambda c:c.update(fillDelayBars=False),
                       lambda c:c['multipleTesting'].update(extra=True),lambda c:c['folds'][0]['train'].update(extra=1)]:
            c=copy.deepcopy(self.example['input']);mutate(c)
            with self.assertRaises(ValidationError):schema.validate(c)
        c=copy.deepcopy(self.example['input']);c['fundingPerBar']='0'
        schema.validate(c);stat_arb_causal(c)
        c['fundingPerBar']=None
        with self.assertRaises(ValidationError):schema.validate(c)

    def test_exact_source_import_closure_and_catalogue_identity(self):
        p=self.declaration['producer']
        for pin in [p,*p['dependencies']]:
            self.assertEqual(hashlib.sha256((PLATFORM/pin['path']).read_bytes()).hexdigest(),pin['sha256'])
        spec=importlib.util.spec_from_file_location('closure_check',PLATFORM/'ci/import_closure.py')
        module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
        self.assertEqual(module.closure(QUANT,PLATFORM/p['path']),
                         sorted(x['path'].removeprefix('services/quant-engine/') for x in p['dependencies']))
        registry=json.loads((PLATFORM/'packages/schemas/src/domain/catalogue.v1.json').read_bytes())
        model=next(x for x in registry if x['id']==self.declaration['modelDefinitionId'])
        self.assertEqual(model['experimentId'],'GF-M57')

    def test_output_rejects_an_unmeasured_crowding_score_and_unbound_success(self):
        schema=Draft202012Validator(self.declaration['outputSchema'])
        for mutate in [lambda r:r['crowding'].update(value=.5),lambda r:r.update(computationStatus='passed'),
                       lambda r:r['summary'].update(guaranteedReturn=1),lambda r:r['folds'][0]['rows'][0].update(liveOrderId='fake')]:
            out=copy.deepcopy(self.example['output']);mutate(out)
            with self.assertRaises(ValidationError):schema.validate(out)


if __name__=='__main__':unittest.main()
