"""GF-M16 (#129): residence scope, unknown jurisdictions and the 1.0.0 -> 1.1.0 successor.

The residence scope of an indication is exactly the two jurisdictions the selected, effective rule set
declares. These tests hold, for tax-residency-1.0.0 and its successor 1.1.0 side by side:
- an unknown (undeclared) jurisdiction named in a tie-breaker fact, a day-count test or the rule-set
  reference is refused with the same code and field by both versions, never read or guessed;
- presence in an unknown jurisdiction is never counted towards residence by either version, but it
  does account for period days; where that changes the outcome (insufficient_information becomes
  not_resident_in_declared_jurisdictions) 1.0.0 shows it nowhere, while 1.1.0 names it, and that field
  is the only difference;
- scope matching is exact: a jurisdiction code differing only in case is another jurisdiction;
- a successor rule-set version that declares the jurisdiction is never applied before it is effective,
  and the earlier version is not silently used for it.

Synthetic placeholders AA/BB/CC only; not real states, rules or treaties. Not tax advice; reportability
stays not_assessed.
"""
import copy
import unittest

from gefi_quant import tax_residency as v100, tax_residency_110 as v110
from gefi_quant.cash import NumericalError

FIELD = "presenceOutsideDeclaredJurisdictions"


def rule_set(version="v1", start="2020-01-01", end=None, second="BB"):
    return {"id": "SCOPE", "version": version, "effectiveFrom": start, "effectiveTo": end, "jurisdictions": ["AA", second],
            "dayCountTests": [{"jurisdiction": "AA", "thresholdDays": 183}, {"jurisdiction": second, "thresholdDays": 183}],
            "partialDaysCount": True, "treatyTieBreaker": True, "tieBreakerOrder": list(v100.TIE_BREAKERS)}


def stay(sid, jurisdiction, arrival, departure):
    return {"id": sid, "jurisdiction": jurisdiction, "arrival": arrival, "departure": departure,
            "sourceId": "travel-log", "recordedDate": "2027-01-15"}


def fact(fid, value):
    return {"id": fid, "value": value, "sourceId": "questionnaire", "recordedDate": "2027-01-15"}


# 183 days in AA and 183 in BB (2 Jul shared): both day-count tests met, so the tie-breaker stage is reached.
DUAL = [stay("d1", "AA", "2026-01-01", "2026-07-02"), stay("d2", "BB", "2026-07-02", "2026-12-31")]


def config(stays, as_of="2027-01-20", rule_sets=None, ref="v1", **ties):
    facts = {"presence": stays, "permanentHome": None, "centreOfVitalInterests": None, "habitualAbode": None,
             "nationality": None}
    facts.update(ties)
    return {"asOfDate": as_of, "period": {"start": "2026-01-01", "end": "2026-12-31"},
            "ruleSets": rule_sets or [rule_set()], "ruleSetRef": {"id": "SCOPE", "version": ref}, "facts": facts,
            "requestedAssurance": "none"}


def refusal(module, c):
    try:
        module.classify_tax_residency(copy.deepcopy(c))
    except NumericalError as error:
        return error.code, error.field
    return None


