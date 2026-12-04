import copy, json
from pathlib import Path
import unittest
from gefi_quant.cash import NumericalError
from gefi_quant.esg_materiality import esg_materiality
from record_model_evidence import assert_subset
from reference_study import replay

CASES = json.loads(Path(__file__).with_name("esg-materiality-fixtures.json").read_text())["cases"]
BASE = CASES[0]["input"]


def topics(r):
    return {t["topic"]: t for t in r["topics"]}


class EsgMaterialityTests(unittest.TestCase):
    def test_fixture_case(self):
        self.assertEqual(len(CASES), 1)
        assert_subset(CASES[0]["expected"], esg_materiality(BASE), 0)

    def test_missing_disclosure_is_never_favourable(self):
        for rule in ("either_axis", "both_axes", "financial_only", "impact_only"):
            c = copy.deepcopy(BASE)
            c["framework"]["combination"] = rule
            labour = topics(esg_materiality(c))["labour"]
            self.assertEqual(labour["determination"], "undetermined", rule)
        c = copy.deepcopy(BASE)
        c["framework"]["combination"] = "both_axes"
        t = topics(esg_materiality(c))
        self.assertEqual(t["water"]["determination"], "not_material")  # a known non-material axis decides
        self.assertEqual(t["governance"]["determination"], "not_material")

    def test_axes_stay_separate_and_framework_changes_result(self):
        r = esg_materiality(BASE)
        gov = topics(r)["governance"]
        self.assertEqual((gov["financial"]["material"], gov["impact"]["material"]), (False, True))
        c = copy.deepcopy(BASE)
        c["framework"]["combination"] = "financial_only"
        self.assertEqual(topics(esg_materiality(c))["governance"]["determination"], "not_material")

    def test_taxonomy_versioning_units_and_evidence_binding(self):
        c = copy.deepcopy(BASE)
        c["unitConversions"].append({"from": "m3", "to": "megalitre", "factor": "0.001"})
        r = esg_materiality(c)
        self.assertEqual(r["unitErrors"], [])
        self.assertEqual(topics(r)["water"]["impact"]["status"], "awaiting_review")
        self.assertEqual(r["taxonomy"], {"id": "illustrative-esg-taxonomy", "version": "2026.1"})
        for mutate in (
            lambda c: c["evidence"][1].update(metric="water_withdrawal"),  # metric belongs to another topic
            lambda c: c["evidence"][0].update(topic="unknown-topic"),
            lambda c: c["assessments"][0].update(evidenceIds=["e2"]),  # impact evidence for a financial score
            lambda c: c["assessments"][0].update(evidenceIds=["e9"]),  # out-of-boundary evidence
            lambda c: c["assessments"][0].update(evidenceIds=[]),
            lambda c: c["assessments"][0].update(score=6),
            lambda c: c["framework"]["weights"].update(impact="0.6"),
            lambda c: c["taxonomy"].update(version=None),
        ):
            c = copy.deepcopy(BASE)
            mutate(c)
            with self.assertRaises(NumericalError):
                esg_materiality(c)
        c = copy.deepcopy(BASE)
        c["requestedAssurance"] = "proof_required"
        self.assertEqual(esg_materiality(c)["code"], "UNSUPPORTED_CAPABILITY")

    def test_flags_are_evidence_backed_not_conclusive(self):
        for f in esg_materiality(BASE)["flags"]:
            self.assertEqual(f["status"], "evidence_backed_inconsistency_not_conclusive")
            self.assertGreaterEqual(len(f["evidenceIds"]), 2)
        # conflicting endpoints that disagree on direction stay ambiguous rather than picking a side
        c = copy.deepcopy(BASE)
        c["evidence"][4]["value"] = "1.1"  # cdp-response: 1100 < 1200
        kinds = {f["kind"] for f in esg_materiality(c)["flags"]}
        self.assertIn("claim_trend_ambiguous_conflicting_measurements", kinds)
        self.assertNotIn("claim_measurement_inconsistency", kinds)

    def test_versioned_reference_study_replays(self):
        self.assertEqual(len(replay('esg-materiality-2026-12-04')), 8)
