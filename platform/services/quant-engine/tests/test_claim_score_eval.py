import copy
import unittest
from fractions import Fraction as F
from gefi_quant.claim_score_eval import evaluate_claim_scores
from gefi_quant.cash import NumericalError


def fr(r):
    return None if r is None else F(int(r['numerator']), int(r['denominator']))


def h(i):
    # One nibble set to f at position i: any two distinct i differ in 8 bits (> threshold 4).
    return format(0xF << (4 * i), '016x')


def rec(i, n, part, score, label, at='2026-06-01T00:00:00Z', quality='high', capture='app'):
    return {'id': i, 'claimId': 'C' + i, 'claimantId': 'P' + i, 'deviceId': 'D' + i, 'perceptualHash': h(n),
            'partition': part, 'score': score, 'label': label, 'labelledAt': None if label is None else at,
            'imageQuality': quality, 'captureSource': capture}


LATE = '2026-08-01T00:00:00Z'  # after asOf


def config(bins=2, budgets=None):
    records = [rec('X1', 0, 'test', '0.9', True, quality='high'),
               rec('X2', 1, 'test', '0.8', False, quality='high'),
               rec('X3', 2, 'test', '0.8', True, quality='low'),
               rec('X4', 3, 'test', '0.6', False, quality='low'),
               rec('X5', 4, 'test', '0.3', True, quality='high', capture='email'),
               rec('X6', 5, 'test', '0.1', False, quality='low', capture='email'),
               rec('X7', 6, 'test', None, True),          # abstention: no score
               rec('X8', 7, 'test', '0.95', True, at=LATE),  # label after asOf -> withheld
               rec('X9', 8, 'test', '0.5', None),         # unlabelled
               rec('R1', 9, 'train', '0.7', True), rec('R2', 10, 'train', None, False),
               rec('R3', 11, 'train', '0.2', False), rec('R4', 12, 'train', '0.4', False),
               rec('R5', 13, 'train', '0.9', True, at=LATE)]
    return {'records': records, 'scoreSource': {'modelId': 'vendor.vision', 'modelVersion': 'v3.2'},
            'asOf': '2026-07-01T00:00:00Z', 'hashBits': 64, 'nearDuplicateThreshold': 4,
            'imageQualityBuckets': ['high', 'low'], 'captureSourceBuckets': ['app', 'email', 'scanner'],
            'reliabilityBins': bins, 'referralBudgets': budgets or [1, 2, 10], 'requestedAssurance': 'none'}


def by_id(c, i):
    return next(r for r in c['records'] if r['id'] == i)


