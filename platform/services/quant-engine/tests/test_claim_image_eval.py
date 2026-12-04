import copy
import json
import unittest
from fractions import Fraction as F
from gefi_quant.claim_image_eval import evaluate_localisation, evaluate_hash_robustness, iou
from gefi_quant.cash import NumericalError


def fr(r):
    return None if r is None else F(int(r['numerator']), int(r['denominator']))


AT = '2026-06-01T00:00:00Z'
LATE = '2026-08-01T00:00:00Z'  # after asOf


def reg(i, pred, ref, at=AT):
    return {'id': i, 'imageId': 'IMG-' + i, 'predicted': pred, 'reference': ref,
            'referenceAnnotatedAt': None if ref is None else at}


def loc(threshold='0.5'):
    return {'regions': [reg('L1', ['0', '0', '0.5', '0.5'], ['0.25', '0.25', '0.75', '0.75']),
                        reg('L2', ['0.1', '0.1', '0.3', '0.3'], ['0.1', '0.1', '0.3', '0.3']),
                        reg('L3', ['0', '0', '0.2', '0.2'], ['0.5', '0.5', '1', '1']),
                        reg('L4', ['0', '0', '1', '0.5'], ['0', '0', '1', '0.25']),
                        reg('L5', None, ['0', '0', '0.5', '0.5']),
                        reg('L6', ['0', '0', '0.5', '0.5'], None),
                        reg('L7', None, None),
                        reg('L8', ['0', '0', '1', '1'], ['0', '0', '1', '1'], at=LATE)],
            'iouThreshold': threshold, 'asOf': '2026-07-01T00:00:00Z', 'requestedAssurance': 'none'}


FULL, ZERO = 'ffffffffffffffff', '0000000000000000'


def var(i, o, t, h):
    return {'id': i, 'originalId': o, 'perturbationType': t, 'perceptualHash': h}


def rob(threshold=6):
    return {'originals': [{'id': 'O1', 'perceptualHash': FULL, 'imageQuality': 'high'},
                          {'id': 'O2', 'perceptualHash': ZERO, 'imageQuality': 'low'},
                          {'id': 'O3', 'perceptualHash': None, 'imageQuality': 'low'}],
            'variants': [var('V1', 'O1', 'jpeg_q75', FULL),                 # d 0
                         var('V2', 'O1', 'jpeg_q30', 'fffffffffffffff0'),   # d 4
                         var('V3', 'O1', 'crop10', 'ffffffffffff0000'),     # d 16
                         var('V4', 'O2', 'jpeg_q30', '0000000000000003'),   # d 2
                         var('V5', 'O2', 'brightness', '00000000000000ff'), # d 8
                         var('V6', 'O2', 'brightness', None),               # variant hash missing
                         var('V7', 'O3', 'crop10', ZERO),                   # original hash missing
                         var('V8', 'O3', 'jpeg_q75', None)],                # both missing
            'perturbationTypes': [{'id': 'jpeg_q75', 'category': 'compression'},
                                  {'id': 'jpeg_q30', 'category': 'compression'},
                                  {'id': 'crop10', 'category': 'crop'},
                                  {'id': 'brightness', 'category': 'legitimate_edit'}],
            'imageQualityBuckets': ['high', 'low', 'medium'], 'hashBits': 64, 'nearDuplicateThreshold': threshold,
            'requestedAssurance': 'none'}


def summary(g):
    return (g['evaluated'], g['retained'], fr(g['retentionRate']), fr(g['baselineRetentionRate']))


