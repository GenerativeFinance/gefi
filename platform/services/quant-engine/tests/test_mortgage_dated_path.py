"""GF-M08 mortgage-hazard-1.1.0: dated scenario path and typed exponent refusal (#121). Synthetic inputs."""
import copy
from fractions import Fraction as F
from math import exp, isclose
import decimal
import random
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.mortgage_dated_path import VERSION, project_mortgage_path
from gefi_quant.mortgage_hazard import project_mortgage
from test_mortgage_hazard import config, realistic


def months(start, rates, indexes):
    year, month = map(int, start.split("-"))
    first = year * 12 + month - 1
    return [{"month": f"{(first + i) // 12:04}-{(first + i) % 12 + 1:02}", "marketRatePercent": r, "housePriceIndex": h}
            for i, (r, h) in enumerate(zip(rates, indexes, strict=True))]


def dated(old, rates, indexes, base="100"):
    """The same loan, model and severity as a 1.0.0 case, with a supplied path from January 2027."""
    c = copy.deepcopy(old)
    c["scenario"] = {"id": "path", "sourceId": "synthetic-path", "asOfDate": "2026-12-31", "baseHousePriceIndex": base,
                     "lossSeverity": old["scenario"]["lossSeverity"], "months": months("2027-01", rates, indexes)}
    c["horizonMonths"] = len(rates)
    return c


