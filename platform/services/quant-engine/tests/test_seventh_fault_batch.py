"""Rules of GF-M04, GF-M09, GF-M12, GF-M15 and GF-M16 that no quant-engine test checked before (#1236).

The faults are in ci/financial-faults, in the file for each model. Expected values are worked out by hand.
"""
from fractions import Fraction as F
import math
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.claim_anomaly import check_split_leakage, evaluate_screening, screen_claims
from gefi_quant.kyb_graph import analyse_kyb_graph, evaluate_entity_matching
from gefi_quant.tax_residency import classify_tax_residency, evaluate_residency_cases
from gefi_quant.vendor_risk import assess_vendors, replay_incidents
from gefi_quant.yield_curve import curve_snapshot, discount, parse_curve, rolling_forecast
from test_claim_anomaly import FULL, config as claims, image
from test_kyb_graph import config as kyb, edge, rec, rules
from test_tax_residency import DUAL, config as residency, fact, rule_set, stay
from test_vendor_risk import by_id, config as vendors, fr, inc, replay_config
from test_yield_curve import curve, rolling, snapshot_config


class Base(unittest.TestCase):
    def refused(self, code, run, *args):
        with self.assertRaises(NumericalError) as raised:
            run(*args)
        self.assertEqual(raised.exception.code, code)


class Curves(Base):
    def test_refusals(self):
        self.refused("NONPOSITIVE_DISCOUNT_BASE", parse_curve, curve(["-20", "-20"], tenors=(12, 60), compounding="simple"))  # 1 - 0.2 * 5 = 0
        self.refused("NONPOSITIVE_DISCOUNT_BASE", discount, F(-1), 12, "annual")
        self.refused("INVALID_PERIOD", parse_curve, {**curve(["4", "5"]), "period": "2024-13"})
        self.refused("DECIMAL_RANGE", parse_curve, curve(["-20.5", "5"]))

    def test_curvature_is_the_slope_loading_less_the_decay(self):
        slope = lambda m: (1 - math.exp(-0.0609 * m)) / (0.0609 * m)
        tenors = (3, 12, 24, 60, 120, 360)  # level 5, slope -2, curvature 1
        rates = [f"{5 - 2 * slope(m) + slope(m) - math.exp(-0.0609 * m):.13f}" for m in tenors]
        fitted = curve_snapshot({**snapshot_config(), "curve": curve(rates, tenors=tenors)})["nelsonSiegel"]
        for name, value in (("level", 5), ("slope", -2), ("curvature", 1)):
            self.assertAlmostEqual(float(fitted[name]), value, places=8)

    def test_the_convention_stays_the_same(self):
        for change in (lambda x: x.update(constructionVersion="zero-v2"), lambda x: x["points"][3].update(tenorMonths=121)):
            c = rolling(); change(c["curves"][2])
            self.refused("CURVE_CONVENTION_CHANGE", rolling_forecast, c)


class CurveForecasts(Base):
    def run_levels(self, levels, **changes):
        """Flat curves, so every tenor and the level factor are the same number."""
        c = rolling(n=len(levels)); c.update({"minHistory": 2, **changes})
        for made, level in zip(c["curves"], levels):
            for p in made["points"]:
                p["rate"] = str(level)
        r = rolling_forecast(c)
        return r, r["byTenor"]["12"]

    def test_a_two_month_forecast_learns_from_two_month_changes(self):
        # Every value is one more than the value two months before. The one-month changes are +9 and -8.
        cells = self.run_levels([1, 10, 2, 11, 3, 12, 4, 13], horizonMonths=2, minHistory=5)[1]
        self.assertEqual((float(cells["modelRmseBp"]), float(cells["unchangedRmseBp"])), (0, 100))

    def test_intervals(self):
        # Too few pairs for a model, so each forecast is the last value. Errors: 1, then 1.
        coverage = lambda *a, **k: (lambda x: (x["intervalCoverage"], x["intervalOrigins"]))(self.run_levels(*a, **k)[1])
        number, count = coverage([5, 5, 6, 7])
        self.assertEqual((float(number), count), (1, 1))                                    # equal to the width is covered
        self.assertEqual(coverage([5, 5, 6, 7], intervalLevel="0.9"), (None, 0))           # one error cannot support 90%
        # Errors 0, 1, 0.5. The widths are 0, then the second of (0, 1), since ceil(0.5 * 3) = 2.
        number, count = coverage([5, 5, 5, 6, "6.5"])
        self.assertEqual((float(number), count), (0.5, 2))

    def test_an_interval_uses_only_errors_already_known(self):
        # Two months ahead, errors 1, 0, 1. At the third origin only the first outcome is known.
        cells = self.run_levels([5, 5, 5, 6, 5, 7], horizonMonths=2)[1]
        self.assertEqual((float(cells["intervalCoverage"]), cells["intervalOrigins"]), (1, 1))


