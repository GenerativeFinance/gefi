import unittest
from delivery_policy import assess_candidate

SHA = "a" * 40
CHECK = {"name": "Platform / Required", "head_sha": SHA, "app_slug": "github-actions", "status": "completed", "conclusion": "success"}
REVIEW = {"reviewer": "synthetic-independent-reviewer", "commit_id": SHA, "state": "APPROVED", "independent": True, "submitted_at": "2026-12-01T00:00:00Z"}


class DeliveryPolicyTests(unittest.TestCase):
    def test_valid_fixture_is_eligible_but_does_not_activate_policy(self):
        self.assertEqual(assess_candidate(SHA, [CHECK["name"]], [CHECK], [REVIEW])["status"], "eligible_under_fixture_policy")

    def test_failed_canceled_skipped_pending_missing_stale_and_ambiguous_checks_block(self):
        candidates = [[], [CHECK, CHECK], [{**CHECK, "head_sha": "b" * 40}], [{**CHECK, "status": "in_progress"}], [{**CHECK, "app_slug": "untrusted"}]]
        candidates += [[{**CHECK, "conclusion": value}] for value in ["failure", "cancelled", "skipped", "neutral", None]]
        for runs in candidates:
            with self.subTest(runs=runs):
                self.assertEqual(assess_candidate(SHA, [CHECK["name"]], runs, [REVIEW])["status"], "blocked")

    def test_stale_self_or_later_rejected_review_does_not_count(self):
        for reviews in [[], [{**REVIEW, "commit_id": "b" * 40}], [{**REVIEW, "independent": False}], [REVIEW, {**REVIEW, "state": "CHANGES_REQUESTED", "submitted_at": "2026-12-02T00:00:00Z"}]]:
            self.assertEqual(assess_candidate(SHA, [CHECK["name"]], [CHECK], reviews)["status"], "blocked")
