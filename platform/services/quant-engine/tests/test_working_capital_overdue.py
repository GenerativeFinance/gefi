"""Hand-calculated development cases with invented open ledgers and estimates."""

import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.working_capital import schedule_collections
from gefi_quant.working_capital_overdue import VERSION, schedule_overdue_items


def item(identity, due="2026-07-01", unpaid="6000"):
    return {"id": identity, "dueDate": due, "unpaidMinor": unpaid, "currency": "USD"}


def config(*items):
    return {
        "currency": "USD", "minorDigits": 2, "asOfDate": "2026-07-06",
        "endExclusive": "2026-07-20", "delayDays": 2, "invoices": list(items),
    }


def estimate(**overrides):
    return {
        "sourceKind": "approved_payment_run", "sourceRevision": "payment-run:r1",
        "snapshotVersion": "ledger:v1", "availableDate": "2026-07-06",
        "expectedSettlementDate": "2026-07-13", "coveredMinor": "6000", "currency": "USD",
        **overrides,
    }


class OverdueScheduleTests(unittest.TestCase):
    def schedule(self, ledger, estimates=None, stream="payables", snapshot="ledger:v1"):
        return schedule_overdue_items(
            ledger, stream=stream, snapshot_version=snapshot, settlement_estimates=estimates,
        )

    def test_independent_two_week_cash_gap_example(self):
        payables = self.schedule(config(item("bill")), {"bill": estimate()})
        receivables = self.schedule(config(item("invoice", due="2026-07-08", unpaid="2000")), stream="receivables")
        self.assertEqual(payables["candidateVersion"], VERSION)
        self.assertEqual(payables["experimentStatus"], "not_run")
        self.assertEqual(payables["rows"][0], {
            "id": "bill", "status": "scheduled", "baselineStatus": "overdue_unresolved",
            "collectionDate": "2026-07-13", "assumedCollectionDate": "2026-07-03",
            "ageDaysPastDue": 5, "unpaidMinor": "6000", "timingBasis": "as_of_estimate",
            "settlementEstimate": estimate(),
        })
        # Opening 1,000. Week one receives 2,000. Week two pays 6,000.
        cash = 1000
        closes = []
        for week_start, week_end in (("2026-07-06", "2026-07-13"), ("2026-07-13", "2026-07-20")):
            for sign, result in ((1, receivables), (-1, payables)):
                cash += sign * sum(
                    int(row["unpaidMinor"]) for row in result["rows"]
                    if row["collectionDate"] and week_start <= row["collectionDate"] < week_end
                )
            closes.append(cash)
        self.assertEqual(closes, [3000, -3000])
        self.assertEqual(payables["ageingReconciliationResidualMinor"], "0")

    def test_missing_or_unusable_estimates_keep_overdue_balance(self):
        cases = (
            (None, "missing_estimate"),
            (estimate(sourceRevision=None), "incomplete_estimate"),
            (estimate(expectedSettlementDate="2026-07-99"), "invalid_estimate"),
            (estimate(actualSettledDate="2026-07-13"), "invalid_estimate"),
            (estimate(expectedSettlementDate="2026-07-05"), "estimate_date_elapsed"),
            (estimate(sourceRevision=""), "estimate_binding_mismatch"),
            (estimate(coveredMinor="5500"), "estimate_binding_mismatch"),
            (estimate(currency="EUR"), "estimate_binding_mismatch"),
            (estimate(sourceKind="payment_promise"), "estimate_binding_mismatch"),
            (estimate(snapshotVersion="ledger:v2"), "estimate_binding_mismatch"),
        )
        for supplied, basis in cases:
            with self.subTest(basis=basis, supplied=supplied):
                result = self.schedule(config(item("bill")), {"bill": supplied})
                self.assertEqual(result["amountByStatusMinor"]["overdue_unresolved"], "6000")
                row = result["rows"][0]
                self.assertEqual((row["timingBasis"], row["collectionDate"], row["settlementEstimate"]), (basis, None, None))

    def test_late_correction_is_ignored_at_earlier_origin(self):
        ledger = config(item("bill"))
        correction = estimate(sourceRevision="payment-run:r2", snapshotVersion="ledger:v2", availableDate="2026-07-07")
        result = self.schedule(ledger, {"bill": correction}, snapshot="ledger:v2")
        self.assertEqual(result["rows"][0]["timingBasis"], "estimate_after_cutoff")
        self.assertIsNone(result["rows"][0]["settlementEstimate"])
        self.assertEqual(result["amountByStatusMinor"]["overdue_unresolved"], "6000")
        ledger["asOfDate"] = "2026-07-07"
        corrected = self.schedule(ledger, {"bill": correction}, snapshot="ledger:v2")
        self.assertEqual(corrected["rows"][0]["settlementEstimate"]["sourceRevision"], "payment-run:r2")
        self.assertEqual(result["amountByStatusMinor"]["scheduled"], "0")

    def test_receivable_promise_at_origin_and_exclusive_end(self):
        result = self.schedule(config(item("first"), item("end")), {
            "first": estimate(sourceKind="payment_promise", expectedSettlementDate="2026-07-06"),
            "end": estimate(sourceKind="payment_promise", expectedSettlementDate="2026-07-20"),
        }, stream="receivables")
        self.assertEqual(result["amountByStatusMinor"], {
            "scheduled": "6000", "deferred": "6000", "overdue_unresolved": "0", "missing_due_date": "0", "settled": "0",
        })
        first, end = result["rows"]
        self.assertEqual(first["collectionDate"], "2026-07-06")
        self.assertEqual((end["status"], end["collectionDate"]), ("deferred", None))
        self.assertEqual(end["settlementEstimate"]["expectedSettlementDate"], "2026-07-20")

    def test_current_missing_due_and_settled_rows_match_existing_schedule(self):
        ledger = config(item("not_due", "2026-07-08"), item("late_but_dated", "2026-07-05"), item("missing", None), item("paid", unpaid="0"))
        existing = schedule_collections(ledger)
        result = self.schedule(ledger, {row["id"]: estimate() for row in existing["rows"]})
        for row, original in zip(result["rows"], existing["rows"], strict=True):
            self.assertEqual({key: row[key] for key in original}, original)
            self.assertIsNone(row["settlementEstimate"])
        self.assertEqual(result["amountByStatusMinor"], existing["amountByStatusMinor"])

    def test_wide_minor_units_are_exact_and_reconcile(self):
        wide = "9007199254740993"
        result = self.schedule(config(item("bill", unpaid=wide), item("missing")), {"bill": estimate(coveredMinor=wide)})
        self.assertEqual(result["openingOpenMinor"], "9007199254746993")
        self.assertEqual(result["amountByStatusMinor"]["scheduled"], wide)
        self.assertEqual(result["amountByStatusMinor"]["overdue_unresolved"], "6000")
        self.assertEqual(result["ageingReconciliationResidualMinor"], "0")

    def test_bounds_and_item_scope_are_enforced(self):
        ledger = config(item("bill"))
        with self.assertRaisesRegex(NumericalError, "ESTIMATE_ITEMS"):
            self.schedule(ledger, {"another-ledger-item": estimate()})
        with self.assertRaisesRegex(NumericalError, "INVALID_SNAPSHOT"):
            self.schedule(ledger, snapshot="")
        with self.assertRaisesRegex(NumericalError, "INVALID_STREAM"):
            self.schedule(ledger, stream="inventory")
        ledger["endExclusive"] = "2026-10-05"  # 91 calendar days.
        self.schedule(ledger)
        ledger["endExclusive"] = "2026-10-06"
        with self.assertRaisesRegex(NumericalError, "HORIZON_LIMIT"):
            self.schedule(ledger)
