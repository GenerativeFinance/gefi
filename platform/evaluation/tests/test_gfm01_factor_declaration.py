"""GF-M01 factor-bridge wire boundaries; no empirical holdout execution."""
from copy import deepcopy
from hashlib import sha256
from fractions import Fraction
import importlib.util
import json
import re
from pathlib import Path
import sys
import unittest

from jsonschema import Draft202012Validator, FormatChecker, ValidationError

PLATFORM=Path(__file__).resolve().parents[2]
ENGINE=PLATFORM/'services/quant-engine'
sys.path.insert(0,str(ENGINE))
from gefi_quant.macro_factor_bridge import VERSION, factor_nowcast


class FactorDeclaration(unittest.TestCase):
    def assert_recorded_output(self,actual,recorded,path=''):
        #Numerical estimation is float64, not a cross-BLAS exact-string contract.
        #Categorical states, input/configuration hashes and all structure stay exact.
        if isinstance(actual,dict):
            self.assertEqual(set(actual),set(recorded),path)
            for key in actual:self.assert_recorded_output(actual[key],recorded[key],path+'.'+key)
        elif isinstance(actual,list):
            self.assertEqual(len(actual),len(recorded),path)
            for index,(a,b) in enumerate(zip(actual,recorded)):self.assert_recorded_output(a,b,path+f'[{index}]')
        elif isinstance(actual,str) and re.fullmatch(r'-?[0-9]+\.[0-9]{12}',actual):
            self.assertLessEqual(abs(Fraction(actual)-Fraction(recorded)),Fraction(1,10**9),path)
        elif path.endswith('.completionIterations'):
            self.assertLessEqual(abs(actual-recorded),1,path)
        else:
            self.assertEqual(actual,recorded,path)
    def setUp(self):
        folder=ENGINE/'declarations'
        self.declaration=json.loads((folder/(VERSION+'.json')).read_bytes())
        self.example=json.loads((folder/(VERSION+'-example.json')).read_bytes())
        self.input=Draft202012Validator(self.declaration['inputSchema'],format_checker=FormatChecker())
        self.output=Draft202012Validator(self.declaration['outputSchema'],format_checker=FormatChecker())

    def test_complete_source_pins_schemas_and_eight_worked_interfaces(self):
        for schema in (self.input.schema,self.output.schema):
            Draft202012Validator.check_schema(schema)
        p=self.declaration['producer']
        for pin in [p,*p['dependencies'],self.declaration['evidence']['historical']]:
            self.assertEqual(sha256((PLATFORM/pin['path']).read_bytes()).hexdigest(),pin['sha256'])
        spec=importlib.util.spec_from_file_location('closure',PLATFORM/'ci/import_closure.py')
        cl=importlib.util.module_from_spec(spec);spec.loader.exec_module(cl)
        self.assertEqual(cl.closure(ENGINE,PLATFORM/p['path']),
                         sorted(x['path'].removeprefix('services/quant-engine/') for x in p['dependencies']))
        self.assertEqual(len(self.example['cases']),8)
        for case in self.example['cases']:
            with self.subTest(case=case['id']):
                c=deepcopy(case['input']);self.input.validate(c)
                out=factor_nowcast(c);self.output.validate(out)
                self.assert_recorded_output(out,case['output']);self.assertEqual(c,case['input'])

    def test_units_transforms_and_prediction_only_are_not_conflated(self):
        cases={c['id']:c['output'] for c in self.example['cases']}
        self.assertEqual(cases['inflation_units']['target']['unit'],'percent')
        self.assertEqual(cases['inflation_units']['target']['transform'],'yoy')
        self.assertEqual(cases['unemployment_units']['target']['unit'],'percent_of_labour_force')
        self.assertEqual(cases['unemployment_units']['target']['transform'],'level')
        self.assertTrue(cases['prediction_only']['informationSet']['predictionOnly'])
        self.assertEqual(cases['prediction_only']['legacyBridge']['status'],'unavailable')
        self.assertIsNone(cases['prediction_only']['legacyBridge']['estimate'])

    def test_uncalibrated_unavailable_and_proof_states_cannot_be_upgraded(self):
        for key,value in [('intervalCalibration','calibrated'),('experimentStatus','passed'),
                          ('assurance','verified'),('modelVersion','macro-nowcast-1.0.0')]:
            out={**self.example['output'],key:value}
            with self.assertRaises(ValidationError):self.output.validate(out)
        for name in ('constant_training','missing_training_target','proof_required'):
            out=deepcopy(next(c['output'] for c in self.example['cases'] if c['id']==name))
            out['estimate']='0.000000000000'
            with self.assertRaises(ValidationError):self.output.validate(out)

    def test_unknown_fields_non_utc_and_boolean_annualisation_refused(self):
        for alter in (
            lambda c:c.update(tenantOverride='foreign'),
            lambda c:c.pop('settings'),
            lambda c:c.update(origin='2024-02-15T00:00:00+00:00'),
            lambda c:c['target'].update(annualisationFactor=True),
            lambda c:c['releases'][0].update(value=1.0),
            lambda c:c['settings'].update(maxImputationIterations=False),
        ):
            c=deepcopy(self.example['input']);alter(c)
            with self.assertRaises(ValidationError):self.input.validate(c)

    def test_covariance_and_variance_outputs_are_finite_and_not_money(self):
        out=self.example['output']
        self.assertEqual(out['parameters']['means']['ism'],'2.500000000000')
        self.assertEqual(len(out['factor']['endQuarterState']),3)
        self.assertEqual(len(out['factor']['endQuarterCovariance']),3)
        malformed=deepcopy(out);malformed['factor']['endQuarterCovariance'][0].append('0.000000000000')
        with self.assertRaises(ValidationError):self.output.validate(malformed)
        malformed=deepcopy(out);malformed['interval']['variance']='NaN'
        with self.assertRaises(ValidationError):self.output.validate(malformed)


if __name__=='__main__':
    unittest.main()
