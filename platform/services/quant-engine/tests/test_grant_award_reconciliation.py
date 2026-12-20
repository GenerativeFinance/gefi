from copy import deepcopy
from decimal import Decimal
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.grant_award_reconciliation import reconcile_grant_awards

SCOPE = {"projectId": "synthetic-project", "entityId": "synthetic-entity"}
USD = {"currency": "USD", "minorDigits": 2}


def fixture():
    return {
        **SCOPE, "through": "2027-02-28", "reportRevision": "draft-v1",
        "awards": [{
            **SCOPE, **USD, "id": "award-1", "revision": "terms-v1", "termsRef": "fictional-award-letter",
            "restriction": "restricted_grant", "approvedBudgetMinor": "12000000", "documentedAwardMinor": "10000000",
            "eligibleFrom": "2027-02-01", "eligibleUntilExclusive": "2027-04-01", "eligibleCategories": ["research"],
        }],
        "receipts": [{
            **SCOPE, **USD, "id": "receipt-1", "awardId": "award-1", "awardRevision": "terms-v1",
            "state": "settled", "date": "2027-02-03", "evidenceState": "permitted", "evidenceRef": "fictional-bank-record",
            "settlementRef": "fictional-external-transfer", "amountMinor": "4000000",
        }],
        "expenses": [{
            **SCOPE, **USD, "id": "expense-1", "revision": "invoice-v1", "date": "2027-02-04",
            "evidenceState": "permitted", "evidenceRef": "fictional-invoice",
            "category": "research", "eligibleMinor": "1500000",
        }],
        "charges": [{
            **SCOPE, **USD, "id": "charge-1", "awardId": "award-1", "awardRevision": "terms-v1",
            "expenseId": "expense-1", "expenseRevision": "invoice-v1", "amountMinor": "1500000",
        }],
    }


