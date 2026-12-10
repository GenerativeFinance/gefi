"""Exact-clock declaration consumer checks; no historical performance inference."""
from copy import deepcopy
import hashlib
import importlib.util
import json
from pathlib import Path
import unittest
from jsonschema import Draft202012Validator,ValidationError
from frozen_owner_study import OWNER_TESTS
from gefi_quant.hft_exact_clock import VERSION,hft_exact_clock
from s06_model_references import run_s06_model_reference

QUANT=OWNER_TESTS.parent;PLATFORM=QUANT.parents[1]

class HftExactClockDeclarationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.d=json.loads((QUANT/'declarations'/f'{VERSION}.json').read_bytes())
        cls.example=json.loads((QUANT/'declarations'/f'{VERSION}-example.json').read_bytes())
        cls.iv=Draft202012Validator(cls.d['inputSchema']);cls.ov=Draft202012Validator(cls.d['outputSchema'])

    def test_worked_closed_input_output_and_proof(self):
        for key in ('inputSchema','outputSchema'):Draft202012Validator.check_schema(self.d[key])
        c=deepcopy(self.example['input']);self.iv.validate(c)
        out=hft_exact_clock(c);self.ov.validate(out);self.assertEqual(out,self.example['output'])
        c['requestedAssurance']='proof_required';out=hft_exact_clock(c);self.ov.validate(out)
        self.assertEqual(out['code'],'UNSUPPORTED_CAPABILITY')

    def test_closed_clock_shape_and_no_fabricated_labels_or_execution(self):
        for mutate in (lambda c:c['messages'][0].update(seq=1),lambda c:c.update(dataCoverageEndNs='01'),
            lambda c:c['messages'][0]['bids'][0].update(size=True),lambda c:c.update(extra=True)):
            c=deepcopy(self.example['input']);mutate(c)
            with self.assertRaises(ValidationError):self.iv.validate(c)
        for mutate in (lambda r:r.update(experimentStatus='passed'),lambda r:r.update(executionStatus='live'),
            lambda r:r['signalByDelay'][0]['samples'][0].update(sampleTimeNs=9007199254740992),
            lambda r:r['signalByDelay'][0]['samples'][1].update(labelStatus='observed_horizon_inside_declared_coverage'),
            lambda r:r['signalByDelay'][0].update(labelledCount=0)):
            r=deepcopy(self.example['output']);mutate(r)
            with self.assertRaises(ValidationError):self.ov.validate(r)

    def test_recovery_hawkes_and_all_unavailable_output_shapes(self):
        from test_m66_hft_exact_clock import supplied
        from test_m66_hft_signal import base,cases
        for case in cases():
            c=supplied(case['input']);self.iv.validate(c);self.ov.validate(hft_exact_clock(c))
        c=base();c['hawkes']={'mu':'0.5','alpha':'0','beta':'1','windowStartNs':0,'windowEndNs':2000,'timeUnitNs':1000}
        self.ov.validate(hft_exact_clock(supplied(c)))
        c=supplied();c['sampleTimesNs']=['2000'];out=hft_exact_clock(c);self.ov.validate(out)
        self.assertIsNone(out['signalByDelay'][0]['meanSquaredError'])

    def test_complete_source_closure_and_catalogue_identity_pins(self):
        p=self.d['producer']
        for pin in [p,*p['dependencies']]:
            self.assertEqual(hashlib.sha256((PLATFORM/pin['path']).read_bytes()).hexdigest(),pin['sha256'])
        spec=importlib.util.spec_from_file_location('hft_closure',PLATFORM/'ci/import_closure.py')
        closure=importlib.util.module_from_spec(spec);spec.loader.exec_module(closure)
        self.assertEqual(closure.closure(QUANT,PLATFORM/p['path']),sorted(p['path'].removeprefix('services/quant-engine/') for p in p['dependencies']))
        registry=json.loads((PLATFORM/'packages/schemas/src/domain/catalogue.v1.json').read_bytes())
        self.assertEqual(next(m for m in registry if m['id']==self.d['modelDefinitionId'])['experimentId'],'GF-M66')

    def test_unchanged_owner_admission_replays_five_cases_nineteen_checks(self):
        r=run_s06_model_reference('hft-signal')
        self.assertEqual((r['status'],r['experiment_status']),('passed','not_run'))
        self.assertEqual(len(r['observations']),5);self.assertEqual(sum(len(o['checks']) for o in r['observations']),19)

    def test_retained_independent_references_replay_without_using_observed_as_oracle(self):
        root=QUANT/'tests/reference_studies/hft-exact-clock-2026-12-07'
        manifest=json.loads((root/'manifest.json').read_bytes())
        for name,digest in manifest['fileSha256'].items():
            if name.endswith('.log'):continue # test log is written by the current invocation
            self.assertEqual(hashlib.sha256((root/name).read_bytes()).hexdigest(),digest)
        references=json.loads((root/'inputs-and-independent-expectations.json').read_bytes())
        count=0
        for case in references['cases']:
            result=hft_exact_clock(case['input']);self.iv.validate(case['input']);self.ov.validate(result)
            for check in case['checks']:
                actual=result
                for key in check['path'].split('.'):
                    actual=actual[int(key)] if isinstance(actual,list) else actual[key]
                expected=check['expected']
                if isinstance(expected,float):self.assertLessEqual(abs(actual-expected),1e-14)
                else:self.assertEqual(actual,expected)
                count+=1
        self.assertEqual((len(references['cases']),count),(10,40))

if __name__=='__main__':unittest.main()
