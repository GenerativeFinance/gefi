import copy
import unittest
from fractions import Fraction as F
from gefi_quant.claim_anomaly import screen_claims, check_split_leakage, evaluate_screening
from gefi_quant.cash import NumericalError


def fr(r):
    return F(int(r['numerator']), int(r['denominator']))


def claim(i, who, group, loss, reported, amt):
    return {'id': i, 'claimantId': who, 'peerGroup': group, 'lossDate': loss, 'reportedAt': reported,
            'amountMinor': amt, 'currency': 'GBP'}


def image(i, cid, h, uploaded, capture, modified, exif=True, size=2_000_000):
    return {'id': i, 'claimId': cid, 'uploadedAt': uploaded, 'captureTimestamp': capture, 'modifiedAt': modified,
            'exifPresent': exif, 'perceptualHash': h, 'byteSize': size}


FULL = 'ffffffffffffffff'


def config(threshold=6):
    claims = [claim('C1', 'P1', 'auto', '2026-05-01', '2026-05-02T10:00:00Z', '100000'),
              claim('C2', 'P2', 'auto', '2026-05-10', '2026-05-11T09:00:00Z', '120000'),
              claim('C3', 'P3', 'auto', '2026-06-01', '2026-06-02T09:00:00Z', '1000000'),
              claim('C4', 'P1', 'auto', '2026-06-05', '2026-06-06T09:00:00Z', '140000'),
              claim('C5', 'P5', 'auto', '2026-06-20', '2026-07-02T09:00:00Z', '900000'),   # reported after asOf
              claim('C6', 'P6', 'home', '2026-06-10', '2026-06-11T09:00:00Z', '500000')]
    images = [image('I1', 'C1', FULL, '2026-05-02T11:00:00Z', '2026-05-01T12:00:00Z', '2026-05-01T12:05:00Z'),
              image('I2', 'C2', FULL, '2026-05-11T10:00:00Z', '2026-05-10T08:00:00Z', None),
              # f...f0 differs from f...f in 4 bits; captured before the 06-05 loss; modified after the report.
              image('I3', 'C4', 'fffffffffffffff0', '2026-06-06T10:00:00Z', '2026-06-01T10:00:00Z',
                    '2026-06-07T00:00:00Z'),
              image('I4', 'C3', '0000000000000000', '2026-06-02T10:00:00Z', None, None, exif=False),
              image('I5', 'C3', 'ffffffffffffff00', '2026-06-02T10:00:00Z', '2026-06-01T10:00:00Z', None,
                    size=30_000_000),
              image('I7', 'C5', FULL, '2026-07-02T10:00:00Z', '2026-06-20T10:00:00Z', None),
              image('I8', 'C2', FULL, '2026-07-01T10:00:00Z', '2026-05-10T08:00:00Z', None)]
    return {'claims': claims, 'images': images, 'asOf': '2026-06-30T00:00:00Z', 'currency': 'GBP', 'minorDigits': 2,
            'hashBits': 64, 'nearDuplicateThreshold': threshold, 'maxImageBytes': 20_000_000,
            'peerGroups': [{'id': 'auto', 'outlierMultiple': '3', 'minPeers': 2},
                           {'id': 'home', 'outlierMultiple': '3', 'minPeers': 2}],
            'requestedAssurance': 'none'}


def queue(r):
    return {q['claimId']: q for q in r['referralQueue']}


