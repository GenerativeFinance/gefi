"""Grouped account retention contract, independent examples and preserved study."""
from copy import deepcopy
from hashlib import sha256
import importlib.util
import json
from pathlib import Path
import unittest
from jsonschema import Draft202012Validator,ValidationError
from frozen_owner_study import OWNER_TESTS
from gefi_quant.deposit_retention import VERSION,deposit_retention
from gfm_experiments import run_experiment
from test_deposit_retention import config,seeded_cases
from record_deposit_retention_reference import record
QUANT=OWNER_TESTS.parent;PLATFORM=QUANT.parents[1]

class DepositRetentionDeclarationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.d=json.loads((QUANT/'declarations'/f'{VERSION}.json').read_bytes())
        cls.e=json.loads((QUANT/'declarations'/f'{VERSION}-example.json').read_bytes())
        cls.iv=Draft202012Validator(cls.d['inputSchema']);cls.ov=Draft202012Validator(cls.d['outputSchema'])

    def test_source_closure_closed_example_and_identity(self):
        for k in ('inputSchema','outputSchema'):Draft202012Validator.check_schema(self.d[k])
        self.iv.validate(self.e['input']);self.ov.validate(self.e['output']);self.assertEqual(deposit_retention(self.e['input']),self.e['output'])
        p=self.d['producer']
        for pin in [p,*p['dependencies']]:self.assertEqual(sha256((PLATFORM/pin['path']).read_bytes()).hexdigest(),pin['sha256'])
        spec=importlib.util.spec_from_file_location('retention_closure',PLATFORM/'ci/import_closure.py');module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
        self.assertEqual(module.closure(QUANT,PLATFORM/p['path']),sorted(p['path'].removeprefix('services/quant-engine/') for p in p['dependencies']))
        catalogue=json.loads((PLATFORM/'packages/schemas/src/domain/catalogue.v1.json').read_bytes())
        self.assertEqual(next(r for r in catalogue if r['id']==self.d['modelDefinitionId'])['experimentId'],'GF-M83')

    def test_independent_complete_references_closed_schemas(self):
        refs=json.loads((PLATFORM/'evaluation/results/deposit-retention-2026-12-07/references.json').read_bytes())
        self.assertEqual(refs,record());self.assertEqual((refs['caseCount'],refs['checkCount']),(40,4414))
        for row in refs['cases']:self.iv.validate(row['input']);self.ov.validate(row['observed'])

    def test_unknown_shapes_numeric_ratios_and_fabricated_validation_refused(self):
        for change in (lambda c:c.update(unknown=True),lambda c:c.update(retentionHorizonsDays=[True]),
            lambda c:c['accounts'][0].update(exit={}),lambda c:c.update(retentionHorizonsDays=[0])):
            c=config();change(c)
            with self.assertRaises(ValidationError):self.iv.validate(c)
        for change in (lambda r:r.update(experimentStatus='passed'),lambda r:r.update(forecastAccuracy='validated'),
            lambda r:r['segments'][0]['customerRetention']['steps'][0]['variance'].update(numerator=1),
            lambda r:r['segments'][0]['customerRetention']['steps'][0]['survival'].update(denominator='0')):
            r=deposit_retention(config());change(r)
            with self.assertRaises(ValidationError):self.ov.validate(r)
        c=config();c['accounts']=[];self.ov.validate(deposit_retention(c))

    def test_original_registered_population_and_producer_bytes_preserved(self):
        primary=run_experiment('GF-M83');self.assertEqual(primary['status'],'passed')
        self.assertEqual((primary['population']['referenceCases'],primary['population']['modelExecutions']),(7,12))
        old=json.loads((QUANT/'declarations/deposit-behavior-1.0.0.json').read_bytes())['producer']
        self.assertEqual(sha256((PLATFORM/old['path']).read_bytes()).hexdigest(),old['sha256'])
        self.assertEqual(deposit_retention(config())['experimentStatus'],'not_run')

if __name__=='__main__':unittest.main()
