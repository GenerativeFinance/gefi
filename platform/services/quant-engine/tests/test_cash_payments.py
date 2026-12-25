from copy import deepcopy
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.cash_order_gap import cash_need
from gefi_quant.cash_payments import compare_settlements, payment_events

START = "2027-02-01"


def payment(identifier, due, value, approved=None, settled=None, observed=None, approval_ref=None):
    return {"id": identifier, "dueOn": due, "amountMinor": value, "approval": approved and {"ref": approval_ref or f"approval-{identifier}", "approvedOn": approved},
            "settlement": settled and {"ref": f"bank-{identifier}", "settledOn": settled, "observedOn": observed or settled}}


# Opening cash of 100,000.00 on 1 February already reflects the rent that the bank showed on 29 January.
PAYMENTS = [
    payment("rent", "2027-01-31", "2000000", "2027-01-20", "2027-01-29"),
    payment("supplier", "2027-02-10", "3000000", "2027-01-25", "2027-02-10", "2027-02-11"),
    payment("tax", "2027-02-15", "4000000"),
    payment("legal", "2027-01-15", "500000", "2027-01-10"),
    payment("rebate", "2027-02-20", "100000", "2027-02-02", "2027-02-05"),
]


def book(events, cash="10000000"):
    return {"currency": "USD", "minorDigits": 2, "entityId": "synthetic-co", "scenarioId": "base", "startDate": START, "endDate": "2027-02-28", "bookCashMinor": cash,
            "restrictedCashMinor": "0", "floorMinor": "0", "bridgeMinor": "0", "events": events}


class CashPayments(unittest.TestCase):
    def test_a_settled_payment_leaves_once_and_an_unapproved_one_is_still_owed(self):
        before = deepcopy(PAYMENTS)
        result = payment_events(PAYMENTS, START)
        self.assertEqual(PAYMENTS, before)
        self.assertEqual([(e["id"], e["date"], e["amountMinor"]) for e in result["events"]],
                         [("supplier", "2027-02-10", "3000000"), ("tax", "2027-02-15", "4000000"), ("legal", START, "500000"), ("rebate", "2027-02-20", "100000")])
        self.assertEqual((result["overdueIds"], result["amountByStatusMinor"]), (["legal"], {"settled": "2000000", "approved": "3500000", "awaiting_approval": "4100000"}))
        # 10,000,000 less 3,000,000, 4,000,000, 500,000 and 100,000. The rent is not taken again.
        self.assertEqual(cash_need(book(result["events"]))["closingMinor"], "2400000")
        self.assertEqual(cash_need(book(result["events"], "7000000"))["need"]["maximumMinor"], "600000")

    def test_later_records_do_not_change_the_forecast(self):
        early = deepcopy(PAYMENTS)
        early[1]["settlement"] = None
        early[4]["settlement"] = early[4]["approval"] = None
        self.assertEqual(payment_events(early, START), payment_events(PAYMENTS, START))

    def test_a_settlement_seen_after_the_start_is_not_known_at_the_start(self):
        rows = [payment("rent", "2027-01-31", "2000000", "2027-01-20", "2027-01-29", "2027-02-01"), payment("fee", "2027-01-31", "100", "2027-01-20", "2027-01-29", "2027-02-02")]
        result = payment_events(rows, START)
        self.assertEqual(([e["id"] for e in result["events"]], result["overdueIds"]), (["fee"], ["fee"]))
        self.assertEqual([(row["id"], row["status"]) for row in compare_settlements(rows, START, "2027-02-02")["payments"]], [("fee", "before_start")])

    def test_a_payment_due_on_the_start_date_is_not_overdue(self):
        result = payment_events([payment("today", START, "1")], START)
        self.assertEqual((result["events"][0]["date"], result["overdueIds"]), (START, []))
        seen_later = [payment("today", START, "1", START, START, "2027-02-02")]
        self.assertEqual(compare_settlements(seen_later, START, "2027-02-02")["payments"][0]["status"], "as_expected")

    def test_outcomes_need_an_observation_by_the_cutoff(self):
        def states(cutoff):
            result = compare_settlements(PAYMENTS, START, cutoff)
            return {row["id"]: (row["status"], row["approvalStatus"]) for row in result["payments"]}, result["expectedMinor"], result["observedMinor"], result["differenceMinor"]
        # The bank showed the supplier's payment of the 10th only on the 11th.
        self.assertEqual(states("2027-02-10"), ({"supplier": ("not_observed", "approved"), "legal": ("not_observed", "approved"), "rebate": ("early", "settled")}, "3500000", "100000", "-3400000"))
        self.assertEqual(states("2027-02-15"), ({"supplier": ("as_expected", "settled"), "tax": ("not_observed", "awaiting_approval"), "legal": ("not_observed", "approved"), "rebate": ("early", "settled")},
                                                "7500000", "3100000", "-4400000"))
        late = [payment("late", "2027-02-10", "100", "2027-02-01", "2027-02-12")]
        self.assertEqual(compare_settlements(late, START, "2027-02-12")["payments"][0]["status"], "late")
        self.assertEqual(compare_settlements(late, START, "2027-02-12")["differenceMinor"], "0")

    def test_one_approval_may_cover_a_run_but_an_observation_covers_one_payment(self):
        run = [payment(name, "2027-02-10", "100", "2027-01-25", "2027-02-10", approval_ref="run-7") for name in ("a", "b")]
        self.assertEqual(payment_events(run, START)["amountByStatusMinor"]["approved"], "200")
        for change in (lambda rows: rows[1]["settlement"].update(ref="bank-a"), lambda rows: rows[1]["settlement"].update(ref="approval-c")):
            rows = [*deepcopy(run), payment("c", "2027-02-10", "100", "2027-01-25")]
            change(rows)
            with self.assertRaises(NumericalError) as caught:
                payment_events(rows, START)
            self.assertEqual(caught.exception.code, "OBSERVATION_REUSED")

    def test_refusals(self):
        def code(work):
            with self.assertRaises(NumericalError) as caught:
                work()
            return caught.exception.code
        self.assertEqual(code(lambda: payment_events([payment("x", START, "1", None, START)], START)), "SETTLED_WITHOUT_APPROVAL")
        self.assertEqual(code(lambda: payment_events([payment("x", START, "1", "2027-02-02", START)], START)), "SETTLED_WITHOUT_APPROVAL")
        self.assertEqual(code(lambda: payment_events([PAYMENTS[2], PAYMENTS[2]], START)), "DUPLICATE_ID")
        self.assertEqual(code(lambda: payment_events(None, START)), "INPUT_FIELDS")
        self.assertEqual(code(lambda: compare_settlements(PAYMENTS, START, "2027-01-31")), "INVALID_CUTOFFS")


if __name__ == "__main__":
    unittest.main()
