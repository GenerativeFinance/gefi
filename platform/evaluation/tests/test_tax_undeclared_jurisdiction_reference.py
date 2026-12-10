"""GF-M16 (#129): presence in a jurisdiction the selected rule set does not declare, before and after a revision.

tax-residency-1.0.0 assesses exactly the two jurisdictions of the selected, effective rule set. A stay in any
other jurisdiction is accepted as presence (it accounts for those days, so they are not "unaccounted"), but it is
never counted towards residence. These fixtures pin how that stays visible: the outcome names only the declared
jurisdictions, the stay is retained in staysInPeriod but absent from factsUsed and from every trace step, and a
tie-breaker fact naming the undeclared jurisdiction is refused rather than read. A later rule-source revision that
declares the jurisdiction yields a distinct, separately versioned indication; the earlier version still replays
unchanged on its own assessment date and is never applied after its effective end.

Synthetic placeholders AA/BB/CC only; not real states, rules or treaties. Not tax advice: reportability stays
not_assessed and no practitioner review is implied.
"""
from copy import deepcopy
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.tax_residency import TIE_BREAKERS, classify_tax_residency


def rule_set(version, start, end, second="BB"):
    return {"id": "SYN-REV", "version": version, "effectiveFrom": start, "effectiveTo": end,
            "jurisdictions": ["AA", second],
            "dayCountTests": [{"jurisdiction": "AA", "thresholdDays": 183}, {"jurisdiction": second, "thresholdDays": 183}],
            "partialDaysCount": True, "treatyTieBreaker": True, "tieBreakerOrder": list(TIE_BREAKERS)}


def stay(sid, jurisdiction, arrival, departure):
    return {"id": sid, "jurisdiction": jurisdiction, "arrival": arrival, "departure": departure,
            "sourceId": "travel-log", "recordedDate": "2027-01-15"}


# 2026: AA 1 Jan..31 Mar = 90 days; CC 1 Apr..31 Dec = 275 days. No day is uncovered.
STAYS = [stay("s1", "AA", "2026-01-01", "2026-03-31"), stay("s2", "CC", "2026-04-01", "2026-12-31")]
V1 = rule_set("v1", "2020-01-01", "2027-01-31")            # declares AA, BB
V2 = rule_set("v2", "2027-02-01", None, second="CC")       # revision declares AA, CC


def config(as_of, ref, rule_sets=(V1, V2), stays=STAYS, permanent_home=None):
    return {"asOfDate": as_of, "period": {"start": "2026-01-01", "end": "2026-12-31"},
            "ruleSets": deepcopy(list(rule_sets)), "ruleSetRef": {"id": "SYN-REV", "version": ref},
            "facts": {"presence": deepcopy(stays), "permanentHome": permanent_home, "centreOfVitalInterests": None,
                      "habitualAbode": None, "nationality": None},
            "requestedAssurance": "none"}


def steps(result):
    return [(t["step"], t["countedDays"], t["unaccountedDays"], t["result"], t["factsUsed"]) for t in result["trace"]]


class UndeclaredJurisdictionReference(unittest.TestCase):
    def test_undeclared_presence_is_retained_but_never_counted(self):
        r = classify_tax_residency(config("2027-01-20", "v1"))
        self.assertEqual((r["outcome"], r["residentJurisdiction"], r["decisiveRule"]),
                         ("not_resident_in_declared_jurisdictions", None, "day_count_tests"))
        self.assertEqual((r["ruleSet"]["version"], r["ruleSet"]["jurisdictions"]), ("v1", ["AA", "BB"]))
        # s2 (CC) is kept as presence, so BB's 275 days are accounted for, not unknown; it is used nowhere.
        self.assertEqual((r["staysInPeriod"], r["factsUsed"], r["unaccountedDays"], r["missingFacts"]),
                         (["s1", "s2"], ["s1"], 0, []))
        self.assertEqual(steps(r), [("day_count:AA", 90, 0, "not_met", ["s1"]), ("day_count:BB", 0, 0, "not_met", [])])
        self.assertEqual((r["reportability"], r["notTaxAdvice"], r["experimentStatus"]), ("not_assessed", True, "not_run"))

    def test_a_fact_naming_the_undeclared_jurisdiction_is_refused(self):
        # Equal 183-day presence in AA and BB reaches the tie-breaker; a permanent home in CC is not read.
        dual = [stay("d1", "AA", "2026-01-01", "2026-07-02"), stay("d2", "BB", "2026-07-02", "2026-12-31")]
        home = {"id": "ph", "value": ["CC"], "sourceId": "questionnaire", "recordedDate": "2027-01-15"}
        with self.assertRaises(NumericalError) as raised:
            classify_tax_residency(config("2027-01-20", "v1", stays=dual, permanent_home=home))
        self.assertEqual((raised.exception.code, raised.exception.field), ("INVALID_FACT_VALUE", "permanentHome.value"))

    def test_a_revision_declaring_it_is_a_distinct_indication_and_v1_still_replays(self):
        before = classify_tax_residency(config("2027-01-20", "v1"))
        after = classify_tax_residency(config("2027-02-01", "v2"))
        self.assertEqual((after["outcome"], after["residentJurisdiction"], after["decisiveRule"]),
                         ("resident", "CC", "day_count:CC"))
        self.assertEqual((after["ruleSet"]["version"], after["ruleSet"]["jurisdictions"], after["factsUsed"]),
                         ("v2", ["AA", "CC"], ["s1", "s2"]))
        self.assertEqual(steps(after), [("day_count:AA", 90, 0, "not_met", ["s1"]), ("day_count:CC", 275, 0, "met", ["s2"])])
        self.assertNotEqual(before["configurationSha256"], after["configurationSha256"])
        # v1 alone gives the same v1 indication: declaring v2 alongside it changes nothing but the configuration digest.
        alone = classify_tax_residency(config("2027-01-20", "v1", rule_sets=(V1,)))
        self.assertEqual({k: v for k, v in alone.items() if k != "configurationSha256"},
                         {k: v for k, v in before.items() if k != "configurationSha256"})
        # Neither version is applied outside its effective dates: no silent fallback either way.
        for as_of, ref in (("2027-02-01", "v1"), ("2027-01-31", "v2")):
            with self.subTest(as_of=as_of, ref=ref), self.assertRaises(NumericalError) as raised:
                classify_tax_residency(config(as_of, ref))
            self.assertEqual((raised.exception.code, raised.exception.field), ("RULE_SET_NOT_EFFECTIVE", "asOfDate"))
        # 31 Jan is v1's last day and 1 Feb v2's first: both boundaries are inclusive.
        self.assertEqual(classify_tax_residency(config("2027-01-31", "v1"))["ruleSet"]["version"], "v1")


if __name__ == "__main__":
    unittest.main()