class ClaimImageEvalTests(unittest.TestCase):
    def assertCode(self, fn, c, code):
        with self.assertRaises(NumericalError) as e:
            fn(c)
        self.assertEqual(e.exception.code, code)

    def test_localisation_iou_and_hit_rate_hand_computed(self):
        r = evaluate_localisation(loc())
        self.assertEqual(r['modelVersion'], 'claim-image-eval-1.0.0')
        self.assertEqual(r['experimentStatus'], 'not_run')
        recs = {x['id']: x for x in r['records']}
        # L1: inter 1/4*1/4 = 1/16, union 1/4 + 1/4 - 1/16 = 7/16 -> 1/7. L2 identical -> 1. L3 disjoint -> 0.
        # L4: inter = ref area 1/4, union = pred area 1/2 -> 1/2 (exactly at the threshold: a hit).
        self.assertEqual([fr(recs[k]['iou']) for k in ('L1', 'L2', 'L3', 'L4')], [F(1, 7), F(1), F(0), F(1, 2)])
        self.assertEqual([recs[k]['hit'] for k in ('L1', 'L2', 'L3', 'L4')], [False, True, False, True])
        m = r['metrics']
        # mean = (1/7 + 1 + 0 + 1/2) / 4 = (23/14) / 4 = 23/56; hits 2 of 4.
        self.assertEqual((m['evaluated'], m['hits'], fr(m['hitRate']), fr(m['meanIou'])), (4, 2, F(1, 2), F(23, 56)))
        self.assertEqual((fr(m['minIou']), fr(m['maxIou'])), (F(0), F(1)))
        # Threshold 0.51: L4 (1/2) is no longer a hit.
        self.assertEqual(evaluate_localisation(loc('0.51'))['metrics']['hits'], 1)

    def test_abstentions_and_point_in_time_references(self):
        r = evaluate_localisation(loc())
        n = r['counts']
        self.assertEqual(n['abstentions'], {'predicted_missing': 1, 'reference_missing': 1, 'both_missing': 1})
        # L8's reference was annotated after asOf: withheld (not an abstention), so 7 admitted, 3 abstained.
        self.assertEqual((n['records'], n['referencesWithheldAfterAsOf'], n['withheldIds'], n['admitted']),
                         (8, 1, ['L8'], 7))
        self.assertEqual(fr(r['abstentionRate']), F(3, 7))
        recs = {x['id']: x for x in r['records']}
        self.assertEqual(recs['L5']['abstention'], 'predicted_missing')
        self.assertEqual(recs['L8']['status'], 'reference_withheld_after_asOf')
        self.assertNotIn('iou', recs['L8'])

    def test_whole_image_baseline_hand_computed(self):
        b = evaluate_localisation(loc())['baseline']
        self.assertEqual(b['rule'], 'whole_image_baseline')
        # Whole-image IoU = reference area: 1/4, 1/25, 1/4, 1/4 -> none reaches 1/2;
        # mean = (3/4 + 1/25) / 4 = (79/100) / 4 = 79/400.
        self.assertEqual((b['evaluated'], b['hits'], fr(b['hitRate']), fr(b['meanIou'])), (4, 0, F(0), F(79, 400)))

    def test_iou_geometry(self):
        h = (F(0), F(0), F(1, 2), F(1))
        self.assertEqual(iou(h, (F(1, 2), F(0), F(1), F(1))), 0)            # shared edge only
        self.assertEqual(iou(h, (F(0), F(0), F(1), F(1))), F(1, 2))          # containment = area ratio
        a, b = (F(0), F(0), F(3, 5), F(2, 5)), (F(1, 5), F(1, 10), F(1), F(1, 2))
        # inter 2/5 * 3/10 = 3/25; areas 6/25 and 8/25; union 11/25 -> 3/11; symmetric.
        self.assertEqual((iou(a, b), iou(b, a)), (F(3, 11), F(3, 11)))

    def test_localisation_error_codes(self):
        cases = []
        c = loc(); c['iouThreshold'] = '0'; cases.append((c, 'IOU_THRESHOLD_RANGE'))
        c = loc(); c['regions'][0]['predicted'] = ['0.5', '0', '0.5', '1']; cases.append((c, 'INVALID_REGION'))
        c = loc(); c['regions'][0]['reference'] = ['0', '0', '1.2', '1']; cases.append((c, 'INVALID_REGION'))
        c = loc(); c['regions'][0]['predicted'] = ['0', '0', '1']; cases.append((c, 'INVALID_REGION'))
        c = loc(); c['regions'][1]['id'] = 'L1'; cases.append((c, 'DUPLICATE_REGION_ID'))
        c = loc(); c['regions'][0]['referenceAnnotatedAt'] = None; cases.append((c, 'ANNOTATION_TIME_REQUIRED'))
        c = loc(); c['regions'][5]['referenceAnnotatedAt'] = AT; cases.append((c, 'ANNOTATION_TIME_WITHOUT_REFERENCE'))
        c = loc(); c['asOf'] = '2026-07-01'; cases.append((c, 'INVALID_TIMESTAMP'))
        c = loc(); c['regions'] = []; cases.append((c, 'REGION_COUNT'))
        c = loc(); c['extra'] = 1; cases.append((c, 'INPUT_FIELDS'))
        c = loc(); c['regions'][0]['predicted'] = [0, 0, 1, 1]; cases.append((c, 'INVALID_DECIMAL'))
        for c, code in cases:
            self.assertCode(evaluate_localisation, c, code)

    def test_hash_retention_pooled_and_by_type_hand_computed(self):
        r = evaluate_hash_robustness(rob())
        d = {v['id']: v.get('hammingDistance') for v in r['variants']}
        self.assertEqual([d[k] for k in ('V1', 'V2', 'V3', 'V4', 'V5')], [0, 4, 16, 2, 8])
        self.assertEqual(r['abstentions'], {'original_hash_missing': 1, 'variant_hash_missing': 1,
                                            'both_hashes_missing': 1})
        p = r['pooled']
        # Evaluated V1..V5; retained d <= 6: V1, V2, V4 -> 3/5; exact baseline V1 -> 1/5; mean (0+4+16+2+8)/5 = 6.
        self.assertEqual(summary(p), (5, 3, F(3, 5), F(1, 5)))
        self.assertEqual((p['variants'], p['abstentions'], p['minDistance'], p['maxDistance'], fr(p['meanDistance'])),
                         (8, 3, 0, 16, F(6)))
        t = r['byPerturbationType']
        self.assertEqual(summary(t['jpeg_q30']), (2, 2, F(1), F(0)))      # d 4 and 2; mean 3
        self.assertEqual(fr(t['jpeg_q30']['meanDistance']), F(3))
        self.assertEqual(summary(t['crop10']), (1, 0, F(0), F(0)))        # V7 abstains (original hash missing)
        self.assertEqual(summary(t['brightness']), (1, 0, F(0), F(0)))
        self.assertEqual((t['jpeg_q75']['variants'], t['jpeg_q75']['abstentions']), (2, 1))
        self.assertEqual(list(t), ['brightness', 'crop10', 'jpeg_q30', 'jpeg_q75'])

    def test_category_quality_and_cross_strata(self):
        r = evaluate_hash_robustness(rob())
        cat = r['byCategory']
        # compression: V1 (0), V2 (4), V4 (2) retained; V8 abstains -> 3/3, exact baseline 1/3.
        self.assertEqual(summary(cat['compression']), (3, 3, F(1), F(1, 3)))
        self.assertEqual(summary(cat['crop']), (1, 0, F(0), F(0)))
        self.assertEqual(summary(cat['legitimate_edit']), (1, 0, F(0), F(0)))
        q = r['byImageQuality']
        # high (O1): d 0, 4, 16 -> 2/3, mean 20/3; low (O2, O3): d 2, 8 evaluated -> 1/2; medium empty.
        self.assertEqual(summary(q['high']), (3, 2, F(2, 3), F(1, 3)))
        self.assertEqual(fr(q['high']['meanDistance']), F(20, 3))
        self.assertEqual(summary(q['low']), (2, 1, F(1, 2), F(0)))
        self.assertEqual((q['medium']['variants'], q['medium']['retentionRate'], q['medium']['meanDistance']),
                         (0, None, None))
        x = r['byTypeAndQuality']
        self.assertEqual(summary(x['jpeg_q30']['high']), (1, 1, F(1), F(0)))
        self.assertEqual(summary(x['jpeg_q30']['low']), (1, 1, F(1), F(0)))
        self.assertEqual(x['crop10']['low']['abstentions'], 1)

    def test_slice_one_threshold_semantics(self):
        r = evaluate_hash_robustness(rob(threshold=16))
        self.assertEqual(summary(r['pooled']), (5, 5, F(1), F(1, 5)))   # d 16 and 8 now retained
        r = evaluate_hash_robustness(rob(threshold=0))
        self.assertEqual(fr(r['pooled']['retentionRate']), fr(r['pooled']['baselineRetentionRate']))
        self.assertEqual(r['thresholdSource'], 'claim-anomaly-1.0.0 nearDuplicateThreshold')
        self.assertCode(evaluate_hash_robustness, rob(threshold=17), 'INVALID_INTEGER')  # slice-1 range [0, 64/4]

    def test_robustness_error_codes(self):
        cases = []
        c = rob(); c['variants'][0]['perturbationType'] = 'blur'; cases.append((c, 'UNKNOWN_PERTURBATION'))
        c = rob(); c['variants'][0]['originalId'] = 'O9'; cases.append((c, 'UNKNOWN_ORIGINAL'))
        c = rob(); c['variants'][1]['id'] = 'V1'; cases.append((c, 'DUPLICATE_VARIANT_ID'))
        c = rob(); c['originals'][1]['id'] = 'O1'; cases.append((c, 'DUPLICATE_ORIGINAL_ID'))
        c = rob(); c['perturbationTypes'][0]['category'] = 'resize'; cases.append((c, 'INVALID_PERTURBATION_CATEGORY'))
        c = rob(); c['perturbationTypes'][1]['id'] = 'jpeg_q75'; cases.append((c, 'DUPLICATE_PERTURBATION'))
        c = rob(); c['originals'][0]['imageQuality'] = 'poor'; cases.append((c, 'UNKNOWN_BUCKET'))
        c = rob(); c['imageQualityBuckets'] = ['high', 'high']; cases.append((c, 'DUPLICATE_BUCKET'))
        c = rob(); c['variants'][0]['perceptualHash'] = 'FFFFFFFFFFFFFFFF'; cases.append((c, 'INVALID_HASH'))
        c = rob(); c['hashBits'] = 32; cases.append((c, 'INVALID_HASH_BITS'))
        c = rob(); c['variants'] = []; cases.append((c, 'VARIANT_COUNT'))
        for c, code in cases:
            self.assertCode(evaluate_hash_robustness, c, code)

    def test_proof_required_blocked(self):
        for fn, c in ((evaluate_localisation, loc()), (evaluate_hash_robustness, rob())):
            c['requestedAssurance'] = 'proof_required'
            r = fn(c)
            self.assertEqual((r['computationStatus'], r['code']), ('blocked', 'UNSUPPORTED_CAPABILITY'))
            self.assertEqual(r['assurance'], 'unsupported_complete_workload')
            c['requestedAssurance'] = 'maybe'
            self.assertCode(fn, c, 'ASSURANCE_POLICY')

    def test_immutability_and_order_independence(self):
        for fn, c, key in ((evaluate_localisation, loc(), 'regions'), (evaluate_hash_robustness, rob(), 'variants')):
            before = copy.deepcopy(c)
            r1 = fn(c)
            self.assertEqual(c, before)
            c2 = copy.deepcopy(c)
            c2[key].reverse()
            if key == 'variants':
                c2['originals'].reverse()
                c2['perturbationTypes'].reverse()
                c2['imageQualityBuckets'].reverse()
            r2 = fn(c2)
            for r in (r1, r2):
                r.pop('configurationSha256')
            self.assertEqual(r1, r2)

    def test_declared_units_rules_and_shared_view(self):
        r = evaluate_hash_robustness(rob())
        self.assertEqual((r['hashSource'], r['perturbationGeneration']), ('caller_supplied_not_computed_here', 'not_performed'))
        self.assertIn('falseMatchRate', r['notComputed'])
        self.assertNotIn(FULL, json.dumps(r))   # raw hashes are not echoed in the shared view
        self.assertIn('retention', r['rules'])
        lr = evaluate_localisation(loc())
        self.assertEqual(lr['localisationModel'], 'external_regions_taken_as_supplied_not_run_here')
        for out in (r, lr):
            self.assertIn('iou', out['units'])
            self.assertIn('not_run', out['notClaimed'])
            self.assertTrue(any('not a proven explanation' in x for x in out['limitations']))
            self.assertIn('no acceptance threshold', out['thresholds'])


if __name__ == '__main__':
    unittest.main()
