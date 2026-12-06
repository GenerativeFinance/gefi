"""Scenario1.1 version-correct declaration; original1.0 receipt stays separate."""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import unittest
from jsonschema import Draft202012Validator,FormatChecker,ValidationError
from frozen_owner_study import replay
from gefi_quant.cash import NumericalError
from gefi_quant.scenario_comparison_bound import scenario_comparison_bound

PLATFORM=Path(__file__).resolve().parents[2]
DECLARATION=json.loads((PLATFORM/'services/quant-engine/declarations/scenario-comparison-1.1.0.json').read_text())
EXAMPLE=json.loads((PLATFORM/'docs/financial/examples/scenario-bound-comparison.json').read_text())


class BoundComparisonDeclaration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.inputs,cls.outputs=(Draft202012Validator(DECLARATION[k],format_checker=FormatChecker()) for k in ['inputSchema','outputSchema'])
        for validator in (cls.inputs,cls.outputs):validator.check_schema(validator.schema)

    def test_binds_actual_wrapper_dependencies_and_original_registered_scope(self):
        producer=DECLARATION['producer'];original=DECLARATION['evidence']['originalRegistered']
        self.assertEqual(producer['entry'],f'{scenario_comparison_bound.__module__}.{scenario_comparison_bound.__name__}')
        for item in (producer,*producer['dependencies'],original['protocol'],original['inputs'],original['observations']):self.assertEqual(sha256((PLATFORM/item['path']).read_bytes()).hexdigest(),item['sha256'])
        rows=replay(original['profile'])
        protocol=json.loads((PLATFORM/original['protocol']['path']).read_text());self.assertEqual(sorted(r['id'] for r in rows),sorted(protocol['population']['caseIds']))
        for row in rows:
            data=deepcopy(row['input'])
            if 'errorCode' in row['observed']:
                with self.assertRaises(NumericalError) as error:scenario_comparison_bound(data)
                self.assertEqual(error.exception.code,row['observed']['errorCode'])
            else:
                self.inputs.validate(data);result=scenario_comparison_bound(data);self.outputs.validate(result)
                self.assertEqual(result['modelVersion'],'scenario-comparison-1.1.0')
                self.assertEqual(row['observed']['modelVersion'],'scenario-comparison-1.0.0')
            self.assertEqual(data,row['input'])

    def test_full_worked_case_binds_all_declared_terms_and_precision(self):
        data=deepcopy(EXAMPLE['input']);self.inputs.validate(data);result=scenario_comparison_bound(data);self.outputs.validate(result)
        self.assertEqual(result,EXAMPLE['expected'])
        manifest=result['comparisonManifest'];self.assertEqual(manifest['scenarioThresholds'],data['scenario']['thresholds']);self.assertEqual(manifest['scenarioContributors'],data['scenario']['contributors']);self.assertEqual(manifest['displayPlaces'],data['places'])
        self.assertEqual(result['causalClaims'],'unsupported');self.assertEqual(result['sourceIdentityStatus'],'caller_declared_not_registry_verified')

    def test_schema_requires_full_manifest_and_rejects_false_causal_assurance(self):
        original=scenario_comparison_bound(EXAMPLE['input'])
        for key in ['displayPlaces','scenarioThresholds','scenarioContributors']:
            result=deepcopy(original);del result['comparisonManifest'][key]
            with self.assertRaises(ValidationError):self.outputs.validate(result)
        result=deepcopy(original);result['causalClaims']='proved'
        with self.assertRaises(ValidationError):self.outputs.validate(result)

    def test_positive_baseline_below_display_precision_is_still_positive(self):
        data=deepcopy(EXAMPLE['input']);data['places']=0
        next(r for r in data['baseline']['results'] if r['metric']=='net_income')['value']='0.125'
        next(r for r in data['scenario']['results'] if r['metric']=='net_income')['value']='0.25'
        result=scenario_comparison_bound(data);self.outputs.validate(result)
        selected={f['id']:f for f in result['baselinePayload']['facts']};self.assertEqual(selected['net_income-level']['value'],'0.125')
        selected={f['id']:f for f in result['scenarioPayload']['facts']};self.assertEqual(selected['net_income-delta-absolute']['value'],'0.125');self.assertEqual(selected['net_income-delta-percent']['value'],'100')


if __name__=='__main__':unittest.main()
