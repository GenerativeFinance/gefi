from copy import deepcopy
from itertools import permutations
import random
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.cash_order_gap import (accuracy_basis, cash_need, closes, month_ends, payment_status, receivable_at,
                                       reconcile, weekly_ends)

# USD, two minor digits. The case in #1550: 125,000 book, 40,000 restricted, 10,000 floor, 120,000 payroll and receipt.
CASE = {"currency": "USD", "minorDigits": 2, "entityId": "synthetic-co", "scenarioId": "base", "startDate": "2027-02-01",
        "endDate": "2027-02-28", "bookCashMinor": "12500000", "restrictedCashMinor": "4000000", "floorMinor": "1000000",
        "bridgeMinor": "0", "events": [
            {"id": "payroll", "date": "2027-02-15", "kind": "payment", "amountMinor": "12000000", "order": 1},
            {"id": "receipt", "date": "2027-02-15", "kind": "receipt", "amountMinor": "12000000", "order": 2}]}

INVOICE = {"id": "inv-1", "faceMinor": "10000", "issuedOn": "2027-01-01", "promises": [
    {"id": "p1", "revision": 1, "knownOn": "2027-01-10", "dueOn": "2027-02-01", "amountMinor": "6000"},
    {"id": "p1", "revision": 2, "knownOn": "2027-01-20", "dueOn": "2027-03-01", "amountMinor": "4000"}],
    "settlements": [{"id": "s1", "promiseId": "p1", "settledOn": "2027-02-02", "observedOn": "2027-02-03",
                     "observationRef": "bank-1", "amountMinor": "1500"}],
    "writeOffs": [{"id": "w1", "knownOn": "2027-02-10", "amountMinor": "2500"}]}

PAYMENT = {"id": "pay-1", "dueOn": "2027-02-15", "amountMinor": "500",
           "approval": {"ref": "appr-1", "approvedOn": "2027-02-10"},
           "settlement": {"ref": "bank-9", "settledOn": "2027-02-15", "observedOn": "2027-02-16"}}


def with_orders(book, *orders, **changes):
    copy = deepcopy(book) | changes
    for event, order in zip(copy["events"], orders):
        event["order"] = order
    return copy


class CashNeed(unittest.TestCase):
    def refused(self, code, call, *args):
        with self.assertRaises(NumericalError) as caught:
            call(*args)
        self.assertEqual(caught.exception.code, code)

    def test_payroll_first_needs_45000_despite_an_85000_close(self):
        result = cash_need(CASE)
        self.assertEqual(result["closingMinor"], "8500000")
        self.assertEqual(result["need"], {"minimumMinor": "4500000", "maximumMinor": "4500000",
                                          "minimumDate": "2027-02-15", "maximumDate": "2027-02-15"})
        self.assertTrue(result["orderKnown"])

    def test_receipt_first_needs_nothing(self):
        self.assertEqual(cash_need(with_orders(CASE, 2, 1))["need"]["maximumMinor"], "0")

    def test_unknown_order_is_a_range(self):
        result = cash_need(with_orders(CASE, None, None))
        self.assertEqual((result["need"]["minimumMinor"], result["need"]["maximumMinor"]), ("0", "4500000"))
        self.assertFalse(result["orderKnown"])
        self.assertIsNone(result["need"]["minimumDate"])

    def test_bridge_one_cent_short_leaves_one_cent(self):
        for bridge, left in (("4499999", "1"), ("4500000", "0"), ("4500001", "0")):
            with self.subTest(bridge=bridge):
                self.assertEqual(cash_need(with_orders(CASE, 1, 2, bridgeMinor=bridge))["uncoveredAfterBridge"],
                                 {"minimumMinor": left, "maximumMinor": left})

    def test_bridge_never_makes_the_range_negative(self):
        self.assertEqual(cash_need(with_orders(CASE, None, None, bridgeMinor="1000000"))["uncoveredAfterBridge"],
                         {"minimumMinor": "0", "maximumMinor": "3500000"})

    def test_restricted_cash_is_not_spendable(self):
        self.assertEqual(cash_need(with_orders(CASE, 1, 2, restrictedCashMinor="0"))["need"]["maximumMinor"], "500000")
        # Restricted cash can leave a need before any event.
        result = cash_need({**CASE, "restrictedCashMinor": "12000000", "events": []})
        self.assertEqual(result["need"]["maximumMinor"], "500000")
        self.assertEqual(result["need"]["maximumDate"], "2027-02-01")

    def test_range_equals_every_permutation_consistent_with_known_orders(self):
        rng = random.Random(1550)
        checked = 0
        for _ in range(300):
            count = rng.randint(1, 5)
            order = rng.sample(range(1, 9), count)
            events = [{"id": f"e{i}", "date": f"2027-02-{rng.randint(1, 2):02d}", "kind": rng.choice(["receipt", "payment"]),
                       "amountMinor": str(rng.randint(1, 60)), "order": order[i] if rng.random() < 0.5 else None} for i in range(count)]
            book = {**CASE, "bookCashMinor": str(rng.randint(-20, 60)), "restrictedCashMinor": "0",
                    "floorMinor": str(rng.randint(0, 20)), "events": events}
            needs = set()
            for path in permutations(events):
                if [e["date"] for e in path] != sorted(e["date"] for e in path):
                    continue
                if any(a["date"] == b["date"] and None not in (a["order"], b["order"]) and a["order"] > b["order"]
                       for i, a in enumerate(path) for b in path[i + 1:]):
                    continue
                balance = low = int(book["bookCashMinor"])
                for e in path:
                    balance += int(e["amountMinor"]) * (1 if e["kind"] == "receipt" else -1)
                    low = min(low, balance)
                needs.add(max(0, int(book["floorMinor"]) - low))
            result = cash_need(book)["need"]
            self.assertEqual((int(result["minimumMinor"]), int(result["maximumMinor"])), (min(needs), max(needs)), events)
            checked += min(needs) != max(needs)
        self.assertGreater(checked, 30)  # the sample contains real ranges, not only fixed orders

    def test_malformed_books_are_refused(self):
        self.refused("CONFLICTING_ORDER", cash_need, with_orders(CASE, 1, 1))
        self.refused("INPUT_FIELDS", cash_need, {**CASE, "fxRate": "1.1"})
        self.refused("INVALID_CURRENCY", cash_need, {**CASE, "currency": "usd"})
        self.refused("INVALID_AMOUNT", cash_need, {**CASE, "bookCashMinor": 12500000})
        self.refused("NON_POSITIVE_AMOUNT", cash_need, {**CASE, "restrictedCashMinor": "-1"})
        self.refused("EVENT_OUTSIDE_HORIZON", cash_need, {**CASE, "endDate": "2027-02-14"})
        self.refused("DUPLICATE_ID", cash_need, {**CASE, "events": [CASE["events"][0], {**CASE["events"][0], "order": 3}]})
        self.refused("AMOUNT_RANGE", cash_need, {**CASE, "bookCashMinor": str(-2**63), "events": []})