class GrantAwardReconciliationTest(unittest.TestCase):
    def test_exact_award_settlement_and_unspent_restricted_balance(self):
        report = reconcile_grant_awards(fixture())
        row = report["awards"][0]
        award, received, spent = map(Decimal, ("100000", "40000", "15000"))
        self.assertEqual(Decimal(row["outstandingMinor"]) / 100, award - received)
        self.assertEqual(Decimal(row["unspentReceiptsMinor"]) / 100, received - spent)
        self.assertEqual(row["availableForUnrelatedPayrollMinor"], "0")
        self.assertEqual(report["settlements"][0]["evidenceRef"], "fictional-bank-record")
        self.assertEqual(report["reportState"], "independent_review_required")

    def test_split_allocations_are_allowed_but_cannot_double_charge_an_invoice(self):
        data = fixture()
        data["awards"].append({**data["awards"][0], "id": "award-2", "termsRef": "second-fictional-letter"})
        data["charges"][0]["amountMinor"] = "1100000"
        data["charges"].append({**data["charges"][0], "awardId": "award-2", "id": "charge-2", "amountMinor": "400000"})
        report = reconcile_grant_awards(data)
        self.assertEqual(report["allocatedExpenses"][0]["unallocatedEligibleMinor"], "0")
        self.assertEqual(report["awards"][1]["eligibleSpendAheadOfReceiptsMinor"], "400000")
        self.assertEqual(report["currencyTotals"][0]["unspentReceiptsMinor"], "2900000")
        data["charges"][1]["amountMinor"] = "400001"
        with self.assertRaisesRegex(NumericalError, "EXPENSE_OVERALLOCATED"):
            reconcile_grant_awards(data)

    def test_repeated_bank_reference_is_refused_even_with_a_new_receipt_id(self):
        data = fixture()
        data["receipts"].append({**data["receipts"][0], "id": "receipt-2"})
        with self.assertRaisesRegex(NumericalError, "DUPLICATE_SETTLEMENT"):
            reconcile_grant_awards(data)

    def test_corrected_invoice_and_changed_award_need_reconciled_allocations(self):
        original = fixture()
        first_report = reconcile_grant_awards(original)
        corrected = deepcopy(original)
        corrected["expenses"][0].update(revision="invoice-v2", eligibleMinor="1499999", evidenceRef="corrected-invoice")
        with self.assertRaisesRegex(NumericalError, "EXPENSE_REVISION_MISMATCH"):
            reconcile_grant_awards(corrected)
        corrected["charges"][0].update(expenseRevision="invoice-v2", amountMinor="1499999")
        corrected["reportRevision"] = "draft-v2"
        changed_report = reconcile_grant_awards(corrected)
        self.assertNotEqual(changed_report["reconciliationSha256"], first_report["reconciliationSha256"])
        self.assertEqual(first_report["allocatedExpenses"][0]["evidenceRef"], "fictional-invoice")
        self.assertEqual(changed_report["reportState"], "independent_review_required")
        corrected["awards"][0]["revision"] = "terms-v2"
        with self.assertRaisesRegex(NumericalError, "AWARD_REVISION_MISMATCH"):
            reconcile_grant_awards(corrected)

    def test_revoked_permission_or_cross_project_records_are_not_reconciled(self):
        for group in ("receipts", "expenses"):
            data = fixture()
            data[group][0]["evidenceState"] = "revoked"
            with self.subTest(group=group), self.assertRaisesRegex(NumericalError, "EVIDENCE_UNAVAILABLE"):
                reconcile_grant_awards(data)
        data = fixture()
        data["charges"][0]["projectId"] = "other-project"
        with self.assertRaisesRegex(NumericalError, "REPORT_SCOPE_MISMATCH"):
            reconcile_grant_awards(data)

    def test_receipts_must_be_settled_and_within_the_reporting_cutoff(self):
        for patch, reason in [({"state": "promised"}, "RECEIPT_NOT_SETTLED"),
                              ({"date": "2027-03-01"}, "AFTER_REPORT_CUTOFF"),
                              ({"amountMinor": "10000001"}, "RECEIPTS_EXCEED_AWARD")]:
            data = fixture()
            data["receipts"][0].update(patch)
            with self.subTest(reason=reason), self.assertRaisesRegex(NumericalError, reason):
                reconcile_grant_awards(data)

    def test_payment_category_permitted_period_and_currency_are_explicit(self):
        for patch, reason in [({"date": "2027-01-31"}, "EXPENSE_INELIGIBLE"),
                              ({"category": "unrelated-payroll"}, "EXPENSE_INELIGIBLE"),
                              ({"currency": "EUR"}, "CURRENCY_MISMATCH")]:
            data = fixture()
            data["expenses"][0].update(patch)
            with self.subTest(reason=reason), self.assertRaisesRegex(NumericalError, reason):
                reconcile_grant_awards(data)

    def test_currency_totals_keep_distinct_currencies(self):
        data = fixture()
        data["awards"].append({**data["awards"][0], "id": "award-eur", "currency": "EUR",
                               "documentedAwardMinor": "800000", "approvedBudgetMinor": "800000"})
        totals = reconcile_grant_awards(data)["currencyTotals"]
        self.assertEqual([row["currency"] for row in totals], ["EUR", "USD"])
        self.assertEqual([row["outstandingMinor"] for row in totals], ["800000", "6000000"])

    def test_digest_preserves_the_terms_and_expense_dimensions_behind_equal_totals(self):
        original = fixture()
        before = reconcile_grant_awards(original)
        for change in ("terms", "expense"):
            data = deepcopy(original)
            if change == "terms":
                data["awards"][0]["eligibleCategories"].append("training")
            else:
                data["expenses"][0]["date"] = "2027-02-05"
            with self.subTest(change=change):
                after = reconcile_grant_awards(data)
                self.assertEqual(after["currencyTotals"], before["currencyTotals"])
                self.assertNotEqual(after["reconciliationSha256"], before["reconciliationSha256"])
