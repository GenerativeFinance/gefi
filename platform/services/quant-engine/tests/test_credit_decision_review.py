"""Fixed synthetic reason fidelity, missing evidence and cutoff controls."""
from copy import deepcopy
from fractions import Fraction
import hashlib
import json
from pathlib import Path
import unittest
from unittest.mock import patch

from gefi_quant.cash import NumericalError
from gefi_quant.credit_oracle import score_borrower
from gefi_quant.credit_decision_review import build_credit_review, digest

ROOT=Path(__file__).resolve().parents[4]
PLAN=Path(__file__).with_name('reference_studies')/'credit-decision-review-v1-plan.json'
INPUTS=PLAN.with_name('credit-decision-review-v1-inputs.json')
CASES=json.loads(INPUTS.read_bytes())['cases']


def controls(scores):
    result=[]
    def add(name,mutate,key='authored-imputed-tradelines'):
        out=deepcopy(scores[key]);mutate(out);result.append((name,key,out))
    add('changed-pd',lambda o:o.update(probabilityOfDefault='0.100000000000'))
    add('changed-log-odds',lambda o:o.update(logOdds='-1.000000000000'))
    add('changed-loss',lambda o:o.update(expectedLossMinor='53642'))
    add('wrong-producer',lambda o:o.update(modelVersion='credit-oracle-missing-1.0.0'))
    add('wrong-scorecard-version',lambda o:o['scorecard'].update(version='2.0.0'))
    add('wrong-input-digest',lambda o:o.update(configurationSha256='0'*64))
    add('wrong-applicant',lambda o:o.update(applicantId='other-applicant'))
    add('wrong-lender',lambda o:o.update(lenderId='other-lender'))
    add('wrong-decision-date',lambda o:o.update(decisionDate='2024-06-02'))
    add('wrong-horizon',lambda o:o['scorecard'].update(horizonMonths=24))
    add('imputation-described-as-observed',lambda o:o['featureProvenance'].__setitem__('tradelines',{'status':'observed','observedAt':'2024-05-01','sourceId':'invented-source'}))
    add('invented-timestamp',lambda o:o['featureProvenance']['dti'].update(observedAt='2024-06-01'))
    add('required-missing-erased',lambda o:o.update(missingRequired=[]),'missing-required-dti')
    add('manual-escalation-erased',lambda o:o.update(escalations=[]))
    add('grey-band-automatic-approval',lambda o:o.update(policyCandidate='approve_candidate'))
    add('reviewer-gate-removed',lambda o:o.update(recommendationStatus='approved'))
    add('reason-order-substitution',lambda o:o['reasonCodes'].reverse())
    add('missing-reason',lambda o:o['reasonCodes'].pop())
    add('invented-imputed-reason',lambda o:o['reasonCodes'].append({'feature':'tradelines','logOddsContribution':'0.500000000000'}))
    add('changed-reason-contribution',lambda o:o['reasonCodes'][0].update(logOddsContribution='2.000000000000'))
    add('unknown-approval-flag',lambda o:o.update(approved=True))
    return result


class CreditDecisionReviewTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.inputs={c['id']:c['input'] for c in CASES}
        cls.scores={key:score_borrower(deepcopy(c)) for key,c in cls.inputs.items()}
        cls.reports={key:build_credit_review(cls.inputs[key],s) for key,s in cls.scores.items()}

    def test_frozen_population_original_sources_and_hand_results(self):
        plan=json.loads(PLAN.read_bytes())
        self.assertEqual(hashlib.sha256(INPUTS.read_bytes()).hexdigest(),plan['population']['sha256'])
        for path,expected in plan['sourcePins'].items():
            self.assertEqual(hashlib.sha256((ROOT/path).read_bytes()).hexdigest(),expected,path)
        for c in CASES:
            for key,value in c['expected'].items():
                actual=[r['feature'] for r in self.scores[c['id']]['reasonCodes']] if key=='reasonFeatures' else self.scores[c['id']][key]
                self.assertEqual(actual,value,(c['id'],key))

    def test_all_sixteen_supported_reviews_are_bound_to_score_and_input(self):
        self.assertEqual(len(self.reports),16)
        for key,r in self.reports.items():
            self.assertEqual(r['validationStatus'],'passed',(key,r['failedChecks']))
            review=r['review']
            self.assertEqual(review['inputSha256'],digest(self.inputs[key]))
            self.assertEqual(review['scoreArtifactSha256'],digest(self.scores[key]))
            self.assertEqual(review['scorecardSha256'],digest(self.inputs[key]['scorecard']))
            self.assertEqual(review['reviewerDecision'],{'status':'required_not_recorded','approved':None})

    def test_complete_log_odds_include_baseline_and_favorable_terms(self):
        def exact(value):
            return Fraction(int(value['numerator']),int(value['denominator']))
        for key,r in self.reports.items():
            review=r['review'];recon=review['scoreReconciliation']
            if recon['complete']:
                total=Fraction(recon['declaredReferenceLogOdds'])+Fraction(recon['observedRelativeContributionSum'])
                self.assertEqual(total,Fraction(review['score']['logOdds']))
                terms=recon['exactTerms']
                self.assertEqual(exact(terms['declaredReferenceLogOdds'])+exact(terms['observedRelativeContributionSum']),exact(terms['reconstructedLogOdds']))
                intercept=Fraction(self.inputs[key]['scorecard']['intercept'])
                self.assertEqual(intercept+sum(exact(e['exactTerms']['scoreTermLogOdds']) for e in review['featureEvidence']),exact(terms['reconstructedLogOdds']))
        r=self.reports['full-file-candidate-still-review']['review']
        self.assertEqual(r['featureEvidence'][2]['relativeContributionLogOdds'],'-0.300000000000')
        self.assertEqual(r['policyCandidate'],'approve_candidate')
        self.assertEqual(r['reviewerDecision']['status'],'required_not_recorded')

    def test_absent_features_have_no_invented_observation_or_source(self):
        for r in self.reports.values():
            for e in r['review']['featureEvidence']:
                if e['evidenceState']!='supplied_observation':
                    self.assertIsNone(e['observedValue']);self.assertIsNone(e['sourceId']);self.assertIsNone(e['observedAt'])
                    self.assertTrue(e['message'].startswith('No observation was supplied.'))
        r=self.reports['reference-only-never-observed']['review']
        self.assertEqual(r['supportedReasons'],[])
        self.assertEqual(r['featureEvidence'][0]['valueUsed'],'2.000000000000')

    def test_observed_zero_remains_distinct_from_missing_reference(self):
        zero=self.reports['explicit-zero-is-observed']['review']['featureEvidence'][2]
        missing=self.reports['authored-imputed-tradelines']['review']['featureEvidence'][2]
        self.assertEqual((zero['observedValue'],zero['valueUsed'],zero['evidenceState']),('0','0.000000000000','supplied_observation'))
        self.assertEqual((missing['observedValue'],missing['valueUsed'],missing['evidenceState']),(None,'5.000000000000','declared_reference_imputed'))

    def test_missing_required_explanation_is_explicitly_partial(self):
        for key in ['missing-required-dti','all-required-missing']:
            r=self.reports[key]['review']
            self.assertIsNone(r['score']['probabilityOfDefault']);self.assertIsNone(r['score']['expectedLossMinor'])
            self.assertFalse(r['scoreReconciliation']['complete'])
            self.assertIsNone(r['scoreReconciliation']['reconstructedLogOdds'])
            self.assertIn('MISSING_REQUIRED_FEATURE',r['manualEscalations'])
            self.assertEqual(r['policyCandidate'],'manual_escalation')
            for reason in r['supportedReasons']:
                self.assertEqual(reason['scope'],'partial_contribution_only_score_unavailable')
                self.assertIn('complete score is unavailable',reason['explanation'])
                self.assertEqual(reason['evidence']['evidenceState'],'supplied_observation')

    def test_exact_threshold_inclusion_and_zero_width_band(self):
        for key,expected in [('below-approval','approve_candidate'),('at-approval','manual_escalation'),('above-approval','manual_escalation'),
                             ('below-decline','manual_escalation'),('at-decline','decline_candidate'),('above-decline','decline_candidate'),('zero-width-at-boundary','decline_candidate')]:
            self.assertEqual(self.reports[key]['review']['policyCandidate'],expected,key)
        for key in ['at-approval','at-decline','zero-width-at-boundary']:
            self.assertEqual(self.reports[key]['review']['score']['probabilityOfDefault'],'0.500000000000')

    def test_top_four_ties_do_not_claim_to_reconcile_the_whole_score(self):
        r=self.reports['tied-top-four-are-not-full-explanation']['review']
        self.assertEqual([x['feature'] for x in r['supportedReasons']],list('abcd'))
        self.assertEqual(r['reasonDisplay'],{'limit':4,'totalPositiveContributions':6,'undisplayedCount':2})
        self.assertEqual(sum(Fraction(e['scoreTermLogOdds']) for e in r['featureEvidence']),6)
        self.assertEqual(r['score']['logOdds'],'0.000000000000')

    def test_twenty_one_substitutions_return_no_review(self):
        mutations=controls(self.scores);self.assertEqual(len(mutations),21)
        for name,key,out in mutations:
            with self.subTest(control=name):
                r=build_credit_review(self.inputs[key],out)
                self.assertEqual(r['validationStatus'],'failed')
                self.assertIsNone(r['review'])

    def test_malformed_or_nonfinite_scores_return_no_review(self):
        c=self.inputs['authored-imputed-tradelines']
        for out in (None,[],{}, {'pd':float('nan')},{'payload':'x'*1_048_577}):
            self.assertEqual(build_credit_review(c,out)['validationStatus'],'failed')

    def test_optional_null_and_new_producer_are_not_silently_normalized(self):
        c=deepcopy(self.inputs['authored-imputed-tradelines']);c['applicant']['features']['tradelines']=None
        with self.assertRaisesRegex(NumericalError,'NULL_OBSERVATION_REQUIRES_SEPARATE_PROFILE'):
            build_credit_review(c,self.scores['authored-imputed-tradelines'])

    def test_future_or_post_outcome_observations_are_not_supported_reasons(self):
        c=deepcopy(self.inputs['authored-imputed-tradelines']);c['applicant']['features']['dti']['observedAt']='2024-06-02'
        with self.assertRaisesRegex(NumericalError,'FEATURE_AFTER_DECISION'):
            build_credit_review(c,self.scores['authored-imputed-tradelines'])
        c=deepcopy(self.inputs['authored-imputed-tradelines']);c['scorecard']['features'][0]['postOutcome']=True
        with self.assertRaisesRegex(NumericalError,'POST_DEFAULT_FEATURE'):
            build_credit_review(c,self.scores['authored-imputed-tradelines'])

    def test_reading_calls_neither_scoring_nor_fitting_and_mutates_nothing(self):
        c=deepcopy(self.inputs['authored-imputed-tradelines']);s=deepcopy(self.scores['authored-imputed-tradelines']);before=deepcopy((c,s))
        with patch('gefi_quant.credit_oracle.score_borrower',side_effect=AssertionError('no scoring')),patch('gefi_quant.credit_oracle.fit_scorecard',side_effect=AssertionError('no fitting')):
            self.assertEqual(build_credit_review(c,s)['validationStatus'],'passed')
        self.assertEqual((c,s),before)

    def test_individual_uncertainty_is_unavailable_not_zero(self):
        for r in self.reports.values():
            self.assertEqual(r['review']['individualProbabilityInterval'],{'status':'unavailable','reason':'not_supplied_by_this_scoring_profile'})


if __name__=='__main__':
    unittest.main()