class ClaimScoreEvalTests(unittest.TestCase):
    def test_average_precision_and_pr_curve_hand_computed(self):
        r = evaluate_claim_scores(config())
        self.assertEqual(r['modelVersion'], 'claim-score-eval-1.0.0')
        self.assertEqual(r['experimentStatus'], 'not_run')
        self.assertEqual(r['evaluationStatus'], 'evaluated')
        m = r['metrics']
        self.assertEqual((m['count'], m['positives']), (6, 3))
        # Thresholds 0.9 (1T): P 1, R 1/3; 0.8 tie group (X2 F, X3 T): P 2/3, R 2/3; 0.6: P 1/2, R 2/3;
        # 0.3: P 3/5, R 1; 0.1: P 1/2, R 1.
        curve = [(fr(p['threshold']), fr(p['precision']), fr(p['recall'])) for p in m['prCurve']]
        self.assertEqual(curve, [(F(9, 10), F(1), F(1, 3)), (F(4, 5), F(2, 3), F(2, 3)), (F(3, 5), F(1, 2), F(2, 3)),
                                 (F(3, 10), F(3, 5), F(1)), (F(1, 10), F(1, 2), F(1))])
        # AP = 1/3*1 + 1/3*2/3 + 0 + 1/3*3/5 + 0 = 15/45 + 10/45 + 9/45 = 34/45.
        self.assertEqual(fr(m['averagePrecision']), F(34, 45))

    def test_brier_and_train_prevalence_baseline(self):
        r = evaluate_claim_scores(config())
        # Squared errors .01 .64 .04 .36 .49 .01 -> 1.55/6 = 31/120.
        self.assertEqual(fr(r['metrics']['brier']), F(31, 120))
        b = r['baseline']
        # Admitted train labels R1 T, R2 F, R3 F, R4 F (R5 late) -> p = 1/4, from train only.
        self.assertEqual((b['trainLabelledRecords'], fr(b['constantScore'])), (4, F(1, 4)))
        # Constant score: AP = test prevalence 1/2; Brier = (3*(3/4)^2 + 3*(1/4)^2)/6 = 5/16.
        self.assertEqual(fr(b['averagePrecision']), F(1, 2))
        self.assertEqual(fr(b['brier']), F(5, 16))

    def test_fixed_bin_reliability_and_ece(self):
        rel = evaluate_claim_scores(config())['metrics']['reliability']
        lo, hi = rel['table']
        # Bin 0 [0, 1/2): X5 .3 T, X6 .1 F -> mean 1/5, observed 1/2, gap 3/10.
        self.assertEqual((lo['count'], fr(lo['meanScore']), fr(lo['observedRate']), fr(lo['gap'])),
                         (2, F(1, 5), F(1, 2), F(3, 10)))
        # Bin 1 [1/2, 1]: .9 .8 .8 .6 -> mean 31/40, observed 1/2, gap -11/40.
        self.assertEqual((hi['count'], fr(hi['meanScore']), fr(hi['gap'])), (4, F(31, 40), F(-11, 40)))
        # ECE = 2/6 * 3/10 + 4/6 * 11/40 = 17/60.
        self.assertEqual(fr(rel['expectedCalibrationError']), F(17, 60))
        c = config(bins=4)
        by_id(c, 'X1')['score'] = '1'
        t = evaluate_claim_scores(c)['metrics']['reliability']['table']
        # Score 1 falls in the last bin; empty bins are listed with null statistics.
        self.assertEqual([b['count'] for b in t], [1, 1, 1, 3])
        self.assertEqual(sum(b['count'] for b in t), 6)

    def test_referral_budget_precision_recall_with_ties_and_clipping(self):
        b = {x['budget']: x for x in evaluate_claim_scores(config())['metrics']['referralBudgets']}
        self.assertEqual((fr(b[1]['precision']), fr(b[1]['recall']), fr(b[1]['falseInvestigationRate'])),
                         (F(1), F(1, 3), F(0)))
        # k = 2 cuts the 0.8 tie: X2 (F) before X3 by id -> P 1/2, R 1/3, FIR 1/3; one tied record left out.
        self.assertEqual((fr(b[2]['precision']), fr(b[2]['falseInvestigationRate']), b[2]['tiesAtCut']),
                         (F(1, 2), F(1, 3), 1))
        # k = 10 is clipped to the 6 evaluated records.
        self.assertEqual((b[10]['effectiveBudget'], fr(b[10]['recall']), b[10]['tiesAtCut']), (6, F(1), 0))

    def test_robustness_strata_by_quality_and_capture_source(self):
        s = evaluate_claim_scores(config())['robustnessStrata']
        hi, lo = s['imageQuality']['high'], s['imageQuality']['low']
        # high: .9 T, .8 F, .3 T -> AP 1/2*1 + 1/2*2/3 = 5/6; Brier (.01+.64+.49)/3 = 19/50.
        self.assertEqual((hi['count'], fr(hi['averagePrecision']), fr(hi['brier'])), (3, F(5, 6), F(19, 50)))
        # low: .8 T, .6 F, .1 F -> AP 1; Brier (.04+.36+.01)/3 = 41/300.
        self.assertEqual((fr(lo['averagePrecision']), fr(lo['brier'])), (F(1), F(41, 300)))
        self.assertEqual(s['captureSource']['email']['count'], 2)
        self.assertEqual(s['captureSource']['scanner'], {'count': 0, 'positives': 0, 'prevalence': None,
                                                         'averagePrecision': None, 'brier': None})

    def test_point_in_time_labels_and_abstentions_counted(self):
        r = evaluate_claim_scores(config())
        # 9 test records: X8 late label and X9 unlabelled withheld; X7 has no score -> abstention.
        self.assertEqual(r['counts'], {'testRecords': 9, 'testLabelsWithheldOrMissing': 2, 'testAbstentions': 1,
                                       'evaluated': 6})
        self.assertEqual(r['scoreSource']['status'], 'external_scores_taken_as_supplied_not_run_here')
        c = config()
        by_id(c, 'X8')['labelledAt'] = '2026-06-30T00:00:00Z'  # now admitted: 0.95 T joins at the top
        self.assertEqual(evaluate_claim_scores(c)['counts']['evaluated'], 7)

    def test_split_leakage_blocks_metrics(self):
        r = evaluate_claim_scores(config())
        self.assertEqual((r['splitCheck']['status'], r['splitVerified']), ('clean', True))
        self.assertEqual(r['splitCheck']['guardVersion'], 'claim-anomaly-1.0.0')
        for field, value, key in (('claimantId', 'PX1', 'sharedClaimantIds'), ('deviceId', 'DX1', 'sharedDeviceIds'),
                                  ('perceptualHash', h(0)[:-1] + '1', 'nearDuplicatePairs')):
            c = config()
            by_id(c, 'R1')[field] = value  # train record R1 collides with test record X1
            r = evaluate_claim_scores(c)
            self.assertEqual(r['evaluationStatus'], 'blocked_split_leakage')
            self.assertIsNone(r['metrics'])
            self.assertTrue(r['splitCheck'][key])

    def test_missing_metadata_is_unverified_not_clean(self):
        c = config()
        by_id(c, 'X2')['deviceId'] = None
        r = evaluate_claim_scores(c)
        self.assertEqual((r['splitCheck']['status'], r['splitVerified']), ('unverified_missing_metadata', False))
        self.assertEqual(fr(r['metrics']['averagePrecision']), F(34, 45))

    def test_no_positive_and_no_evaluable_records(self):
        c = config()
        for i in ('X1', 'X3', 'X5'):
            by_id(c, i)['label'] = False
        m = evaluate_claim_scores(c)['metrics']
        self.assertIsNone(m['averagePrecision'])
        self.assertIsNone(m['referralBudgets'][0]['recall'])
        c = config()
        c['records'] = [r for r in c['records'] if r['partition'] == 'train']
        r = evaluate_claim_scores(c)
        self.assertEqual((r['evaluationStatus'], r['metrics']['count']), ('no_evaluable_records', 0))

    def test_error_codes(self):
        def code(mutate):
            c = config()
            mutate(c)
            with self.assertRaises(NumericalError) as e:
                evaluate_claim_scores(c)
            return e.exception.code
        self.assertEqual(code(lambda c: by_id(c, 'X1').update(score='1.2')), 'SCORE_RANGE')
        self.assertEqual(code(lambda c: by_id(c, 'X1').update(score=0.9)), 'INVALID_DECIMAL')
        self.assertEqual(code(lambda c: by_id(c, 'X1').update(labelledAt=None)), 'LABEL_TIME_REQUIRED')
        self.assertEqual(code(lambda c: by_id(c, 'X9').update(labelledAt='2026-06-01T00:00:00Z')),
                         'LABEL_TIME_WITHOUT_LABEL')
        self.assertEqual(code(lambda c: by_id(c, 'X1').update(label='yes')), 'INVALID_LABEL')
        self.assertEqual(code(lambda c: by_id(c, 'X1').update(imageQuality='blurry')), 'UNKNOWN_BUCKET')
        self.assertEqual(code(lambda c: by_id(c, 'X1').update(partition='holdout')), 'INVALID_PARTITION')
        self.assertEqual(code(lambda c: by_id(c, 'X1').update(perceptualHash='xyz')), 'INVALID_HASH')
        self.assertEqual(code(lambda c: by_id(c, 'X2').update(id='X1')), 'DUPLICATE_RECORD_ID')
        self.assertEqual(code(lambda c: c.update(referralBudgets=[2, 2])), 'INVALID_BUDGET')
        self.assertEqual(code(lambda c: c.update(reliabilityBins=0)), 'INVALID_INTEGER')
        self.assertEqual(code(lambda c: c['imageQualityBuckets'].append('high')), 'DUPLICATE_BUCKET')
        self.assertEqual(code(lambda c: c.update(asOf='2026-07-01')), 'INVALID_TIMESTAMP')
        self.assertEqual(code(lambda c: c.update(nearDuplicateThreshold=17)), 'INVALID_INTEGER')
        self.assertEqual(code(lambda c: c.pop('asOf')), 'INPUT_FIELDS')

    def test_proof_required_blocked(self):
        c = config()
        c['requestedAssurance'] = 'proof_required'
        r = evaluate_claim_scores(c)
        self.assertEqual((r['computationStatus'], r['code']), ('blocked', 'UNSUPPORTED_CAPABILITY'))
        self.assertEqual(r['assurance'], 'unsupported_complete_workload')

    def test_immutability_order_independence_and_declarations(self):
        c = config()
        before = copy.deepcopy(c)
        a = evaluate_claim_scores(c)
        self.assertEqual(c, before)
        self.assertTrue(a['units'] and a['rules'] and a['limitations'] and 'not_run' in a['notClaimed'])
        c['records'].reverse()
        c['imageQualityBuckets'].reverse()
        c['captureSourceBuckets'].reverse()
        c['referralBudgets'].reverse()
        b = evaluate_claim_scores(c)
        for key in ('metrics', 'baseline', 'robustnessStrata', 'counts', 'splitCheck'):
            self.assertEqual(a[key], b[key])


if __name__ == '__main__':
    unittest.main()