class ResidenceScope110Tests(unittest.TestCase):
    def test_an_unknown_jurisdiction_is_refused_identically_by_both_versions(self):
        def three(c):
            c["ruleSets"][0]["jurisdictions"] = ["AA", "BB", "CC"]

        def tested(c):
            c["ruleSets"][0]["dayCountTests"][1]["jurisdiction"] = "CC"

        cases = [("permanent home in CC", config(DUAL, permanentHome=fact("f", ["CC"])), ("INVALID_FACT_VALUE", "permanentHome.value")),
                 ("permanent homes in AA and CC", config(DUAL, permanentHome=fact("f", ["AA", "CC"])), ("INVALID_FACT_VALUE", "permanentHome.value")),
                 ("centre of vital interests in CC", config(DUAL, centreOfVitalInterests=fact("f", "CC")), ("INVALID_FACT_VALUE", "centreOfVitalInterests.value")),
                 ("habitual abode in CC", config(DUAL, habitualAbode=fact("f", "CC")), ("INVALID_FACT_VALUE", "habitualAbode.value")),
                 ("nationality CC", config(DUAL, nationality=fact("f", ["CC"])), ("INVALID_FACT_VALUE", "nationality.value")),
                 ("permanent home in lower-case aa", config(DUAL, permanentHome=fact("f", ["aa"])), ("INVALID_FACT_VALUE", "permanentHome.value")),
                 ("day-count test for CC", config(DUAL), ("DAY_COUNT_TESTS", "ruleSets.dayCountTests"), tested),
                 ("three jurisdictions", config(DUAL), ("JURISDICTION_COUNT", "ruleSets.jurisdictions"), three),
                 ("undeclared successor version v2", config(DUAL, ref="v2"), ("UNKNOWN_RULE_SET", "ruleSetRef"))]
        for name, c, expected, *mutate in cases:
            for change in mutate:
                change(c)
            with self.subTest(case=name):
                self.assertEqual(refusal(v100, c), expected)
                self.assertEqual(refusal(v110, c), expected)
        # Refused even when the fact is never reached: AA alone meets its test, so no tie-breaker is read.
        c = config([stay("s1", "AA", "2026-01-01", "2026-12-31")], permanentHome=fact("f", ["CC"]))
        self.assertEqual((refusal(v100, c), refusal(v110, c)), (("INVALID_FACT_VALUE", "permanentHome.value"),) * 2)

    def test_unknown_jurisdiction_in_an_evaluated_case_is_refused_by_both_versions(self):
        c = config(DUAL, permanentHome=fact("f", ["CC"]))
        cases = {"ruleSets": c["ruleSets"], "requestedAssurance": "none",
                 "cases": [{"id": "k1", "asOfDate": c["asOfDate"], "period": c["period"], "ruleSetRef": c["ruleSetRef"],
                            "facts": c["facts"], "expected": {"outcome": "resident", "residentJurisdiction": "AA"}}]}
        raised = []
        for module in (v100, v110):
            with self.assertRaises(NumericalError) as error:
                module.evaluate_residency_cases(copy.deepcopy(cases))
            raised.append((error.exception.code, error.exception.field))
        self.assertEqual(raised, [("INVALID_FACT_VALUE", "permanentHome.value")] * 2)

    def test_unknown_jurisdiction_presence_changes_the_outcome_and_only_1_1_0_shows_why(self):
        # AA 1 Jan..31 May = 151 days. Without the CC stay, Jun..Dec (214 days) are unaccounted and could meet
        # either 183-day test, so the indication abstains. With CC covering them, nothing is unaccounted and
        # neither declared test can be met: the outcome moves to not_resident on presence nobody assessed.
        aa = stay("s1", "AA", "2026-01-01", "2026-05-31")
        gap_old, gap_new = v100.classify_tax_residency(config([aa])), v110.classify_tax_residency(config([aa]))
        for r in (gap_old, gap_new):
            self.assertEqual((r["outcome"], r["unaccountedDays"]), ("insufficient_information", 214))
        self.assertEqual(gap_new[FIELD]["status"], "none")

        c = config([aa, stay("s2", "CC", "2026-06-01", "2026-12-31")])
        old, new = v100.classify_tax_residency(copy.deepcopy(c)), v110.classify_tax_residency(copy.deepcopy(c))
        for r in (old, new):
            self.assertEqual((r["outcome"], r["residentJurisdiction"], r["decisiveRule"], r["unaccountedDays"], r["missingFacts"]),
                             ("not_resident_in_declared_jurisdictions", None, "day_count_tests", 0, []))
            self.assertEqual((r["staysInPeriod"], r["factsUsed"]), (["s1", "s2"], ["s1"]))
            self.assertNotIn("CC", [t["step"] for t in r["trace"]] + r["ruleSet"]["jurisdictions"])
        # 1.0.0 is unchanged: it has no field naming CC. 1.1.0 names it, and that field is the only difference.
        self.assertNotIn(FIELD, old)
        self.assertEqual(old["modelVersion"], "tax-residency-1.0.0")
        self.assertEqual(new["modelVersion"], "tax-residency-1.1.0")
        self.assertEqual(new[FIELD], {"status": "present", "coveredDays": 214, "countedTowardsResidence": False,
                                      "assessed": False, "jurisdictions": [
                                          {"jurisdiction": "CC", "stayIds": ["s2"], "coveredDays": 214,
                                           "coveredRanges": [{"start": "2026-06-01", "end": "2026-12-31"}]}]})
        strip = lambda r: {k: v for k, v in r.items() if k not in ("modelVersion", "rules", FIELD)}  # noqa: E731
        self.assertEqual(strip(old), strip(new))

    def test_scope_matching_is_exact_so_a_case_variant_code_is_another_jurisdiction(self):
        c = config([stay("s1", "aa", "2026-01-01", "2026-12-31")])
        old, new = v100.classify_tax_residency(copy.deepcopy(c)), v110.classify_tax_residency(copy.deepcopy(c))
        for r in (old, new):
            self.assertEqual((r["outcome"], r["factsUsed"], r["unaccountedDays"]),
                             ("not_resident_in_declared_jurisdictions", [], 0))
            self.assertEqual([(t["step"], t["countedDays"]) for t in r["trace"]], [("day_count:AA", 0), ("day_count:BB", 0)])
        self.assertEqual([(j["jurisdiction"], j["coveredDays"]) for j in new[FIELD]["jurisdictions"]], [("aa", 365)])

    def test_a_successor_rule_set_declaring_the_jurisdiction_is_not_applied_early_and_v1_is_not_substituted(self):
        stays = [stay("s1", "AA", "2026-01-01", "2026-03-31"), stay("s2", "CC", "2026-04-01", "2026-12-31")]
        sets = [rule_set("v1", "2020-01-01", "2027-01-31"), rule_set("v2", "2027-02-01", None, second="CC")]
        for module in (v100, v110):
            with self.subTest(version=module.VERSION):
                self.assertEqual(refusal(module, config(stays, as_of="2027-01-31", rule_sets=copy.deepcopy(sets), ref="v2")),
                                 ("RULE_SET_NOT_EFFECTIVE", "asOfDate"))
                self.assertEqual(refusal(module, config(stays, as_of="2027-02-01", rule_sets=copy.deepcopy(sets), ref="v1")),
                                 ("RULE_SET_NOT_EFFECTIVE", "asOfDate"))
                first = module.classify_tax_residency(config(stays, as_of="2027-01-31", rule_sets=copy.deepcopy(sets)))
                later = module.classify_tax_residency(config(stays, as_of="2027-02-01", rule_sets=copy.deepcopy(sets), ref="v2"))
                self.assertEqual((first["ruleSet"]["version"], first["outcome"]), ("v1", "not_resident_in_declared_jurisdictions"))
                self.assertEqual((later["ruleSet"]["version"], later["outcome"], later["residentJurisdiction"]), ("v2", "resident", "CC"))


if __name__ == "__main__":
    unittest.main()
