import copy
from fractions import Fraction
import unittest
from gefi_quant.cash import NumericalError
from gefi_quant.vendor_identity_review import build_identity_review
from gefi_quant.vendor_identity_eval import evaluate_identity_merges


def vendor(i, name='Acme', tax='tax-1', country='US'):
    return dict(id=i,legalName=name,taxId=tax,country=country,category='cloud',approvalStatus='approved',annualSpendMinor='100')

def case():
    return dict(vendors=[vendor('A'),vendor('B'),vendor('C')],labelledPairs=[dict(id='P1',vendorIds=['A','B'],label='same_supplier')],maxReviewPairs=10)

class VendorIdentityReviewTests(unittest.TestCase):
    def test_unique_candidate_volume_and_unknown_labels(self):
        c=case(); original=copy.deepcopy(c);r=build_identity_review(c)
        self.assertEqual(c,original)
        for p in r['policies'].values():
            self.assertEqual((p['candidateReviewCount'],p['labelledCandidateCount'],p['unlabelledCandidateCount']),(3,1,2))
            self.assertEqual(p['candidateLabelCoverage'],dict(numerator='1',denominator='3'))
            self.assertEqual(len(p['suggestions']),3)
            self.assertEqual(sum(x['label'] is None for x in p['suggestions']),2)
            self.assertEqual(p['labelledPairMetrics']['precision'],dict(numerator='1',denominator='1'))
        first=r['policies']['slice1_candidate_groups']['suggestions'][0]
        self.assertEqual(first['matchedOn'],['nameCountry','taxId'])
        self.assertEqual((r['mergesApplied'],r['casesRecorded'],r['reviewerTime']),(0,0,None))

    def test_label_free_inventory_has_null_precision_not_a_perfect_score(self):
        c=case();c['labelledPairs']=[];r=build_identity_review(c)
        for p in r['policies'].values():
            self.assertIsNone(p['labelledPairMetrics']['precision'])
            self.assertEqual(p['unlabelledCandidateCount'],3)
            self.assertEqual(p['candidateLabelCoverage'],dict(numerator='0',denominator='1'))

    def test_exceeded_limit_withholds_whole_queue_and_retains_actual_size(self):
        c=case();c['maxReviewPairs']=2;r=build_identity_review(c)
        for p in r['policies'].values():
            self.assertEqual(p['queueState'],'over_declared_limit')
            self.assertEqual(p['candidateReviewCount'],3)
            self.assertEqual(p['withheldSuggestions'],3)
            self.assertEqual(p['suggestions'],[])
        c['maxReviewPairs']=3;self.assertEqual(len(build_identity_review(c)['policies']['slice1_candidate_groups']['suggestions']),3)

    def test_no_candidates_distinguishes_absent_denominator(self):
        c=case();c['vendors']=[vendor('A','Alpha','T1'),vendor('B','Beta','T2')];c['labelledPairs']=[]
        for p in build_identity_review(c)['policies'].values():
            self.assertEqual(p['candidateReviewCount'],0)
            self.assertIsNone(p['candidateLabelCoverage'])

    def test_conflicting_tax_ids_and_empty_identifiers_never_become_approvals(self):
        c=case();c['vendors'][1]['taxId']='different';r=build_identity_review(c)
        for p in r['policies'].values():
            self.assertTrue(any('conflicting_tax_ids' in s['conflicts'] for s in p['suggestions']))
        c['vendors']=[vendor('A','!!!',None),vendor('B','???',None)];c['labelledPairs']=[];r=build_identity_review(c)
        p=r['policies']['slice1_candidate_groups'];self.assertEqual(p['candidateReviewCount'],1)
        self.assertTrue(any(x.startswith('empty_normalised_name') for x in p['suggestions'][0]['identityEvidenceGaps']))
        self.assertEqual(p['suggestions'][0]['reviewState'],'unreviewed')
        self.assertEqual(r['policies']['exact_normalised_name_baseline']['candidateReviewCount'],0)

    def test_label_metrics_match_original_unchanged_evaluator(self):
        c=case();c['labelledPairs'].append(dict(id='P2',vendorIds=['B','C'],label='different_supplier'))
        old=evaluate_identity_merges(dict(vendors=c['vendors'],labelledPairs=c['labelledPairs'],requestedAssurance='none'))
        new=build_identity_review(c)
        for policy,p in new['policies'].items():
            for key,value in p['labelledPairMetrics'].items():self.assertEqual(value,old['policies'][policy][key])

    def test_transitive_conflicting_labels_are_rejected_by_existing_validator(self):
        c=case();c['labelledPairs'] += [dict(id='P2',vendorIds=['B','C'],label='same_supplier'),dict(id='P3',vendorIds=['A','C'],label='different_supplier')]
        with self.assertRaises(NumericalError) as caught:build_identity_review(c)
        self.assertEqual(caught.exception.code,'INCONSISTENT_LABELS')

    def test_order_invariance_and_maximal_declared_population(self):
        c=case();r=build_identity_review(c);c['vendors'].reverse();c['labelledPairs'][0]['vendorIds'].reverse()
        other=build_identity_review(c);self.assertEqual(r['policies'],other['policies'])
        c=case();c['labelledPairs']=[];c['vendors']=[vendor('V'+str(i)) for i in range(200)];c['maxReviewPairs']=1
        r=build_identity_review(c)
        self.assertEqual(r['policies']['slice1_candidate_groups']['candidateReviewCount'],19900)
        c['vendors'].append(vendor('extra'))
        with self.assertRaises(NumericalError):build_identity_review(c)

    def test_strict_input_bounds_and_no_claimed_approval_fields(self):
        for value in (0,20000,True):
            c=case();c['maxReviewPairs']=value
            with self.assertRaises(NumericalError):build_identity_review(c)
        c=case();c['approved']=True
        with self.assertRaises(NumericalError):build_identity_review(c)
