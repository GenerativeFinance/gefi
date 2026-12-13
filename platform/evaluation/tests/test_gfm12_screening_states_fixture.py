"""The GF-M12 (#125) workspace screening states are an exact projection of the retained trace."""
import collections
import json
import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import gfm12_screening_states_fixture as screening  # noqa: E402

FIXTURE = Path(__file__).resolve().parents[2] / "apps" / "web" / "src" / "lib" / "m8" / "claim-screening-states-fixture.json"


class ScreeningStatesFixtureTest(unittest.TestCase):
    def test_committed_fixture_is_the_projection_of_the_retained_trace(self):
        self.assertEqual(json.loads(FIXTURE.read_text()), screening.build_fixture())

    def test_every_claim_has_one_state_and_counts_match_the_retained_referral(self):
        fixture = screening.build_fixture()
        counts = collections.Counter(claim["state"] for claim in fixture["claims"])
        self.assertEqual(counts, {"referred": 29, "no_rule_triggered": 19, "screening_unavailable": 6})
        self.assertEqual(len({claim["claimId"] for claim in fixture["claims"]}), 54)
        self.assertEqual(fixture["rule"]["automatedDenial"], "not_supported")
        self.assertEqual(fixture["abstentionCounts"]["hash_missing"], counts["screening_unavailable"])

    def test_unavailable_claims_have_no_hash_no_metadata_and_no_pair_evidence(self):
        fixture = screening.build_fixture()
        for claim in fixture["claims"]:
            if claim["state"] == "screening_unavailable":
                self.assertEqual(claim["detectedPairs"], [])
                for image in claim["images"]:
                    self.assertFalse(image["hashSupplied"] or image["suppliedExifPresent"] or image["encodedExifPresent"])
        # The trace authored every unavailable claim as content reuse: a missing hash must not read as clear.
        self.assertEqual(fixture["unavailableAuthoredAsReuse"], {"claims": 6, "contentReuseImages": 6})
        self.assertNotIn("requiresReview", json.dumps(fixture))

    def test_changed_retained_bytes_are_refused(self):
        for name in ("result.json", "receipt.json"):
            with self.subTest(name=name), tempfile.TemporaryDirectory() as directory:
                attempt = Path(directory) / "attempt-2"
                shutil.copytree(screening.ATTEMPT, attempt, ignore=shutil.ignore_patterns("images"))
                path = attempt / name
                path.write_bytes(path.read_bytes() + b" ")
                with self.assertRaisesRegex(screening.RetainedEvidenceMismatch, "pinned digest"):
                    screening.build_fixture(attempt)

    def test_an_abstaining_claim_that_was_referred_or_an_automated_denial_is_refused(self):
        original = screening.load_retained

        def mutated(change):
            def load(attempt=screening.ATTEMPT):
                result, receipt = original(attempt)
                change(result)
                return result, receipt
            return load

        def refer_missing(result):
            result["thresholdDiagnostics"][0]["referralClaimIds"].append("DV0.claim.missing_hash_copy")

        def deny(result):
            result["thresholdDiagnostics"][0]["automatedDenial"] = "deny"

        for change, message in ((refer_missing, "abstained but was referred"), (deny, "human-review only")):
            with self.subTest(message=message), mock.patch.object(screening, "load_retained", mutated(change)):
                with self.assertRaisesRegex(screening.RetainedEvidenceMismatch, message):
                    screening.build_fixture()


if __name__ == "__main__":
    unittest.main()