class MortgageDatedPathTests(unittest.TestCase):
    def refuse(self, c, code, field=None):
        with self.assertRaises(NumericalError) as caught:
            project_mortgage_path(c)
        self.assertEqual(caught.exception.code, code)
        if field:
            self.assertEqual(caught.exception.field, field)

    def assert_equals_1_0_0(self, old, new):
        a, b = project_mortgage(old), project_mortgage_path(new)
        for key in ("scheduledPaymentMinor", "totalsMinor", "terminal", "loanId", "currency"):
            self.assertEqual(a[key], b[key], key)
        for x, y in zip(a["periods"], b["periods"], strict=True):
            self.assertEqual(x, {k: y[k] for k in x})

    def test_constant_path_equals_1_0_0_exactly(self):
        self.assert_equals_1_0_0(config(), dated(config(), ["6"] * 3, ["100"] * 3))
        old = realistic(rateShockBp=-150, hpiShockPercent="-20")
        self.assert_equals_1_0_0(old, dated(old, ["4.5"] * 60, ["80"] * 60))
        drift = realistic(hpiMonthlyChangePercent="-1")
        drift["horizonMonths"] = 6
        index = [str(decimal.Decimal(100) * decimal.Decimal("0.99") ** i) for i in range(6)]
        self.assert_equals_1_0_0(drift, dated(drift, ["6"] * 6, index))

    def test_against_an_independent_recursion(self):
        rng = random.Random(121)
        for _ in range(25):
            old = realistic()
            old["loan"]["loanAgeMonths"] = rng.randrange(60)
            n = rng.randrange(1, 40)
            rates = [f"{rng.uniform(2, 9):.4f}" for _ in range(n)]
            index = [f"{rng.uniform(60, 140):.4f}" for _ in range(n)]
            result = project_mortgage_path(dated(old, rates, index))
            rate, balance = 0.065 / 12, 30_000_000.0
            payment = balance * rate / (1 - (1 + rate) ** -360)
            alive, dead, gone, loss = 1.0, 0.0, 0.0, 0.0
            for t, (r, h, row) in enumerate(zip(rates, index, result["periods"], strict=True), 1):
                age, ltv = old["loan"]["loanAgeMonths"] + t, balance / (40_000_000 * float(h) / 100)
                d, p = exp(-7 + 0.01 * age + 2 * ltv), exp(-5 + 0.005 * age - 0.5 * ltv + 0.8 * (6.5 - float(r)))
                dead, gone, loss = (dead + alive * d / (1 + d + p), gone + alive * p / (1 + d + p),
                                    loss + alive * d / (1 + d + p) * balance * 0.25)
                alive *= 1 / (1 + d + p)
                balance -= payment - balance * rate
                for key, expected in (("survival", alive), ("cumulativeDefault", dead), ("cumulativePrepay", gone)):
                    self.assertTrue(isclose(float(row[key]), expected, abs_tol=1e-7), (key, t))
            self.assertLess(abs(int(result["totalsMinor"]["loss"]) - loss), 2)

    def test_order_of_rates_matters_and_1_0_0_cannot_express_it(self):
        fall = project_mortgage_path(dated(realistic(), ["8"] * 12 + ["3"] * 12, ["100"] * 24))
        rise = project_mortgage_path(dated(realistic(), ["3"] * 12 + ["8"] * 12, ["100"] * 24))
        self.assertGreater(F(rise["periods"][11]["cumulativePrepay"]), F(fall["periods"][11]["cumulativePrepay"]))
        self.assertNotEqual(rise["totalsMinor"], fall["totalsMinor"])
        self.assertEqual(rise["periods"][11]["incentivePercentagePoints"], "3.500000000000")

    def test_a_later_month_never_changes_an_earlier_one(self):
        base = dated(realistic(), ["6"] * 12, ["100"] * 12)
        moved = copy.deepcopy(base)
        moved["scenario"]["months"][8].update(marketRatePercent="1", housePriceIndex="40")
        a, b = project_mortgage_path(base), project_mortgage_path(moved)
        self.assertEqual(a["periods"][:8], b["periods"][:8])
        self.assertNotEqual(a["periods"][8], b["periods"][8])

    def test_index_base_is_only_a_scale(self):
        a = project_mortgage_path(dated(realistic(), ["6"] * 4, ["100", "90", "110", "95"]))
        b = project_mortgage_path(dated(realistic(), ["6"] * 4, ["250", "225", "275", "237.5"], base="250"))
        self.assertEqual(a["periods"], b["periods"])

    def test_reproduced_overflow_is_a_typed_refusal(self):
        old = config()
        old["loan"].update(balanceMinor="1000000000", propertyValueMinor="1000")
        old["model"]["default"]["ltv"] = "3"
        with self.assertRaises(decimal.Overflow):
            project_mortgage(old)
        self.refuse(dated(old, ["6"] * 3, ["100"] * 3), "LINEAR_PREDICTOR_RANGE", "period.1.default")

    def test_exponent_boundary_is_inclusive_on_both_sides(self):
        for sign in ("", "-"):
            old = config()
            old["loan"].update(loanAgeMonths=19)
            old["model"]["prepay"]["age"] = sign + "50"
            self.assertEqual(len(project_mortgage_path(dated(old, ["6"], ["100"]))["periods"]), 1)  # 50 * 20 = 1000
            old["model"]["prepay"]["intercept"] = sign + "0.000001"
            self.refuse(dated(old, ["6"], ["100"]), "LINEAR_PREDICTOR_RANGE", "period.1.prepay")

    def test_path_months_must_follow_the_balance_date_without_gaps(self):
        good = dated(realistic(), ["6"] * 3, ["100"] * 3)
        for change in (lambda m: m[1].update(month="2027-03"), lambda m: m[1].update(month="2027-01"),
                       lambda m: m.reverse(), lambda m: m[0].update(month="2026-12")):
            c = copy.deepcopy(good)
            change(c["scenario"]["months"])
            self.refuse(c, "PATH_MONTHS")
        for value in ("2027-13", "2027-1", 202701, None):
            c = copy.deepcopy(good)
            c["scenario"]["months"][0]["month"] = value
            self.refuse(c, "INVALID_PERIOD")
        c = copy.deepcopy(good)
        c["scenario"]["months"].pop()
        self.refuse(c, "PATH_LENGTH")

    def test_invalid_inputs_are_typed(self):
        good = dated(config(), ["6"] * 3, ["100"] * 3)
        for section, change, code in [
                ("scenario", {"baseHousePriceIndex": "0"}, "NONPOSITIVE_DOMAIN"),
                ("scenario", {"asOfDate": "2026-02-30"}, "INVALID_DATE"),
                ("scenario", {"asOfDate": "20261231"}, "INVALID_DATE"),
                ("scenario", {"lossSeverity": "1.1"}, "DECIMAL_RANGE"),
                ("scenario", {"rateShockBp": 0}, "INPUT_FIELDS"),
                ("loan", {"balanceMinor": "0"}, "NONPOSITIVE_DOMAIN"),
                ("loan", {"propertyValueMinor": None}, "INVALID_AMOUNT"),
                ("loan", {"remainingTermMonths": 2}, "HORIZON_BEYOND_TERM")]:
            c = copy.deepcopy(good)
            c[section].update(change)
            with self.subTest(change=change):
                self.refuse(c, code)
        for change, code in [({"housePriceIndex": "0"}, "NONPOSITIVE_DOMAIN"), ({"housePriceIndex": None}, "INVALID_DECIMAL"),
                             ({"marketRatePercent": None}, "INVALID_DECIMAL"), ({"housePriceIndex": "-5"}, "DECIMAL_RANGE"),
                             ({"housePriceIndex": "0.000000000001"}, "NONPOSITIVE_DOMAIN")]:
            c = copy.deepcopy(good)
            c["scenario"]["months"][1].update(change)
            with self.subTest(change=change):
                self.refuse(c, code)

    def test_proof_request_is_blocked_and_input_unchanged(self):
        c = dated(config(), ["6"] * 3, ["100"] * 3)
        before = copy.deepcopy(c)
        project_mortgage_path(c)
        self.assertEqual(c, before)
        c["requestedAssurance"] = "proof_required"
        r = project_mortgage_path(c)
        self.assertEqual((r["modelVersion"], r["code"]), (VERSION, "UNSUPPORTED_CAPABILITY"))


if __name__ == "__main__":
    unittest.main()
