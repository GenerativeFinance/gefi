"""GF-M12 boundaries not pinned elsewhere: image size and wide-hash duplicate limits, point-in-time image
metadata, and the independence of referrals from review labels.

Read-only checks of the released claim-anomaly-1.0.0 producer and its claim-anomaly-1.1.0 successor; no producer
behaviour is changed. Synthetic fixtures only; no detection-quality claim. The shared threshold-0..16 range for
64-bit hashes, inclusive near-duplicate matching and asOf equality are pinned by the boundary read-back tests.
"""
import copy
import unittest

from gefi_quant import claim_anomaly as ca
from gefi_quant import claim_anomaly_110 as ca110
from gefi_quant.cash import NumericalError

AS_OF = '2026-06-30T00:00:00Z'
FULL = 'f' * 16


def claim(i, who, loss, reported, amount='100000'):
    return {'id': i, 'claimantId': who, 'peerGroup': 'auto', 'lossDate': loss, 'reportedAt': reported,
            'amountMinor': amount, 'currency': 'GBP'}


def image(i, cid, h, uploaded, capture=None, modified=None, exif=True, size=1000):
    return {'id': i, 'claimId': cid, 'uploadedAt': uploaded, 'captureTimestamp': capture, 'modifiedAt': modified,
            'exifPresent': exif, 'perceptualHash': h, 'byteSize': size}


def config(images, claims=None, bits=64, threshold=4, max_bytes=5000):
    return {'claims': claims or [claim('C1', 'P1', '2026-05-01', '2026-05-02T10:00:00Z'),
                                 claim('C2', 'P2', '2026-05-10', '2026-05-11T09:00:00Z'),
                                 claim('C3', 'P3', '2026-06-01', '2026-06-02T09:00:00Z')],
            'images': images, 'asOf': AS_OF, 'currency': 'GBP', 'minorDigits': 2, 'hashBits': bits,
            'nearDuplicateThreshold': threshold, 'maxImageBytes': max_bytes,
            'peerGroups': [{'id': 'auto', 'outlierMultiple': '3', 'minPeers': 5}], 'requestedAssurance': 'none'}


def queue(result):
    return {q['claimId']: q for q in result['referralQueue']}


def abstentions_of(result, claim_id):
    rows = {q['claimId']: q['abstentions'] for q in result['referralQueue']}
    rows.update({q['claimId']: q['abstentions'] for q in result['notReferred']})
    return [a for a in rows[claim_id] if a['kind'] != 'insufficient_peers']


