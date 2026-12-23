"""#161 part 2A: working-capital-1.0.0 at the signed 64-bit boundary and on malformed invoice rows.

Test-only. working_capital.py, working-capital.ts, the declarations and the receipts are unchanged. Rows r = 0 and
r = 2 are permanent. Row r = 1 records a known limitation of the 1.0.0 bytes: the change in working capital is
range-checked but its negation, the cash effect, is not, so 1.0.0 can post 2**63, which the shared money parser
refuses. A range check is an owner decision for a new version; when it lands, this row stays true of 1.0.0.
The twin TypeScript checks are packages/calc/src/working-capital-boundaries.test.ts.
"""
import copy
import unittest

from gefi_quant.cash import NumericalError, amount
from gefi_quant.working_capital import schedule_collections, working_capital_period
from gefi_quant.working_capital_101 import forecast_working_capital_101, working_capital_period_101

MAX = 2**63 - 1


def boundary(r: int) -> dict:
    """Opening receivables and collections are r; cost of sales, credit and inventory purchases are int64 max."""
    return {"currency": "USD", "minorDigits": 2, "startDate": "2026-04-01", "endExclusive": "2026-05-01",
            "opening": {"receivablesMinor": str(r), "inventoryMinor": "0", "payablesMinor": "0"},
            "creditSalesMinor": "0", "collectionsMinor": str(r), "receivableWriteoffsMinor": "0",
            "inventoryPurchasesMinor": str(MAX), "costOfSalesMinor": str(MAX), "inventoryWritedownsMinor": "0",
            "creditPurchasesMinor": str(MAX), "supplierPaymentsMinor": "0"}


COLLECTIONS = {"currency": "USD", "minorDigits": 2, "asOfDate": "2026-02-01", "endExclusive": "2026-03-01",
               "delayDays": 15, "invoices": [{"id": "a", "dueDate": "2026-01-31", "unpaidMinor": "1000", "currency": "USD"}]}


class WorkingCapitalInt64Boundary(unittest.TestCase):
    def test_r0_cash_effect_is_int64_max_and_parses(self):
        out = working_capital_period(boundary(0))
        self.assertEqual(out["changeWorkingCapitalMinor"], str(-MAX))
        self.assertEqual(out["workingCapitalCashEffectMinor"], str(MAX))
        self.assertEqual(out["reconciliationResidualMinor"], "0")
        self.assertEqual(amount(out["workingCapitalCashEffectMinor"]), MAX)

    def test_r1_known_limitation_of_1_0_0_cash_effect_leaves_int64(self):
        out = working_capital_period(boundary(1))
        self.assertEqual(out["modelVersion"], "working-capital-1.0.0")
        self.assertEqual(out["changeWorkingCapitalMinor"], str(-(MAX + 1)))
        self.assertEqual(out["workingCapitalCashEffectMinor"], str(MAX + 1))
        self.assertEqual(out["reconciliationResidualMinor"], "0")
        with self.assertRaises(NumericalError) as raised:
            amount(out["workingCapitalCashEffectMinor"])
        self.assertEqual(raised.exception.code, "AMOUNT_RANGE")

    def test_r2_change_leaves_int64_and_is_refused(self):
        with self.assertRaises(NumericalError) as raised:
            working_capital_period(boundary(2))
        self.assertEqual(raised.exception.code, "AMOUNT_RANGE")


class InvoiceRowCodes(unittest.TestCase):
    """Python raises INVOICE_FIELDS where TypeScript raises INPUT_FIELDS (an undeclared mapping, pinned here)."""

    def malformed(self):
        omitted = copy.deepcopy(COLLECTIONS); del omitted["invoices"][0]["dueDate"]
        extra = copy.deepcopy(COLLECTIONS); extra["invoices"][0]["note"] = "x"
        scalar = copy.deepcopy(COLLECTIONS); scalar["invoices"][0] = "a"
        return {"omitted dueDate": omitted, "extra key": extra, "not an object": scalar}

    def test_malformed_rows_raise_invoice_fields(self):
        for name, config in self.malformed().items():
            with self.subTest(name), self.assertRaises(NumericalError) as raised:
                schedule_collections(config)
            self.assertEqual((raised.exception.code, raised.exception.field), ("INVOICE_FIELDS", "invoices"))

    def test_explicit_null_due_date_is_missing_due_date_not_an_error(self):
        config = copy.deepcopy(COLLECTIONS); config["invoices"][0]["dueDate"] = None
        out = schedule_collections(config)
        self.assertEqual(out["rows"][0]["status"], "missing_due_date")
        self.assertEqual(out["amountByStatusMinor"]["missing_due_date"], "1000")
        self.assertEqual(out["ageingReconciliationResidualMinor"], "0")


class WorkingCapitalRangeSuccessor(unittest.TestCase):
    def test_preserves_the_highest_valid_effect_and_refuses_the_next_cent(self):
        valid = working_capital_period_101(boundary(0))
        self.assertEqual(valid, {**working_capital_period(boundary(0)), "modelVersion": "working-capital-1.0.1"})
        with self.assertRaises(NumericalError) as raised:
            working_capital_period_101(boundary(1))
        self.assertEqual((raised.exception.code, raised.exception.field), ("AMOUNT_RANGE", "workingCapitalCashEffectMinor"))
        with self.assertRaisesRegex(NumericalError, "AMOUNT_RANGE"):
            working_capital_period_101(boundary(2))

    def test_forecast_cannot_return_a_period_with_an_unrepresentable_effect(self):
        config = boundary(1)
        forecast = {key: config.pop(key) for key in ("currency", "minorDigits", "opening")}
        with self.assertRaises(NumericalError) as raised:
            forecast_working_capital_101({**forecast, "periods": [config]})
        self.assertEqual((raised.exception.code, raised.exception.field), ("AMOUNT_RANGE", "workingCapitalCashEffectMinor"))
        valid = forecast_working_capital_101({
            **forecast, "opening": boundary(0)["opening"], "periods": [{**config, "collectionsMinor": "0"}],
        })
        self.assertEqual(valid["modelVersion"], "working-capital-1.0.1")
        self.assertEqual(valid["periods"][0]["modelVersion"], valid["modelVersion"])
        self.assertEqual(valid["periods"][0]["workingCapitalCashEffectMinor"], str(MAX))


if __name__ == "__main__":
    unittest.main()
