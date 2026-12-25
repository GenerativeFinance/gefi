from copy import deepcopy
from fractions import Fraction
import random
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.group_cash import daily, group_cash

START, END = "2027-02-01", "2027-02-14"  # Monday to the second Sunday
DAYS = daily(START, END)


def rates(eur, gbp, changes=()):
    rows = [{"currency": c, "date": d, "rate": r, "source": "synthetic-fixing"} for d in DAYS for c, r in (("EUR", eur), ("GBP", gbp))]
    for currency, date, rate in changes:
        next(r for r in rows if (r["currency"], r["date"]) == (currency, date))["rate"] = rate
    return rows


def entity(identifier, currency, cash, floor, events=()):
    return {"entityId": identifier, "currency": currency, "minorDigits": 2, "bookCashMinor": cash, "restrictedCashMinor": "0", "floorMinor": floor,
            "events": [{"id": f"e{n}", "date": d, "kind": k, "amountMinor": a, "order": None} for n, (d, k, a) in enumerate(events)]}


# USD 500,000 parent; a EUR 100,000 subsidiary that pays EUR 150,000 on Monday 8 Feb; a GBP 20,000 subsidiary.
# USD 108,000 leaves on Friday 5 Feb and reaches the EUR subsidiary as EUR 100,000 on Tuesday 9 Feb. The GBP one pays a GBP 1,000 fee.
CASE = {"groupId": "synthetic-group", "scenarioId": "base", "reportingCurrency": "USD", "reportingMinorDigits": 2, "startDate": START, "endDate": END,
        "entities": [entity("parent-us", "USD", "50000000", "1000000"), entity("sub-eu", "EUR", "10000000", "1000000", [("2027-02-08", "payment", "15000000")]),
                     entity("sub-uk", "GBP", "2000000", "500000")],
        "transfers": [
            {"id": "fund-eu", "kind": "funding", "fromEntityId": "parent-us", "toEntityId": "sub-eu", "sentMinor": "10800000", "receivedMinor": "10000000",
             "sentOn": "2027-02-05", "settledOn": "2027-02-09"},
            {"id": "fee-uk", "kind": "fee", "fromEntityId": "sub-uk", "toEntityId": "parent-us", "sentMinor": "100000", "receivedMinor": "125000",
             "sentOn": "2027-02-03", "settledOn": "2027-02-03"}],
        "rates": rates("1.08", "1.25", [("EUR", "2027-02-07", "1.10")])}