class Vendors(Base):
    def assess(self, change):
        c = vendors(); change(c)
        return assess_vendors(c)

    def test_refusals(self):
        for code, change in (("WEIGHT_RANGE", lambda c: c["ruleSet"]["weights"].update(financial="-1")),
                             ("CHANGE_DELTA_RANGE", lambda c: c["ruleSet"].update(materialChangeDelta="0")),
                             ("INVALID_NAME", lambda c: c["vendors"][0].update(legalName=" ")),
                             ("NEGATIVE_DOMAIN", lambda c: c["vendors"][0].update(annualSpendMinor="-1")),
                             ("DUPLICATE_INCIDENT_ID", lambda c: c["incidents"].append(c["incidents"][0])),
                             ("DUPLICATE_PRIOR", lambda c: c["priorAssessments"].append(c["priorAssessments"][0]))):
            self.refused(code, self.assess, change)

    def test_identity_groups(self):
        def suffixes(c):
            c["vendors"][1].update(legalName="Co", country="US"); c["vendors"][2].update(legalName="Inc")
        self.assertNotIn(["V2", "V3"], [m["vendorIds"] for m in self.assess(suffixes)["mergeCandidates"]])
        abroad = self.assess(lambda c: c["vendors"][3].update(country="CA"))["mergeCandidates"]
        self.assertEqual([(m["matchedOn"], m["conflict"]) for m in abroad], [("taxId", "conflicting_countries")])

    def test_records_of_the_day_count(self):
        def today(c):
            c["evidence"][0]["observedOn"] = c["incidents"][1]["reportedOn"] = c["asOf"]
        v1 = by_id(self.assess(today))["V1"]
        self.assertEqual((v1["evidenceFreshness"]["financial"]["ageDays"], v1["incidentCounts"]), (0, {"material": 1, "minor": 1}))

    def test_incident_window_and_limit(self):
        for day, counted in (("2026-09-02", 0), ("2026-09-03", 1)):  # 90 days before 1 December is 2 September
            r = self.assess(lambda c: c.update(incidents=[inc("I", "V3", day, day, "material")]))
            self.assertEqual(by_id(r)["V3"]["incidentCounts"]["material"], counted)
        r = self.assess(lambda c: c.update(incidents=[inc(f"I{i}", "V3", "2026-11-01", "2026-11-01", "material") for i in range(3)]))
        self.assertEqual(fr(by_id(r)["V3"]["components"]["operational"]["score"]), 1)  # three at 0.5

    def test_a_change_of_a_tenth_either_way_opens_a_case(self):
        for prior in ("0.4", "0.6"):  # the new score is 0.5
            r = self.assess(lambda c: c["priorAssessments"][0].update(compositeScore=prior))
            self.assertIn("V1", [case["vendorId"] for case in r["materialChangeCases"]], prior)


class VendorReplay(Base):
    def replay(self, checkpoints, *incidents, horizon=30):
        return replay_incidents({**replay_config(), "checkpoints": checkpoints, "horizonDays": horizon, "incidents": list(incidents)})

    def material(self, day, checkpoints, horizon=30):
        """One material incident at vendor A, which has an alert at every checkpoint."""
        return self.replay(checkpoints, inc("X", "A", day, day, "material"), horizon=horizon)["policies"]["model"]

    def test_checkpoints_increase(self):
        self.refused("CHECKPOINT_ORDER", self.replay, ["2026-01-01", "2026-01-01"])

    def test_the_baseline_does_not_know_an_unreported_incident(self):
        r = self.replay(["2026-01-01", "2026-02-01"], inc("X", "A", "2026-01-20", "2026-02-05", "material"))
        self.assertEqual(r["perCheckpoint"][1]["alerts"]["incident_history_baseline"], [])

    def test_the_days_at_each_end(self):
        self.assertEqual(self.material("2026-01-31", ["2026-01-01"])["truePositiveAlerts"], 1)  # 30 days later
        self.assertEqual(self.material("2026-01-01", ["2026-01-01"])["materialIncidents"], 0)   # not after the first checkpoint
        r = self.material("2026-02-01", ["2026-01-01", "2026-02-01"], horizon=10)                # the alert comes on the day
        self.assertEqual((r["alerts"], r["truePositiveAlerts"], r["missedMaterialIncidents"], r["incidents"][0]["reactiveDetectionDelayDays"]), (2, 0, 1, 0))

    def test_the_lead_starts_at_the_first_alert(self):
        r = self.material("2026-01-21", ["2026-01-01", "2026-01-11"])
        self.assertEqual(r["incidents"][0]["leadDays"], 20)


