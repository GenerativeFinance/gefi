"""Scenario1.1 full-term identity and precision; legacy GF-M79 stays unchanged."""
from copy import deepcopy
from fractions import Fraction
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
import unittest
from gefi_quant.cash import NumericalError
from gefi_quant.grounding import domain_digest
from gefi_quant.scenario_comparison import scenario_comparison
from gefi_quant.scenario_comparison_bound import scenario_comparison_bound
from reference_study import replay

ROOT=Path(__file__).resolve().parents[1]
SPEC=json.loads((ROOT/'tests/reference_studies/scenario-comparison-2026-12-04-inputs.json').read_text())
BASE=SPEC['cases'][0]['input']

def facts(result,key='scenarioPayload'):return {f['id']:f for f in result[key]['facts']}


class BoundComparisonTests(unittest.TestCase):
    def test_original_registered_experiment_and_numeric_results_are_preserved(self):
        rows=replay('scenario-comparison-2026-12-04');self.assertEqual(len(rows),len(SPEC['cases']))
        for row in rows:
            data=deepcopy(row['input'])
            if 'errorCode' in row['observed']:
                with self.assertRaises(NumericalError) as error:scenario_comparison_bound(data)
                self.assertEqual(error.exception.code,row['observed']['errorCode']);continue
            result=scenario_comparison_bound(data);self.assertEqual(data,row['input'])
            self.assertEqual(result['modelVersion'],'scenario-comparison-1.1.0')
            if result['computationStatus']=='computed':
                for key in ['deltas','thresholds','attribution','baselineRunId','scenarioRunId','causalClaims']:
                    self.assertEqual(result[key],row['observed'][key])
            else:self.assertNotIn('scenarioPayload',result)

    def test_threshold_contributor_and_precision_changes_cannot_reuse_comparison_digest(self):
        original=scenario_comparison_bound(BASE)
        for change in [lambda c:c['scenario']['thresholds'][0].update(limit='13'),lambda c:c['scenario']['contributors'][0].update(contribution='-2'),lambda c:c.update(places=0)]:
            data=deepcopy(BASE);change(data);result=scenario_comparison_bound(data)
            self.assertNotEqual(result['comparisonManifestDigest'],original['comparisonManifestDigest'])
            self.assertNotEqual(result['configurationSha256'],original['configurationSha256'])
            self.assertEqual(result['comparisonManifestDigest'],domain_digest('scenario-comparison',result['comparisonManifest']))
        manifest=original['comparisonManifest']
        self.assertEqual(manifest['scenarioThresholds'],BASE['scenario']['thresholds'])
        self.assertEqual(manifest['scenarioContributors'],BASE['scenario']['contributors'])
        self.assertEqual(manifest['displayPlaces'],BASE['places'])
        self.assertEqual(manifest['algorithmVersion'],'scenario-comparison-1.1.0')

    def test_small_positive_baseline_and_absolute_delta_are_not_rounded_to_zero(self):
        data=deepcopy(BASE);data['places']=0
        next(r for r in data['baseline']['results'] if r['metric']=='net_income')['value']='0.125'
        next(r for r in data['scenario']['results'] if r['metric']=='net_income')['value']='0.25'
        result=scenario_comparison_bound(data)
        self.assertEqual(facts(result,'baselinePayload')['net_income-level']['value'],'0.125')
        self.assertEqual(facts(result)['net_income-delta-absolute']['value'],'0.125')
        self.assertEqual(facts(result)['net_income-delta-percent']['value'],'100')
        self.assertIn('source_precision_preserved',facts(result)['net_income-level']['qualifiers'])
        self.assertEqual(facts(result)['contributor-credit_losses']['value'],'-1.8')
        self.assertEqual(facts(result)['attribution-residual']['value'],'0')

    def test_tiny_nonzero_relative_change_retains_direction_with_bounded_extension(self):
        for sign in [1,-1]:
            data=deepcopy(BASE);data['places']=0
            next(r for r in data['baseline']['results'] if r['metric']=='net_income')['value']='100000000000000000'
            next(r for r in data['scenario']['results'] if r['metric']=='net_income')['value']='100000000000000000.000000000001' if sign==1 else '99999999999999999.999999999999'
            result=scenario_comparison_bound(data);relative=facts(result)['net_income-delta-percent']
            self.assertEqual(Fraction(relative['value']),sign*Fraction(1,10**27))
            self.assertIn('precision_extended_to_preserve_direction',relative['qualifiers'])
            self.assertIn('direction_increase' if sign==1 else 'direction_decrease',relative['qualifiers'])
            self.assertLessEqual(len(relative['value']),128)

    def test_sign_reversal_zero_and_causality_stay_separate(self):
        result=scenario_comparison_bound(BASE);selected=facts(result)
        self.assertEqual(selected['net_income-delta-absolute']['value'],'-1500.75')
        self.assertIsNone(selected['net_income-delta-percent']['value'])
        self.assertEqual(selected['provisions-delta-percent']['missingReason'],'zero_baseline')
        self.assertEqual(selected['cet1_ratio-delta-percentage-point']['value'],'-2.5')
        self.assertEqual(result['causalClaims'],'unsupported')
        data=deepcopy(BASE);data['scenario']['status']='incomplete'
        self.assertEqual(scenario_comparison_bound(data)['code'],'INCOMPLETE_RUN')
        data=deepcopy(BASE);data['requestedAssurance']='proof_required'
        result=scenario_comparison_bound(data);self.assertEqual(result['code'],'UNSUPPORTED_CAPABILITY');self.assertNotIn('comparisonManifest',result)

    def test_adapter_pins_the_executed_wrapper_and_retains_legacy_dependency(self):
        revision=subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip()
        evidence=json.loads(subprocess.check_output([sys.executable,'-m','gefi_quant.document_workflow','--issue','191','--source-revision',revision],cwd=ROOT,text=True))
        self.assertEqual(evidence['provenance']['engine']['id'],'scenario-comparison-bound-python')
        self.assertEqual(evidence['provenance']['engine']['sha256'],sha256((ROOT/'gefi_quant/scenario_comparison_bound.py').read_bytes()).hexdigest())
        self.assertIn('gefi_quant/scenario_comparison.py',{r['path'] for r in evidence['provenance']['inventory']})
        self.assertEqual(evidence['originalExperiment']['modified'],False)
        self.assertEqual(len(evidence['cases']),3)


if __name__=='__main__':unittest.main()
