"""Source and consumer contract for the separate GF-M82 gap ledger."""
from copy import deepcopy
from hashlib import sha256
import importlib.util
import json
from pathlib import Path
import unittest
from jsonschema import Draft202012Validator,ValidationError
from frozen_owner_study import OWNER_TESTS
from gefi_quant.irrbb_gap_ledger import VERSION,irrbb_gap_ledger
from gfm_experiments import run_experiment
from irrbb_nmd_admission import run_irrbb_nmd_reference
from test_irrbb_gap_ledger import config,instrument,reference_cases

QUANT=OWNER_TESTS.parent;PLATFORM=QUANT.parents[1]

class IrrbbGapDeclarationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.d=json.loads((QUANT/'declarations'/f'{VERSION}.json').read_bytes())
        cls.example=json.loads((QUANT/'declarations'/f'{VERSION}-example.json').read_bytes())
        cls.iv=Draft202012Validator(cls.d['inputSchema']);cls.ov=Draft202012Validator(cls.d['outputSchema'])

    def test_source_closure_catalogue_identity_and_closed_worked_example(self):
        for key in ('inputSchema','outputSchema'):Draft202012Validator.check_schema(self.d[key])
        c=deepcopy(self.example['input']);self.iv.validate(c);out=irrbb_gap_ledger(c);self.ov.validate(out);self.assertEqual(out,self.example['output'])
        p=self.d['producer']
        for pin in [p,*p['dependencies']]:self.assertEqual(sha256((PLATFORM/pin['path']).read_bytes()).hexdigest(),pin['sha256'])
        spec=importlib.util.spec_from_file_location('gap_closure',PLATFORM/'ci/import_closure.py');closure=importlib.util.module_from_spec(spec);spec.loader.exec_module(closure)
        self.assertEqual(closure.closure(QUANT,PLATFORM/p['path']),sorted(p['path'].removeprefix('services/quant-engine/') for p in p['dependencies']))
        registry=json.loads((PLATFORM/'packages/schemas/src/domain/catalogue.v1.json').read_bytes())
        self.assertEqual(next(r for r in registry if r['id']==self.d['modelDefinitionId'])['experimentId'],'GF-M82')

    def test_all_eighty_independent_grids_obey_both_schemas(self):
        cases=reference_cases();self.assertEqual(len(cases),80)
        for case in cases:self.iv.validate(case['input']);self.ov.validate(irrbb_gap_ledger(case['input']))

    def test_closed_numeric_shapes_and_fabricated_policy_or_validation_rejected(self):
        for mutate in (lambda c:c.update(unknown=True),lambda c:c.update(periodsPerYear=True),
            lambda c:c['instruments'][0].update(notionalMinor=1),lambda c:c.pop('postingPolicy'),lambda c:c['postingPolicy'].update(method='implicit')):
            c=config();mutate(c)
            with self.assertRaises(ValidationError):self.iv.validate(c)
        for mutate in (lambda r:r.update(policyStatus='approved'),lambda r:r.update(experimentStatus='passed'),
            lambda r:r.update(supervisoryOutlierTest='passed'),lambda r:r['postedTotals'].update(assetsMinor='-1'),
            lambda r:r['buckets'][0]['posted'].update(assetsMinor=1),lambda r:r['buckets'][0]['exact']['assetsMinor'].update(denominator='0'),
            lambda r:r['exactPrincipalResidualMinor']['asset'].update(numerator='1')):
            r=irrbb_gap_ledger(config());mutate(r)
            with self.assertRaises(ValidationError):self.ov.validate(r)

    def test_money_beyond_integer_limits_empty_and_half_even_states(self):
        c=config();n=2**63-1;c['instruments']=[instrument('a',n=str(n),t=1),instrument('b',n=str(n),t=1)]
        r=irrbb_gap_ledger(c);self.iv.validate(c);self.ov.validate(r);self.assertEqual(r['postedTotals']['assetsMinor'],str(2*n))
        c['instruments']=[];self.ov.validate(irrbb_gap_ledger(c))
        c=config();c['postingPolicy']['method']='half_even_sides_then_net';r=irrbb_gap_ledger(c);self.ov.validate(r)
        self.assertEqual(r['totalRoundingDeltaMinor']['net'],'-1');self.assertEqual(r['experimentScope'],'unregistered_gap_ledger_supplement')

    def test_original_registered_and_supplemental_populations_are_unchanged(self):
        primary=run_experiment('GF-M82');self.assertEqual(primary['status'],'passed')
        self.assertEqual((primary['population']['referenceCases'],primary['population']['modelExecutions']),(6,12))
        supplement=run_irrbb_nmd_reference();self.assertEqual((supplement['status'],supplement['experiment_status']),('passed','not_run'))
        self.assertEqual(len(supplement['observations']),33)
        self.assertEqual(supplement['metrics']['exact-numeric-comparisons']['matched'],1164)
        self.assertEqual(supplement['metrics']['exact-structural-comparisons']['matched'],315)
        self.assertEqual(irrbb_gap_ledger(config())['experimentStatus'],'not_run')

    def test_retained_independent_references_and_integer_wire_interfaces(self):
        root=PLATFORM/'evaluation/results/irrbb-gap-ledger-2026-12-07'
        refs=json.loads((root/'references.json').read_bytes())
        self.assertEqual(len(refs['cases']),80);count=0
        for case in refs['cases']:
            self.iv.validate(case['input']);out=irrbb_gap_ledger(case['input']);self.ov.validate(out)
            self.assertEqual(out,case['output']) # exact rational/integer observations, no libm values
            for check in case['checks']:
                value=out
                for key in check['path'].split('.'):
                    value=value[int(key)] if isinstance(value,list) else value[key]
                self.assertEqual(value,check['expected']);count+=1
        self.assertEqual(count,refs['checkCount'])
        for row in json.loads((root/'interfaces.json').read_bytes())['cases']:
            self.iv.validate(row['input']);self.ov.validate(row['output'])
            self.assertEqual(irrbb_gap_ledger(row['input']),row['output'])

if __name__=='__main__':unittest.main()
