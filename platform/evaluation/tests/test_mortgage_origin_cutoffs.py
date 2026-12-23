"""Independent synthetic labels, availability boundaries and loan identity."""
from copy import deepcopy
import hashlib
import json
from pathlib import Path
import unittest
from unittest.mock import patch

from mortgage_origin_cutoffs import audit_origins,fixture_input
from gefi_quant.cash import NumericalError

ROOT=Path(__file__).resolve().parents[3]
FIXTURE=ROOT/'platform/evaluation/fixtures/mortgage-origin-cutoffs-v1.json'
PLAN=ROOT/'platform/evaluation/protocols/mortgage-origin-cutoffs-v2.json'
RESULTS=ROOT/'platform/evaluation/results/mortgage-origin-cutoffs'


class MortgageOriginCutoffTests(unittest.TestCase):
    def setUp(self):
        self.fixture=json.loads(FIXTURE.read_bytes())
        self.input=fixture_input(self.fixture)

    def test_all_ten_independent_inclusion_and_label_decisions(self):
        out=audit_origins(self.input)
        by_id={r['originId']:r for r in out['origins']}
        for origin in self.fixture['origins']:
            self.assertEqual({k:by_id[origin['id']][k] for k in origin['expected']},origin['expected'],origin['id'])
        self.assertEqual(out['counts'],{'origins':10,'included':5,'excluded':5})
        self.assertEqual(out['cohortMembership'],self.fixture['expected']['membership'])
        self.assertEqual(out['includedLabels'],self.fixture['expected']['includedLabels'])

    def test_origin_and_not_final_snapshot_controls_feature_availability(self):
        rows={r['originId']:r for r in audit_origins(self.input)['origins']}
        self.assertEqual(rows['late-feature-e']['state'],'feature_unavailable_at_origin')
        self.assertEqual(rows['late-feature-e']['unavailableFeatureIds'],['e-ltv'])
        self.assertEqual(rows['later-origin-e']['state'],'included')
        self.assertEqual(rows['later-origin-e']['availableFeatureIds'],['e-ltv'])

    def test_delayed_servicing_is_not_read_into_earlier_origin_history(self):
        r=next(x for x in self.input['servicing'] if x['id']=='e-mar');r['availableAt']='2024-04-05T00:00:00Z'
        row=next(r for r in audit_origins(self.input)['origins'] if r['originId']=='later-origin-e')
        self.assertNotIn('e-mar',row['knownHistoryIds'])
        self.assertIn('e-feb',row['knownHistoryIds'])

    def test_delayed_outcome_does_not_disclose_status_or_become_survival(self):
        out=audit_origins(self.input);row=next(r for r in out['origins'] if r['originId']=='late-outcome-f')
        self.assertEqual(row['state'],'outcome_unavailable_by_as_of')
        self.assertIsNone(row['label']);self.assertIsNone(row['observedTerminalEvent'])
        self.assertEqual(row['availableOutcomeIds'],[])
        self.assertEqual(row['withheldOutcomeIds'],['f-may'])
        self.input['evaluationAsOf']='2024-07-05T00:00:00Z'
        later=next(r for r in audit_origins(self.input)['origins'] if r['originId']=='late-outcome-f')
        self.assertEqual(later['label'],{'survival':0,'default':1,'prepaid':0})

    def test_target_can_be_observed_after_origin_but_by_evaluation_as_of(self):
        row=next(r for r in audit_origins(self.input)['origins'] if r['originId']=='future-a')
        self.assertIn('a-may',row['availableOutcomeIds']);self.assertNotIn('a-may',row['knownHistoryIds'])
        self.assertEqual(row['label'],{'survival':1,'default':0,'prepaid':0})

    def test_first_unobserved_censor_boundary_is_excluded_at_equality(self):
        rows={r['originId']:r for r in audit_origins(self.input)['origins']}
        self.assertEqual(rows['joint-d']['state'],'right_censored');self.assertIsNone(rows['joint-d']['label'])
        self.assertEqual(rows['censored-h']['state'],'right_censored')
        self.assertEqual(rows['censor-after-i']['state'],'included')

    def test_default_and_prepay_are_exclusive_and_pre_origin_events_end_risk(self):
        rows={r['originId']:r for r in audit_origins(self.input)['origins']}
        self.assertEqual(rows['later-b']['label'],{'survival':0,'default':1,'prepaid':0})
        self.assertEqual(rows['held-c']['label'],{'survival':0,'default':0,'prepaid':1})
        self.assertEqual(rows['terminated-g']['state'],'terminal_before_origin');self.assertIsNone(rows['terminated-g']['label'])
        for loan,status in [('b','prepaid'),('c','default'),('h','current')]:
            c=deepcopy(self.input);c['servicing'].append({'id':'extra-'+loan,'loanId':loan,'eventTime':'2024-04-30T00:00:00Z','availableAt':'2024-05-05T00:00:00Z','status':status})
            with self.assertRaisesRegex(NumericalError,'EVENT_AFTER_TERMINAL'):
                audit_origins(c)

    def test_future_origin_is_not_relabelled_as_new_origination_or_servicer(self):
        rows={r['originId']:r for r in audit_origins(self.input)['origins']}
        self.assertEqual(rows['future-a']['dimensions'],{'laterOrigination':False,'heldOutServicer':False,'futureOrigin':True})
        self.assertTrue(rows['late-outcome-f']['dimensions']['futureOrigin'])
        self.assertEqual(rows['late-outcome-f']['cohort'],'held_out_servicer')
        self.input['origins'][0]['declaredCohort']='later_vintage'
        with self.assertRaisesRegex(NumericalError,'ORIGINATION_COHORT_MISMATCH'):
            audit_origins(self.input)

    def test_cross_loan_substitutions_missing_and_duplicate_features(self):
        for selected,error in [(['b-ltv'],'CROSS_LOAN_FEATURE'),(['a-ltv','a-ltv'],'DUPLICATE_FEATURE')]:
            c=deepcopy(self.input);c['origins'][0]['features']=selected
            with self.assertRaisesRegex(NumericalError,error):audit_origins(c)
        self.input['origins'][0]['features']=[]
        row=audit_origins(self.input)['origins'][0]
        self.assertEqual(row['state'],'missing_required_feature');self.assertIsNone(row['label'])

    def test_availability_and_timestamp_boundaries_are_validated(self):
        row=audit_origins(self.input)['origins'][0]
        self.assertIn('a-ltv',row['availableFeatureIds']) # available exactly at origin
        c=deepcopy(self.input);c['features'][0]['availableAt']='2024-04-01T00:00:00Z'
        with self.assertRaisesRegex(NumericalError,'AVAILABILITY_ORDER'):audit_origins(c)
        c=deepcopy(self.input);c['origins'][0]['originAt']='2024-02-30T00:00:00Z'
        with self.assertRaisesRegex(NumericalError,'INVALID_TIMESTAMP'):audit_origins(c)

    def test_no_fit_prediction_or_mutation(self):
        before=deepcopy(self.input)
        with patch('gefi_quant.mortgage_hazard.fit_hazards',side_effect=AssertionError('no fit')),patch('gefi_quant.mortgage_hazard.project_mortgage',side_effect=AssertionError('no prediction')):
            self.assertEqual(audit_origins(self.input)['forecastExecution'],'not_run')
        self.assertEqual(self.input,before)

    def test_registered_population_and_original_failed_study_unchanged(self):
        plan=json.loads(PLAN.read_bytes())
        self.assertEqual(hashlib.sha256(FIXTURE.read_bytes()).hexdigest(),plan['population']['sha256'])
        for path,sha in plan['sourcePins'].items():
            self.assertEqual(hashlib.sha256((ROOT/path).read_bytes()).hexdigest(),sha,path)
        report=json.loads((ROOT/'platform/evaluation/results/gfm08-mortgage-competing-risk/final-attempt-1.json').read_bytes())
        self.assertEqual(report['decision']['status'],'failed')

    def test_superseded_v1_protocol_and_attempts_are_kept_unchanged(self):
        plan=json.loads(PLAN.read_bytes());v1_path=ROOT/plan['supersedes']['path']
        self.assertEqual(v1_path,RESULTS/'v1-protocol.json')
        self.assertEqual(hashlib.sha256(v1_path.read_bytes()).hexdigest(),plan['supersedes']['sha256'])
        v1=json.loads(v1_path.read_bytes())
        self.assertNotIn('experimentId',v1);self.assertEqual(plan['experimentId'],'GF-M08-ORIGIN')
        for key in ('metrics','population','informationRules','limitations','split','baseline'):
            self.assertEqual(plan[key],v1[key],key)
        self.assertEqual(set(plan['sourcePins']),set(v1['sourcePins']))
        changed=[(a,b) for a,b in zip(v1['sharedExpected'],plan['sharedExpected']) if a!=b]
        self.assertEqual(len(plan['sharedExpected']),len(v1['sharedExpected']))
        self.assertEqual([a for a,_ in changed],['opt-in versioned profile field refused by current parser'])
        for name in plan['supersedes']['attempts']:
            attempt=json.loads((ROOT/name).read_bytes())
            self.assertEqual(attempt['artifacts']['platform/evaluation/protocols/mortgage-origin-cutoffs-v1.json'],plan['supersedes']['sha256'])
            self.assertEqual(attempt['sourcePins'],v1['sourcePins'])


if __name__=='__main__':unittest.main()
