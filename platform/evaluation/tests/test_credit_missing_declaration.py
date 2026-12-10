"""Separate credit missingness profile, preserved final and proper decimal schema."""
from copy import deepcopy
from hashlib import sha256
import importlib.util
import json
from pathlib import Path
import unittest
from jsonschema import Draft202012Validator,ValidationError
from frozen_owner_study import OWNER_TESTS
from gefi_quant.credit_oracle_missing import VERSION,score_borrower_consistent_missing
from test_credit_oracle import config
from record_credit_missing_reference import record
QUANT=OWNER_TESTS.parent;PLATFORM=QUANT.parents[1]

class CreditMissingDeclarationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.d=json.loads((QUANT/'declarations'/f'{VERSION}.json').read_bytes())
        cls.e=json.loads((QUANT/'declarations'/f'{VERSION}-example.json').read_bytes())
        cls.iv=Draft202012Validator(cls.d['inputSchema']);cls.ov=Draft202012Validator(cls.d['outputSchema'])

    def test_closed_example_source_closure_and_final_identity(self):
        for k in ('inputSchema','outputSchema'):Draft202012Validator.check_schema(self.d[k])
        self.iv.validate(self.e['input']);self.ov.validate(self.e['output']);self.assertEqual(score_borrower_consistent_missing(self.e['input']),self.e['output'])
        p=self.d['producer']
        for pin in [p,*p['dependencies'],self.d['upstreamContract'],self.d['historicalEvidence']['report']]:self.assertEqual(sha256((PLATFORM/pin['path']).read_bytes()).hexdigest(),pin['sha256'])
        spec=importlib.util.spec_from_file_location('credit_missing_closure',PLATFORM/'ci/import_closure.py');module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
        self.assertEqual(module.closure(QUANT,PLATFORM/p['path']),sorted(p['path'].removeprefix('services/quant-engine/') for p in p['dependencies']))
        self.assertEqual(self.d['historicalEvidence']['outcome'],'inconclusive')

    def test_independent_complete_grid_conforms_and_retains_observations(self):
        refs=json.loads((PLATFORM/'evaluation/results/credit-missingness-2026-12-07/references.json').read_bytes())
        self.assertEqual(refs,record());self.assertEqual((refs['caseCount'],refs['checkCount']),(36,108))
        for row in refs['cases']:self.iv.validate(row['input']);self.ov.validate(row['observed'])
        c=config();c['applicant']['features']['dti']=None;self.iv.validate(c);self.ov.validate(score_borrower_consistent_missing(c))

    def test_literal_decimal_points_and_closed_types_are_enforced(self):
        for bad in ('0x5','0\\x5','0\\.5','1.2.3'):
            c=config();c['lgd']['value']=bad
            with self.assertRaises(ValidationError):self.iv.validate(c)
        for change in (lambda c:c.update(unknown=True),lambda c:c['ead'].update(amountMinor=1),lambda c:c.update(minorDigits=True)):
            c=config();change(c)
            with self.assertRaises(ValidationError):self.iv.validate(c)
        for change in (lambda r:r.update(experimentStatus='passed'),lambda r:r.update(probabilityOfDefault='0x1'),lambda r:r.update(expectedLossMinor=1)):
            r=score_borrower_consistent_missing(config());change(r)
            with self.assertRaises(ValidationError):self.ov.validate(r)

    def test_original_contract_is_preserved_and_new_null_domain_is_explicit(self):
        old=json.loads((QUANT/'declarations/credit-oracle-1.0.0.json').read_bytes())
        Draft202012Validator(old['inputSchema']).validate(config())
        c=config();c['applicant']['features']['tradelines']=None
        with self.assertRaises(ValidationError):Draft202012Validator(old['inputSchema']).validate(c)
        self.iv.validate(c)
        self.assertEqual(self.d['inputSchema']['$defs'],old['inputSchema']['$defs'])

if __name__=='__main__':unittest.main()