class Routes(unittest.TestCase):
    BOOK = {**CASE, "startDate": "2027-02-01", "endDate": "2029-01-31", "events": [
        {"id": f"m{n}", "date": f"{2027 + (n + 1) // 12}-{(n + 1) % 12 + 1:02d}-{day}", "kind": kind, "amountMinor": value, "order": None}
        for n in range(24) for day, kind, value in (("05", "receipt", "70001"),)] + [
        {"id": "p1", "date": "2027-02-28", "kind": "payment", "amountMinor": "99999", "order": None}]}

    def test_weekly_and_monthly_routes_agree_at_the_common_cutoff(self):
        weekly, monthly = weekly_ends("2027-02-01"), month_ends("2027-02-01")
        self.assertEqual((len(weekly), weekly[0], weekly[-1]), (13, "2027-02-07", "2027-05-02"))
        self.assertEqual((len(monthly), monthly[0], monthly[-1]), (24, "2027-02-28", "2029-01-31"))
        routes = {"weekly": closes(self.BOOK, weekly), "monthly": closes(self.BOOK, monthly)}
        self.assertEqual(routes["monthly"][0]["closeMinor"], str(12500000 - 4000000 + 70001 - 99999))
        self.assertEqual(routes["monthly"][-1]["closeMinor"], str(12500000 - 4000000 + 24 * 70001 - 99999))
        self.assertEqual(reconcile(routes), {"comparisons": 1, "breaks": [], "reconciled": True})

    def test_a_one_unit_difference_is_a_break(self):
        weekly = closes(self.BOOK, weekly_ends("2027-02-01"))
        other = [{"date": "2027-02-28", "closeMinor": str(int(weekly[3]["closeMinor"]) - 1)}]
        self.assertEqual(reconcile({"weekly": weekly, "plan": other})["breaks"],
                         [{"date": "2027-02-28", "left": "plan", "right": "weekly", "deltaMinor": "-1"}])
        with self.assertRaisesRegex(NumericalError, "NO_COMMON_CUTOFF"):
            reconcile({"a": weekly[:1], "b": weekly[1:]})