class Claims(Base):
    def screen(self, change):
        c = claims(); change({x["id"]: x for x in c["claims"] + c["images"]}, c)
        return screen_claims(c)

    def test_times_at_each_limit(self):
        self.screen(lambda x, c: x["C1"].update(lossDate="2026-05-02"))                    # reported on its day
        r = self.screen(lambda x, c: x["C5"].update(reportedAt=c["asOf"]))
        self.assertEqual(r["admission"]["withheldClaimIds"], [])
        r = self.screen(lambda x, c: x["I8"].update(uploadedAt=c["asOf"]))
        self.assertEqual(r["admission"]["withheldImageIds"], ["I7"])
        r = self.screen(lambda x, c: x["I1"].update(uploadedAt="2026-05-02T10:00:00Z", captureTimestamp="2026-05-02T10:00:00Z", modifiedAt="2026-05-02T10:00:00Z"))
        self.assertEqual((r["reasonCounts"]["capture_after_upload"], r["reasonCounts"]["edited_after_report"]), (0, 1))  # the edit is of I3

    def test_values_at_each_limit(self):
        r = self.screen(lambda x, c: x["I4"].update(byteSize=20_000_000))
        self.assertEqual(r["abstentionCounts"]["image_size_limit"], 1)  # only I5, of 30 MB
        r = self.screen(lambda x, c: x["C3"].update(amountMinor="360000"))  # three times the middle peer, 120,000
        self.assertEqual(r["reasonCounts"]["amount_outlier"], 0)

    def test_the_queue_counts_kinds_of_reason(self):
        def change(x, c):
            x["I3"].update(perceptualHash=FULL, captureTimestamp="2026-06-05T10:00:00Z", modifiedAt=None)
            c["images"] += [image("I9", "C1", FULL, "2026-05-02T11:00:00Z", "2026-05-01T12:00:00Z", None),
                            image("J1", "C6", "0f0f0f0f0f0f0f0f", "2026-06-11T10:00:00Z", "2026-06-09T10:00:00Z", "2026-06-12T10:00:00Z")]
        first, *rest = self.screen(change)["referralQueue"]
        self.assertEqual((first["claimId"], len(first["reasons"])), ("C6", 2))                       # two kinds
        self.assertEqual(next(len(q["reasons"]) for q in rest if q["claimId"] == "C1"), 4)          # four of one kind

    def test_a_shared_device_or_claimant_alone_is_leakage(self):
        row = lambda i, who, device, h, part: {"id": i, "claimantId": who, "deviceId": device, "perceptualHash": h, "partition": part}
        for who, device, status in (("P1", "D2", "leakage_detected"), ("P2", "D1", "leakage_detected"), ("P2", "D2", "clean")):
            r = check_split_leakage({"images": [row("A", "P1", "D1", FULL, "train"), row("B", who, device, "0" * 16, "test")],
                                     "hashBits": 64, "nearDuplicateThreshold": 4, "requestedAssurance": "none"})
            self.assertEqual(r["status"], status)

    def test_labels(self):
        case = lambda *pairs: {"id": "K", "input": claims(), "claimLabels": {}, "reusePairs": list(pairs)}
        run = lambda *cases: evaluate_screening({"cases": list(cases), "requestedAssurance": "none"})
        self.refused("DUPLICATE_CASE_ID", run, case(), case())
        self.refused("INVALID_REUSE_PAIR", run, case(["I1", "I1"]))
        self.refused("DUPLICATE_REUSE_PAIR", run, case(["I1", "I2"], ["I2", "I1"]))
        found = run(case(["I1", "I2"]))["retrieval"]  # I3 is close to both, and has no label
        self.assertEqual([found[k]["unlabelledDetections"] for k in ("rules", "exact_hash_baseline")], [2, 0])


