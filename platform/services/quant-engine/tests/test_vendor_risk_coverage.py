"""GF-M09 vendor-risk-1.1.0: incident coverage, evidence receipt date and exact priors (#122). Synthetic inputs."""
import copy
from datetime import date, timedelta
from fractions import Fraction as F
import random
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.vendor_risk import assess_vendors
from gefi_quant.vendor_risk_coverage import VERSION, assess_vendors_with_coverage
from test_vendor_risk import by_id, config, ev, fr, inc, vendor

ADDED = {"incidentCoverage", "knownIncidentScore"}


def successor(old, covered=True):
    """The same case for 1.1.0: evidence received the day it was observed, and every feed complete unless told not to."""
    c = copy.deepcopy(old)
    c["ruleSet"]["evidenceMaxAgeDays"]["operational"] = 7
    for e in c["evidence"]:
        e["receivedOn"] = e["observedOn"]
    c["incidentCoverage"] = [{"vendorId": v["id"], "source": "feed-1", "coveredFrom": "2020-01-01", "coveredThrough": c["asOf"]}
                             for v in c["vendors"]] if covered else []
    return c


class VendorCoverageTests(unittest.TestCase):
    def refuse(self, c, code, field=None):
        with self.assertRaises(NumericalError) as caught:
            assess_vendors_with_coverage(c)
        self.assertEqual(caught.exception.code, code)
        if field:
            self.assertEqual(caught.exception.field, field)

    def assert_equals_1_0_0(self, old):
        a, b = assess_vendors(old), assess_vendors_with_coverage(successor(old))
        for key in set(a) - {"modelVersion", "configurationSha256", "rules", "withheld", "vendors"}:
            self.assertEqual(a[key], b[key], key)
        self.assertEqual(list(a["withheld"].values()), list(b["withheld"].values()))
        self.assertEqual(a["vendors"], [{k: v for k, v in row.items() if k not in ADDED} for row in b["vendors"]])

    def test_full_coverage_and_same_day_receipt_equal_1_0_0(self):
        self.assert_equals_1_0_0(config())
        rng = random.Random(122)
        for _ in range(60):
            c, start = config(), date(2025, 6, 1)
            on = lambda: (start + timedelta(days=rng.randrange(600))).isoformat()  # noqa: E731
            c["vendors"] = [vendor(f"V{i}", f"Vendor {rng.randrange(5)}", None, "US", "cloud",
                                   rng.choice(["approved", "approved", "pending"]), str(rng.randrange(9000)))
                            for i in range(6)]
            c["evidence"] = [ev(f"E{v}{k}{j}", f"V{v}", k, f"202{5 + j}-0{rng.randrange(1, 9)}-11", f"0.{rng.randrange(10)}")
                             for v in range(6) for k in ("financial", "cyber") for j in range(2) if rng.random() < .7]
            c["incidents"] = []
            for i in range(rng.randrange(12)):
                first = on()
                c["incidents"].append(inc(f"I{i}", f"V{rng.randrange(6)}", first, max(first, on()),
                                          rng.choice(["material", "minor"])))
            c["priorAssessments"] = [{"vendorId": "V1", "ruleVersion": "r1", "asOf": "2026-11-01", "compositeScore": "0.4"}]
            self.assert_equals_1_0_0(c)

    def test_an_absent_feed_is_a_gap_and_a_clean_feed_is_a_zero(self):
        old = config()
        old["incidents"] = []
        self.assertEqual(by_id(assess_vendors(old))["V1"]["components"]["operational"]["status"], "current")
        clean = by_id(assess_vendors_with_coverage(successor(old)))["V1"]
        absent = by_id(assess_vendors_with_coverage(successor(old, covered=False)))["V1"]
        self.assertEqual((clean["components"]["operational"]["status"], fr(clean["components"]["operational"]["score"])),
                         ("current", 0))
        self.assertEqual(absent["components"]["operational"],
                         {"status": "missing", "score": None, "weight": {"numerator": "1", "denominator": "1"},
                          "contribution": None})
        # V1: financial 0.4 and concentration 0.6 are current. With the clean zero (0.4+0+0.6)/3; without it (0.4+0.6)/2.
        self.assertEqual((fr(clean["compositeScore"]), fr(absent["compositeScore"])), (F(1, 3), F(1, 2)))
        self.assertIn("evidence_refresh:operational", absent["actions"])
        self.assertNotIn("evidence_refresh:operational", clean["actions"])
        # Bounds with cyber and operational unknown: (0.4+0.6)/4 to (0.4+0.6+2)/4.
        self.assertEqual({k: fr(v) for k, v in absent["compositeBounds"].items()}, {"lower": F(1, 4), "upper": F(3, 4)})

    def test_known_incidents_are_not_hidden_by_an_incomplete_feed(self):
        c = successor(config(), covered=False)
        c["ruleSet"]["weights"] = {"financial": "1", "operational": "8", "cyber": "1", "concentration": "0"}
        c["incidents"] += [inc("I9", "V1", "2026-11-02", "2026-11-03", "material")]
        row = by_id(assess_vendors_with_coverage(c))["V1"]
        # Two material incidents score 1. The composite uses only financial 0.4, but the floor is (0.4 + 8)/10.
        self.assertEqual((fr(row["compositeScore"]), fr(row["knownIncidentScore"])), (F(2, 5), 1))
        self.assertEqual(fr(row["compositeBounds"]["lower"]), F(84, 100))
        self.assertIn("risk_review", row["actions"])

    def test_coverage_window_and_recency_boundaries(self):
        # Lookback 90 days at 2026-12-01: occurrences from 2026-09-03 through 2026-12-01.
        for first, last, status in [("2026-09-03", "2026-12-01", "current"), ("2026-09-04", "2026-12-01", "incomplete"),
                                    ("2026-09-03", "2026-11-24", "current"), ("2026-09-03", "2026-11-23", "expired"),
                                    ("2026-09-04", "2026-11-01", "incomplete")]:
            c = successor(config())
            c["incidentCoverage"][0].update(coveredFrom=first, coveredThrough=last)
            row = by_id(assess_vendors_with_coverage(c))["V1"]
            with self.subTest(first=first, last=last):
                self.assertEqual(row["incidentCoverage"]["requiredFrom"], "2026-09-03")
                self.assertEqual((row["incidentCoverage"]["status"], row["components"]["operational"]["status"]),
                                 (status, status))

    def test_the_window_start_matches_the_incident_lookback(self):
        for occurred, counted in [("2026-09-03", 1), ("2026-09-02", 0)]:
            c = successor(config())
            c["incidents"] = [inc("I1", "V1", occurred, "2026-10-03", "material")]
            self.assertEqual(by_id(assess_vendors_with_coverage(c))["V1"]["incidentCounts"]["material"], counted)

    def test_late_evidence_is_withheld_until_received(self):
        c = successor(config())
        c["evidence"][0]["receivedOn"] = "2026-12-02"
        result = assess_vendors_with_coverage(c)
        self.assertEqual(by_id(result)["V1"]["components"]["financial"]["status"], "missing")
        self.assertEqual(result["withheld"]["evidenceReceivedAfterAsOf"], 2)  # E1, and E3 which is dated after asOf
        c["evidence"][0]["receivedOn"] = "2026-12-01"
        self.assertEqual(by_id(assess_vendors_with_coverage(c))["V1"]["components"]["financial"]["status"], "current")
        c["evidence"][0]["receivedOn"] = "2026-05-31"
        self.refuse(c, "RECEIVED_BEFORE_OBSERVED", "evidence.receivedOn")

    def test_a_published_score_can_be_the_next_prior(self):
        first = successor(config())
        first["priorAssessments"], first["incidents"] = [], []
        published = by_id(assess_vendors_with_coverage(first))["V1"]["publishedScore"]
        self.assertEqual(published, {"numerator": "1", "denominator": "3"})
        second = successor(config())
        second["asOf"], second["incidents"] = "2026-12-02", []
        prior = {"vendorId": "V1", "ruleVersion": "r1", "asOf": "2026-12-01", "compositeScore": published}
        second["priorAssessments"] = [prior]
        row = by_id(assess_vendors_with_coverage(second))["V1"]
        self.assertEqual((row["scoreState"], row["priorScore"], row["caseOpened"]), ("updated", published, False))
        for value, code in [({"numerator": "4", "denominator": "3"}, "SCORE_RANGE"),
                            ({"numerator": "1", "denominator": "0"}, "INVALID_RATIO"),
                            ({"numerator": "-1", "denominator": "3"}, "INVALID_RATIO"),
                            ({"numerator": 1, "denominator": 3}, "INVALID_RATIO"),
                            ({"numerator": "1"}, "INPUT_FIELDS"), (None, "INVALID_DECIMAL")]:
            prior["compositeScore"] = value
            with self.subTest(value=value):
                self.refuse(second, code)

    def test_losing_every_component_holds_the_prior(self):
        c = successor(config(), covered=False)
        c["evidence"] = []
        for v in c["vendors"]:
            v["annualSpendMinor"] = "0"
        result = assess_vendors_with_coverage(c)
        row = by_id(result)["V1"]
        self.assertIsNone(row["compositeScore"])
        self.assertEqual((row["scoreState"], fr(row["publishedScore"])), ("held_pending_case", F(9, 20)))
        self.assertEqual(result["materialChangeCases"][0]["reasons"], ["composite_not_computable"])

    def test_invalid_coverage_is_refused(self):
        for change, code in [({"vendorId": "V9"}, "UNKNOWN_VENDOR"), ({"vendorId": "V2"}, "DUPLICATE_COVERAGE"),
                             ({"coveredFrom": "2026-12-02"}, "COVERAGE_ORDER"),
                             ({"coveredThrough": "2026-12-02"}, "COVERAGE_AFTER_ASOF"),
                             ({"source": None}, "INVALID_ID"), ({"extra": 1}, "INPUT_FIELDS")]:
            c = successor(config())
            c["incidentCoverage"][0].update(change)
            with self.subTest(change=change):
                self.refuse(c, code)
        c = successor(config())
        del c["ruleSet"]["evidenceMaxAgeDays"]["operational"]
        self.refuse(c, "INPUT_FIELDS", "ruleSet.evidenceMaxAgeDays")
        self.refuse(config(), "INPUT_FIELDS")

    def test_proof_request_is_blocked_and_input_unchanged(self):
        c = successor(config())
        before = copy.deepcopy(c)
        assess_vendors_with_coverage(c)
        self.assertEqual(c, before)
        c["requestedAssurance"] = "proof_required"
        r = assess_vendors_with_coverage(c)
        self.assertEqual((r["modelVersion"], r["code"]), (VERSION, "UNSUPPORTED_CAPABILITY"))


if __name__ == "__main__":
    unittest.main()
