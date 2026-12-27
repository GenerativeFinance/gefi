from hashlib import sha256
import json
from pathlib import Path
import shutil
import sys
import tempfile
import unittest

from kyb_correction_view import ATTEMPT, STORED, build, correction, encode, retained

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "services/quant-engine"))
from kyb_registry_corrections import run  # noqa: E402


def exact(numerator, denominator):
    return {"numerator": str(numerator), "denominator": str(denominator)}


class KybCorrectionViewTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.report = build()
        cls.cases = {case["id"]: json.loads(case["record"]["json"]) for case in cls.report["cases"]}

    def test_the_stored_file_equals_a_fresh_build(self):
        self.assertEqual(STORED.read_text(), encode(self.report))

    def test_the_retained_result_equals_a_fresh_replay_of_the_code(self):
        self.assertEqual(retained(), run())

    def test_each_record_matches_its_digest(self):
        self.assertEqual([case["id"] for case in self.report["cases"]], ["link", "split"])
        for case in self.report["cases"]:
            self.assertEqual(case["record"]["sha256"], sha256(case["record"]["json"].encode()).hexdigest())

    def test_a_changed_result_or_index_is_refused(self):
        for name, old, new in (("result.json", b'"unreviewed"', b'"reviewed"'), ("index.json", b"12960486", b"02960486")):
            with tempfile.TemporaryDirectory() as folder:
                attempt = Path(folder)
                for item in ("result.json", "index.json"):
                    shutil.copy(ATTEMPT / item, attempt / item)
                raw = (attempt / name).read_bytes()
                self.assertIn(old, raw)
                (attempt / name).write_bytes(raw.replace(old, new))
                with self.assertRaisesRegex(ValueError, "Nothing is taken from it"):
                    build(attempt)

    def test_an_earlier_version_that_reads_back_differently_is_refused(self):
        result = retained()
        case = result["cases"][0]
        case["reopenedReadback"]["packet"]["reviewStatus"] = "other"
        with self.assertRaisesRegex(ValueError, "did not read back unchanged"):
            correction(case, result["executedRefusals"])

    def test_dates(self):
        for case in self.cases.values():
            self.assertEqual((case["before"]["source"]["availableOn"], case["note"]["recordedOn"], case["after"]["source"]["availableOn"]),
                             ("2026-01-31", "2026-02-01", "2026-02-10"))
            self.assertEqual({case[side]["source"]["effectiveFrom"] for side in ("before", "after")}, {"2026-01-01"})

    def test_link_leaves_no_share(self):
        case = self.cases["link"]
        self.assertEqual((case["before"]["unattributedShare"], case["before"]["numericCoverageStatus"]), (exact(2, 5), "incomplete_unattributed"))
        self.assertEqual((case["after"]["unattributedShare"], case["after"]["numericCoverageStatus"]), (None, "conflicting_evidence"))
        [claim] = case["after"]["claims"]
        # The entity keeps the id A, so only its members show the change.
        self.assertEqual((claim["entityId"], claim["members"], claim["share"]), ("A", ["A", "B"], None))
        self.assertEqual(claim["declaredShares"], [exact(2, 5), exact(3, 5)])

    def test_split_adds_the_share_of_b(self):
        case = self.cases["split"]
        self.assertEqual((case["before"]["unattributedShare"], case["after"]["unattributedShare"]), (exact(2, 5), exact(7, 10)))
        # 3/10 from B and 2/5 from U: neither names an owner of its own.
        self.assertEqual([(c["entityId"], c["members"], c["share"], c["noOwnerNamed"]) for c in case["after"]["claims"]],
                         [("A", ["A"], exact(3, 10), False), ("B", ["B"], exact(3, 10), True), ("U", ["U"], exact(2, 5), True)])

    def test_two_refusals_in_each_case_and_no_review(self):
        for case in self.cases.values():
            self.assertEqual([row["reason"] for row in case["refusals"]],
                             ["investigation_reference_source_mismatch", "source_revision_not_available_at_cutoff"])
            self.assertEqual((case["earlierReferenceApplicability"], case["newVersionReviewStatus"], case["requiresIndependentNewReview"]),
                             ("historical_only", "unreviewed", True))
            for side in ("before", "after"):
                self.assertEqual((case[side]["reviewStatus"], case[side]["reviewCoverageStatus"], case[side]["overallKYBAssessment"]),
                                 ("unreviewed", "incomplete", "not_assessed"))


if __name__ == "__main__":
    unittest.main()
