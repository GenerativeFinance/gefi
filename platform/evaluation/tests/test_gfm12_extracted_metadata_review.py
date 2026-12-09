"""#125: missing metadata, permitted fixture extraction and review recovery via screen_claims."""
import io
import json
import shutil
import tempfile
import unittest
from pathlib import Path

from PIL import Image

import gfm12_extracted_metadata_review as review
from gefi_quant import claim_anomaly as producer
from gefi_quant.reference_common import NumericalError


def _jpeg(exif_fields=None, sub_fields=None):
    image = Image.new("RGB", (8, 8), (90, 120, 150))
    exif = Image.Exif()
    for tag, value in (exif_fields or {}).items():
        exif[tag] = value
    if sub_fields:
        exif.get_ifd(review.EXIF_IFD).update(sub_fields)
    buffer = io.BytesIO()
    image.save(buffer, "JPEG", exif=exif.tobytes() if (exif_fields or sub_fields) else b"")
    return buffer.getvalue()


class ExtractedMetadataReviewTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.report = review.run()
        cls.stages = cls.report["stages"]

    def test_outputs_are_synthetic_and_pinned(self):
        self.assertEqual(self.report["dataKind"], "synthetic_development")
        self.assertTrue(self.report["outputsAreSynthetic"])
        self.assertEqual(self.report["source"]["revision"], review.SOURCE_COMMIT)
        self.assertEqual(self.report["source"]["producerVersion"], producer.VERSION)

    def test_permitted_payloads_carry_no_extractable_metadata(self):
        extraction = self.report["extraction"]
        self.assertEqual((extraction["images"], extraction["exifPresent"], extraction["captureTimestampAdmitted"],
                          extraction["modifiedAtAdmitted"]), (60, 0, 0, 0))
        self.assertTrue(extraction["byteSizeMatchesRetained"])

    def test_missing_metadata_abstains_and_never_adds_a_reason(self):
        sidecar, extracted = self.stages["sidecar"], self.stages["extracted"]
        self.assertEqual(extracted["referred"], sidecar["referred"])
        self.assertEqual(extracted["reasonCounts"], sidecar["reasonCounts"])
        for kind in ("capture_time_missing", "exif_absent", "modified_time_missing"):
            self.assertEqual((sidecar["abstentionCounts"][kind], extracted["abstentionCounts"][kind]), (6, 60))
        self.assertEqual(extracted["abstentionCounts"]["hash_missing"], 6)

    def test_review_recovery_returns_withheld_claims_to_human_review_only(self):
        recovery = self.report["reviewRecovery"]
        self.assertEqual(len(recovery["hashesComputedFor"]), 6)
        recovered = self.stages["recovered"]
        self.assertEqual(sorted(set(recovered["referred"]) - set(self.stages["sidecar"]["referred"])), recovery["claims"])
        self.assertTrue(set(self.stages["sidecar"]["referred"]) <= set(recovered["referred"]))
        self.assertEqual(recovered["abstentionCounts"]["hash_missing"], 0)
        # Metadata stays missing after recovery; only the requested hashes changed.
        self.assertEqual(recovered["abstentionCounts"]["exif_absent"], 60)

    def test_no_stage_denies_clears_or_finds_fraud(self):
        for stage in self.stages.values():
            self.assertEqual(stage["actions"], ["refer_for_human_review"])
            self.assertEqual(stage["automatedDenial"], "not_supported")
            self.assertEqual(stage["decisionAuthority"], "human_investigator")
            self.assertEqual(stage["notReferredStatuses"], ["no_rule_triggered_not_cleared"])

    def test_exif_time_requires_an_explicit_utc_offset(self):
        with_offset = review.extract(_jpeg({review.EXIF_DATETIME: "2026:11:01 13:00:00"},
                                           {review.EXIF_DATETIME_ORIGINAL: "2026:11:01 12:00:00",
                                            review.EXIF_OFFSET_ORIGINAL: "+00:00", review.EXIF_OFFSET: "+00:00"}))
        self.assertEqual((with_offset["exifPresent"], with_offset["captureTimestamp"], with_offset["modifiedAt"]),
                         (True, "2026-11-01T12:00:00Z", "2026-11-01T13:00:00Z"))
        local = review.extract(_jpeg({review.EXIF_DATETIME: "2026:11:01 13:00:00"},
                                     {review.EXIF_DATETIME_ORIGINAL: "2026:11:01 12:00:00"}))
        self.assertEqual((local["exifPresent"], local["captureTimestamp"], local["modifiedAt"]), (True, None, None))
        self.assertEqual(review.extract(_jpeg())["exifPresent"], False)

    def test_malformed_reviewer_timestamp_is_a_typed_refusal(self):
        import claim_image_development_trace as trace
        import synthetic_claim_image_development as development
        payload_dir, _ = review.permitted_payloads()
        pop = development.population(payload_dir)
        images, _ = trace.prepared(pop)
        images[0] = {**images[0], "captureTimestamp": "2026:11:01 12:00:00"}
        with self.assertRaises(NumericalError) as refused:
            producer.screen_claims(trace.config(pop, images, review.THRESHOLD))
        self.assertEqual(str(refused.exception), "INVALID_TIMESTAMP: images.captureTimestamp")

    def _copy(self):
        tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, tmp)
        shutil.copytree(review.ATTEMPT, tmp / "attempt")
        return tmp / "attempt"

    def test_refuses_altered_or_extra_payloads(self):
        attempt = self._copy()
        first = sorted((attempt / "images").iterdir())[0]
        first.write_bytes(first.read_bytes() + b"\0")
        with self.assertRaisesRegex(review.PermittedFixtureRefused, "differs from its retained payload digest"):
            review.run(attempt)
        attempt = self._copy()
        (attempt / "images" / "unregistered.jpg").write_bytes(_jpeg())
        with self.assertRaisesRegex(review.PermittedFixtureRefused, "image set differs"):
            review.run(attempt)


if __name__ == "__main__":
    unittest.main()