class ClaimAnomalyTests(unittest.TestCase):
    def test_referral_queue_order_and_reasons_hand_computed(self):
        r = screen_claims(config())
        self.assertEqual(r['modelVersion'], 'claim-anomaly-1.0.0')
        self.assertEqual(r['experimentStatus'], 'not_run')
        # C4: near-dup x2 + photo_before_loss + edited_after_report = 3 kinds; C2/C1: exact + near = 2 kinds,
        # tie broken by amount (120000 > 100000); C3: amount_outlier only.
        self.assertEqual([q['claimId'] for q in r['referralQueue']], ['C4', 'C2', 'C1', 'C3'])
        self.assertEqual(queue(r)['C4']['reasonKinds'],
                         ['image_reuse_near_duplicate', 'photo_before_loss_date', 'edited_after_report'])
        self.assertEqual(queue(r)['C1']['reasonKinds'], ['image_reuse_exact', 'image_reuse_near_duplicate'])
        self.assertTrue(all(q['action'] == 'refer_for_human_review' for q in r['referralQueue']))
        self.assertEqual(r['automatedDenial'], 'not_supported')
        self.assertEqual(r['decisionAuthority'], 'human_investigator')
        self.assertEqual(queue(r)['C4']['amount'], 'GBP 1400.00')

    def test_hamming_distance_exact_and_near_duplicate(self):
        r = screen_claims(config())
        pairs = {tuple(p['imageIds']): p for p in r['reusePairs']}
        # f..f vs f..f -> 0; f..f vs f..f0 -> 4 bits; 0..0 vs anything here -> >= 60 bits.
        self.assertEqual(set(pairs), {('I1', 'I2'), ('I1', 'I3'), ('I2', 'I3')})
        self.assertEqual((pairs[('I1', 'I2')]['hammingDistance'], pairs[('I1', 'I2')]['match']), (0, 'image_reuse_exact'))
        self.assertEqual(pairs[('I1', 'I3')]['hammingDistance'], 4)
        self.assertTrue(pairs[('I1', 'I3')]['sameClaimant'])   # C1 and C4 are both claimant P1
        self.assertFalse(pairs[('I1', 'I2')]['sameClaimant'])
        # Threshold 3 < 4: compression-like 4-bit change is no longer a match; exact reuse remains.
        r = screen_claims(config(threshold=3))
        self.assertEqual([p['imageIds'] for p in r['reusePairs']], [['I1', 'I2']])
        self.assertNotIn('image_reuse_near_duplicate', queue(r)['C4']['reasonKinds'])

    def test_point_in_time_admission(self):
        r = screen_claims(config())
        self.assertEqual(r['admission']['withheldClaimIds'], ['C5'])
        # I7 belongs to a withheld claim; I8 was uploaded after asOf: both withheld even though they reuse f..f.
        self.assertEqual(r['admission']['withheldImageIds'], ['I7', 'I8'])
        ids = {i for p in r['reusePairs'] for i in p['imageIds']}
        self.assertFalse(ids & {'I7', 'I8'})
        self.assertNotIn('C5', queue(r))
        # C5 (900000) is also excluded from C3's peer median.
        self.assertEqual(fr(queue(r)['C3']['reasons'][0]['peerMedianMinor']), 120000)

    def test_amount_outlier_leave_one_out_median(self):
        r = screen_claims(config())
        reason = queue(r)['C3']['reasons'][0]
        # C3 peers C1,C2,C4 = 100000,120000,140000 -> median 120000; 1000000 > 3*120000; ratio 1000000/120000 = 25/3.
        self.assertEqual(reason['kind'], 'amount_outlier')
        self.assertEqual(fr(reason['ratioToPeerMedian']), F(25, 3))
        self.assertEqual(reason['peerCount'], 3)
        # C1 peers 120000,1000000,140000 -> median 140000; 100000 not > 420000. Even-count median: drop C4.
        c = config()
        c['claims'] = [k for k in c['claims'] if k['id'] != 'C4']
        c['images'] = [m for m in c['images'] if m['claimId'] != 'C4']
        r = screen_claims(c)
        # C3 peers 100000,120000 -> median 110000; ratio 1000000/110000 = 100/11.
        self.assertEqual(fr(queue(r)['C3']['reasons'][0]['ratioToPeerMedian']), F(100, 11))
        # C6 is alone in 'home' (0 peers < minPeers 2) -> abstains, not referred and not cleared.
        nr = {x['claimId']: x for x in r['notReferred']}
        self.assertEqual(nr['C6']['status'], 'no_rule_triggered_not_cleared')
        self.assertEqual(nr['C6']['abstentions'][0]['kind'], 'insufficient_peers')

    def test_timeline_rules_and_legitimate_edit(self):
        r = screen_claims(config())
        kinds = {x['kind']: x for x in queue(r)['C4']['reasons']}
        self.assertEqual(kinds['photo_before_loss_date']['lossDate'], '2026-06-05')
        self.assertEqual(kinds['edited_after_report']['modifiedAt'], '2026-06-07T00:00:00Z')
        # I1 modified before the C1 report (legitimate pre-report edit) -> no timeline reason for C1.
        self.assertFalse({'photo_before_loss_date', 'edited_after_report'} & set(queue(r)['C1']['reasonKinds']))
        c = config()
        c['images'][0]['captureTimestamp'] = '2026-05-03T00:00:00Z'   # after its 05-02T11 upload
        r = screen_claims(c)
        self.assertIn('capture_after_upload', queue(r)['C1']['reasonKinds'])

    def test_missing_metadata_never_creates_a_reason(self):
        r = screen_claims(config())
        c3 = queue(r)['C3']
        self.assertEqual(c3['reasonKinds'], ['amount_outlier'])
        self.assertEqual(sorted(a['kind'] for a in c3['abstentions']),
                         ['capture_time_missing', 'exif_absent', 'image_size_limit', 'modified_time_missing'])
        c = config()
        c['images'][2].update(captureTimestamp=None, modifiedAt=None, exifPresent=False)
        r = screen_claims(c)
        self.assertEqual(queue(r)['C4']['reasonKinds'], ['image_reuse_near_duplicate'])
        c['images'][2]['perceptualHash'] = None
        r = screen_claims(c)
        self.assertNotIn('C4', queue(r))
        self.assertEqual(r['abstentionCounts']['hash_missing'], 1)

    def test_image_size_limit_excludes_from_comparison(self):
        c = config()
        c['images'][4]['perceptualHash'] = FULL   # oversized I5 would otherwise be an exact reuse of I1
        r = screen_claims(c)
        self.assertNotIn('I5', {i for p in r['reusePairs'] for i in p['imageIds']})
        self.assertEqual(r['abstentionCounts']['image_size_limit'], 1)
        self.assertEqual(r['admission']['screenedImages'], 4)

    def test_within_claim_duplicates_are_informational(self):
        c = config()
        c['images'].append(image('I9', 'C6', '1234567890abcdef', '2026-06-11T10:00:00Z', '2026-06-10T10:00:00Z', None))
        c['images'].append(image('I10', 'C6', '1234567890abcdee', '2026-06-11T10:00:00Z', '2026-06-10T10:00:00Z', None))
        r = screen_claims(c)
        self.assertEqual(r['withinClaimDuplicates'], [{'imageIds': ['I10', 'I9'], 'claimId': 'C6', 'hammingDistance': 1}])
        self.assertNotIn('C6', queue(r))

    def test_shared_view_omits_claimant_and_hash(self):
        text = repr(screen_claims(config()))
        for secret in ('P1', 'P2', 'P3', FULL, 'fffffffffffffff0'):
            self.assertNotIn("'" + secret + "'", text)

    def test_split_leakage_guard(self):
        imgs = [{'id': 'A', 'claimantId': 'P1', 'deviceId': 'D1', 'perceptualHash': FULL, 'partition': 'train'},
                {'id': 'B', 'claimantId': 'P2', 'deviceId': 'D2', 'perceptualHash': 'fffffffffffffff0', 'partition': 'test'},
                {'id': 'C', 'claimantId': 'P1', 'deviceId': 'D3', 'perceptualHash': '0000000000000000', 'partition': 'test'}]
        c = {'images': imgs, 'hashBits': 64, 'nearDuplicateThreshold': 4, 'requestedAssurance': 'none'}
        r = check_split_leakage(c)
        self.assertEqual(r['status'], 'leakage_detected')
        self.assertEqual(r['nearDuplicatePairs'], [{'trainImageId': 'A', 'testImageId': 'B', 'hammingDistance': 4}])
        self.assertEqual(r['sharedClaimantIds'], ['P1'])
        self.assertEqual(r['sharedDeviceIds'], [])
        clean = copy.deepcopy(c)
        clean['images'][1]['perceptualHash'] = '00000000ffffffff'   # 32 bits from A
        clean['images'][2].update(claimantId='P3', perceptualHash='0f0f0f0f0f0f0f0f')
        self.assertEqual(check_split_leakage(clean)['status'], 'clean')
        clean['images'][2]['deviceId'] = None
        self.assertEqual(check_split_leakage(clean)['status'], 'unverified_missing_metadata')

    def test_evaluate_screening_against_exact_hash_baseline(self):
        case = {'id': 'K1', 'input': config(),
                'claimLabels': {'C1': True, 'C2': True, 'C3': False, 'C4': True, 'C5': True, 'C6': False},
                'reusePairs': [['I1', 'I2'], ['I1', 'I3'], ['I2', 'I3'], ['I7', 'I1']]}
        r = evaluate_screening({'cases': [case], 'requestedAssurance': 'none'})
        # Rules refer C1..C4: TP C1,C2,C4; FP C3; TN C6 -> precision 3/4, recall 1, false-investigation 1/2.
        rules = r['referral']['rules']
        self.assertEqual(fr(rules['precision']), F(3, 4))
        self.assertEqual(fr(rules['recall']), 1)
        self.assertEqual(fr(rules['falseInvestigationRate']), F(1, 2))
        # Baseline (exact reuse only) refers C1,C2: TP 2, FN C4 -> recall 2/3; FP 0 -> rate 0.
        b = r['referral']['exact_hash_baseline']
        self.assertEqual((fr(b['recall']), fr(b['falseInvestigationRate'])), (F(2, 3), 0))
        # C5 label is after asOf -> withheld; pair with I7 not screened. Retrieval recall 3/3 vs 1/3.
        self.assertEqual((r['labelsWithheldAfterAsOf'], r['labelledPairsNotScreened']), (1, 1))
        self.assertEqual(fr(r['retrieval']['rules']['recall']), 1)
        self.assertEqual(fr(r['retrieval']['exact_hash_baseline']['recall']), F(1, 3))
        self.assertIn('prAuc', r['notComputed'])

    def test_invalid_inputs_raise_specific_codes(self):
        cases = [(lambda c: c['claims'][1].update(id='C1'), 'DUPLICATE_CLAIM_ID'),
                 (lambda c: c['claims'][0].update(peerGroup='marine'), 'UNKNOWN_PEER_GROUP'),
                 (lambda c: c['claims'][0].update(lossDate='2026-05-03'), 'LOSS_AFTER_REPORT'),
                 (lambda c: c['claims'][0].update(amountMinor='0'), 'NONPOSITIVE_AMOUNT'),
                 (lambda c: c['claims'][0].update(currency='USD'), 'CURRENCY_MISMATCH'),
                 (lambda c: c['claims'][0].update(reportedAt='2026-05-02 10:00'), 'INVALID_TIMESTAMP'),
                 (lambda c: c['images'][0].update(perceptualHash='FFFFFFFFFFFFFFFF'), 'INVALID_HASH'),
                 (lambda c: c['images'][0].update(perceptualHash='fff'), 'INVALID_HASH'),
                 (lambda c: c['images'][0].update(claimId='C9'), 'UNKNOWN_CLAIM'),
                 (lambda c: c['images'][1].update(id='I1'), 'DUPLICATE_IMAGE_ID'),
                 (lambda c: c['images'][0].update(uploadedAt='2026-05-01T00:00:00Z'), 'UPLOAD_BEFORE_REPORT'),
                 (lambda c: c['images'][0].update(exifPresent=1), 'INVALID_BOOLEAN'),
                 (lambda c: c.update(hashBits=63), 'INVALID_HASH_BITS'),
                 (lambda c: c.update(nearDuplicateThreshold=17), 'INVALID_INTEGER'),
                 (lambda c: c['peerGroups'][0].update(outlierMultiple='1'), 'OUTLIER_MULTIPLE_RANGE'),
                 (lambda c: c['peerGroups'][1].update(id='auto'), 'DUPLICATE_PEER_GROUP'),
                 (lambda c: c.update(extra=1), 'INPUT_FIELDS')]
        for mutate, code in cases:
            c = config()
            mutate(c)
            with self.assertRaises(NumericalError, msg=code) as e:
                screen_claims(c)
            self.assertEqual(e.exception.code, code)

    def test_proof_required_blocked_and_inputs_not_mutated(self):
        c = config()
        before = copy.deepcopy(c)
        a = screen_claims(c)
        self.assertEqual(c, before)
        shuffled = copy.deepcopy(c)
        shuffled['claims'].reverse()
        shuffled['images'].reverse()
        b = screen_claims(shuffled)
        for k in ('referralQueue', 'reusePairs', 'notReferred', 'admission'):
            self.assertEqual(a[k], b[k], k)
        c['requestedAssurance'] = 'proof_required'
        self.assertEqual((screen_claims(c)['computationStatus'], screen_claims(c)['code']),
                         ('blocked', 'UNSUPPORTED_CAPABILITY'))
        r = check_split_leakage({'images': [], 'hashBits': 64, 'nearDuplicateThreshold': 0,
                                 'requestedAssurance': 'proof_required'})
        self.assertEqual(r['code'], 'UNSUPPORTED_CAPABILITY')
        r = evaluate_screening({'cases': [], 'requestedAssurance': 'proof_required'})
        self.assertEqual(r['modelVersion'], 'claim-anomaly-1.0.0')


if __name__ == '__main__':
    unittest.main()
