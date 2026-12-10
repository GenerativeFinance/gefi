"""GF-M58 conditional ledger schema, refusal and preserved producer binding."""
import copy
import hashlib
import importlib.util
import json
import math
from pathlib import Path
import unittest
from jsonschema import Draft202012Validator, ValidationError

from frozen_owner_study import OWNER_TESTS
from gefi_quant.pairs_financing import VERSION,pairs_financing

PLATFORM=Path(__file__).resolve().parents[2]
QUANT=OWNER_TESTS.parent


def compare(case, expected, actual):
    if isinstance(expected,float) and isinstance(actual,(int,float)):
        case.assertTrue(math.isclose(expected,actual,rel_tol=1e-12,abs_tol=1e-13),(expected,actual))
    elif isinstance(expected,dict):
        case.assertEqual(set(expected),set(actual))
        for k in expected:compare(case,expected[k],actual[k])
    elif isinstance(expected,list):
        case.assertEqual(len(expected),len(actual))
        for a,b in zip(expected,actual):compare(case,a,b)
    else:case.assertEqual(expected,actual)


class PairsFinancingDeclarationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.d=json.loads((QUANT/'declarations'/f'{VERSION}.json').read_bytes())
        cls.example=json.loads((QUANT/'declarations'/f'{VERSION}-example.json').read_bytes())
        cls.inputs=Draft202012Validator(cls.d['inputSchema']);cls.outputs=Draft202012Validator(cls.d['outputSchema'])

    def test_closed_schema_and_observed_example(self):
        for key in ('inputSchema','outputSchema'):Draft202012Validator.check_schema(self.d[key])
        c=copy.deepcopy(self.example['input']);self.inputs.validate(c)
        observed=pairs_financing(c);self.outputs.validate(observed);compare(self,self.example['output'],observed)
        self.assertEqual(observed['experimentStatus'],'not_run')
        c['requestedAssurance']='proof_required';self.outputs.validate(pairs_financing(c))

    def test_refusal_and_recall_are_distinct_valid_outcomes(self):
        c=copy.deepcopy(self.example['input']);t=self.example['output']['trades'][0]
        short=next(k for k,q in t['quantities'].items() if q<0)
        c['terms'][short]['borrowAvailable'][t['entryBar']]=False
        refused=pairs_financing(c);self.outputs.validate(refused)
        self.assertEqual(refused['trades'][0]['status'],'refused_borrow')
        self.assertNotIn('netPnl',refused['trades'][0])
        c['terms'][short]['borrowAvailable'][t['entryBar']]=True
        c['terms'][short]['borrowAvailable'][t['entryBar']+1]=False
        recalled=pairs_financing(c);self.outputs.validate(recalled)
        self.assertEqual(recalled['trades'][0]['exitReason'],'borrow_recalled')
        c=copy.deepcopy(self.example['input']);c['maxEntryGrossNotional']='1'
        capped=pairs_financing(c);self.outputs.validate(capped)
        self.assertEqual(capped['trades'][0]['status'],'refused_exposure')

    def test_missing_extra_bool_null_and_fabricated_success_rejected(self):
        for mutate in (lambda c:c['terms']['y'].pop('borrowAvailable'),lambda c:c['terms']['x'].update(liveBorrow=True),
            lambda c:c['terms']['y']['fundingPerBar'].__setitem__(70,None),lambda c:c['signal']['evaluation'].update(extra=True),
            lambda c:c['signal'].update(fillDelayBars=False)):
            c=copy.deepcopy(self.example['input']);mutate(c)
            with self.assertRaises(ValidationError):self.inputs.validate(c)
        for mutate in (lambda r:r.update(executionStatus='live'),lambda r:r['summary'].update(sharpe=3),
            lambda r:r['trades'][0].update(liveOrderId='invented'),lambda r:r.update(experimentStatus='passed')):
            r=copy.deepcopy(self.example['output']);mutate(r)
            with self.assertRaises(ValidationError):self.outputs.validate(r)

    def test_source_import_closure_and_registry_identity(self):
        p=self.d['producer']
        for pin in [p,*p['dependencies']]:
            self.assertEqual(hashlib.sha256((PLATFORM/pin['path']).read_bytes()).hexdigest(),pin['sha256'])
        spec=importlib.util.spec_from_file_location('pairs_closure',PLATFORM/'ci/import_closure.py')
        closure=importlib.util.module_from_spec(spec);spec.loader.exec_module(closure)
        self.assertEqual(closure.closure(QUANT,PLATFORM/p['path']),sorted(pin['path'].removeprefix('services/quant-engine/') for pin in p['dependencies']))
        registry=json.loads((PLATFORM/'packages/schemas/src/domain/catalogue.v1.json').read_bytes())
        self.assertEqual(next(m for m in registry if m['id']==self.d['modelDefinitionId'])['experimentId'],'GF-M58')


if __name__=='__main__':unittest.main()
