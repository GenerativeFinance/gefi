"""Exact comparison scope and declared limits; no causal or upstream-run claim."""
from copy import deepcopy
from fractions import Fraction
from hashlib import sha256
import json
from pathlib import Path
import unittest
from jsonschema import Draft202012Validator, FormatChecker, ValidationError
from frozen_owner_study import replay
from gefi_quant.cash import NumericalError
from gefi_quant.grounding import domain_digest
from gefi_quant.scenario_comparison import scenario_comparison

PLATFORM=Path(__file__).resolve().parents[2];ENGINE=PLATFORM/'services/quant-engine'
DECLARATION=json.loads((ENGINE/'declarations/scenario-comparison-1.0.0.json').read_text())
EXAMPLE=json.loads((PLATFORM/'docs/financial/examples/scenario-identified-comparison.json').read_text())


def facts(output,key='scenarioPayload'):return {f['id']:f for f in output[key]['facts']}


class ScenarioDeclaration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.inputs,cls.outputs=(Draft202012Validator(DECLARATION[k],format_checker=FormatChecker()) for k in ('inputSchema','outputSchema'))
        for validator in (cls.inputs,cls.outputs):validator.check_schema(validator.schema)

    def test_source_protocol_and_all_registered_outcomes_are_bound(self):
        producer=DECLARATION['producer'];registered=DECLARATION['evidence']['registered']
        self.assertEqual(producer['entry'],f'{scenario_comparison.__module__}.{scenario_comparison.__name__}')
        for item in (producer,*producer['dependencies'],registered['protocol'],registered['inputs'],registered['observations']):
            self.assertEqual(sha256((PLATFORM/item['path']).read_bytes()).hexdigest(),item['sha256'])
        protocol=json.loads((PLATFORM/registered['protocol']['path']).read_text());self.assertEqual(DECLARATION['modelDefinitionId'],protocol['modelDefinitionId'])
        rows=replay(registered['profile']);self.assertEqual(sorted(r['id'] for r in rows),sorted(protocol['population']['caseIds']))
        for row in rows:
            data=deepcopy(row['input'])
            if 'errorCode' in row['observed']:
                with self.assertRaises(NumericalError) as error:scenario_comparison(data)
                self.assertEqual(error.exception.code,row['observed']['errorCode'])
            else:
                self.inputs.validate(data);output=scenario_comparison(data);self.outputs.validate(output);self.assertEqual(output,row['observed'])
            self.assertEqual(data,row['input'])

    def test_complete_worked_output_recomputes_each_delta_from_identified_runs(self):
        data=deepcopy(EXAMPLE['input']);self.inputs.validate(data);output=scenario_comparison(data);self.outputs.validate(output);self.assertEqual(output,EXAMPLE['expected'])
        self.assertEqual((output['baselineRunId'],output['scenarioRunId']),('run-base','run-adverse'))
        baseline={r['metric']:Fraction(r['value']) for r in data['baseline']['results']};scenario={r['metric']:Fraction(r['value']) for r in data['scenario']['results']}
        for delta in output['deltas']:
            self.assertEqual(Fraction(int(delta['delta']['numerator']),int(delta['delta']['denominator'])),scenario[delta['metric']]-baseline[delta['metric']])
        selected=facts(output)
        self.assertEqual(selected['net_income-delta-absolute']['value'],'-1500.75');self.assertIn('sign_reversal',selected['net_income-delta-absolute']['qualifiers'])
        self.assertIsNone(selected['net_income-delta-percent']['value']);self.assertEqual(selected['provisions-delta-percent']['missingReason'],'zero_baseline')
        self.assertEqual((selected['cet1_ratio-delta-percentage-point']['value'],selected['cet1_ratio-delta-percentage-point']['unit']),('-2.5','percentage_point'))
        relative=(scenario['cet1_ratio']-baseline['cet1_ratio'])/baseline['cet1_ratio']*100
        self.assertLessEqual(abs(Fraction(selected['cet1_ratio-delta-percent']['value'])-relative),Fraction(1,2000000))
        self.assertEqual(output['causalClaims'],'unsupported')

    def test_attribution_is_supplied_arithmetic_not_inferred_causation(self):
        data=deepcopy(EXAMPLE['input']);result=scenario_comparison(data)
        total=sum(Fraction(c['contribution']) for c in data['scenario']['contributors']);self.assertEqual(total,Fraction(-5,2))
        self.assertEqual(result['attribution']['status'],'reconciled')
        data['scenario']['contributors'][0]['contribution']='-2'
        changed=scenario_comparison(data);self.outputs.validate(changed)
        self.assertEqual(changed['attribution']['status'],'contradictory_totals');self.assertEqual(facts(changed)['attribution-residual']['severity'],'critical')
        data['scenario']['contributors']=None;data['attributionMetric']=None
        result=scenario_comparison(data);self.outputs.validate(result)
        self.assertEqual(result['attribution'],{'status':'unavailable','reason':'no_decomposition_supplied'})

    def test_incomplete_records_block_without_a_completed_payload(self):
        for status in ('incomplete','failed'):
            data=deepcopy(EXAMPLE['input']);data['scenario']['status']=status
            result=scenario_comparison(data);self.outputs.validate(result)
            self.assertEqual(result['code'],'INCOMPLETE_RUN');self.assertEqual(result['incompleteRunIds'],['run-adverse']);self.assertNotIn('scenarioPayload',result)

    def test_wrong_run_context_or_units_fail_before_comparison(self):
        for field,value,code in [('runId','run-base','SAME_RUN'),('horizonMonths',24,'CROSS_RUN_MIXING'),('currency','USD','CROSS_RUN_MIXING'),('numericalSemanticsId','other','CROSS_RUN_MIXING')]:
            data=deepcopy(EXAMPLE['input']);data['scenario'][field]=value
            with self.assertRaises(NumericalError) as error:scenario_comparison(data)
            self.assertEqual(error.exception.code,code)
        data=deepcopy(EXAMPLE['input']);data['scenario']['results'][0]['unit']='ratio'
        with self.assertRaises(NumericalError) as error:scenario_comparison(data)
        self.assertEqual(error.exception.code,'UNIT_MISMATCH')

    def test_comparison_digest_scope_is_not_misrepresented_as_full_configuration(self):
        data=deepcopy(EXAMPLE['input']);original=scenario_comparison(data)
        self.assertEqual(original['comparisonManifestDigest'],domain_digest('scenario-comparison',original['comparisonManifest']))
        data['scenario']['thresholds'][0]['limit']='13'
        changed=scenario_comparison(data);self.outputs.validate(changed)
        self.assertEqual(changed['comparisonManifestDigest'],original['comparisonManifestDigest'])
        self.assertNotEqual(changed['configurationSha256'],original['configurationSha256'])
        self.assertNotEqual(changed['scenarioPayload'],original['scenarioPayload'])
        self.assertTrue(any('does not include' in limit for limit in DECLARATION['limitations']))

    def test_level_display_precision_is_explicit_even_without_legacy_qualifier(self):
        data=deepcopy(EXAMPLE['input']);data['places']=0
        result=scenario_comparison(data);self.outputs.validate(result)
        level=facts(result,'baselinePayload')['net_income-level'];self.assertEqual(level['value'],'1200')
        self.assertNotEqual(Fraction(level['value']),Fraction('1200.50'))
        self.assertEqual(level['qualifiers'],['baseline_level'])
        self.assertTrue(any('rounded qualifier' in limit for limit in DECLARATION['limitations']))

    def test_schema_rejects_false_causality_and_proof_required_stays_blocked(self):
        original=scenario_comparison(EXAMPLE['input'])
        for mutate in [lambda out:out.update(causalClaims='proven'),lambda out:facts(out)['cet1_ratio-delta-percentage-point'].update(unit='percent_point'),lambda out:facts(out)['net_income-level'].update(basis='historical')]:
            output=deepcopy(original);mutate(output)
            with self.assertRaises(ValidationError):self.outputs.validate(output)
        data=deepcopy(EXAMPLE['input']);data['requestedAssurance']='proof_required'
        output=scenario_comparison(data);self.outputs.validate(output)
        self.assertEqual(output['code'],'UNSUPPORTED_CAPABILITY');self.assertNotIn('comparisonManifest',output)


if __name__=='__main__':unittest.main()
