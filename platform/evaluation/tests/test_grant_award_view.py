import json
import unittest
from hashlib import sha256

from grant_award_view import PLAN, PLATFORM, STORED, build, encode, pinned, put


def outcome(report, case_id):
    return json.loads(next(case for case in report["cases"] if case["id"] == case_id)["outcome"]["json"])


class GrantAwardViewTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.report = build()
        cls.plan = json.loads(PLAN.read_text())

    def test_the_stored_file_is_a_fresh_replay(self):
        self.assertEqual(STORED.read_text(), encode(self.report))

    def test_each_record_matches_its_digest(self):
        self.assertEqual(len(self.report["cases"]), 17)
        self.assertEqual(len({case["id"] for case in self.report["cases"]}), 17)
        for case in self.report["cases"]:
            for part in ("input", "outcome"):
                self.assertEqual(sha256(case[part]["json"].encode()).hexdigest(), case[part]["sha256"], case["id"])

    def test_the_code_is_the_committed_file_and_a_changed_file_is_refused(self):
        self.assertEqual(self.report["plan"]["sha256"], sha256(PLAN.read_bytes()).hexdigest())
        for producer in self.report["producers"]:
            self.assertEqual(sha256((PLATFORM / producer["path"]).read_bytes()).hexdigest(), producer["sha256"], producer["path"])
        with self.assertRaisesRegex(ValueError, "grant_award_reconciliation.py changed"):
            pinned(dict(self.plan["producers"][0], sha256="0" * 64))

    def test_a_plan_can_only_change_an_input_that_exists(self):
        with self.assertRaisesRegex(ValueError, "Unknown input"):
            put({"receipts": []}, ["awards"], [])
        with self.assertRaisesRegex(ValueError, "Unknown input"):
            put({"receipts": []}, ["receipts", 1], {})

    def test_the_worked_case(self):
        result = outcome(self.report, "worked")["result"]
        row = result["awards"][0]
        self.assertEqual((row["documentedAwardMinor"], row["settledReceiptsMinor"], row["eligibleSpendMinor"]), ("10000000", "4000000", "1500000"))
        self.assertEqual((row["outstandingMinor"], row["unspentReceiptsMinor"], row["availableForUnrelatedPayrollMinor"]), ("6000000", "2500000", "0"))
        self.assertEqual((row["currency"], row["minorDigits"], row["restriction"]), ("USD", 2, "restricted_grant"))
        self.assertEqual(result["reportState"], "independent_review_required")
        self.assertEqual(result["version"], "restricted-grant-reconciliation-reference-1.0.0")

    def test_a_split_invoice_cannot_be_charged_twice(self):
        result = outcome(self.report, "split-two-awards")["result"]
        self.assertEqual([charge["amountMinor"] for charge in result["charges"]], ["1100000", "400000"])
        self.assertEqual(result["allocatedExpenses"][0]["unallocatedEligibleMinor"], "0")
        self.assertEqual(result["awards"][1]["eligibleSpendAheadOfReceiptsMinor"], "400000")
        self.assertEqual(result["currencyTotals"][0]["unspentReceiptsMinor"], "2900000")
        self.assertEqual(outcome(self.report, "split-one-cent-over"), {"status": "refused", "code": "EXPENSE_OVERALLOCATED", "field": "expense"})

    def test_each_refusal_code(self):
        expected = {
            "bank-reference-twice": "DUPLICATE_SETTLEMENT", "receipt-promised": "RECEIPT_NOT_SETTLED", "receipt-after-cutoff": "AFTER_REPORT_CUTOFF",
            "receipt-above-award": "RECEIPTS_EXCEED_AWARD", "invoice-corrected-old-allocation": "EXPENSE_REVISION_MISMATCH",
            "award-terms-changed": "AWARD_REVISION_MISMATCH", "receipt-permission-withdrawn": "EVIDENCE_UNAVAILABLE",
            "invoice-permission-withdrawn": "EVIDENCE_UNAVAILABLE", "charge-other-project": "REPORT_SCOPE_MISMATCH",
            "expense-before-period": "EXPENSE_INELIGIBLE", "expense-unrelated-payroll": "EXPENSE_INELIGIBLE", "expense-other-currency": "CURRENCY_MISMATCH",
        }
        for case_id, code in expected.items():
            result = outcome(self.report, case_id)
            self.assertEqual((result["status"], result["code"]), ("refused", code), case_id)
            self.assertNotIn("result", result)
        refused = [case["id"] for case in self.report["cases"] if json.loads(case["outcome"]["json"])["status"] == "refused"]
        self.assertEqual(sorted(refused), sorted([*expected, "split-one-cent-over"]))

    def test_a_corrected_invoice_gives_a_different_reconciliation(self):
        first, corrected = outcome(self.report, "worked")["result"], outcome(self.report, "invoice-corrected-reallocated")["result"]
        self.assertNotEqual(first["reconciliationSha256"], corrected["reconciliationSha256"])
        self.assertEqual((corrected["reportRevision"], corrected["allocatedExpenses"][0]["evidenceRef"], corrected["awards"][0]["eligibleSpendMinor"]),
                         ("draft-v2", "corrected-invoice", "1499999"))
        self.assertEqual(corrected["reportState"], "independent_review_required")

    def test_two_currencies_are_kept_apart(self):
        totals = outcome(self.report, "two-currencies")["result"]["currencyTotals"]
        self.assertEqual([(row["currency"], row["outstandingMinor"]) for row in totals], [("EUR", "800000"), ("USD", "6000000")])

    def test_every_plan_case_is_one_from_the_reference_test(self):
        """The base input must be the reference test's own fixture, so no figure is invented here."""
        import importlib.util
        path = PLATFORM / "services/quant-engine/tests/test_grant_award_reconciliation.py"
        spec = importlib.util.spec_from_file_location("reference_award_test", path)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        self.assertEqual(self.plan["input"], module.fixture())
        self.assertEqual(json.loads(self.report["cases"][0]["input"]["json"]), module.fixture())


if __name__ == "__main__":
    unittest.main()
