import copy
from fractions import Fraction as F
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.runway import plan_runway
from gefi_quant.runway_payment_timing import runway_payment_timing

CASES = json.loads((Path(__file__).resolve().parents[3] / "packages/calc/fixtures/runway-v1.json").read_text())["cases"]


def config(opening="5000000", payments="0", events=(), hires=(), funding=(), months=1, recurring_day=31, hire_days=None):
    return {"runway": {"cash": {"currency": "USD", "minorDigits": 2, "startDate": "2026-04-01", "horizonMonths": months,
                                "openingCashMinor": opening, "thresholdMinor": "0", "monthlyReceiptsMinor": "0",
                                "monthlyPaymentsMinor": payments, "growthPpm": 0, "collectionDelayDays": 0,
                                "events": [{"id": i, "date": d, "amountMinor": a, "currency": "USD"} for i, d, a in events]},
                       "hires": list(hires), "funding": list(funding), "fundingScenarioId": "base",
                       "sourceObservedOn": "2026-04-01", "maxAgeDays": 30, "stalePolicy": "block"},
            "recurringPaymentDay": recurring_day, "hirePaymentDays": hire_days or {}, "requestedAssurance": "none"}


def april(d):
    return f"2026-04-{d:02d}"


class RunwayPaymentTimingTests(unittest.TestCase):
    def test_all_900_receipt_and_payroll_dates_from_the_december_finding(self):
        # $50,000 opening, one $80,000 receipt, one $100,000 payroll; every pair closes April at $30,000.
        netted = outflows_first = 0
        negative_days = []
        for receipt in range(1, 31):
            for payroll in range(1, 31):
                r = runway_payment_timing(config(payments="10000000", recurring_day=payroll,
                                                 events=[("receipt", april(receipt), "8000000")]))
                self.assertEqual(r["monthEndBalancesMinor"], ["3000000"])
                self.assertIsNone(r["monthEndOnly"]["firstBelowZeroDate"])
                close, first = r["paths"]
                self.assertEqual(close["firstBelowZeroDate"], april(payroll) if payroll < receipt else None)
                self.assertEqual(first["firstBelowZeroDate"], april(payroll) if payroll <= receipt else None)
                self.assertEqual(r["daysWithNegativeClose"], max(0, receipt - payroll))
                if close["firstBelowZeroDate"]:
                    netted += 1
                    negative_days.append(r["daysWithNegativeClose"])
                    self.assertEqual((close["lowestBalanceMinor"], close["lowestBalanceDate"]), ("-5000000", april(payroll)))
                outflows_first += first["firstBelowZeroDate"] is not None
        self.assertEqual((netted, outflows_first), (435, 465))
        self.assertEqual(F(sum(negative_days), len(negative_days)), F(31, 3))

    def test_recurring_payment_day_equals_the_same_dated_event(self):
        receipt = ("receipt", april(20), "8000000")
        recurring = runway_payment_timing(config(payments="10000000", recurring_day=15, events=[receipt]))
        dated = runway_payment_timing(config(events=[receipt, ("payroll", april(15), "-10000000")]))
        for key in ("paths", "daysWithNegativeClose", "monthEndBalancesMinor"):
            self.assertEqual(recurring[key], dated[key])

    def test_month_end_days_reproduce_the_retained_runway_cases(self):
        for case in CASES:
            with self.subTest(case=case["id"]):
                c = {"runway": case["input"], "recurringPaymentDay": 31, "requestedAssurance": "none",
                     "hirePaymentDays": {h["id"]: 31 for h in case["input"]["hires"]}}
                r = runway_payment_timing(c)
                self.assertEqual(r["monthEndBalancesMinor"], case["expected"]["periodClosingMinor"])
                closes = {p["date"]: int(p["closingMinor"]) for p in plan_runway(case["input"])["projection"]["points"]}
                self.assertEqual(int(r["paths"][0]["lowestBalanceMinor"]), min(closes.values()))
                for payment_day in (1, 14, 30):
                    moved = runway_payment_timing({**c, "recurringPaymentDay": payment_day,
                                                   "hirePaymentDays": {h: payment_day for h in c["hirePaymentDays"]}})
                    self.assertEqual(moved["monthEndBalancesMinor"], r["monthEndBalancesMinor"])

    def test_hire_cost_is_never_paid_before_the_hire_starts_and_short_months_clamp(self):
        hire = {"id": "eng", "startDate": april(16), "endExclusive": None, "monthlyCostMinor": "3000"}
        r = runway_payment_timing(config(opening="1000", hires=[hire], hire_days={"eng": 10}))
        # 15 of 30 days cost 1,500, paid on the 16th rather than the 10th.
        self.assertEqual((r["paths"][0]["lowestBalanceMinor"], r["paths"][0]["firstBelowZeroDate"]), ("-500", april(16)))
        c = config(opening="100", payments="60", months=11, recurring_day=30)  # February 2027 has 28 days
        c["runway"]["cash"]["openingCashMinor"] = "630"
        self.assertEqual(runway_payment_timing(c)["paths"][0]["firstBelowZeroDate"], "2027-02-28")

    def test_refusals_proof_and_immutability(self):
        hire = {"id": "eng", "startDate": april(1), "endExclusive": None, "monthlyCostMinor": "1"}
        for c, code in ((config(recurring_day=0), "INVALID_INTEGER"), (config(recurring_day=32), "INVALID_INTEGER"),
                        (config(hires=[hire]), "HIRE_PAYMENT_DAY_COVERAGE"),
                        (config(hire_days={"ghost": 1}), "HIRE_PAYMENT_DAY_COVERAGE"),
                        (config(opening="-1"), "NEGATIVE_DOMAIN")):
            with self.subTest(code=code), self.assertRaises(NumericalError) as raised:
                runway_payment_timing(c)
            self.assertEqual(raised.exception.code, code)
        c = config(payments="10")
        original = copy.deepcopy(c)
        self.assertEqual(runway_payment_timing(c)["sameDayPolicyStatus"], "not_selected_owner_decision")
        self.assertEqual(c, original)
        self.assertEqual(runway_payment_timing({**c, "requestedAssurance": "proof_required"})["code"], "UNSUPPORTED_CAPABILITY")


if __name__ == "__main__":
    unittest.main()