class Residency(Base):
    def test_rule_sets(self):
        r = classify_tax_residency(residency(DUAL, rule_sets=[rule_set(start="2027-02-01", end="2027-02-01", treaty=False)]))
        self.assertEqual(r["outcome"], "dual_resident")  # in force on the one day asked about
        twice = rule_set(); twice["dayCountTests"].append(dict(twice["dayCountTests"][0]))
        self.refused("DAY_COUNT_TESTS", classify_tax_residency, residency(DUAL, rule_sets=[twice]))

    def test_facts(self):
        self.refused("DUPLICATE_FACT_ID", classify_tax_residency, residency([DUAL[0], {**DUAL[1], "id": "s1"}]))
        r = classify_tax_residency(residency(DUAL, ph=fact("ph", ["BB"], recorded="2027-02-01")))  # recorded on the day
        self.assertEqual((r["residentJurisdiction"], r["withheldFactIds"]), ("BB", []))

    def test_separate_gaps_and_a_stay_of_one_day(self):
        stays = [stay("a", "AA", "2026-01-01", "2026-06-20"), stay("b", "BB", "2026-07-01", "2026-07-01"), stay("c", "BB", "2026-07-15", "2026-12-31")]
        r = classify_tax_residency(residency(stays))
        self.assertEqual(r["missingFacts"][0]["unaccountedRanges"], [{"start": "2026-06-21", "end": "2026-06-30"}, {"start": "2026-07-02", "end": "2026-07-14"}])
        self.assertEqual(r["unaccountedDays"], 23)

    def test_the_insufficient_rate_counts_answers_not_labels(self):
        k = residency(DUAL)
        c = {"ruleSets": [rule_set()], "requestedAssurance": "none",
             "cases": [{**{f: k[f] for f in ("asOfDate", "period", "ruleSetRef", "facts")}, "id": "c", "expected": {"outcome": "resident", "residentJurisdiction": "AA"}}]}
        self.assertEqual(fr(evaluate_residency_cases(c)["insufficientInformationRate"]), 1)  # no home was given


class Ownership(Base):
    def matches(self, *records):
        r = analyse_kyb_graph(kyb([rec("S", "Subject"), *records], []))
        return {m["recordA"] + m["recordB"]: (m["decision"], m["mergeOutcome"]) for m in r["matchCandidates"]}

    def test_scores_at_each_threshold(self):
        self.assertEqual(self.matches(rec("A", "One Two Three Four"), rec("B", "One Two Three Four Five")), {"AB": ("merge", "merged")})  # 4 of 5
        self.assertEqual(self.matches(rec("A", "One Two"), rec("B", "One")), {"AB": ("review", "not_merged")})                          # 1 of 2

    def test_merge_order(self):
        refused = ("merge", "refused_transitive_identifier_conflict")
        got = self.matches(rec("A", "Red", reg="R1", rid="1"), rec("B", "Red", reg="R2", rid="9"),
                           rec("C", "Blue", reg="R2", rid="9"), rec("D", "Blue", reg="R1", rid="2"))
        self.assertEqual((got["BC"], got["AB"], got["CD"]), (("merge", "merged"), ("merge", "merged"), refused))  # numbers first
        got = self.matches(rec("A", "One Two Three Four", reg="R1", rid="1"), rec("B", "One Two Three Four Five"),
                           rec("C", "One Two Three Four Five", reg="R1", rid="2"))
        self.assertEqual((got["BC"], got["AB"]), (("merge", "merged"), refused))                                    # then the closer name
        got = self.matches(rec("A", "Red"), rec("B", "Red", reg="R1", rid="1"), rec("C", "Red", reg="R1", rid="2"))
        self.assertEqual((got["AB"], got["AC"]), (("merge", "merged"), refused))                                    # A now has B's number

    def test_days_and_shares_at_the_limit(self):
        c = kyb(); c["ownershipEdges"][0]["observedDate"] = c["beneficialOwnerPolicy"]["effectiveFrom"] = c["informationCutoff"]
        self.assertEqual(analyse_kyb_graph(c)["withheld"]["edgeCount"], 0)
        c["ownershipEdges"][0]["share"] = "0"
        self.refused("SHARE_RANGE", analyse_kyb_graph, c)

    def test_control_of_another_group_is_not_listed(self):
        c = kyb(); c["records"].append(rec("X", "Elsewhere"))
        c["ownershipEdges"] += [edge("k1", "P1", "X", None, kind="control"), edge("k2", "P1", "H1", None, kind="control")]
        self.assertEqual([k["edgeId"] for k in analyse_kyb_graph(c)["controlIndicators"]], ["k2"])

    def test_matching_labels(self):
        def run(*labels):
            return evaluate_entity_matching({"informationCutoff": "2026-06-30", "matchRules": rules(), "requestedAssurance": "none",
                                             "records": [rec("A", "Red"), rec("B", "Red", kind="person")],
                                             "labels": [{"recordId": i, "entityLabel": name, "labelledDate": "2026-06-30"} for i, name in labels]})
        r = run(("A", "a"), ("B", "b"))  # labelled on the day; a person and a company of one name
        self.assertEqual((r["evaluatedRecordIds"], r["baseline"]["falsePositives"]), (["A", "B"], []))
        self.refused("DUPLICATE_LABEL", run, ("A", "a"), ("A", "a"), ("B", "b"))
        self.refused("EVALUATION_TOO_SMALL", run, ("A", "a"))


if __name__ == "__main__":
    unittest.main()
