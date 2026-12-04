import copy, json
from pathlib import Path
import unittest
from gefi_quant.cash import NumericalError
from gefi_quant.grounding import text_digest
from gefi_quant.regulatory_change import regulatory_change, score_change_summary
from record_model_evidence import assert_subset
from reference_study import replay

CASES = json.loads(Path(__file__).with_name("regulatory-change-fixtures.json").read_text())["cases"]
BASE = CASES[0]["input"]


class RegulatoryChangeTests(unittest.TestCase):
    def test_fixture_cases(self):
        self.assertEqual(len(CASES), 2)
        for case in CASES:
            assert_subset(case["expected"], regulatory_change(case["input"]), 0)

    def test_exact_cited_passages(self):
        r = regulatory_change(BASE)
        mod = r["events"][0]
        self.assertEqual((mod["beforeText"], mod["afterText"]), ("Firms must report X quarterly.", "Firms must report X monthly."))
        self.assertEqual(mod["after"], text_digest("Firms must report X monthly."))
        self.assertNotIn("p2", {e.get("passageId") for e in r["events"]})  # unchanged passage

    def test_duplicate_event_suppression(self):
        first = regulatory_change(BASE)
        c = copy.deepcopy(BASE)
        c["emittedEventKeys"] = [e["eventKey"] for e in first["events"]]
        c["current"]["snapshotId"] = "snap-2026-09-21"  # same content re-captured
        c["current"]["retrievedAt"] = "2026-09-21"
        again = regulatory_change(c)
        self.assertEqual((again["events"], again["reviewTasks"]), ([], []))
        self.assertEqual(len(again["suppressedDuplicateEventKeys"]), len(first["events"]))

    def test_date_ordering_and_status_rules(self):
        for mutate in (
            lambda c: c["current"].update(publicationDate="2026-09-30"),  # published after retrieval
            lambda c: c["current"].update(adoptionDate="2026-02-01"),  # adopted before publication
            lambda c: c["predecessor"].update(adoptionDate="2026-03-01"),  # consultation cannot be adopted
            lambda c: c["predecessor"].update(retrievedAt="2026-09-25"),
            lambda c: c.update(asOfDate="2026-09-01"),
            lambda c: c["current"]["passages"].append({"id": "p1", "text": "dup"}),
        ):
            c = copy.deepcopy(BASE)
            mutate(c)
            with self.assertRaises(NumericalError):
                regulatory_change(c)
        c = copy.deepcopy(BASE)
        c["current"]["effectiveDate"] = "2026-09-01"
        self.assertEqual(regulatory_change(c)["dateFindings"], ["effective_before_adoption"])
        c = copy.deepcopy(BASE)
        c["requestedAssurance"] = "proof_required"
        self.assertEqual(regulatory_change(c)["code"], "UNSUPPORTED_CAPABILITY")

    def test_summary_scoring_metrics(self):
        candidate = {"summarizerId": "candidate-a", "claims": [
            {"passageId": "p1", "quote": "report X monthly", "impactPolicyIds": ["policy-reporting", "policy-capital"], "effectiveDate": None},
            {"passageId": "p2", "quote": "The leverage cap is 4%.", "impactPolicyIds": [], "effectiveDate": None}]}
        s = score_change_summary({"comparison": BASE, "candidate": candidate})
        self.assertEqual(s["changeDetectionRecall"], {"numerator": "1", "denominator": "2"})
        self.assertEqual(s["missedChangedPassages"], ["p5"])
        self.assertEqual(s["claimsOnUnchangedPassages"], ["p2"])
        self.assertEqual(s["citationPrecision"], {"numerator": "1", "denominator": "2"})
        self.assertEqual(s["unsupportedImpactClaims"], [{"passageId": "p1", "policyId": "policy-capital"}])
        self.assertEqual(s["missedEffectiveDateEvents"], ["2027-01-01"])
        candidate["claims"][0]["effectiveDate"] = "2027-01-01"
        self.assertEqual(score_change_summary({"comparison": BASE, "candidate": candidate})["missedEffectiveDateEvents"], [])

    def test_versioned_reference_study_replays(self):
        self.assertEqual(len(replay('regulatory-change-2026-12-04')), 8)
