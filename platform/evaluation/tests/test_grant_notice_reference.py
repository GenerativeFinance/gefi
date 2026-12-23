import json
from datetime import datetime, timedelta, timezone
from pathlib import Path
import unittest

from grant_notice_reference import (
    Catalog, NoticeError, apply_refresh, application_source_state, project_notice, source_date,
)

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures/grant-notices"
US = json.loads((FIXTURES / "grants-gov.synthetic.json").read_text())["notice"]
EU = json.loads((FIXTURES / "eu-funding-tenders.synthetic.json").read_text())["notice"]
US_KEY = ("grants_gov", US["id"])
EU_KEY = ("eu_funding_tenders", EU["id"])
OCT_8 = "2026-10-08T10:00:00Z"
OCT_9 = "2026-10-09T10:00:00Z"


class GrantNoticeReferenceTest(unittest.TestCase):
    def state(self, catalog, key=US_KEY, as_of=OCT_8, hours=24):
        return application_source_state(catalog, *key, as_of, maximum_age=timedelta(hours=hours))

    def refresh(self, *pages, catalog=None, source="grants_gov", when=OCT_8, complete=True):
        return apply_refresh(catalog or Catalog(), source, when, pages, complete=complete)

    def test_both_issuers_keep_source_identity_dates_and_unknown_awards(self):
        status = self.refresh([US])
        status = self.refresh([EU], catalog=status, source=EU_KEY[0])
        us, eu = status.history[US_KEY][-1], status.history[EU_KEY][-1]
        self.assertEqual(us.canonical_url, US["canonicalUrl"])
        self.assertEqual(us.sponsor, US["sponsor"])
        self.assertEqual(us.applicant_types, ("nonprofit", "university"))
        self.assertEqual(us.matching_bps, 2500)
        self.assertEqual((us.award.currency, us.award.minor_digits, us.award.maximum_minor), ("USD", 2, "10000000"))
        self.assertEqual((eu.status, eu.closes.text, eu.closes.zone), ("forecast", "2026-11-02", "Europe/Brussels"))
        self.assertEqual(eu.closes.uncertainty, "date_only")
        self.assertIsNone(eu.award.maximum_minor)
        self.assertIsNone(eu.applicant_types)
        self.assertEqual(self.state(status), "current_open_notice")
        self.assertEqual(self.state(status, EU_KEY), "forecast")

    def test_date_only_missing_zone_dst_gap_fold_and_offset_conflict_are_not_guessed(self):
        for text, zone, reason in [
            ("2026-11-02", "Europe/Brussels", "date_only"),
            ("2026-11-01T01:30:00", None, "timezone_missing"),
            ("2026-11-01T01:30:00", "America/New_York", "ambiguous_local_time"),
            ("2026-03-08T02:30:00", "America/New_York", "nonexistent_local_time"),
            ("2026-11-01T01:30:00-03:00", "America/New_York", "timezone_offset_conflict"),
            ("2026-11-01T01:30:00", "No/Such_Zone", "timezone_unknown"),
        ]:
            with self.subTest(reason=reason):
                recorded = source_date(text, zone)
                self.assertEqual(recorded.text, text)
                self.assertEqual(recorded.uncertainty, reason)
                self.assertIsNone(recorded.instant)
        first = source_date("2026-11-01T01:30:00-04:00", "America/New_York")
        second = source_date("2026-11-01T01:30:00-05:00", "America/New_York")
        self.assertEqual(first.instant, datetime(2026, 11, 1, 5, 30, tzinfo=timezone.utc))
        self.assertEqual(second.instant - first.instant, timedelta(hours=1))
        self.assertEqual(project_notice(US_KEY[0], US).closes.instant.hour, 22)

    def test_deadlines_use_source_time_and_exact_boundary(self):
        for closes, as_of, reason in [
            ("2026-10-08", OCT_8, "uncertain_application_window"),
            ("2026-10-08T06:00:00", OCT_8, "deadline_elapsed"),
            ("2026-10-08T06:00:01", OCT_8, "current_open_notice"),
            ("2026-10-04T06:00:00", OCT_8, "invalid_application_window"),
        ]:
            with self.subTest(reason=reason):
                catalog = self.refresh([{**US, "closes": closes}])
                self.assertEqual(self.state(catalog, as_of=as_of), reason)
        future_open = self.refresh([{**US, "opens": "2026-10-09T12:00:00"}])
        self.assertEqual(self.state(future_open), "before_open")

    def test_repeated_and_out_of_order_pages_preserve_all_versions(self):
        amended = {**US, "revision": "amended", "revisedAt": "2026-10-06T10:00:00Z", "matchingBps": 1000}
        pages = ([amended, amended], [US])
        catalog = self.refresh(*pages)
        self.assertEqual([notice.revision for notice in catalog.history[US_KEY]], ["original", "amended"])
        self.assertEqual(self.refresh(*reversed(pages), catalog=catalog), catalog)
        newer = self.refresh([US], when=OCT_9, catalog=catalog)
        self.assertEqual(newer.history[US_KEY], catalog.history[US_KEY])
        self.assertEqual(self.state(newer, as_of=OCT_9), "notice_stale")

    def test_identical_revision_collision_and_ambiguous_order_refuse_the_refresh(self):
        catalog = self.refresh([US])
        for row, reason in [
            ({**US, "matchingBps": 1000}, "conflicting_notice_revision"),
            ({**US, "revision": "distinct"}, "ambiguous_revision_order"),
        ]:
            with self.subTest(reason=reason):
                with self.assertRaisesRegex(NoticeError, reason):
                    self.refresh([row], catalog=catalog, when=OCT_9)
        self.assertEqual(self.state(catalog), "current_open_notice")

    def test_outage_and_omission_never_withdraw_or_refresh_an_absent_notice(self):
        catalog = self.refresh([US])
        failed = self.refresh(catalog=catalog, when=OCT_9, complete=False)
        self.assertEqual(failed.history, catalog.history)
        self.assertEqual(failed.refreshes[US_KEY[0]].last_success, catalog.refreshes[US_KEY[0]].last_success)
        self.assertEqual(self.state(failed, as_of=OCT_9), "refresh_incomplete")
        empty = self.refresh([], catalog=failed, when="2026-10-09T11:00:00Z")
        self.assertEqual(empty.history, catalog.history)
        self.assertEqual(self.state(empty, as_of="2026-10-09T11:00:00Z"), "notice_stale")
        self.assertEqual(self.state(catalog, as_of="2026-10-09T10:00:01Z"), "notice_stale")
        self.assertEqual(self.state(catalog, as_of="2026-10-07T12:00:00Z"), "refresh_after_cutoff")

    def test_withdrawal_and_reopening_are_visible_issuer_revisions(self):
        original = self.refresh([US])
        withdrew = {**US, "revision": "withdrawn", "status": "withdrawn", "revisedAt": OCT_8}
        reopened = {**US, "revision": "reopened", "revisedAt": OCT_9}
        inactive = self.refresh([withdrew], catalog=original, when=OCT_9)
        self.assertEqual(self.state(inactive, as_of=OCT_9), "withdrawn")
        when = "2026-10-10T10:00:00Z"
        active = self.refresh([reopened, US], catalog=inactive, when=when)
        self.assertEqual(self.state(active, as_of=when), "current_open_notice")
        self.assertEqual([item.status for item in active.history[US_KEY]], ["open", "withdrawn", "open"])

    def test_tenders_unknown_sources_and_nonpublic_fields(self):
        tender = {**US, "opportunity": "tender", "unexpectedApplicantProfile": "PRIVATE-SENTINEL"}
        catalog = self.refresh([tender])
        self.assertEqual(self.state(catalog), "wrong_instrument")
        self.assertNotIn("PRIVATE-SENTINEL", repr(catalog))
        with self.assertRaisesRegex(NoticeError, "notice_url"):
            self.refresh([{**US, "canonicalUrl": "https://untrusted.example/SYNTHETIC-US-001"}])
        with self.assertRaisesRegex(NoticeError, "notice_url"):
            self.refresh([{**US, "canonicalUrl": US["canonicalUrl"] + "?project=private"}])

    def test_batch_limit_and_same_clock_conflict_fail_closed(self):
        with self.assertRaisesRegex(NoticeError, "refresh_limit"):
            self.refresh(*([[]] * 101))
        catalog = self.refresh([US])
        with self.assertRaisesRegex(NoticeError, "conflicting_refresh"):
            self.refresh([], catalog=catalog)
        with self.assertRaisesRegex(NoticeError, "refresh_out_of_order"):
            self.refresh([US], catalog=catalog, when="2026-10-07T10:00:00Z")
