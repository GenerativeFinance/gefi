"""Closed GF-M84 input-control contract, independent references and old retention."""
from copy import deepcopy
from hashlib import sha256
import importlib.util
import json
from pathlib import Path
import unittest
from jsonschema import Draft202012Validator,ValidationError
from frozen_owner_study import OWNER_TESTS
from gefi_quant.basel_rwa_controls import VERSION,basel_rwa_controls
from gfm_experiments import run_experiment
from record_basel_controls_reference import reference_cases,select,record
from test_basel_rwa_controls import config
from test_basel_rwa import BOOK

QUANT=OWNER_TESTS.parent;PLATFORM=QUANT.parents[1]

class BaselControlsDeclarationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.d=json.loads((QUANT/'declarations'/f'{VERSION}.json').read_bytes())
        cls.e=json.loads((QUANT/'declarations'/f'{VERSION}-example.json').read_bytes())
        cls.iv=Draft202012Validator(cls.d['inputSchema']);cls.ov=Draft202012Validator(cls.d['outputSchema'])

    def test_closed_example_source_closure_and_catalogue(self):
        for key in ('inputSchema','outputSchema'):Draft202012Validator.check_schema(self.d[key])
        self.iv.validate(self.e['input']);self.ov.validate(self.e['output'])
        self.assertEqual(basel_rwa_controls(self.e['input']),self.e['output']) # SA only, no libm floats
        p=self.d['producer']
        for pin in [p,*p['dependencies']]:self.assertEqual(sha256((PLATFORM/pin['path']).read_bytes()).hexdigest(),pin['sha256'])
        spec=importlib.util.spec_from_file_location('controls_closure',PLATFORM/'ci/import_closure.py')
        module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
        self.assertEqual(module.closure(QUANT,PLATFORM/p['path']),sorted(p['path'].removeprefix('services/quant-engine/') for p in p['dependencies']))
        catalogue=json.loads((PLATFORM/'packages/schemas/src/domain/catalogue.v1.json').read_bytes())
        self.assertEqual(next(r for r in catalogue if r['id']==self.d['modelDefinitionId'])['experimentId'],'GF-M84')

    def test_independent_exact_grid_and_retained_complete_observations(self):
        root=PLATFORM/'evaluation/results/basel-controls-2026-12-07'
        refs=json.loads((root/'references.json').read_bytes());self.assertEqual(refs,record())
        self.assertEqual((refs['caseCount'],refs['checkCount']),(64,832))
        for row in reference_cases():
            before=deepcopy(row['input']);out=basel_rwa_controls(row['input'])
            self.assertEqual(before,row['input']);self.iv.validate(before);self.ov.validate(out)
            for path,expected in row['expected'].items():self.assertEqual(select(out,path),expected)

    def test_irb_unavailable_zero_and_wide_schemas_without_archived_float_equality(self):
        self.iv.validate(BOOK);self.ov.validate(basel_rwa_controls(BOOK))
        c=config();c['exposures'][0]['grade']=None;self.ov.validate(basel_rwa_controls(c))
        c=config();e=c['exposures'][0];n=2**63-1
        e.update(onBalanceMinor=str(n),offBalance=[],collateral=[],guarantee=None)
        c['exposures']=[e,{**deepcopy(e),'id':'wide'}];c['capital'].update(cet1GrossMinor=str(n),at1Minor=str(n),tier2Minor=str(n),deductions=[])
        self.iv.validate(c);out=basel_rwa_controls(c);self.ov.validate(out)
        self.assertEqual(out['totalRwaMinor'],str(2*n));self.assertEqual(out['capitalBridgeMinor']['total'],str(3*n))

    def test_schema_rejects_fabricated_regulatory_claims_unknown_fields_and_numeric_money(self):
        for mutate in (lambda c:c.update(unknown=True),lambda c:c['capital'].update(at1Minor=1),
            lambda c:c['capital']['deductions'][0].update(amountMinor='-1'),lambda c:c.update(minorDigits=True)):
            c=config();mutate(c)
            with self.assertRaises(ValidationError):self.iv.validate(c)
        for mutate in (lambda r:r.update(eligibilityStatus='approved'),lambda r:r.update(regulatoryStatus='certified'),
            lambda r:r.update(experimentStatus='passed'),lambda r:r['exposures'][0].update(rwaMinor=78),
            lambda r:r['capitalRatios']['cet1']['ratio'].update(denominator='0')):
            out=basel_rwa_controls(config());mutate(out)
            with self.assertRaises(ValidationError):self.ov.validate(out)

    def test_original_registered_population_and_historical_outcomes_preserved(self):
        r=run_experiment('GF-M84');self.assertEqual(r['status'],'passed')
        self.assertEqual((r['population']['referenceCases'],r['population']['modelExecutions']),(8,26))
        self.assertEqual(basel_rwa_controls(config())['experimentScope'],'unregistered_input_controls_supplement')

if __name__=='__main__':unittest.main()