class DuplicateImageLimitTests(unittest.TestCase):
    def test_an_image_of_exactly_max_bytes_is_screened_and_one_byte_more_is_not(self):
        at = ca.screen_claims(config([image('I1', 'C1', FULL, '2026-05-02T11:00:00Z', size=5000),
                                      image('I2', 'C2', FULL, '2026-05-11T10:00:00Z')]))
        self.assertEqual([p['imageIds'] for p in at['reusePairs']], [['I1', 'I2']])
        self.assertEqual(at['abstentionCounts']['image_size_limit'], 0)
        over = ca.screen_claims(config([image('I1', 'C1', FULL, '2026-05-02T11:00:00Z', size=5001),
                                        image('I2', 'C2', FULL, '2026-05-11T10:00:00Z')]))
        self.assertEqual(over['reusePairs'], [])
        self.assertEqual(over['abstentionCounts']['image_size_limit'], 1)
        self.assertEqual(queue(over), {})

    def test_wider_hashes_accept_a_quarter_of_their_bits_and_no_more(self):
        for bits in (128, 256):
            width = bits // 4
            a, b = 'f' * width, '0' * (width // 4) + 'f' * (width - width // 4)  # differ in bits/4 bits
            with self.subTest(bits=bits):
                r = ca.screen_claims(config([image('I1', 'C1', a, '2026-05-02T11:00:00Z'),
                                             image('I2', 'C2', b, '2026-05-11T10:00:00Z')], bits=bits, threshold=bits // 4))
                self.assertEqual([(p['hammingDistance'], p['match']) for p in r['reusePairs']],
                                 [(bits // 4, 'image_reuse_near_duplicate')])
                with self.assertRaises(NumericalError) as ctx:
                    ca.screen_claims(config([image('I1', 'C1', a, '2026-05-02T11:00:00Z')], bits=bits,
                                            threshold=bits // 4 + 1))
                self.assertEqual(ctx.exception.code, 'INVALID_INTEGER')
                # A hash of another width is refused rather than compared.
                with self.assertRaises(NumericalError) as ctx:
                    ca.screen_claims(config([image('I1', 'C1', FULL, '2026-05-02T11:00:00Z')], bits=bits))
                self.assertEqual(ctx.exception.code, 'INVALID_HASH')

    def test_reuse_by_the_same_claimant_is_still_a_cross_claim_reason(self):
        claims = [claim('C1', 'P1', '2026-05-01', '2026-05-02T10:00:00Z'),
                  claim('C2', 'P1', '2026-05-10', '2026-05-11T09:00:00Z')]
        r = ca.screen_claims(config([image('I1', 'C1', FULL, '2026-05-02T11:00:00Z'),
                                     image('I2', 'C2', FULL, '2026-05-11T10:00:00Z')], claims=claims))
        self.assertEqual([(p['match'], p['sameClaimant']) for p in r['reusePairs']], [('image_reuse_exact', True)])
        self.assertEqual(set(queue(r)), {'C1', 'C2'})


class PointInTimeMetadataTests(unittest.TestCase):
    def test_timeline_edges_are_strict(self):
        # C1: loss 2026-05-01, reported 2026-05-02T10:00:00Z; I1 uploaded 2026-05-02T11:00:00Z.
        def kinds(capture, modified):
            r = ca.screen_claims(config([image('I1', 'C1', None, '2026-05-02T11:00:00Z', capture, modified)]))
            return queue(r).get('C1', {}).get('reasonKinds', [])
        self.assertEqual(kinds('2026-05-01T00:00:00Z', '2026-05-02T10:00:00Z'), [])  # same day as loss; at report
        self.assertEqual(kinds('2026-04-30T23:59:59Z', None), ['photo_before_loss_date'])
        self.assertEqual(kinds('2026-05-02T11:00:00Z', None), [])                       # captured at upload
        self.assertEqual(kinds('2026-05-02T11:00:01Z', None), ['capture_after_upload'])
        self.assertEqual(kinds(None, '2026-05-02T10:00:01Z'), ['edited_after_report'])

    def test_metadata_of_a_withheld_image_or_claim_contributes_nothing(self):
        # I2 is uploaded after asOf; I3 belongs to a claim reported after asOf. Both carry metadata that would
        # otherwise create a reason (capture before loss) and abstentions (no hash, no EXIF, no modified time).
        claims = [claim('C1', 'P1', '2026-05-01', '2026-05-02T10:00:00Z'),
                  claim('C2', 'P2', '2026-06-20', '2026-07-01T09:00:00Z')]
        imgs = [image('I1', 'C1', FULL, '2026-05-02T11:00:00Z', '2026-05-01T12:00:00Z', '2026-05-01T12:05:00Z'),
                image('I2', 'C1', None, '2026-06-30T00:00:01Z', '2026-04-01T00:00:00Z', None, exif=False),
                image('I3', 'C2', None, '2026-07-01T10:00:00Z', '2026-04-01T00:00:00Z', None, exif=False)]
        r = ca.screen_claims(config(imgs, claims=claims))
        self.assertEqual((r['admission']['withheldImageIds'], r['admission']['withheldClaimIds']), (['I2', 'I3'], ['C2']))
        self.assertEqual(queue(r), {})
        self.assertEqual(abstentions_of(r, 'C1'), [])
        self.assertEqual({k: v for k, v in r['abstentionCounts'].items() if k != 'insufficient_peers'},
                         dict.fromkeys(['hash_missing', 'capture_time_missing', 'exif_absent', 'modified_time_missing',
                                        'image_size_limit'], 0))

    def test_metadata_timestamps_after_as_of_are_used_as_supplied_in_both_versions(self):
        # Declared limitation, not a fix: admission is by reportedAt/uploadedAt only, and image metadata carries
        # no availability time. A modifiedAt after asOf on an admitted image therefore still yields
        # edited_after_report at asOf. A successor that filters metadata by availability must change this test.
        imgs = [image('I1', 'C1', None, '2026-05-02T11:00:00Z', None, '2026-07-15T00:00:00Z')]
        for module in (ca, ca110):
            with self.subTest(version=module.VERSION):
                r = module.screen_claims(config(imgs))
                (reason,) = queue(r)['C1']['reasons']
                self.assertEqual((reason['kind'], reason['modifiedAt']), ('edited_after_report', '2026-07-15T00:00:00Z'))
                self.assertGreater(reason['modifiedAt'], r['asOf'])
                self.assertEqual(r['rules']['admission'], ca.RULES['admission'])
        self.assertIn('timeline rules only test the supplied values', ' '.join(ca.LIMITATIONS))


class ReviewIndependenceTests(unittest.TestCase):
    def setUp(self):
        self.input = config([image('I1', 'C1', FULL, '2026-05-02T11:00:00Z', '2026-05-01T12:00:00Z', None),
                             image('I2', 'C2', 'fffffffffffffff0', '2026-05-11T10:00:00Z', '2026-05-10T12:00:00Z', None),
                             image('I3', 'C3', '0000000000000000', '2026-06-02T10:00:00Z', '2026-06-01T12:00:00Z', None)])

    def evaluate(self, module, labels, pairs):
        return module.evaluate_screening({'cases': [{'id': 'K1', 'input': copy.deepcopy(self.input),
                                                     'claimLabels': labels, 'reusePairs': pairs}],
                                          'requestedAssurance': 'none'})

    def test_screening_has_no_review_input(self):
        for extra in ('claimLabels', 'reviewerDecision', 'reviewOutcomes'):
            c = copy.deepcopy(self.input)
            c[extra] = {'C1': True}
            with self.subTest(field=extra), self.assertRaises(NumericalError) as ctx:
                ca.screen_claims(c)
            self.assertEqual(ctx.exception.code, 'INPUT_FIELDS')
        r = ca.screen_claims(self.input)
        self.assertEqual({q['action'] for q in r['referralQueue']}, {'refer_for_human_review'})
        self.assertEqual((r['decisionAuthority'], r['automatedDenial']), ('human_investigator', 'not_supported'))
        self.assertEqual({n['status'] for n in r['notReferred']}, {'no_rule_triggered_not_cleared'})

    def test_referrals_are_the_same_whatever_the_review_labels_say(self):
        # Rules refer C1 and C2 (4-bit near duplicate); C3 is not referred.
        self.assertEqual(set(queue(ca.screen_claims(self.input))), {'C1', 'C2'})
        for module in (ca, ca110):
            base = self.evaluate(module, {'C1': True, 'C2': True, 'C3': False}, [['I1', 'I2']])
            flipped = self.evaluate(module, {'C1': False, 'C2': False, 'C3': True}, [])
            with self.subTest(version=module.VERSION):
                for policy in ('rules', 'exact_hash_baseline'):
                    b, f = base['referral'][policy], flipped['referral'][policy]
                    # Flipping every label swaps the cells; the referred set itself is unchanged.
                    self.assertEqual((f['truePositive'], f['falsePositive'], f['falseNegative'], f['trueNegative']),
                                     (b['falsePositive'], b['truePositive'], b['trueNegative'], b['falseNegative']))
                    detections = [r['retrieval'][policy]['labelledPairsFound'] + r['retrieval'][policy]['unlabelledDetections']
                                  for r in (base, flipped)]
                    self.assertEqual(detections[0], detections[1])
                self.assertEqual(base['referral']['rules']['truePositive'] + base['referral']['rules']['falsePositive'], 2)
                self.assertEqual(base['referral']['exact_hash_baseline']['truePositive'], 0)

    def test_a_label_on_a_withheld_claim_is_counted_and_never_scored(self):
        self.input['claims'].append(claim('C4', 'P4', '2026-06-20', '2026-07-01T09:00:00Z'))
        with_label = self.evaluate(ca, {'C1': True, 'C2': True, 'C3': False, 'C4': True}, [])
        without = self.evaluate(ca, {'C1': True, 'C2': True, 'C3': False}, [])
        self.assertEqual((with_label['labelsWithheldAfterAsOf'], without['labelsWithheldAfterAsOf']), (1, 0))
        self.assertEqual(with_label['referral'], without['referral'])
        self.assertEqual(with_label['labelledClaims'], 3)


if __name__ == '__main__':
    unittest.main()