class Receivables(unittest.TestCase):
    def test_later_revision_stays_out_of_an_earlier_view(self):
        early, late = receivable_at(INVOICE, "2027-01-15"), receivable_at(INVOICE, "2027-01-25")
        self.assertEqual((early["expected"][0]["revision"], early["expected"][0]["amountMinor"], early["unresolvedMinor"]), (1, "6000", "4000"))
        self.assertEqual((late["expected"][0]["revision"], late["expected"][0]["amountMinor"], late["unresolvedMinor"]), (2, "4000", "6000"))

    def test_partial_promise_is_applied_once(self):
        view = receivable_at(INVOICE, "2027-02-05")
        self.assertEqual((view["cashReceivedMinor"], view["expected"][0]["amountMinor"], view["outstandingMinor"], view["unresolvedMinor"]),
                         ("1500", "2500", "8500", "6000"))

    def test_settlement_counts_from_its_observation(self):
        self.assertEqual(receivable_at(INVOICE, "2027-02-02")["cashReceivedMinor"], "0")

    def test_write_off_lowers_the_receivable_without_cash(self):
        before, after = receivable_at(INVOICE, "2027-02-09"), receivable_at(INVOICE, "2027-02-10")
        self.assertEqual(before["cashReceivedMinor"], after["cashReceivedMinor"])
        self.assertEqual(int(before["outstandingMinor"]) - int(after["outstandingMinor"]), 2500)
        self.assertEqual(after["writtenOffMinor"], "2500")

    def test_every_view_accounts_for_the_face_amount(self):
        for cutoff in ("2027-01-01", "2027-01-15", "2027-02-05", "2027-02-10", "2027-04-01"):
            v = receivable_at(INVOICE, cutoff)
            parts = [v["cashReceivedMinor"], v["writtenOffMinor"], v["unresolvedMinor"]] + [e["amountMinor"] for e in v["expected"]]
            self.assertEqual(sum(map(int, parts)), 10000, cutoff)
        self.assertTrue(v["expected"][0]["overdue"])

    def test_malformed_receivables_are_refused(self):
        s = INVOICE["settlements"][0]
        cases = {
            "OVER_APPLIED": {"writeOffs": [{"id": "w1", "knownOn": "2027-01-02", "amountMinor": "10001"}]},
            "PROMISES_EXCEED_BALANCE": {"writeOffs": [{"id": "w1", "knownOn": "2027-01-02", "amountMinor": "7000"}]},
            "OBSERVATION_REUSED": {"settlements": [s, {**s, "id": "s2"}]},
            "DUPLICATE_ID": {"settlements": [s, {**s, "observationRef": "bank-2"}]},
            "UNKNOWN_PROMISE": {"settlements": [{**s, "promiseId": "p9"}]},
            "OBSERVED_BEFORE_SETTLED": {"settlements": [{**s, "observedOn": "2027-02-01"}]},
            "PROMISE_REVISION_ORDER": {"promises": [INVOICE["promises"][0], {**INVOICE["promises"][1], "knownOn": "2027-01-05"}]},
        }
        for code, change in cases.items():
            with self.subTest(code=code), self.assertRaises(NumericalError) as caught:
                receivable_at({**INVOICE, **change}, "2027-03-05")
            self.assertEqual(caught.exception.code, code)


class PaymentsAndAccuracy(unittest.TestCase):
    def test_status_follows_dated_approval_then_independent_observation(self):
        self.assertEqual([payment_status(PAYMENT, d) for d in ("2027-02-09", "2027-02-10", "2027-02-15", "2027-02-16")],
                         ["awaiting_approval", "approved", "approved", "settled"])

    def test_settlement_needs_its_own_evidence(self):
        for code, change in (("SETTLED_WITHOUT_APPROVAL", {"approval": None}),
                             ("SETTLED_WITHOUT_APPROVAL", {"approval": {"ref": "appr-1", "approvedOn": "2027-02-16"}}),
                             ("OBSERVATION_NOT_INDEPENDENT", {"approval": {"ref": "bank-9", "approvedOn": "2027-02-10"}})):
            with self.subTest(code=code), self.assertRaises(NumericalError) as caught:
                payment_status({**PAYMENT, **change}, "2027-02-20")
            self.assertEqual(caught.exception.code, code)

    def test_current_snapshot_leaves_accuracy_unassessed(self):
        self.assertEqual(accuracy_basis(["2027-02-20"], "2027-02-20"),
                         {"status": "unassessed", "reason": "no_forecast_before_outcome", "forecastCutoffs": []})
        self.assertEqual(accuracy_basis(["2027-02-20", "2027-02-01"], "2027-02-20")["forecastCutoffs"], ["2027-02-01"])


if __name__ == "__main__":
    unittest.main()
