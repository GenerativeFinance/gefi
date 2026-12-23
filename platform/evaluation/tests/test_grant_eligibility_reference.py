import json
from dataclasses import replace
from datetime import timedelta
from pathlib import Path
import unittest

from grant_eligibility_reference import NoticeRef, Profile, assess_eligibility, discover_notices
from grant_notice_reference import Catalog, apply_refresh

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures/grant-notices"
US = json.loads((FIXTURES / "grants-gov.synthetic.json").read_text())["notice"]
EU = json.loads((FIXTURES / "eu-funding-tenders.synthetic.json").read_text())["notice"]
AS_OF = "2026-10-08T10:00:00Z"
LATER = "2026-10-09T10:00:00Z"
AGE = timedelta(hours=24)
REF = NoticeRef("grants_gov", US["id"], US["revision"])
PROFILE = Profile("fixture-project", "facts-v1", "US", "university", "USD", 2, "100000", "25000")


class GrantEligibilityReferenceTest(unittest.TestCase):
    def catalog(self, row=None):
        return apply_refresh(Catalog(), REF.source, AS_OF, [[US if row is None else row]], complete=True)

    def test_exact_matching_boundary_and_clause_sources(self):
        result = assess_eligibility(self.catalog(), REF, PROFILE, AS_OF, maximum_age=AGE)
        self.assertEqual(result.outcome, "met")
        self.assertEqual(result.notice, REF)
        self.assertEqual((result.project_id, result.profile_revision), ("fixture-project", "facts-v1"))
        self.assertEqual([check.notice_field for check in result.conditions],
                         ["geography", "applicantTypes", "award.currency+minorDigits", "matchingBps"])
        self.assertIn("matching_minor", result.conditions[-1].profile_fields)
        self.assertEqual([check.outcome for check in result.conditions], ["met"] * 4)

    def test_a_changed_profile_must_be_evaluated_and_one_cent_is_material(self):
        catalog = self.catalog()
        earlier = assess_eligibility(catalog, REF, PROFILE, AS_OF, maximum_age=AGE)
        changed = replace(PROFILE, revision="facts-v2", matching_minor="24999")
        later = assess_eligibility(catalog, REF, changed, AS_OF, maximum_age=AGE)
        self.assertEqual((earlier.profile_revision, earlier.outcome), ("facts-v1", "met"))
        self.assertEqual((later.profile_revision, later.outcome), ("facts-v2", "unmet"))
        self.assertEqual(later.conditions[-1].outcome, "unmet")

    def test_missing_matching_fx_or_inconsistent_budget_remain_unknown(self):
        for changed in [
            replace(PROFILE, matching_minor=None), replace(PROFILE, currency="EUR"),
            replace(PROFILE, minor_digits=0), replace(PROFILE, budget_minor="0"),
            replace(PROFILE, matching_minor="100001"),
        ]:
            with self.subTest(changed=changed):
                result = assess_eligibility(self.catalog(), REF, changed, AS_OF, maximum_age=AGE)
                self.assertEqual(result.outcome, "unknown")
                self.assertEqual(result.conditions[-1].outcome, "unknown")
        notice = self.catalog({**US, "matchingBps": None})
        self.assertEqual(assess_eligibility(notice, REF, PROFILE, AS_OF, maximum_age=AGE).outcome, "unknown")

    def test_changed_or_withdrawn_notice_blocks_previous_assessment(self):
        catalog = self.catalog()
        updated = {**US, "revision": "v2", "revisedAt": LATER, "status": "withdrawn", "matchingBps": 4000}
        catalog = apply_refresh(catalog, REF.source, LATER, [[updated]], complete=True)
        earlier = assess_eligibility(catalog, REF, PROFILE, LATER, maximum_age=AGE)
        self.assertEqual((earlier.source_state, earlier.outcome, earlier.conditions), ("superseded_notice", "unknown", ()))
        current = assess_eligibility(catalog, replace(REF, revision="v2"), PROFILE, LATER, maximum_age=AGE)
        self.assertEqual((current.source_state, current.outcome), ("withdrawn", "unknown"))

    def test_provider_outage_future_observation_and_old_refresh_block_automatic_matching(self):
        catalog = self.catalog()
        for record, as_of, state in [
            (catalog, "2026-10-10T10:00:00Z", "notice_stale"),
            (catalog, "2026-10-07T10:00:00Z", "refresh_after_cutoff"),
            (apply_refresh(catalog, REF.source, LATER, [], complete=False), LATER, "refresh_incomplete"),
        ]:
            result = assess_eligibility(record, REF, PROFILE, as_of, maximum_age=AGE)
            self.assertEqual((result.source_state, result.outcome, result.conditions), (state, "unknown", ()))

    def test_discovery_excludes_tenders_and_ignores_sponsor_preference(self):
        early = {**US, "id": "SYNTHETIC-US-002", "closes": "2026-10-10T09:00:00"}
        tender = {**US, "id": "SYNTHETIC-US-003", "opportunity": "tender"}
        catalog = apply_refresh(Catalog(), REF.source, AS_OF, [[tender, US, early]], complete=True)
        catalog = apply_refresh(catalog, "eu_funding_tenders", AS_OF, [[EU]], complete=True)
        outcomes = discover_notices(catalog, AS_OF, maximum_age=AGE)
        self.assertEqual([notice.notice_id for notice, _ in outcomes], [early["id"], US["id"], EU["id"]])
        self.assertEqual([state for _, state in outcomes], ["current_open_notice", "current_open_notice", "forecast"])
        self.assertEqual(discover_notices(catalog, AS_OF, maximum_age=AGE, geography="CA"), [])
        self.assertEqual(discover_notices(catalog, "2026-10-07T10:00:00Z", maximum_age=AGE), [])
        other = {**early, "sponsor": "Different Fictional Sponsor"}
        other_catalog = apply_refresh(Catalog(), REF.source, AS_OF, [[US, tender, other]], complete=True)
        ordered = discover_notices(other_catalog, AS_OF, maximum_age=AGE, source=REF.source, instrument="grant")
        self.assertEqual([notice.notice_id for notice, _ in ordered], [early["id"], US["id"]])

    def test_outside_geography_is_explicitly_unmet(self):
        result = assess_eligibility(self.catalog(), REF, replace(PROFILE, geography="CA"), AS_OF, maximum_age=AGE)
        self.assertEqual(result.conditions[0].outcome, "unmet")
        self.assertEqual(result.outcome, "unmet")
