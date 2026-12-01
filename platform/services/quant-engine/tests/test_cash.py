import copy
from decimal import Decimal, ROUND_HALF_EVEN
from fractions import Fraction
import json
from pathlib import Path
import random
import unittest

from gefi_quant.cash import NumericalError, format_money, project_cash, round_even

FIXTURES = Path(__file__).resolve().parents[3] / "packages/calc/fixtures/cash-flow-v1.json"
CASES = json.loads(FIXTURES.read_text())["cases"]


class CashTests(unittest.TestCase):
    def test_hand_reconciled_fixtures(self):
        for case in CASES:
            with self.subTest(case=case["id"]):
                result, expected = project_cash(case["input"]), case["expected"]
                self.assertEqual([p["closingMinor"] for p in result["periods"]], expected["periodClosingMinor"])
                self.assertEqual(result["thresholdCrossing"]["date"], expected["thresholdDate"])
                self.assertEqual(result["zeroCashCrossing"]["date"], expected["zeroDate"])
                self.assertEqual(result["staticRunway"]["status"], expected["staticStatus"])
                self.assertEqual(result["pendingReceiptsMinor"], expected["pendingReceiptsMinor"])
                if expected["staticStatus"] == "finite":
                    ratio = result["staticRunway"]
                    c = case["input"]
                    self.assertEqual(Fraction(int(ratio["numerator"]), int(ratio["denominator"])), Fraction(int(c["openingCashMinor"]), int(c["monthlyPaymentsMinor"]) - int(c["monthlyReceiptsMinor"])))

    def test_independent_decimal_recurring_reference(self):
        # A separate Decimal recurrence: does not call the integer rounding,
        # date scheduling or point/period aggregation helpers being tested.
        for case in CASES:
            c = case["input"]
            if c["events"] or c["collectionDelayDays"]:
                continue
            cash, receipts = Decimal(c["openingCashMinor"]), Decimal(c["monthlyReceiptsMinor"])
            expected = []
            for _ in range(c["horizonMonths"]):
                cash += receipts - Decimal(c["monthlyPaymentsMinor"])
                expected.append(str(cash.quantize(Decimal(1))))
                receipts = (receipts * (1 + Decimal(c["growthPpm"]) / 1000000)).quantize(Decimal(1), rounding=ROUND_HALF_EVEN)
            self.assertEqual([p["closingMinor"] for p in project_cash(c)["periods"]], expected)

    def test_cash_identities_and_metric_point_identity(self):
        rng = random.Random(65)
        for _ in range(100):
            c = copy.deepcopy(CASES[0]["input"])
            c.update(openingCashMinor=str(rng.randrange(100_000)), monthlyReceiptsMinor=str(rng.randrange(10_000)), monthlyPaymentsMinor=str(rng.randrange(10_000)), growthPpm=rng.randrange(-1_000_000, 100_001), collectionDelayDays=rng.randrange(60))
            r = project_cash(c)
            for row in r["points"] + r["periods"]:
                self.assertEqual(int(row["openingMinor"]) + int(row["inflowsMinor"]) - int(row["outflowsMinor"]), int(row["closingMinor"]))
            self.assertEqual(r["points"][-1]["closingMinor"], r["periods"][-1]["closingMinor"])
            crossing = r["thresholdCrossing"]
            if crossing["status"] == "observed":
                i = crossing["pointIndex"]
                self.assertEqual(crossing["date"], r["points"][i]["date"])
                self.assertLess(int(r["points"][i]["closingMinor"]), int(c["thresholdMinor"]))
                self.assertTrue(all(int(p["closingMinor"]) >= int(c["thresholdMinor"]) for p in r["points"][:i]))

    def test_invalid_domains(self):
        patches = [{"openingCashMinor": v} for v in [0, True, "-1", "NaN", "1.0", "01", "-0", "9223372036854775808"]]
        patches += [{"growthPpm": v} for v in [True, 0.5, 1000001, -1000001]]
        patches += [{"startDate": "2026-02-30"}, {"startDate": "2026-01-15"}, {"currency": "usd"}, {"horizonMonths": 0}, {"minorDigits": 7}]
        for patch in patches:
            with self.subTest(patch=patch), self.assertRaises(NumericalError):
                project_cash({**CASES[0]["input"], **patch})
        c = copy.deepcopy(CASES[0]["input"])
        del c["monthlyReceiptsMinor"]
        with self.assertRaises(NumericalError): project_cash(c)
        event = dict(id="a", date="2026-01-31", amountMinor="1", currency="EUR")
        with self.assertRaises(NumericalError): project_cash({**CASES[0]["input"], "events": [event]})
        event["currency"] = "USD"
        with self.assertRaises(NumericalError): project_cash({**CASES[0]["input"], "events": [event, event]})
        with self.assertRaises(NumericalError): project_cash({**CASES[0]["input"], "openingCashMinor": "9223372036854775807", "monthlyReceiptsMinor": "1", "monthlyPaymentsMinor": "0"})

    def test_currency_formatting_never_converts_or_uses_float(self):
        self.assertEqual(format_money("9007199254740993", "USD", 2), "USD 90071992547409.93")
        self.assertEqual(format_money("-1", "JPY", 0), "JPY -1")
        with self.assertRaises(NumericalError): format_money("100", "USD", 2, "EUR")
        for n, d, expected in [(-6, 4, -2), (-2, 4, 0), (2, 4, 0), (6, 4, 2)]:
            self.assertEqual(round_even(n, d), expected)


if __name__ == "__main__":
    unittest.main()
