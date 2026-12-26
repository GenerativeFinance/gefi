import copy
import json
import unittest
from hashlib import sha256

from grant_notice_view import PLAN, PLATFORM, STORED, build, encode, pinned, put, replay


def outcome(report, step_id, group="steps"):
    return json.loads(next(step for step in report[group] if step["id"] == step_id)["outcome"]["json"])


def notice(result, notice_id="SYNTHETIC-US-001"):
    return next(row for row in result["notices"] if row["noticeId"] == notice_id)


class GrantNoticeViewTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.report = build()
        cls.plan = json.loads(PLAN.read_text())

    def test_the_stored_file_is_a_fresh_replay(self):
        self.assertEqual(STORED.read_text(), encode(self.report))

    def test_each_record_matches_its_digest(self):
        records = self.report["steps"] + self.report["dates"]
        self.assertEqual((len(self.report["steps"]), len(self.report["dates"])), (11, 9))
        self.assertEqual(len({record["id"] for record in self.report["steps"]}), 11)
        for record in records:
            for part in ("input", "outcome"):
                self.assertEqual(sha256(record[part]["json"].encode()).hexdigest(), record[part]["sha256"], record["id"])

    def test_the_code_and_fixtures_are_the_committed_files(self):
        self.assertEqual(self.report["plan"]["sha256"], sha256(PLAN.read_bytes()).hexdigest())
        for file in self.report["producers"] + self.report["fixtures"]:
            self.assertEqual(sha256((PLATFORM / file["path"]).read_bytes()).hexdigest(), file["sha256"], file["path"])
        self.assertEqual([file["fixture"] for file in self.report["fixtures"]], ["invented public-field projection, not an issuer response"] * 2)
        self.assertEqual(self.report["scope"], "public_synthetic_reference_only")

    def test_a_changed_producer_is_refused(self):
        producer = dict(self.plan["producers"][0], sha256="0" * 64)
        with self.assertRaisesRegex(ValueError, "grant_notice_reference.py changed"):
            pinned(producer)

    def test_a_plan_can_only_change_a_field_the_fixture_has(self):
        with self.assertRaisesRegex(ValueError, "Unknown notice field"):
            put({"closes": None}, ["deadline"], "2026-11-02")

    def test_closing_time_keeps_issuer_text_zone_and_utc_apart(self):
        first = notice(outcome(self.report, "first-refresh-us"))
        self.assertEqual(first["state"], "current_open_notice")
        self.assertEqual(first["revisions"][0]["closes"],
                         {"text": "2026-11-02T17:00:00", "zone": "America/New_York", "instantUtc": "2026-11-02T22:00:00Z", "uncertainty": None})
        self.assertEqual(first["revisions"][0]["geography"], ["US"])

    def test_the_forecast_keeps_its_missing_fields_missing(self):
        row = notice(outcome(self.report, "first-refresh-eu"), "SYNTHETIC-EU-001")
        latest = row["revisions"][-1]
        self.assertEqual(row["state"], "forecast")
        self.assertEqual((latest["applicantTypes"], latest["matchingBps"]), (None, None))
        self.assertEqual(latest["award"], {"currency": None, "minorDigits": None, "minimumMinor": None, "maximumMinor": None})
        self.assertEqual(latest["opens"], {"text": None, "zone": "Europe/Brussels", "instantUtc": None, "uncertainty": "date_missing"})
        self.assertEqual(latest["closes"], {"text": "2026-11-02", "zone": "Europe/Brussels", "instantUtc": None, "uncertainty": "date_only"})
        # "EEA" is the fixture's own word, kept as given: no country list is derived.
        self.assertEqual(latest["geography"], ["EEA"])

    def test_freshness_uses_the_replay_setting(self):
        self.assertEqual(self.report["settings"], {"maximumAgeSeconds": 86400})
        self.assertEqual(outcome(self.report, "no-refresh-25-hours")["status"], "assessed")
        self.assertEqual(notice(outcome(self.report, "no-refresh-25-hours"))["state"], "notice_stale")

    def test_an_amendment_changes_the_closing_time_and_keeps_the_earlier_revision(self):
        row = notice(outcome(self.report, "amendment"))
        self.assertEqual([revision["revision"] for revision in row["revisions"]], ["original", "amendment-1"])
        self.assertEqual([revision["closes"]["instantUtc"] for revision in row["revisions"]], ["2026-11-02T22:00:00Z", "2026-11-16T22:00:00Z"])
        self.assertEqual(row["state"], "current_open_notice")

    def test_an_older_revision_arriving_late_does_not_replace_the_current_one(self):
        row = notice(outcome(self.report, "older-revision-late"))
        self.assertEqual([revision["revision"] for revision in row["revisions"]], ["original", "correction-0", "amendment-1"])
        self.assertEqual((row["state"], row["revisions"][-1]["closes"]["text"]), ("current_open_notice", "2026-11-16T17:00:00"))

    def test_a_conflicting_revision_is_recorded_as_a_refusal_and_changes_nothing(self):
        before, refused = outcome(self.report, "older-revision-late"), outcome(self.report, "conflicting-revision")
        self.assertEqual((refused["status"], refused["code"]), ("refused", "conflicting_notice_revision"))
        self.assertEqual([row["revisions"] for row in refused["notices"]], [row["revisions"] for row in before["notices"]])
        self.assertEqual(refused["refreshes"], before["refreshes"])
        # The refused refresh does not count as a check, so by its own time the last check is 25 hours old.
        self.assertEqual(notice(refused)["state"], "notice_stale")

    def test_incomplete_refresh_and_absence_are_not_withdrawal(self):
        self.assertEqual(notice(outcome(self.report, "incomplete-refresh"))["state"], "refresh_incomplete")
        absent = outcome(self.report, "absent-from-refresh")
        self.assertEqual(notice(absent, "SYNTHETIC-EU-001")["state"], "forecast")
        self.assertEqual(len(notice(absent, "SYNTHETIC-EU-001")["revisions"]), 1)

    def test_uncertain_closing_times_give_no_instant(self):
        for step, uncertainty in (("zone-missing", "timezone_missing"), ("clock-change-hour", "ambiguous_local_time")):
            row = notice(outcome(self.report, step))
            self.assertEqual((row["state"], row["revisions"][-1]["closes"]["instantUtc"], row["revisions"][-1]["closes"]["uncertainty"]),
                             ("uncertain_application_window", None, uncertainty), step)
        codes = {case["id"]: json.loads(case["outcome"]["json"])["uncertainty"] for case in self.report["dates"]}
        self.assertEqual(codes, {
            "zone-and-time": None, "date-only": "date_only", "date-missing": "date_missing", "zone-missing": "timezone_missing",
            "clocks-go-back": "ambiguous_local_time", "clocks-go-forward": "nonexistent_local_time",
            "offset-conflict": "timezone_offset_conflict", "zone-unknown": "timezone_unknown", "date-invalid": "date_invalid"})
        self.assertTrue(all((json.loads(case["outcome"]["json"])["instantUtc"] is None) == (codes[case["id"]] is not None) for case in self.report["dates"]))

    def test_a_withdrawn_notice_keeps_every_earlier_revision(self):
        row = notice(outcome(self.report, "withdrawal"))
        self.assertEqual(row["state"], "withdrawn")
        self.assertEqual([revision["revision"] for revision in row["revisions"]],
                         ["original", "correction-0", "amendment-1", "amendment-2", "amendment-3", "withdrawal"])
        self.assertEqual([revision["status"] for revision in row["revisions"]], ["open"] * 5 + ["withdrawn"])

    def test_a_refused_step_leaves_the_catalog_object_unchanged(self):
        catalogs = {step["id"]: catalog for step, _, _, catalog in replay(copy.deepcopy(self.plan))}
        self.assertIs(catalogs["conflicting-revision"], catalogs["older-revision-late"])


if __name__ == "__main__":
    unittest.main()
