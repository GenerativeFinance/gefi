"""tax-residency-1.1.0 (#129): presence outside the declared jurisdictions is reported, and nothing else moves.

1.1.0 adds one field to classify_tax_residency. These tests hold that every 1.0.0 output is unchanged apart
from modelVersion, rules and that field, on the declared example, all 36 boundary-matrix cases and the
undeclared-jurisdiction fixtures, and pin the field by hand on small synthetic cases.

Synthetic placeholders AA/BB/CC only; not real states, rules or treaties. Not tax advice.
"""
import copy
from datetime import date, timedelta
from hashlib import sha256
import json
from pathlib import Path
import random
import unittest
from unittest import mock

from jsonschema import Draft202012Validator, FormatChecker

import build_tax_residency_110_declaration as build
from gefi_quant import tax_residency as v100, tax_residency_110 as v110
from gefi_quant.cash import NumericalError

ENGINE = Path(__file__).resolve().parents[1]
PLATFORM = ENGINE.parents[1]
DECLARED_100 = json.loads((ENGINE / "declarations/tax-residency-1.0.0.json").read_text())
EXAMPLE = json.loads((ENGINE / "declarations/tax-residency-1.0.0-example.json").read_text())
MATRIX = json.loads((PLATFORM / "evaluation/fixtures/gfm16-boundary-matrix-v1.json").read_text())["cases"]
FIELD = "presenceOutsideDeclaredJurisdictions"


def rule_set(version="v1", start="2020-01-01", end=None, second="BB", partial=True):
    return {"id": "SYN", "version": version, "effectiveFrom": start, "effectiveTo": end, "jurisdictions": ["AA", second],
            "dayCountTests": [{"jurisdiction": "AA", "thresholdDays": 183}, {"jurisdiction": second, "thresholdDays": 183}],
            "partialDaysCount": partial, "treatyTieBreaker": True, "tieBreakerOrder": list(v100.TIE_BREAKERS)}


def stay(sid, jurisdiction, arrival, departure, recorded="2027-01-15"):
    return {"id": sid, "jurisdiction": jurisdiction, "arrival": arrival, "departure": departure,
            "sourceId": "travel-log", "recordedDate": recorded}


def config(stays, as_of="2027-01-20", rule_sets=None):
    return {"asOfDate": as_of, "period": {"start": "2026-01-01", "end": "2026-12-31"},
            "ruleSets": rule_sets or [rule_set()], "ruleSetRef": {"id": "SYN", "version": "v1"},
            "facts": {"presence": stays, "permanentHome": None, "centreOfVitalInterests": None,
                      "habitualAbode": None, "nationality": None},
            "requestedAssurance": "none"}


def both(c):
    return v100.classify_tax_residency(copy.deepcopy(c)), v110.classify_tax_residency(copy.deepcopy(c))


