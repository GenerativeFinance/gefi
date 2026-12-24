"""GF-M49 rules that no other quant-engine test protected (#1236). Expected values are worked out by hand."""
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.working_capital import BALANCES, FLOWS, ratio_days, schedule_collections, working_capital_period


def period(**changes):
    config = {"currency": "USD", "minorDigits": 2, "startDate": "2026-04-01", "endExclusive": "2026-05-01",
              "opening": dict.fromkeys(BALANCES, "100"), **dict.fromkeys(FLOWS, "0")}
    config["opening"].update({k: changes.pop(k) for k in BALANCES if k in changes})
    return {**config, **changes}


def collections(due="2026-01-31", **changes):
    invoice = {"id": "a", "dueDate": due, "unpaidMinor": "1000", "currency": "USD"}
    return {"currency": "USD", "minorDigits": 2, "asOfDate": "2026-02-01", "endExclusive": "2026-03-01",
            "delayDays": 0, "invoices": [invoice], **changes}


class WorkingCapitalRules(unittest.TestCase):
    def refused(self, code, field, function, *args):
        with self.assertRaises(NumericalError) as raised:
            function(*args)
        self.assertEqual((raised.exception.code, raised.exception.field), (code, field))

    def test_a_period_is_at_most_366_days(self):
        self.assertEqual(ratio_days("1", "1", "1", 366)["numerator"], "366")
        self.refused("INVALID_INTEGER", "periodDays", ratio_days, "1", "1", "1", 367)
        self.assertEqual(working_capital_period(period(endExclusive="2027-04-02"))["periodDays"], 366)
        self.refused("INVALID_INTEGER", "periodDays", working_capital_period, period(endExclusive="2027-04-03"))
        # The length is checked before the amounts, so a bad period is reported first.
        self.refused("INVALID_INTEGER", "periodDays", working_capital_period, period(endExclusive="2027-04-03", creditSalesMinor=None))

    def test_every_negative_amount_is_refused(self):
        for name in FLOWS + BALANCES:
            with self.subTest(name=name):
                self.refused("NEGATIVE_DOMAIN", name, working_capital_period, period(**{name: "-1"}))

    def test_each_balance_may_close_at_zero_but_not_below(self):
        for balance, flow in (("receivablesMinor", "collectionsMinor"), ("inventoryMinor", "costOfSalesMinor"),
                              ("payablesMinor", "supplierPaymentsMinor")):
            with self.subTest(balance=balance):
                self.assertEqual(working_capital_period(period(**{flow: "100"}))["closing"][balance], "0")
                self.refused("NEGATIVE_CLOSING_BALANCE", "closing", working_capital_period, period(**{flow: "101"}))

    def test_supplier_credit_above_assets_is_not_a_funding_gap(self):
        # 100 + 100 - 500 = -300 of working capital: suppliers fund the business.
        result = working_capital_period(period(payablesMinor="500"))
        self.assertEqual((result["closingWorkingCapitalMinor"], result["fundingGapLevelMinor"]), ("-300", "0"))

    def test_invoices_are_refused_when_they_cannot_be_added_up(self):
        invoice = collections()["invoices"][0]
        for code, field, invoices in (
            ("INVOICE_ID", "invoices", [invoice, invoice]),
            ("CURRENCY_MISMATCH", "a", [{**invoice, "currency": "EUR"}]),
            ("NEGATIVE_DOMAIN", "a", [{**invoice, "unpaidMinor": "-1"}]),
        ):
            with self.subTest(code=code):
                self.refused(code, field, schedule_collections, collections(invoices=invoices))

    def test_horizon_and_date_edges(self):
        self.refused("INVALID_HORIZON", "endExclusive", schedule_collections, collections(endExclusive="2026-02-01"))
        self.refused("DATE_RANGE", "a", schedule_collections, collections(due="9999-12-31", delayDays=1))
        for due, status, age in (("2026-01-31", "overdue_unresolved", 1), ("2026-02-01", "scheduled", 0),
                                 ("2026-02-28", "scheduled", 0), ("2026-03-01", "deferred", 0)):
            with self.subTest(due=due):
                [row] = schedule_collections(collections(due=due))["rows"]
                self.assertEqual((row["status"], row["ageDaysPastDue"]), (status, age))


if __name__ == "__main__":
    unittest.main()
