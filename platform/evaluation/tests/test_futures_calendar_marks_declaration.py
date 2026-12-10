"""Signed futures component schema and source identities, not market acceptance."""
import copy
import hashlib
import importlib.util
import json
from pathlib import Path
import unittest
from jsonschema import Draft202012Validator,ValidationError

from frozen_owner_study import OWNER_TESTS
from gefi_quant.futures_calendar_marks import VERSION,futures_calendar_marks

PLATFORM=Path(__file__).resolve().parents[2];QUANT=OWNER_TESTS.parent


class FuturesCalendarMarksDeclarationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.d=json.loads((QUANT/'declarations'/f'{VERSION}.json').read_bytes())
        cls.example=json.loads((QUANT/'declarations'/f'{VERSION}-example.json').read_bytes())
        cls.iv=Draft202012Validator(cls.d['inputSchema'],format_checker=Draft202012Validator.FORMAT_CHECKER)
        cls.ov=Draft202012Validator(cls.d['outputSchema'],format_checker=Draft202012Validator.FORMAT_CHECKER)

    def test_signed_observed_example_and_proof_block_conform(self):
        for key in ('inputSchema','outputSchema'):Draft202012Validator.check_schema(self.d[key])
        c=copy.deepcopy(self.example['input']);self.iv.validate(c)
        out=futures_calendar_marks(c);self.ov.validate(out);self.assertEqual(out,self.example['output'])
        self.assertEqual(out['summary']['roundedNetMinor'],'-671800')
        self.assertIsNone(out['entryCurve']['logCarry']['value'])
        c['requestedAssurance']='proof_required';self.ov.validate(futures_calendar_marks(c))

    def test_unavailable_log_carry_cannot_be_replaced_by_a_shifted_value_or_trade_approval(self):
        for mutate in (lambda r:r['entryCurve']['logCarry'].update(value=0),
            lambda r:r['entryCurve']['logCarry'].update(reason=None),lambda r:r.update(marginAvailability='approved'),
            lambda r:r.update(executionStatus='live'),lambda r:r.update(experimentStatus='passed'),
            lambda r:r['summary']['exactNetMajor'].update(denominator='0')):
            out=copy.deepcopy(self.example['output']);mutate(out)
            with self.assertRaises(ValidationError):self.ov.validate(out)

    def test_null_missing_bool_extra_invalid_date_and_continuous_basis_rejected(self):
        for mutate in (lambda c:c['costs'].pop('marginFundingMajor'),lambda c:c['far'].update(entryPrice=None),
            lambda c:c['near'].update(quantity=False),lambda c:c['near'].update(extra=1),
            lambda c:c.update(exitDate='2027-02-29'),lambda c:c['near'].update(priceBasis='adjusted_continuous')):
            c=copy.deepcopy(self.example['input']);mutate(c)
            with self.assertRaises(ValidationError):self.iv.validate(c)

    def test_exact_source_import_closure_and_canonical_model_identity(self):
        p=self.d['producer']
        for pin in [p,*p['dependencies']]:
            self.assertEqual(hashlib.sha256((PLATFORM/pin['path']).read_bytes()).hexdigest(),pin['sha256'])
        spec=importlib.util.spec_from_file_location('calendar_closure',PLATFORM/'ci/import_closure.py')
        closure=importlib.util.module_from_spec(spec);spec.loader.exec_module(closure)
        self.assertEqual(closure.closure(QUANT,PLATFORM/p['path']),sorted(pin['path'].removeprefix('services/quant-engine/') for pin in p['dependencies']))
        registry=json.loads((PLATFORM/'packages/schemas/src/domain/catalogue.v1.json').read_bytes())
        self.assertEqual(next(m for m in registry if m['id']==self.d['modelDefinitionId'])['experimentId'],'GF-M63')


if __name__=='__main__':unittest.main()
