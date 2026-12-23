from copy import deepcopy
from datetime import date, timedelta
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.cash_bridge import bridge

START = "2027-02-01"
MONTH_ENDS = [(date(2027 + (n + 2) // 12, (n + 2) % 12 + 1, 1) - timedelta(days=1)).isoformat() for n in range(24)]


def after(when, days):
    return (date.fromisoformat(when) + timedelta(days=days)).isoformat()


def company():
    """USD 500,000 of cash. Each month end bills 100,000, collected 15 days later, and pays 90,000. An engineer costs 10,000 a month
    from 16 April 2027. 200,000 of equity arrives on 10 June 2027. One old invoice of 30,000: 5,000 written off, 10,000 promised for
    20 February, 15,000 with no promise. Each route below is written out separately, as three teams would."""
    salaries = [0, 0, 500_000] + [1_000_000] * 21  # April is 15 of 30 days
    return {
        "entityId": "synthetic-co", "scenarioId": "base", "currency": "USD", "minorDigits": 2, "startDate": START, "bookCashMinor": "50000000", "restrictedCashMinor": "4000000", "floorMinor": "1000000",
        "ledger": {
            "delayDays": 15, "expectedBillings": [{"id": str(n), "dueDate": end, "unpaidMinor": "10000000"} for n, end in enumerate(MONTH_ENDS)],
            "openInvoices": [{"id": "old", "faceMinor": "3000000", "issuedOn": "2026-12-01", "settlements": [], "writeOffs": [{"id": "w", "knownOn": "2027-01-20", "amountMinor": "500000"}],
                              "promises": [{"id": "p", "revision": 1, "knownOn": "2027-01-10", "dueOn": "2027-02-10", "amountMinor": "2500000"},
                                           {"id": "p", "revision": 2, "knownOn": "2027-01-25", "dueOn": "2027-02-20", "amountMinor": "1000000"}]}],
            "events": [{"id": "equity", "date": "2027-06-10", "kind": "receipt", "amountMinor": "20000000", "order": None}]
            + [{"id": f"costs-{n}", "date": end, "kind": "payment", "amountMinor": "9000000", "order": None} for n, end in enumerate(MONTH_ENDS)]
            + [{"id": f"salary-{n}", "date": end, "kind": "payment", "amountMinor": str(pay), "order": None} for n, (end, pay) in enumerate(zip(MONTH_ENDS, salaries)) if pay]},
        "runway": {
            "cash": {"currency": "USD", "minorDigits": 2, "startDate": START, "horizonMonths": 24, "openingCashMinor": "50000000", "thresholdMinor": "5000000", "monthlyReceiptsMinor": "10000000",
                     "monthlyPaymentsMinor": "9000000", "growthPpm": 0, "collectionDelayDays": 15, "events": [{"id": "old", "date": "2027-03-07", "amountMinor": "1000000", "currency": "USD"}]},
            "hires": [{"id": "engineer", "startDate": "2027-04-16", "endExclusive": None, "monthlyCostMinor": "1000000"}], "funding": [{"id": "round", "date": "2027-06-10", "amountMinor": "20000000"}],
            "fundingScenarioId": "base", "sourceObservedOn": START, "maxAgeDays": 0, "stalePolicy": "block"},
        "plan": {
            "currency": "USD", "minorDigits": 2, "startDate": START, "openingCashMinor": "50000000", "thresholdMinor": "5000000", "openingCustomers": 100, "monthlyPriceMinor": "100000", "churnPpm": 0,
            "grossMarginPpm": 1_000_000, "collectionDelayDays": 15, "periods": [{"leads": 0, "conversionPpm": 0, "operatingExpenseMinor": "9000000"} for _ in range(24)],
            "openingInvoices": [{"id": "old-promised", "dueDate": "2027-02-20", "unpaidMinor": "1000000", "currency": "USD"}, {"id": "old-rest", "dueDate": None, "unpaidMinor": "1500000", "currency": "USD"}],
            "hires": [{"id": "engineer", "startDate": "2027-04-16", "endExclusive": None, "monthlyCostMinor": "1000000"}], "funding": [{"id": "round", "date": "2027-06-10", "amountMinor": "20000000"}],
            "scenarioId": "base", "sourceObservedOn": START, "maxAgeDays": 0, "stalePolicy": "block", "contractPolicy": "monthly_postpaid_no_deferred_revenue", "financingPolicy": "equity_only_no_debt"}}


class CashBridge(unittest.TestCase):
    def test_three_models_agree_at_every_week_and_month_end(self):
        request = company()
        before = deepcopy(request)
        result = bridge(request)
        self.assertEqual((request, result["status"], result["breaks"], result["firstDifferences"]), (before, "reconciled", [], []))
        self.assertEqual((len(result["weekly"]), len(result["monthly"]), result["weekly"][0]["date"], result["weekly"][-1]["date"], result["monthly"][-1]["date"]), (13, 24, "2027-02-07", "2027-05-02", "2029-01-31"))
        # 28 February 2027, a Sunday, is both a week end and a month end: 13 + 24 - 1 dates, three pairs each.
        self.assertEqual(result["comparisons"], 36 * 3)
        months = {row["date"]: (row["ledgerMinor"], row["runwayMinor"], row["planMinor"]) for row in result["monthly"]}
        # 460,000 spendable. February pays 90,000. March adds 100,000 and the promised 10,000, and pays 90,000.
        # April adds 10,000 less 5,000 of salary. May: 0. June: the equity. From then on 100,000 in and 100,000 out.
        for when, close in (("2027-02-28", 37_000_000), ("2027-03-31", 39_000_000), ("2027-04-30", 39_500_000), ("2027-05-31", 39_500_000), ("2027-06-30", 59_500_000), ("2029-01-31", 59_500_000)):
            self.assertEqual(months[when], (str(close),) * 3, when)
        self.assertEqual({row["date"]: row["planMinor"] for row in result["weekly"]}["2027-03-07"], "38000000")
        self.assertEqual([(row["model"], row.get("modelVersion")) for row in result["models"]], [("GF-M49", None), ("GF-M38", "runway-1.0.0"), ("GF-M31", "startup-1.0.0")])
        self.assertEqual((result["need"]["maximumMinor"], result["accuracy"]["status"]), ("0", "unassessed"))

    def test_a_write_off_and_an_unpromised_balance_bring_no_cash(self):
        result = bridge(company())
        self.assertEqual(result["receivables"], {"openMinor": "2500000", "writtenOffMinor": "500000", "unresolvedMinor": "1500000",
                                                 # The last bill, of 31 January 2029, is collected after the plan ends.
                                                 "notCollectedMinor": {"deferred": "10000000", "overdue_unresolved": "0", "missing_due_date": "1500000"}})
        # A runway that still counts the full invoice parts from the others in the week the promise is collected.
        request = company()
        request["runway"]["cash"]["events"][0]["amountMinor"] = "3000000"
        result = bridge(request)
        self.assertEqual((result["status"], result["firstDifferences"]), ("breaks", [
            {"left": "ledger", "right": "runway", "date": "2027-03-07", "moneyInDeltaMinor": "-2000000", "moneyOutDeltaMinor": "0", "closeDeltaMinor": "-2000000"},
            {"left": "plan", "right": "runway", "date": "2027-03-07", "moneyInDeltaMinor": "-2000000", "moneyOutDeltaMinor": "0", "closeDeltaMinor": "-2000000"}]))
        # Every later date carries it: 9 week ends from 7 March, and 23 month ends.
        self.assertEqual(sum(row["left"] == "ledger" for row in result["breaks"]), 9 + 23)

    def test_one_minor_unit_is_a_break(self):
        request = company()
        request["plan"]["periods"][23]["operatingExpenseMinor"] = "9000001"
        result = bridge(request)
        self.assertEqual({(row["date"], row["left"], row["right"], row["deltaMinor"]) for row in result["breaks"]}, {("2029-01-31", "ledger", "plan", "1"), ("2029-01-31", "plan", "runway", "-1")})

    def test_equal_closes_do_not_hide_a_missing_receipt_and_payment(self):
        request = company()
        request["ledger"]["events"] += [{"id": f"tax-{kind}", "date": "2027-04-05", "kind": kind, "amountMinor": "700000", "order": None} for kind in ("receipt", "payment")]
        result = bridge(request)
        self.assertEqual((result["status"], result["breaks"]), ("breaks", []))
        self.assertEqual(result["firstDifferences"][0], {"left": "ledger", "right": "plan", "date": "2027-04-11", "moneyInDeltaMinor": "700000", "moneyOutDeltaMinor": "700000", "closeDeltaMinor": "0"})
        self.assertFalse([row for row in result["firstDifferences"] if row["left"] == "plan"])

    def test_a_later_promise_revision_is_not_used(self):
        request = company()
        request["ledger"]["openInvoices"][0]["promises"].append({"id": "p", "revision": 3, "knownOn": "2027-02-02", "dueOn": "2027-09-01", "amountMinor": "2500000"})
        self.assertEqual(bridge(request)["status"], "reconciled")

    def test_an_overdue_promise_is_shown_and_not_collected(self):
        request = company()
        request["ledger"]["openInvoices"][0]["promises"][1]["dueOn"] = "2027-01-10"  # with 15 days' delay, 25 January
        result = bridge(request)
        self.assertEqual(result["receivables"]["notCollectedMinor"]["overdue_unresolved"], "1000000")
        self.assertEqual(result["firstDifferences"][0]["moneyInDeltaMinor"], "-1000000")

    def test_routes_about_different_facts_are_not_compared(self):
        for route, path, value, field in (("runway", ("cash", "openingCashMinor"), "50000001", "openingCashMinor"), ("runway", ("fundingScenarioId",), "downside", "scenarioId"),
                                          ("runway", ("cash", "horizonMonths"), 13, "horizonMonths"), ("runway", ("sourceObservedOn",), "2027-01-31", "sourceObservedOn"),
                                          ("plan", ("currency",), "EUR", "currency"), ("plan", ("minorDigits",), 0, "minorDigits"), ("plan", ("startDate",), "2027-03-01", "startDate")):
            request = company()
            target = request[route]
            for key in path[:-1]:
                target = target[key]
            target[path[-1]] = value
            result = bridge(request)
            with self.subTest(field=field):
                self.assertEqual((result["status"], [(row["route"], row["field"], row["found"]) for row in result["differences"]]), ("not_comparable", [(route, field, value)]))
                self.assertNotIn("weekly", result)

    def test_the_need_keeps_its_range_when_order_is_unknown(self):
        request = company()
        # On 5 April 390,000 and an equal receipt cross: 400,000 is spendable, less 10,000 kept back.
        request["ledger"]["events"] += [{"id": f"swap-{kind}", "date": "2027-04-05", "kind": kind, "amountMinor": "39000000", "order": None} for kind in ("receipt", "payment")]
        self.assertEqual(bridge(request)["need"], {"minimumMinor": "0", "maximumMinor": "1000000", "minimumDate": None, "maximumDate": "2027-04-05"})

    def test_a_collection_has_no_assumed_place_among_the_payments_of_its_day(self):
        request = company()
        # 380,000 is spendable on 15 March, when 100,000 is collected and 400,000 is paid; 400,000 returns the next day.
        request["ledger"]["events"] += [{"id": "out", "date": "2027-03-15", "kind": "payment", "amountMinor": "40000000", "order": 5},
                                        {"id": "back", "date": "2027-03-16", "kind": "receipt", "amountMinor": "40000000", "order": None}]
        result = bridge(request)
        self.assertEqual((result["need"]["minimumMinor"], result["need"]["maximumMinor"], result["orderKnown"]), ("0", "3000000", False))

    def test_each_route_records_the_digest_of_its_own_input(self):
        digests = [row["inputSha256"] for row in bridge(company())["models"]]
        self.assertEqual(len(set(digests)), 3)
        for index, change in enumerate((lambda r: r["ledger"]["events"][0].update(id="equity-2"), lambda r: r["runway"]["cash"].update(thresholdMinor="1"), lambda r: r["plan"].update(thresholdMinor="1"))):
            request = company()
            change(request)
            changed = [row["inputSha256"] for row in bridge(request)["models"]]
            self.assertEqual([n for n in range(3) if changed[n] != digests[n]], [index])

    def test_refusals(self):
        def edited(change):
            request = company()
            change(request)
            return request
        for code, change in (("INVALID_CUTOFFS", lambda r: r.update(startDate="2027-02-02")), ("INPUT_FIELDS", lambda r: r["ledger"].pop("delayDays")), ("INPUT_FIELDS", lambda r: r.update(plan=None)),
                             ("INVALID_IDENTITY", lambda r: r["ledger"]["events"][0].update(id="collection:open_0_0")), ("INVOICE_ID", lambda r: r["ledger"]["expectedBillings"][1].update(id="0")),
                             ("DUPLICATE_ID", lambda r: r["ledger"]["openInvoices"].append(r["ledger"]["openInvoices"][0])), ("EVENT_OUTSIDE_HORIZON", lambda r: r["ledger"]["events"][0].update(date="2029-02-01"))):
            with self.subTest(code=code), self.assertRaises(NumericalError) as caught:
                bridge(edited(change))
            self.assertEqual(caught.exception.code, code)


if __name__ == "__main__":
    unittest.main()
