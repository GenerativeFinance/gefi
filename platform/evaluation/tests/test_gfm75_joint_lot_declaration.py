"""Finite-domain declaration conformance, not a new financial experiment."""
from copy import deepcopy
from hashlib import sha256
import importlib.util
from itertools import product
import json
from pathlib import Path
import sys
import unittest

from jsonschema import Draft202012Validator, FormatChecker, ValidationError

PLATFORM=Path(__file__).resolve().parents[2]
ENGINE=PLATFORM/'services/quant-engine'
sys.path[:0]=[str(ENGINE),str(PLATFORM/'evaluation')]
from gefi_quant.cash import NumericalError
from gfm_measures.gf_m75 import grid_input
from gefi_quant.strategy_joint_lots import VERSION, construct_joint_lots


class JointLotDeclaration(unittest.TestCase):
    def setUp(self):
        self.declaration=json.loads((ENGINE/'declarations'/f'{VERSION}.json').read_bytes())
        self.example=json.loads((ENGINE/'declarations'/f'{VERSION}-example.json').read_bytes())
        self.input=Draft202012Validator(self.declaration['inputSchema'],format_checker=FormatChecker())
        self.output=Draft202012Validator(self.declaration['outputSchema'],format_checker=FormatChecker())

    def test_complete_eight_file_import_closure_and_evidence_pins(self):
        p=self.declaration['producer']
        self.assertEqual(len(p['dependencies']),7)
        for pin in [p,*p['dependencies'],self.declaration['evidence']['independentNumericalTests'],self.declaration['evidence']['historical']]:
            self.assertEqual(sha256((PLATFORM/pin['path']).read_bytes()).hexdigest(),pin['sha256'])
        spec=importlib.util.spec_from_file_location('closure',PLATFORM/'ci/import_closure.py')
        module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
        self.assertEqual(module.closure(ENGINE,PLATFORM/p['path']),sorted(x['path'].removeprefix('services/quant-engine/') for x in p['dependencies']))

    def test_closed_schemas_and_fourteen_complete_worked_interfaces(self):
        for schema in (self.input.schema,self.output.schema):Draft202012Validator.check_schema(schema)
        self.assertEqual(len(self.example['cases']),14)
        for case in self.example['cases']:
            with self.subTest(case=case['id']):
                request=deepcopy(case['input']);self.input.validate(request)
                observed=construct_joint_lots(request);self.output.validate(observed)
                self.assertEqual(observed,case['output']);self.assertEqual(request,case['input'])
                self.assertEqual(json.loads(json.dumps(observed,allow_nan=False)),observed)

    def test_the_frozen_study_replays_exactly_and_conforms(self):
        study=json.loads((ENGINE/'tests/reference_studies/strategy-joint-lots-2026-12-27-observed.json').read_bytes())
        self.assertEqual((study['status'],len(study['cases'])),('passed',15))
        for case in study['cases']:
            with self.subTest(case=case['id']):
                if 'errorCode' in case['observed']:
                    with self.assertRaises(NumericalError) as refusal:construct_joint_lots(deepcopy(case['input']))
                    self.assertEqual(refusal.exception.code,case['observed']['errorCode'])
                else:
                    self.input.validate(case['input']);self.output.validate(case['observed'])
                    self.assertEqual(construct_joint_lots(deepcopy(case['input'])),case['observed'])

    def test_the_registered_grid_conforms(self):
        grid=json.loads((PLATFORM/'evaluation/gfm_protocols/plans/GF-M75.json').read_bytes())['population']['perturbationGrid']
        base=json.loads((ENGINE/'tests/reference_studies/strategy-joint-lots-2026-12-27-inputs.json').read_bytes())['cases'][0]['input']
        statuses=set()
        for parts in product(grid['books'],grid['signals'],grid['limits'],grid['costs']):
            with self.subTest(case=[part['id'] for part in parts]):
                data=grid_input(base,grid,*parts);self.input.validate(data)
                observed=construct_joint_lots(data);self.output.validate(observed);statuses.add(observed['computationStatus'])
        self.assertEqual(statuses,{'computed','infeasible','unavailable'})

    def test_no_unsafe_json_numbers_and_integer_string_domain_counts(self):
        def inspect(value):
            if type(value) is int:self.assertLess(abs(value),2**53)
            elif isinstance(value,dict):
                for child in value.values():inspect(child)
            elif isinstance(value,list):
                for child in value:inspect(child)
            else:self.assertNotIsInstance(value,float)
        for case in self.example['cases']:
            output=case['output'];inspect(output)
            if output['computationStatus']!='blocked':
                self.assertIsInstance(output['search']['candidateCount'],str)
                for domain in output['search']['domainByAsset']:self.assertIsInstance(domain['count'],str)

    def test_unavailable_infeasible_and_proof_states_cannot_claim_positions_or_spend(self):
        for case in self.example['cases']:
            out=case['output']
            if out['computationStatus']=='computed':continue
            for field,value in [('targets',[]),('objective',{})]:
                altered=deepcopy(out);altered[field]=value
                with self.assertRaises(ValidationError):self.output.validate(altered)
            if out['computationStatus']!='blocked':
                self.assertEqual(out['costs']['costChargedMinor'],{'numerator':'0','denominator':'1'})
        for field,value in [('experimentStatus','passed'),('assurance','verified'),('capability','proof'),('sourceIdentityStatus','authenticated')]:
            out={**self.example['output'],field:value}
            with self.assertRaises(ValidationError):self.output.validate(out)

    def test_shape_refusals_and_runtime_semantic_refusals(self):
        for case in self.example['refusalCases']:
            with self.subTest(case=case['id']):
                with self.assertRaises(NumericalError) as error:construct_joint_lots(deepcopy(case['input']))
                self.assertEqual(error.exception.code,case['errorCode'])
                self.assertEqual(error.exception.field,case['field'])
        for change in [lambda c:c['jointPolicy'].update(maxJointCandidates=20001),
                       lambda c:c['jointPolicy'].update(maxJointCandidates=True),
                       lambda c:c['jointPolicy']['maxTradeShares'].update(A=1),
                       lambda c:c['convexCostModel'].update(impactExponent='1.5'),
                       lambda c:c['construction']['costModel'].update(proportionalRate='0.01'),
                       lambda c:c.update(verified=True)]:
            c=deepcopy(self.example['input']);change(c)
            with self.assertRaises(ValidationError):self.input.validate(c)

    def test_cost_covariance_and_joint_limit_budget_contract(self):
        out=self.example['output']
        def r(x):
            from fractions import Fraction
            return Fraction(int(x['numerator']),int(x['denominator']))
        self.assertEqual(sum(r(t['targetExposureMinor']) for t in out['targets'])+r(out['objective']['postCostCashMinor'])+r(out['costs']['costChargedMinor']),r(out['navMinor']))
        self.assertEqual(sum(r(t['costMinor']) for t in out['costs']['assets']),240)
        self.assertEqual(out['objective']['riskTerm'],out['objective']['annualisedVariance'])
        self.assertTrue(all(r(out['constraints']['residuals'][key])>=0 for key in ['grossSlack','netLowerSlack','netUpperSlack','turnoverSlack','postCostCashSlackMinor']))
        self.assertEqual(out['search']['feasibleCandidates']+sum(out['search']['rejections'].values()),out['search']['enumeratedCandidates'])
        self.assertEqual(self.declaration['evidence']['registeredExperimentStatus'],'not_run')


if __name__=='__main__':unittest.main()
