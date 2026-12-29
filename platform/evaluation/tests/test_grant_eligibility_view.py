import copy
import json
import unittest
from hashlib import sha256

from grant_eligibility_view import NOTICE_PLAN, PLAN, PLATFORM, STORED, build, encode, pinned, profile_of


def outcome(report, case_id, group="cases"):
    return json.loads(next(case for case in report[group] if case["id"] == case_id)["outcome"]["json"])


def by_field(result):
    return {row["noticeField"]: (row["outcome"], row["reason"]) for row in result["conditions"]}


class GrantEligibilityViewTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.report = build()
        cls.plan = json.loads(PLAN.read_text())

    def test_the_stored_file_is_a_fresh_replay(self):
        self.assertEqual(STORED.read_text(), encode(self.report))

    def test_each_record_matches_its_digest(self):
        records = self.report["cases"] + self.report["discovery"]
        self.assertEqual((len(self.report["cases"]), len(self.report["discovery"])), (7, 1))
        for record in records:
            for part in ("input", "outcome"):
                self.assertEqual(sha256(record[part]["json"].encode()).hexdigest(), record[part]["sha256"], record["id"])

    def test_the_code_and_plans_are_the_committed_files(self):
        self.assertEqual(self.report["plan"]["sha256"], sha256(PLAN.read_bytes()).hexdigest())
        self.assertEqual(self.report["noticePlan"]["sha256"], sha256(NOTICE_PLAN.read_bytes()).hexdigest())
        for producer in self.report["producers"]:
            self.assertEqual(sha256((PLATFORM / producer["path"]).read_bytes()).hexdigest(), producer["sha256"], producer["path"])
        with self.assertRaisesRegex(ValueError, "grant_eligibility_reference.py changed"):
            pinned(dict(self.plan["producers"][0], sha256="0" * 64))

    def test_a_profile_must_name_exactly_the_reference_fields(self):
        with self.assertRaisesRegex(ValueError, "exactly"):
            profile_of({"projectId": "fixture-profile-a"})

    def test_every_listed_condition_met(self):
        result = outcome(self.report, "all-met")
        self.assertEqual((result["sourceState"], result["outcome"]), ("current_open_notice", "met"))
        self.assertEqual([row["outcome"] for row in result["conditions"]], ["met"] * 4)
        self.assertEqual((result["notice"]["revision"], result["projectId"], result["profileRevision"]), ("original", "fixture-profile-a", "profile-v1"))

    def test_one_cent_short_is_unmet_and_a_missing_amount_is_unknown(self):
        short, missing = outcome(self.report, "matching-one-cent-short"), outcome(self.report, "matching-missing")
        self.assertEqual((short["outcome"], by_field(short)["matchingBps"]), ("unmet", ("unmet", "The stated matching amount is below the notice minimum.")))
        self.assertEqual((missing["outcome"], by_field(missing)["matchingBps"]),
                         ("unknown", ("unknown", "A compatible positive budget and matching amount are required.")))
        self.assertEqual([by_field(missing)[name][0] for name in ("geography", "applicantTypes", "award.currency+minorDigits")], ["met"] * 3)

    def test_another_currency_is_unknown_and_an_unlisted_applicant_type_is_unmet(self):
        currency, applicant = outcome(self.report, "currency-differs"), outcome(self.report, "applicant-type-outside")
        self.assertEqual(currency["outcome"], "unknown")
        self.assertEqual(by_field(currency)["award.currency+minorDigits"],
                         ("unknown", "Currency or minor-unit scale differs and no reviewed conversion is supplied."))
        self.assertEqual((applicant["outcome"], by_field(applicant)["applicantTypes"]), ("unmet", ("unmet", "The profile value is outside the listed scope.")))

    def test_a_replaced_notice_and_a_forecast_are_not_assessed(self):
        for case_id, state in (("notice-replaced", "superseded_notice"), ("forecast-notice", "forecast")):
            result = outcome(self.report, case_id)
            self.assertEqual((result["sourceState"], result["outcome"], result["conditions"]), (state, "unknown", []), case_id)

    def test_no_score_or_probability_is_recorded(self):
        for record in self.report["cases"] + self.report["discovery"]:
            self.assertNotRegex(record["outcome"]["json"].lower(), r"score|probab|rank|percent")

    def test_order_is_closing_instant_then_source_then_notice_id(self):
        rows = outcome(self.report, "both-sources", "discovery")
        self.assertEqual([(row["noticeId"], row["state"], row["closesInstantUtc"]) for row in rows],
                         [("SYNTHETIC-US-001", "current_open_notice", "2026-11-02T22:00:00Z"), ("SYNTHETIC-EU-001", "forecast", None)])

    def test_order_is_the_same_when_sponsor_names_change(self):
        renamed = json.loads(NOTICE_PLAN.read_text())
        names = {"grants_gov": "Zzz Renamed Office", "eu_funding_tenders": "Aaa Renamed Programme"}
        for step in renamed["steps"]:
            for row in (step.get("refresh") or {}).get("rows", []):
                row["changes"].append([["sponsor"], names[step["refresh"]["source"]]])
        rows = json.loads(build(copy.deepcopy(renamed))["discovery"][0]["outcome"]["json"])
        self.assertEqual([row["sponsor"] for row in rows], ["Zzz Renamed Office", "Aaa Renamed Programme"])
        before = outcome(self.report, "both-sources", "discovery")
        strip = lambda found: [{key: value for key, value in row.items() if key != "sponsor"} for row in found]  # noqa: E731
        self.assertEqual(strip(rows), strip(before))


if __name__ == "__main__":
    unittest.main()
