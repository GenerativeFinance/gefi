from io import BytesIO
import unittest

from PIL import Image

from gefi_quant.claim_anomaly import screen_claims
from gfm12_claim_exif_offsets import DATETIME, DATETIME_ORIGINAL, EXIF_IFD, OFFSET, OFFSET_ORIGINAL, read_synthetic_jpeg_times


def jpeg(capture='2026:06:05 12:00:00', capture_offset='+02:30',
         modified='2026:06:06 09:30:00', modified_offset='-01:00'):
    exif = Image.Exif()
    if modified is not None:
        exif[DATETIME] = modified
    exif.get_ifd(EXIF_IFD).update({tag: value for tag, value in (
        (DATETIME_ORIGINAL, capture), (OFFSET_ORIGINAL, capture_offset), (OFFSET, modified_offset)
    ) if value is not None})
    target = BytesIO()
    with Image.new('RGB', (8, 8)) as image:
        image.save(target, 'JPEG', exif=exif.tobytes())
    return target.getvalue()


def screen(metadata):
    return screen_claims({
        'asOf': '2026-06-30T00:00:00Z', 'currency': 'GBP', 'minorDigits': 2,
        'claims': [{'id': 'C1', 'claimantId': 'P1', 'peerGroup': 'auto', 'lossDate': '2026-06-05',
                    'reportedAt': '2026-06-06T09:00:00Z', 'amountMinor': '100000', 'currency': 'GBP'}],
        'images': [{'id': 'I1', 'claimId': 'C1', 'uploadedAt': '2026-06-06T11:00:00Z',
                    'perceptualHash': None, **metadata['screeningFields']}],
        'hashBits': 64, 'nearDuplicateThreshold': 0, 'maxImageBytes': 20_000_000,
        'peerGroups': [{'id': 'auto', 'outlierMultiple': '3', 'minPeers': 2}],
        'requestedAssurance': 'none',
    })


class ClaimExifOffsetTests(unittest.TestCase):
    def test_nonzero_offsets_normalize_against_hand_calculated_instants(self):
        result = read_synthetic_jpeg_times(jpeg())
        self.assertEqual(result['screeningFields']['captureTimestamp'], '2026-06-05T09:30:00Z')
        self.assertEqual(result['screeningFields']['modifiedAt'], '2026-06-06T10:30:00Z')
        r = screen(result)
        self.assertEqual(r['referralQueue'][0]['reasonKinds'], ['edited_after_report'])
        self.assertEqual(r['referralQueue'][0]['action'], 'refer_for_human_review')
        self.assertEqual(r['automatedDenial'], 'not_supported')
        self.assertEqual(r['decisionAuthority'], 'human_investigator')

    def test_same_day_photo_cannot_turn_into_pre_loss_referral_after_utc_conversion(self):
        result = read_synthetic_jpeg_times(jpeg(capture='2026:06:05 00:30:00', capture_offset='+02:00',
                                                modified=None))
        self.assertEqual(result['reviewTrace']['captureUtc'], '2026-06-04T22:30:00Z')
        self.assertEqual(result['reviewTrace']['captureStatus'], 'calendar_day_ambiguous_for_screening')
        self.assertIsNone(result['screeningFields']['captureTimestamp'])
        r = screen(result)
        self.assertEqual(r['reasonCounts']['photo_before_loss_date'], 0)
        self.assertEqual(r['abstentionCounts']['capture_time_missing'], 1)
        self.assertEqual(r['notReferred'][0]['status'], 'no_rule_triggered_not_cleared')

    def test_missing_malformed_and_unknown_offsets_abstain(self):
        for value, zone, status in [
            ('2026:06:05 12:00:00', None, 'offset_absent'),
            ('2026:06:05 12:00:00', '-00:00', 'offset_unknown'),
            ('2026:06:05 12:00:00', '+14:01', 'offset_invalid'),
            ('2026:02:29 12:00:00', '+00:00', 'timestamp_invalid'),
        ]:
            with self.subTest(value=value, zone=zone):
                result = read_synthetic_jpeg_times(jpeg(capture=value, capture_offset=zone, modified=None))
                self.assertEqual(result['reviewTrace']['captureStatus'], status)
                self.assertIsNone(result['screeningFields']['captureTimestamp'])
                self.assertEqual(screen(result)['referralQueue'], [])

    def test_reader_refuses_non_jpeg_payloads(self):
        out = BytesIO()
        with Image.new('RGB', (8, 8)) as image:
            image.save(out, 'PNG')
        with self.assertRaisesRegex(ValueError, 'format or pixel'):
            read_synthetic_jpeg_times(out.getvalue())
