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

    def groups(self, *rows, ids=None):
        """Merge candidates in 1.0.0 and 1.1.0 for (name, tax id, country) rows named V0, V1, ..."""
        old = config()
        old["vendors"] = [vendor(ids[i] if ids else f"V{i}", name, tax, country, "cloud", "approved", "100") for i, (name, tax, country) in enumerate(rows)]
        old["evidence"], old["incidents"], old["priorAssessments"] = [], [], []
        return [[(m["vendorIds"], m["matchedOn"], m["normalizedKey"], m["conflict"]) for m in out["mergeCandidates"]]
                for out in (assess_vendors(old), assess_vendors_with_coverage(successor(old)))]

    def test_an_empty_tax_id_is_not_an_identity(self):
        old, new = self.groups(("Alpha", "-", "US"), ("Beta", ".", "FR"))
        self.assertEqual((old, new), ([(["V0", "V1"], "taxId", "", "conflicting_countries")], []))
        old, new = self.groups(("Alpha", "-", "US"), ("Alpha", "12-3", "US"))
        self.assertEqual(old, [(["V0", "V1"], "nameCountry", "alpha|US", "conflicting_tax_ids")])
        self.assertEqual(new, [(["V0", "V1"], "nameCountry", "alpha|US", None)])
        self.assertEqual(self.groups(("Alpha", "a-b", "US"), ("Beta", "AB", "US"))[1], [(["V0", "V1"], "taxId", "AB", None)])

    def test_names_in_other_scripts_are_compared_in_full(self):
        old, new = self.groups(("Завод 5", None, "KZ"), ("Фабрика 5", None, "KZ"), ("ЗАВОД-5", None, "KZ"), ("Завод 5", None, "UA"))
        self.assertEqual(old, [(["V0", "V1", "V2"], "nameCountry", "5|KZ", None)])
        self.assertEqual(new, [(["V0", "V2"], "nameCountry", "завод5|KZ", None)])
        old, new = self.groups(("東京電機", None, "JP"), ("大阪商事", None, "JP"), ("कि", None, "JP"), ("का", None, "JP"))
        self.assertEqual((len(old), new), (1, []))
        self.assertEqual(self.groups(("Müller GmbH", None, "DE"), ("MÜLLER", None, "DE"), ("Mller", None, "DE"))[1],
                         [(["V0", "V1"], "nameCountry", "müller|DE", None)])
        self.assertEqual(self.groups(("ＡＢＣ商事", None, "JP"), ("ABC商事", None, "JP"))[1],
                         [(["V0", "V1"], "nameCountry", "abc商事|JP", None)])
        self.assertEqual(self.groups(("ＩＮＣ", None, "US"), ("ｉｎｃ", None, "US"))[1], [(["V0", "V1"], "nameCountry", "inc|US", None)])

    def test_a_name_without_letters_matches_nothing(self):
        self.assertEqual(self.groups(("---", None, "US"), ("***", None, "US"), ("———", None, "US")),
                         [[(["V0", "V1", "V2"], "nameCountry", "|US", None)], []])

    def test_a_stand_in_key_never_matches_another_vendor(self):
        # Without its long prefix the stand-in for "я" would be the hex text below.
        self.assertEqual(self.groups(("я", None, "US"), ("6bd18f", None, "US"))[1], [])
        for ids in (("k1", "b"), ("1", "b")):
            for name in ("１", "ｖ１", "ｋ１"):
                self.assertEqual(self.groups(("---", None, "US"), (name, None, "US"), ids=ids)[1], [])

    def test_ascii_names_are_grouped_as_in_1_0_0(self):
        rng = random.Random(9)
        for _ in range(300):
            rows = [("".join(rng.choice("aB1 .-&_") for _ in range(4)) + "a" + rng.choice(["", " Inc", " Ltd.", " inc llc"]),
                     rng.choice([None, "1-2", "12", "a 1"]), rng.choice(["US", "FR"])) for _ in range(12)]
            old, new = self.groups(*rows)
            self.assertEqual(old, new)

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
        # Two material incidents score 1. This test used to pin a composite of 2/5, the mean of financial 0.4 alone, while
        # the floor is (0.4 + 8)/10: a published score below what is already known. That composite is not computable.
        self.assertIsNone(row["compositeScore"])
        self.assertEqual(fr(row["knownIncidentScore"]), 1)
        self.assertEqual(fr(row["compositeBounds"]["lower"]), F(84, 100))
        self.assertIn("risk_review", row["actions"])

    def below_the_floor(self):
        """Equal weights, financial and cyber 0.1, V1 with two known material incidents, no approved spend and no feed."""
        c = successor(config(), covered=False)
        for v in c["vendors"]:
            v["annualSpendMinor"] = "0"
        c["evidence"] = [{**ev("E1", "V1", "financial", "2026-11-01", "0.1"), "receivedOn": "2026-11-01"},
                         {**ev("E2", "V1", "cyber", "2026-11-01", "0.1"), "receivedOn": "2026-11-01"}]
        c["incidents"] = [inc("I1", "V1", "2026-10-01", "2026-10-03", "material"),
                          inc("I2", "V1", "2026-11-02", "2026-11-03", "material")]
        c["ruleSet"]["reviewThreshold"] = "0.3"
        c["priorAssessments"] = []
        return c

    def test_a_composite_below_the_known_floor_is_not_computable(self):
        # Mean of the current components (0.1+0.1)/2 = 0.1; floor with incidents (0.1+0.1+1)/4 = 0.3; upper (0.2+2)/4.
        c = self.below_the_floor()
        result = assess_vendors_with_coverage(c)
        row = by_id(result)["V1"]
        self.assertEqual((row["compositeScore"], row["publishedScore"], row["scoreState"]), (None, None, "initial"))
        self.assertEqual({k: fr(v) for k, v in row["compositeBounds"].items()}, {"lower": F(3, 10), "upper": F(11, 20)})
        self.assertEqual((fr(row["knownIncidentScore"]), row["incidentCounts"]), (1, {"material": 2, "minor": 0}))
        self.assertEqual([v["contribution"] for v in row["components"].values()], [None] * 4)
        self.assertEqual(fr(row["components"]["financial"]["score"]), F(1, 10))
        self.assertIn("risk_review", row["actions"])  # the lower bound is at the 0.3 threshold
        self.assertEqual(result["materialChangeCases"], [])
        c["priorAssessments"] = [{"vendorId": "V1", "ruleVersion": "r1", "asOf": "2026-11-01", "compositeScore": "0.45"}]
        result = assess_vendors_with_coverage(c)
        row, case = by_id(result)["V1"], result["materialChangeCases"][0]
        self.assertEqual((row["scoreState"], fr(row["publishedScore"])), ("held_pending_case", F(9, 20)))
        self.assertEqual((case["reasons"], case["proposedScore"], case["delta"]), (["composite_not_computable"], None, None))

    def test_a_composite_at_the_known_floor_is_still_computed(self):
        # One material incident scores 0.5; financial and cyber 0.5 and no spend weight: mean 0.5, floor (0.5*3)/3 = 0.5.
        c = self.below_the_floor()
        c["ruleSet"]["weights"]["concentration"] = "0"
        c["evidence"][0]["riskScore"] = c["evidence"][1]["riskScore"] = "0.5"
        del c["incidents"][1]
        row = by_id(assess_vendors_with_coverage(c))["V1"]
        self.assertEqual((fr(row["compositeScore"]), fr(row["compositeBounds"]["lower"])), (F(1, 2), F(1, 2)))
        self.assertEqual(fr(row["components"]["financial"]["contribution"]), F(1, 4))

    def test_no_published_composite_is_below_its_lower_bound(self):
        rng = random.Random(1895)
        nulls = 0
        for _ in range(200):
            c = self.below_the_floor()
            c["ruleSet"]["weights"] = {k: str(rng.randrange(1, 5)) for k in c["ruleSet"]["weights"]}
            for e in c["evidence"]:
                e["riskScore"] = f"0.{rng.randrange(10)}"
            c["incidents"] = c["incidents"][:rng.randrange(3)]
            row = by_id(assess_vendors_with_coverage(c))["V1"]
            if row["publishedScore"] is None:
                nulls += 1
            else:
                self.assertGreaterEqual(fr(row["publishedScore"]), fr(row["compositeBounds"]["lower"]))
        self.assertTrue(0 < nulls < 200)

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

    def test_a_row_received_after_as_of_does_not_change_a_past_assessment(self):
        c = successor(config())
        before = assess_vendors_with_coverage(c)
        # Same vendor, component and observedOn as E1, received the day after asOf; the second repeats the late one.
        c["evidence"] += [{**ev("E8", "V1", "financial", "2026-06-01", "0.9"), "receivedOn": "2026-12-02"},
                          {**ev("E9", "V1", "financial", "2026-06-01", "0.8"), "receivedOn": "2026-12-03"}]
        after = assess_vendors_with_coverage(c)
        self.assertEqual(before["withheld"]["evidenceReceivedAfterAsOf"], 1)  # E3
        self.assertEqual(after["withheld"]["evidenceReceivedAfterAsOf"], 3)
        changed = {"configurationSha256", "withheld"}
        self.assertEqual({k: v for k, v in before.items() if k not in changed},
                         {k: v for k, v in after.items() if k not in changed})
        c["evidence"][-2]["receivedOn"] = "2026-12-01"
        self.refuse(c, "EVIDENCE_DATE_CONFLICT", "evidence.observedOn")

    def test_a_row_received_after_as_of_is_still_validated(self):
        for change, code in [({"id": "E1"}, "DUPLICATE_EVIDENCE_ID"), ({"vendorId": "V9"}, "UNKNOWN_VENDOR"),
                             ({"riskScore": "1.1"}, "SCORE_RANGE"), ({"observedOn": "2026-12-03"}, "RECEIVED_BEFORE_OBSERVED")]:
            c = successor(config())
            c["evidence"].append({**ev("E8", "V1", "financial", "2026-06-01", "0.9"), "receivedOn": "2026-12-02", **change})
            with self.subTest(change=change):
                self.refuse(c, code)

    def test_a_lookback_before_the_first_calendar_day_is_refused(self):
        c = successor(config())
        c["evidence"], c["incidents"], c["incidentCoverage"], c["priorAssessments"] = [], [], [], []
        c["asOf"] = "0001-01-01"
        self.refuse(c, "DATE_RANGE", "asOf")
        c["asOf"] = "0001-03-31"  # 90 days before is 0000-12-31
        self.refuse(c, "DATE_RANGE", "asOf")
        c["asOf"] = "0001-04-01"  # day 91 of the year; 90 days before is 0001-01-01
        self.assertEqual(by_id(assess_vendors_with_coverage(c))["V1"]["incidentCoverage"]["requiredFrom"], "0001-01-02")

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