class TaxResidency110Tests(unittest.TestCase):
    def assertOnlyAdds(self, old, new):
        self.assertEqual((old["modelVersion"], new["modelVersion"]), ("tax-residency-1.0.0", "tax-residency-1.1.0"))
        keep = lambda r: {k: v for k, v in r.items() if k not in ("modelVersion", "rules", FIELD)}  # noqa: E731
        self.assertEqual(keep(old), keep(new))
        self.assertEqual({k: v for k, v in new["rules"].items() if k != "undeclaredPresence"}, old["rules"])

    def test_historical_version_is_untouched(self):
        self.assertEqual(sha256((ENGINE / "gefi_quant/tax_residency.py").read_bytes()).hexdigest(),
                         DECLARED_100["producer"]["sha256"])

    def test_every_declared_and_matrix_input_keeps_its_1_0_0_result(self):
        cases = [("example", EXAMPLE["input"]), ("refusal", EXAMPLE["refusal"]["input"])]
        cases += [(c["id"], c["input"]) for c in MATRIX]
        kinds = {"refused": 0, "present": 0, "none": 0}
        for name, c in cases:
            with self.subTest(case=name):
                try:
                    old = v100.classify_tax_residency(copy.deepcopy(c))
                except NumericalError as error:
                    with self.assertRaises(NumericalError) as raised:
                        v110.classify_tax_residency(copy.deepcopy(c))
                    self.assertEqual(raised.exception.args, error.args)
                    kinds["refused"] += 1
                    continue
                new = v110.classify_tax_residency(copy.deepcopy(c))
                if old["computationStatus"] == "blocked":
                    self.assertEqual({**old, "modelVersion": v110.VERSION}, new)
                    continue
                kinds[new[FIELD]["status"]] += 1
                self.assertOnlyAdds(old, new)
                # The field is exactly the in-period stays 1.0.0 lists but no day-count step reads.
                listed = {s for row in new[FIELD]["jurisdictions"] for s in row["stayIds"]}
                declared_used = {s for t in old["trace"] if t["step"].startswith("day_count:") for s in t["factsUsed"]}
                self.assertEqual(listed, set(old["staysInPeriod"]) - declared_used)
        # The frozen matrix: 10 refusals; 19 computed cases hold undeclared presence, 9 hold none.
        self.assertEqual(kinds, {"refused": 10, "present": 19, "none": 9})

    def test_presence_in_an_undeclared_jurisdiction_is_named_and_counted_by_hand(self):
        # AA 1 Jan..31 Mar (90 days); CC 1 Apr..31 Jul (122 days); DD 1 Aug..31 Dec (153 days). Declared: AA, BB.
        c = config([stay("s1", "AA", "2026-01-01", "2026-03-31"), stay("s2", "CC", "2026-04-01", "2026-07-31"),
                    stay("s3", "DD", "2026-08-01", "2026-12-31")])
        old, new = both(c)
        self.assertOnlyAdds(old, new)
        self.assertEqual(new["outcome"], "not_resident_in_declared_jurisdictions")
        self.assertEqual(new[FIELD], {
            "status": "present", "coveredDays": 275, "countedTowardsResidence": False, "assessed": False,
            "jurisdictions": [
                {"jurisdiction": "CC", "stayIds": ["s2"], "coveredDays": 122,
                 "coveredRanges": [{"start": "2026-04-01", "end": "2026-07-31"}]},
                {"jurisdiction": "DD", "stayIds": ["s3"], "coveredDays": 153,
                 "coveredRanges": [{"start": "2026-08-01", "end": "2026-12-31"}]}]})
        self.assertEqual(new["periodDays"] - new["unaccountedDays"] - 90, new[FIELD]["coveredDays"])

    def test_no_undeclared_presence_is_an_explicit_none(self):
        _, new = both(config([stay("s1", "AA", "2026-01-01", "2026-12-31")]))
        self.assertEqual(new[FIELD], {"status": "none", "jurisdictions": [], "coveredDays": 0,
                                      "countedTowardsResidence": False, "assessed": False})

    def test_only_period_days_point_in_time_stays_and_inclusive_travel_days(self):
        stays = [stay("s0", "CC", "2025-12-20", "2026-01-10"),           # 10 days inside the period
                 stay("s1", "AA", "2026-01-10", "2026-06-30"),           # shares 10 Jan with s0
                 stay("s2", "CC", "2026-06-30", "2026-07-02"),           # shares 30 Jun with s1; 3 days
                 stay("s3", "EE", "2026-08-01", "2026-08-31", recorded="2027-02-01"),  # recorded after asOfDate
                 stay("s4", "CC", "2027-01-01", "2027-01-05")]           # outside the period
        old, new = both(config(stays))
        self.assertOnlyAdds(old, new)
        self.assertEqual(new["withheldFactIds"], ["s3"])
        self.assertEqual(new[FIELD]["jurisdictions"], [
            {"jurisdiction": "CC", "stayIds": ["s0", "s2"], "coveredDays": 13,
             "coveredRanges": [{"start": "2026-01-01", "end": "2026-01-10"}, {"start": "2026-06-30", "end": "2026-07-02"}]}])
        # Partial days counted or not, the field counts arrival..departure inclusive, as unaccountedDays does.
        _, strict = both(config(stays, rule_sets=[rule_set(partial=False)]))
        self.assertEqual(strict[FIELD], new[FIELD])

    def test_the_revision_that_declares_the_jurisdiction_moves_it_out_of_the_field(self):
        stays = [stay("s1", "AA", "2026-01-01", "2026-03-31"), stay("s2", "CC", "2026-04-01", "2026-12-31")]
        sets = [rule_set("v1", "2020-01-01", "2027-01-31"), rule_set("v2", "2027-02-01", None, second="CC")]
        v1 = v110.classify_tax_residency(config(stays, rule_sets=copy.deepcopy(sets)))
        later = config(stays, as_of="2027-02-10", rule_sets=copy.deepcopy(sets))
        later["ruleSetRef"]["version"] = "v2"
        v2 = v110.classify_tax_residency(later)
        self.assertEqual([r["jurisdiction"] for r in v1[FIELD]["jurisdictions"]], ["CC"])
        self.assertEqual((v2["outcome"], v2["residentJurisdiction"], v2[FIELD]["status"]), ("resident", "CC", "none"))

    def test_refusals_blocked_evaluation_and_no_mutation(self):
        c = config([stay("s1", "AA", "2026-01-01", "2026-12-31")])
        frozen = copy.deepcopy(c)
        v110.classify_tax_residency(c)
        self.assertEqual(c, frozen)
        blocked = v110.classify_tax_residency(dict(copy.deepcopy(c), requestedAssurance="proof_required"))
        self.assertEqual((blocked["modelVersion"], blocked["computationStatus"], blocked["code"]),
                         ("tax-residency-1.1.0", "blocked", "UNSUPPORTED_CAPABILITY"))
        for bad in ({k: v for k, v in c.items() if k != "requestedAssurance"}, dict(c, ruleSetRef={"id": "X", "version": "v"})):
            with self.subTest(bad=sorted(bad)):
                with self.assertRaises(NumericalError) as a:
                    v100.classify_tax_residency(copy.deepcopy(bad))
                with self.assertRaises(NumericalError) as b:
                    v110.classify_tax_residency(copy.deepcopy(bad))
                self.assertEqual(a.exception.args, b.exception.args)
        cases = {"ruleSets": [rule_set()], "requestedAssurance": "none",
                 "cases": [{"id": "k1", "asOfDate": "2027-01-20", "period": c["period"], "ruleSetRef": c["ruleSetRef"],
                            "facts": c["facts"], "expected": {"outcome": "resident", "residentJurisdiction": "AA"}}]}
        old, new = v100.evaluate_residency_cases(copy.deepcopy(cases)), v110.evaluate_residency_cases(copy.deepcopy(cases))
        self.assertEqual(new["modelVersion"], "tax-residency-1.1.0")
        self.assertEqual({k: v for k, v in old.items() if k not in ("modelVersion", "rules")},
                         {k: v for k, v in new.items() if k not in ("modelVersion", "rules")})
        blocked_eval = v110.evaluate_residency_cases(dict(cases, requestedAssurance="proof_required"))
        self.assertEqual((blocked_eval["modelVersion"], blocked_eval["computationStatus"]), ("tax-residency-1.1.0", "blocked"))
        with self.assertRaises(NumericalError) as raised:
            v110.evaluate_residency_cases({k: v for k, v in cases.items() if k != "requestedAssurance"})
        self.assertEqual(raised.exception.args[0], "INPUT_FIELDS: residencyEvaluation")

    def test_a_stay_at_the_ends_of_the_calendar_is_refused_or_counted_but_never_overflows(self):
        def ask(period, arrival, departure, partial=False, jurisdiction="AA"):
            c = config([stay("s1", jurisdiction, arrival, departure, recorded="0001-01-01")], as_of="9999-12-31",
                       rule_sets=[rule_set(start="0001-01-01", partial=partial)])
            c["period"] = {"start": period[0], "end": period[1]}
            return c

        last, first = ("9999-12-01", "9999-12-31"), ("0001-01-01", "0001-01-31")
        schema = json.loads((ENGINE / "declarations/tax-residency-1.1.0.json").read_text())["inputSchema"]
        for period, arrival, departure in ((last, "9999-12-31", "9999-12-31"), (first, "0001-01-01", "0001-01-01")):
            c = ask(period, arrival, departure)
            cases = {"ruleSets": c["ruleSets"], "requestedAssurance": "none",
                     "cases": [{"id": "k1", "asOfDate": c["asOfDate"], "period": c["period"], "ruleSetRef": c["ruleSetRef"],
                                "facts": c["facts"], "expected": {"outcome": "resident", "residentJurisdiction": "AA"}}]}
            with self.subTest(arrival=arrival):
                self.assertTrue(Draft202012Validator(schema, format_checker=FormatChecker()).is_valid(c))
                for entry, value in ((v110.classify_tax_residency, c), (v110.evaluate_residency_cases, cases)):
                    with self.assertRaises(NumericalError) as raised:
                        entry(copy.deepcopy(value))
                    self.assertEqual((raised.exception.code, raised.exception.field), ("DATE_RANGE", "facts.presence"))
                # The retained 1.0.0 is unchanged, and counting partial days needs no neighbouring day: 1 of 31 days.
                with self.assertRaises(OverflowError):
                    v100.classify_tax_residency(copy.deepcopy(c))
                counted = v110.classify_tax_residency(ask(period, arrival, departure, partial=True))
                self.assertEqual((counted["trace"][0]["countedDays"], counted["unaccountedDays"]), (1, 30))
                # Undeclared presence enters no day-count test, so it is still reported.
                listed = v110.classify_tax_residency(ask(period, arrival, departure, jurisdiction="CC"))
                self.assertEqual(listed[FIELD]["coveredDays"], 1)
        # A longer stay that only touches the last or first day has both neighbours: 29 of its 31 days lie strictly inside.
        for period in (last, first):
            out = v110.classify_tax_residency(ask(period, *period))
            self.assertEqual(out["trace"][0]["countedDays"], 29)

    def test_a_long_stay_is_cut_to_the_period_and_changes_no_value(self):
        rng, sizes = random.Random(129), []
        listed = v100._dates

        def dates(a, b):
            sizes.append((b - a).days)
            return listed(a, b)

        def ask(stays, partial):
            c = config(stays, as_of="9999-12-31", rule_sets=[rule_set(start="0001-01-01", partial=partial)])
            c["period"] = {"start": "2028-01-01", "end": "2028-12-31"}
            return c
        for i in range(150):
            # Stays before, across, inside and after the period, sharing travel days now and then.
            edges = sorted(rng.sample(range(-420, 800), 8))
            stays = [stay(f"s{k}", rng.choice(("AA", "BB", "CC")), *((date(2028, 1, 1) + timedelta(days=d)).isoformat()
                          for d in (edges[k], edges[k + 1]))) for k in rng.sample(range(7), 5)]
            c = ask(stays, partial=bool(i % 2))
            self.assertOnlyAdds(*both(c))
        far = ask([stay("s1", "CC", "0001-01-01", "2028-02-01"), stay("s2", "AA", "2028-02-01", "9999-12-31")], False)
        cases = {"ruleSets": far["ruleSets"], "requestedAssurance": "none",
                 "cases": [{"id": "k1", "asOfDate": far["asOfDate"], "period": far["period"], "ruleSetRef": far["ruleSetRef"],
                            "facts": far["facts"], "expected": {"outcome": "resident", "residentJurisdiction": "AA"}}]}
        with mock.patch.object(v100, "_dates", dates):
            out = v110.classify_tax_residency(copy.deepcopy(far))
            scored = v110.evaluate_residency_cases(copy.deepcopy(cases))
        self.assertLessEqual(max(sizes), 367)
        # 2 February to 31 December 2028 is 334 days; 1 January to 1 February is 32.
        self.assertEqual((out["trace"][0]["countedDays"], out[FIELD]["coveredDays"], out["unaccountedDays"]), (334, 32, 0))
        self.assertEqual(scored["cases"][0]["predicted"]["outcome"], out["outcome"])
        overlap = ask([stay("s1", "AA", "2020-01-01", "2021-01-01"), stay("s2", "BB", "2020-06-01", "2020-07-01")], True)
        with self.assertRaises(NumericalError) as raised:
            v110.classify_tax_residency(overlap)
        self.assertEqual(raised.exception.code, "OVERLAPPING_STAYS")

    def test_declaration_is_rebuilt_and_describes_live_output(self):
        declared, example = build.declaration()
        stored = json.loads((ENGINE / "declarations/tax-residency-1.1.0.json").read_text())
        self.assertEqual(stored, json.loads(json.dumps(declared)))
        self.assertEqual(json.loads((ENGINE / "declarations/tax-residency-1.1.0-example.json").read_text()),
                         json.loads(json.dumps(example)))
        self.assertEqual((stored["producer"]["module"], stored["evidence"]["revised"]["experimentStatus"]),
                         ("gefi_quant.tax_residency_110", "not_run"))
        for pinned in [stored["producer"], *stored["producer"]["dependencies"]]:
            self.assertEqual(sha256((PLATFORM / pinned["path"]).read_bytes()).hexdigest(), pinned["sha256"])
        check = lambda schema, value: [e.message[:200] for e in  # noqa: E731
                                       Draft202012Validator(schema, format_checker=FormatChecker()).iter_errors(value)]
        inputs = [EXAMPLE["input"], *(c["input"] for c in MATRIX),
                  config([stay("s1", "AA", "2026-01-01", "2026-03-31"), stay("s2", "CC", "2026-04-01", "2026-12-31")])]
        for c in inputs:
            try:
                out = v110.classify_tax_residency(copy.deepcopy(c))
            except NumericalError:
                continue
            self.assertEqual(check(stored["inputSchema"], c), [])
            self.assertEqual(check(stored["outputSchema"], out), [])
        blocked = v110.classify_tax_residency(dict(copy.deepcopy(EXAMPLE["input"]), requestedAssurance="proof_required"))
        self.assertEqual(check(stored["outputSchema"], blocked), [])
        entry, = stored["additionalEntries"]
        self.assertEqual(entry["entry"], "gefi_quant.tax_residency_110.evaluate_residency_cases")
        cases = {"ruleSets": EXAMPLE["input"]["ruleSets"], "requestedAssurance": "none",
                 "cases": [{"id": "k1", "asOfDate": EXAMPLE["input"]["asOfDate"], "period": EXAMPLE["input"]["period"],
                            "ruleSetRef": EXAMPLE["input"]["ruleSetRef"], "facts": EXAMPLE["input"]["facts"],
                            "expected": {"outcome": example["output"]["outcome"],
                                         "residentJurisdiction": example["output"]["residentJurisdiction"]}}]}
        self.assertEqual(check(entry["inputSchema"], cases), [])
        self.assertEqual(check(entry["outputSchema"], v110.evaluate_residency_cases(copy.deepcopy(cases))), [])


if __name__ == "__main__":
    unittest.main()
