"""Independent metadata cases. These fixtures carry no forecast holdout labels."""

from dataclasses import replace
from datetime import date, datetime
import unittest

from gefi_quant.working_capital_overdue import schedule_overdue_items
from working_capital_overdue_readiness import (
    OpeningItem, SettlementRevision, outcome_window_mature, select_known_estimate,
)


def ts(value):
    return datetime.fromisoformat(value)


def revision(**changes):
    row = SettlementRevision(
        "north", "payables", "bill-7", "open-v3", "run-7:r1", 1, "approved_payment_run", "approved",
        ts("2026-03-01T23:00:00Z"), ts("2026-03-02T00:00:00Z"), date(2026, 3, 4), "USD", 6000,
    )
    return replace(row, **changes)


class OverdueReadinessTests(unittest.TestCase):
    def setUp(self):
        self.item = OpeningItem(
            "north", "payables", "bill-7", "open-v3", date(2026, 3, 2),
            ts("2026-03-02T00:00:00Z"), ts("2026-03-01T23:59:00Z"), "USD", 6000,
        )

    def test_boundary_visible_and_later_same_day_correction_cannot_leak(self):
        late = revision(
            revision="run-7:r2", sequence=2, recorded_at=ts("2026-03-02T00:01:00Z"),
            available_at=ts("2026-03-02T00:05:00Z"), expected_date=date(2026, 3, 5),
        )
        self.assertEqual(select_known_estimate(self.item, [late]), ("no_revision_at_cutoff", None))
        reason, estimate = select_known_estimate(self.item, [late, revision()])
        self.assertEqual(reason, "origin_estimate_available")
        self.assertEqual(estimate, revision())
        config = {
            "currency": "USD", "minorDigits": 2, "asOfDate": "2026-03-02", "endExclusive": "2026-03-09",
            "delayDays": 0, "invoices": [{"id": "bill-7", "dueDate": "2026-02-27", "unpaidMinor": "6000", "currency": "USD"}],
        }
        # This revision is first available at the opening cutoff on March 2.
        source = {
            "sourceKind": estimate.source_kind, "sourceRevision": estimate.revision,
            "snapshotVersion": estimate.ledger_version, "availableDate": "2026-03-02",
            "expectedSettlementDate": estimate.expected_date.isoformat(),
            "coveredMinor": str(estimate.covered_minor), "currency": estimate.currency,
        }
        result = schedule_overdue_items(config, stream="payables", snapshot_version="open-v3",
                                        settlement_estimates={"bill-7": source})
        self.assertEqual(result["rows"][0]["collectionDate"], "2026-03-04")
        self.assertEqual(result["amountByStatusMinor"]["scheduled"], "6000")

    def test_unapproved_or_withdrawn_latest_revision_cannot_reuse_an_older_approval(self):
        for state in ("proposal", "withdrawn"):
            with self.subTest(state=state):
                history = [revision(), revision(revision="run-7:r2", sequence=2, state=state)]
                self.assertEqual(select_known_estimate(self.item, history), ("latest_revision_ineligible", None))

    def test_receivable_promise_and_payable_approval_have_distinct_lifecycles(self):
        item = replace(self.item, stream="receivables")
        promise = revision(stream="receivables", source_kind="payment_promise", state="promised")
        self.assertEqual(select_known_estimate(item, [promise])[0], "origin_estimate_available")
        self.assertEqual(select_known_estimate(self.item, [promise]), ("source_scope_mismatch", None))

    def test_partial_wrong_currency_or_mismatched_opening_vintage_is_unusable(self):
        for broken in (revision(covered_minor=5999), revision(currency="EUR"), revision(ledger_version="open-v4")):
            with self.subTest(broken=broken):
                self.assertEqual(select_known_estimate(self.item, [broken]), ("opening_amount_or_version_mismatch", None))
        self.assertEqual(select_known_estimate(self.item, [revision(entity_id="south")]), ("source_scope_mismatch", None))
        self.assertEqual(select_known_estimate(self.item, [revision(expected_date=date(2026, 3, 1))]),
                         ("missing_or_elapsed_settlement_date", None))

    def test_ambiguous_history_and_untrustworthy_or_late_clocks_are_refused(self):
        self.assertEqual(select_known_estimate(self.item, [revision(), revision(revision="run-7:duplicate")]),
                         ("ambiguous_source_history", None))
        self.assertEqual(select_known_estimate(self.item, [revision(recorded_at=ts("2026-03-02T00:01:00Z"))]),
                         ("invalid_source_clock", None))
        self.assertEqual(select_known_estimate(replace(self.item, ledger_available_at=ts("2026-03-02T00:01:00Z")), []),
                         ("ledger_after_cutoff", None))
        with self.assertRaisesRegex(ValueError, "explicit UTC offsets"):
            select_known_estimate(replace(self.item, cutoff=ts("2026-03-02T00:00:00")), [])

    def test_complete_outcome_vintage_must_cover_horizon_before_freeze(self):
        horizon = {"end_exclusive": ts("2026-06-01T00:00:00Z"), "frozen_at": ts("2026-06-04T00:00:00Z")}
        self.assertTrue(outcome_window_mature(**horizon, complete_through=ts("2026-06-01T00:00:00Z")))
        for incomplete in (None, ts("2026-05-31T23:59:59Z"), ts("2026-06-05T00:00:00Z")):
            with self.subTest(watermark=incomplete):
                self.assertFalse(outcome_window_mature(**horizon, complete_through=incomplete))


if __name__ == "__main__":
    unittest.main()