class GroupCash(unittest.TestCase):
    def refused(self, code, book, cutoffs=DAYS):
        with self.assertRaises(NumericalError) as caught:
            group_cash(book, cutoffs)
        self.assertEqual(caught.exception.code, code)

    def changed(self, path, value):
        book = deepcopy(CASE)
        target = book
        for key in path[:-1]:
            target = target[key]
        target[path[-1]] = value
        return book

    def test_a_friday_transfer_settling_tuesday_is_counted_once_on_every_day(self):
        result = group_cash(CASE, DAYS)
        rows = {row["date"]: row for row in result["cutoffs"]}
        self.assertEqual([d for d, row in rows.items() if row["inTransitIds"]], ["2027-02-05", "2027-02-06", "2027-02-07", "2027-02-08"])
        # USD 500,000 + EUR 100,000 x 1.08 + GBP 20,000 x 1.25 = 633,000, before, during and after the transfer.
        for date in ("2027-02-01", "2027-02-03", "2027-02-04", "2027-02-05", "2027-02-06"):
            self.assertEqual(rows[date]["groupMinor"], "63300000", date)
        self.assertEqual(rows["2027-02-05"]["inTransitMinor"], "10800000")
        # At 1.10 the EUR 100,000 held and the EUR 100,000 in transit are each worth USD 2,000 more.
        self.assertEqual((rows["2027-02-07"]["groupMinor"], rows["2027-02-07"]["eliminated"]["conversionMinor"]), ("63700000", "200000"))
        # EUR 150,000 leaves the group on 8 Feb: 633,000 - 162,000. Settlement the next day changes nothing.
        self.assertEqual((rows["2027-02-08"]["groupMinor"], rows["2027-02-09"]["groupMinor"]), ("47100000", "47100000"))
        self.assertEqual(rows["2027-02-09"]["inTransitMinor"], "0")

    def test_a_fee_between_entities_moves_cash_and_leaves_the_group_unchanged(self):
        before, after = (group_cash({**CASE, "transfers": t}, ["2027-02-03"]) for t in ([], [CASE["transfers"][1]]))
        self.assertEqual([[e["closeMinor"] for e in r["cutoffs"][0]["entities"]] for r in (before, after)],
                         [["50000000", "10000000", "2000000"], ["50125000", "10000000", "1900000"]])
        self.assertEqual(before["cutoffs"][0]["groupMinor"], after["cutoffs"][0]["groupMinor"])
        self.assertEqual(after["cutoffs"][0]["eliminated"], {"paidMinor": "125000", "receivedMinor": "125000", "conversionMinor": "0"})

    def test_a_subsidiary_breach_is_reported_while_the_group_is_positive(self):
        result = group_cash(CASE, DAYS)
        # Payroll on Monday takes the EUR subsidiary to -50,000; its floor is 10,000 and the transfer lands on Tuesday.
        self.assertEqual(result["breaches"], [{"entityId": "sub-eu", "currency": "EUR", "minimumMinor": "6000000", "maximumMinor": "6000000",
                                               "minimumDate": "2027-02-08", "maximumDate": "2027-02-08"}])
        self.assertEqual((result["status"], result["groupPositive"]), ("entity_breach", True))
        # Landing on the payroll day leaves the order unknown, so the need is a range, not a clean result.
        same_day = group_cash(self.changed(("transfers", 0, "settledOn"), "2027-02-08"), DAYS)["breaches"][0]
        self.assertEqual((same_day["minimumMinor"], same_day["maximumMinor"]), ("0", "6000000"))
        early = deepcopy(CASE)
        early["transfers"][0] |= {"sentOn": "2027-02-02", "settledOn": "2027-02-04"}
        self.assertEqual(group_cash(early, DAYS)["status"], "within_floors")

    def test_a_transfer_still_moving_at_the_end_stays_in_transit(self):
        book = self.changed(("transfers", 0, "sentOn"), "2027-02-12")
        book["transfers"][0]["settledOn"] = "2027-02-16"
        last = group_cash(book, DAYS)["cutoffs"][-1]
        self.assertEqual((last["inTransitIds"], last["groupMinor"]), (["fund-eu"], "47100000"))

    def test_currency_scales_and_rounding_are_explicit(self):
        # JPY has no minor digits: 1,000 yen at 0.0067 is USD 6.70, not 0.07.
        book = deepcopy(CASE)
        book["entities"].append({**entity("sub-jp", "JPY", "1000", "0"), "minorDigits": 0})
        book["rates"].append({"currency": "JPY", "date": START, "rate": "0.0067", "source": "synthetic-fixing"})
        row = group_cash(book, [START])["cutoffs"][0]
        self.assertEqual((row["entities"][3]["translatedMinor"], row["groupMinor"]), ("670", "63300670"))
        # Two balances of 0.01 at 1.4 are 0.028 together and 0.01 each, so 0.01 is shown as rounding.
        tiny = {**CASE, "transfers": [], "entities": [entity("a", "EUR", "1", "0"), entity("b", "EUR", "1", "0")], "rates": rates("1.4", "1")}
        row = group_cash(tiny, [START])["cutoffs"][0]
        self.assertEqual((row["groupMinor"], row["roundingMinor"], [e["translatedMinor"] for e in row["entities"]]), ("3", "1", ["1", "1"]))

    def test_incomplete_or_inconsistent_input_is_refused(self):
        self.refused("RATE_MISSING", {**CASE, "rates": [r for r in CASE["rates"] if (r["currency"], r["date"]) != ("GBP", "2027-02-06")]})
        self.refused("DUPLICATE_RATE", {**CASE, "rates": [*CASE["rates"], CASE["rates"][0]]})
        for rate in ("0", "0.0", "-1", "1e3", 1.08, "NaN"):
            self.refused("INVALID_RATE", self.changed(("rates", 0, "rate"), rate))
        self.refused("INVALID_RATE", self.changed(("rates", 0, "currency"), "USD"))
        self.refused("INVALID_IDENTITY", self.changed(("rates", 0, "source"), ""))
        self.refused("SETTLEMENT_ON_WEEKEND", self.changed(("transfers", 0, "settledOn"), "2027-02-07"))
        self.refused("SETTLED_BEFORE_SENT", self.changed(("transfers", 0, "settledOn"), "2027-02-04"))
        self.refused("UNKNOWN_ENTITY", self.changed(("transfers", 0, "toEntityId"), "sub-fr"))
        self.refused("UNKNOWN_ENTITY", self.changed(("transfers", 0, "toEntityId"), "parent-us"))
        self.refused("INVALID_EVENT_CLASSIFICATION", self.changed(("transfers", 0, "kind"), "loan"))
        self.refused("DUPLICATE_ID", self.changed(("transfers", 1, "id"), "fund-eu"))
        self.refused("DUPLICATE_ID", self.changed(("entities", 1, "entityId"), "parent-us"))
        self.refused("CURRENCY_SCALE", self.changed(("entities", 0, "minorDigits"), 3))
        self.refused("TRANSFER_UNBALANCED", self.changed(("entities", 1, "currency"), "USD"))
        self.refused("INVALID_CUTOFFS", CASE, ["2027-01-31"])
        self.refused("INVALID_AMOUNT", self.changed(("transfers", 0, "sentMinor"), 1))

    def test_random_groups_match_an_independent_ledger(self):
        rng = random.Random(1550)
        for _ in range(150):
            fx = {"USD": Fraction(1), "EUR": Fraction(rng.randint(90, 130), 100), "GBP": Fraction(rng.randint(110, 150), 100)}
            book = {**deepcopy(CASE), "rates": rates(*(f"{float(fx[c]):.2f}" for c in ("EUR", "GBP"))), "transfers": []}
            for e in book["entities"]:
                e["events"] = [{"id": f"x{n}", "date": rng.choice(DAYS), "kind": rng.choice(["receipt", "payment"]),
                                "amountMinor": str(rng.randint(1, 10**6)), "order": None} for n in range(rng.randint(0, 5))]
            for n in range(rng.randint(0, 5)):
                payer, payee = rng.sample(book["entities"], 2)
                sent = rng.randint(1, 10**6)
                left = rng.randrange(len(DAYS))
                landed = rng.choice([d for d in range(left, len(DAYS) + 3) if (d % 7) < 5] or [len(DAYS)])
                same = payer["currency"] == payee["currency"]
                book["transfers"].append({"id": f"t{n}", "kind": rng.choice(["funding", "fee"]), "fromEntityId": payer["entityId"], "toEntityId": payee["entityId"],
                                          "sentMinor": str(sent), "receivedMinor": str(sent if same else rng.randint(1, 10**6)),
                                          "sentOn": DAYS[left], "settledOn": daily(START, "2027-02-28")[landed]})
            currency = {e["entityId"]: e["currency"] for e in book["entities"]}
            for row in group_cash(book, DAYS)["cutoffs"]:
                total = Fraction(0)
                for e in book["entities"]:  # accounts, one signed posting at a time
                    postings = [int(e["bookCashMinor"])] + [int(x["amountMinor"]) * (1 if x["kind"] == "receipt" else -1) for x in e["events"] if x["date"] <= row["date"]]
                    postings += [-int(t["sentMinor"]) for t in book["transfers"] if t["fromEntityId"] == e["entityId"] and t["sentOn"] <= row["date"]]
                    # Owed to the payee from the day it was sent, whether it has landed or not.
                    postings += [int(t["receivedMinor"]) for t in book["transfers"] if t["toEntityId"] == e["entityId"] and t["sentOn"] <= row["date"]]
                    total += sum(postings) * fx[currency[e["entityId"]]]
                self.assertEqual(int(row["groupMinor"]), round(total))
                self.assertEqual(int(row["groupMinor"]), sum(int(e["translatedMinor"]) for e in row["entities"]) + int(row["inTransitMinor"]) + int(row["roundingMinor"]))


if __name__ == "__main__":
    unittest.main()
