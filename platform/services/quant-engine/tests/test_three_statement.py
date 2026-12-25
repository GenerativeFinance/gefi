from copy import deepcopy
from fractions import Fraction
import random
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.three_statement import perpetuity_value, three_statements

# Whole dollars (minorDigits 0) so the figures can be followed by hand. Annual periods, 10% interest on average balances, 25% tax.
CASE = {
    "modelId": "synthetic-maker", "currency": "USD", "minorDigits": 0,
    "opening": {"cashMinor": "10000", "receivablesMinor": "10000", "inventoryMinor": "5000", "ppeMinor": "30000", "payablesMinor": "5000", "termDebtMinor": "20000",
                "revolverMinor": "0", "paidInCapitalMinor": "20000", "retainedEarningsMinor": "10000"},
    "sources": {"newDebtMinor": "40000", "newEquityMinor": "10000", "cashUsedMinor": "2000"},
    "uses": {"repayDebtMinor": "20000", "assetPurchaseMinor": "30000", "feesMinor": "2000"},
    "terms": {"monthsPerPeriod": 12, "receivableDays": 36, "inventoryDays": 36, "payableDays": 36, "openingPpePeriods": 3, "assetLifePeriods": 5, "interestBps": 1000,
              "interestBasis": "average", "taxBps": 2500, "minimumCashMinor": "0", "revolverLimitMinor": "100000", "maxIterations": 200},
    "periods": [{"id": "Y1", "revenueMinor": "120000", "costOfSalesMinor": "60000", "operatingExpenseMinor": "30000", "capexMinor": "10000", "debtRepaymentMinor": "10000"},
                {"id": "Y2", "revenueMinor": "150000", "costOfSalesMinor": "80000", "operatingExpenseMinor": "30000", "capexMinor": "0", "debtRepaymentMinor": "10000"}]}


def changed(*changes):
    model = deepcopy(CASE)
    for path, value in changes:
        target = model
        for key in path[:-1]:
            target = target[key]
        target[path[-1]] = value
    return model


def numbers(statement):
    return {key[:-5]: int(value) for key, value in statement.items()}


class ThreeStatements(unittest.TestCase):
    def refused(self, code, model):
        with self.assertRaises(NumericalError) as caught:
            three_statements(model)
        self.assertEqual(caught.exception.code, code)
        return caught.exception.field

    def test_worked_case(self):
        result = three_statements(CASE)
        self.assertEqual((result["sourcesAndUsesMinor"], numbers(result["opening"])["cash"], numbers(result["opening"])["term"]), ("52000", 8000, 40000))
        first, second = result["periods"]
        # Depreciation 30,000/3 + 30,000/5 = 16,000. Interest 10% of (40,000 + 30,000)/2 = 3,500. Tax 25% of 10,500 = 2,625.
        self.assertEqual(numbers(first["income"]), {"revenue": 120000, "costOfSales": 60000, "operatingExpense": 30000, "depreciation": 16000,
                                                    "operatingProfit": 14000, "interest": 3500, "tax": 2625, "netIncome": 7875})
        # Receivables 12,000 (+2,000), inventory 6,000 (+1,000), payables 6,000 (+1,000): 2,000 of cash absorbed.
        self.assertEqual(numbers(first["cashFlow"]), {"openingCash": 8000, "netIncome": 7875, "depreciation": 16000, "workingCapital": -2000, "operations": 21875, "investing": -10000,
                                                      "debtRepayment": -10000, "revolver": 0, "financing": -10000, "closingCash": 9875})
        self.assertEqual(numbers(first["balanceSheet"]), {"cash": 9875, "receivables": 12000, "inventory": 6000, "ppe": 54000, "payables": 6000, "term": 30000, "revolver": 0,
                                                          "paidIn": 30000, "retained": 15875, "totalAssets": 81875, "totalLiabilitiesAndEquity": 81875})
        # The 10,000 spent in Y1 is depreciated from Y2: 18,000. Interest 2,500 on 30,000 falling to 20,000.
        self.assertEqual((second["income"]["depreciationMinor"], second["income"]["interestMinor"], second["cashFlow"]["openingCashMinor"]), ("18000", "2500", "9875"))

    def test_revolver_and_interest_settle_together(self):
        model = changed((("terms", "minimumCashMinor"), "20000"))
        first = three_statements(model)["periods"][0]
        drawn, interest = int(first["balanceSheet"]["revolverMinor"]), int(first["income"]["interestMinor"])
        # Without the loop the shortfall is 10,125. Drawing d costs 0.05d of interest, 0.0375d after tax: d = 10,125 / 0.9625 = 10,519.5.
        self.assertIn(drawn, (10519, 10520))
        self.assertAlmostEqual(interest, 3500 + drawn / 20, delta=1)
        self.assertEqual(first["balanceSheet"]["cashMinor"], "20000")
        self.assertGreater(first["interestIterations"], 1)
        # On opening balances there is no loop, and spare cash repays the drawing.
        opening = three_statements(changed((("terms", "minimumCashMinor"), "20000"), (("terms", "interestBasis"), "opening")))["periods"]
        self.assertEqual(opening[0]["income"]["interestMinor"], "4000")
        self.assertLess(int(opening[1]["balanceSheet"]["revolverMinor"]), int(opening[0]["balanceSheet"]["revolverMinor"]))

    def test_an_interest_loop_that_does_not_settle_is_refused(self):
        # 300% on the average balance: each dollar drawn adds 1.50 of interest, or 1.125 after tax, and needs a larger drawing.
        runaway = changed((("terms", "minimumCashMinor"), "20000"), (("terms", "interestBps"), 30000), (("terms", "revolverLimitMinor"), "9000000000000000000"))
        self.assertEqual(self.refused("INTEREST_LOOP_NOT_CONVERGED", runaway), "Y1")
        # A loop that would settle but has too few passes is refused as well, not reported at its last guess.
        self.refused("INTEREST_LOOP_NOT_CONVERGED", changed((("terms", "minimumCashMinor"), "20000"), (("terms", "maxIterations"), 2)))
        self.assertEqual(self.refused("REVOLVER_LIMIT_EXCEEDED", changed((("terms", "minimumCashMinor"), "20000"), (("terms", "revolverLimitMinor"), "10518"))), "Y1")

    def test_broken_sources_uses_and_opening_balances_are_refused(self):
        self.refused("SOURCES_USES_BREAK", changed((("uses", "feesMinor"), "1999")))
        self.refused("SOURCES_USES_BREAK", changed((("sources", "newEquityMinor"), "10001")))
        self.assertEqual(self.refused("SOURCES_USES_UNAVAILABLE", changed((("uses", "repayDebtMinor"), "20001"), (("sources", "newEquityMinor"), "10001"))), "uses.repayDebtMinor")
        self.assertEqual(self.refused("SOURCES_USES_UNAVAILABLE", changed((("sources", "cashUsedMinor"), "10001"), (("sources", "newEquityMinor"), "1999"))), "sources.cashUsedMinor")
        self.assertEqual(self.refused("BALANCE_SHEET_BREAK", changed((("opening", "cashMinor"), "10001"))), "opening")

    def test_malformed_input_is_refused(self):
        self.refused("INVALID_AMOUNT", changed((("periods", 0, "revenueMinor"), 120000)))
        self.refused("NEGATIVE_AMOUNT", changed((("periods", 0, "capexMinor"), "-1")))
        self.refused("REPAYMENT_EXCEEDS_DEBT", changed((("periods", 0, "debtRepaymentMinor"), "40001")))
        self.refused("INVALID_IDENTITY", changed((("periods", 1, "id"), "Y1")))
        self.refused("INVALID_INTEREST_BASIS", changed((("terms", "interestBasis"), "closing")))
        self.refused("INVALID_INTEGER", changed((("terms", "taxBps"), 10001)))
        self.refused("INPUT_FIELDS", {**CASE, "plug": "0"})
        self.refused("INPUT_FIELDS", changed((("periods",), [])))

    def test_random_models_balance_and_roll_forward(self):
        rng, settled, drew = random.Random(1542), 0, 0
        for _ in range(400):
            model = deepcopy(CASE)
            model["terms"] |= {"monthsPerPeriod": rng.choice([1, 3, 12]), "receivableDays": rng.randint(0, 90), "inventoryDays": rng.randint(0, 90), "payableDays": rng.randint(0, 90),
                               "openingPpePeriods": rng.randint(1, 9), "assetLifePeriods": rng.randint(1, 9), "interestBps": rng.randint(0, 3000), "taxBps": rng.randint(0, 5000),
                               "interestBasis": rng.choice(["average", "opening"]), "minimumCashMinor": str(rng.randint(0, 30000)), "revolverLimitMinor": "100000000"}
            model["periods"] = [{"id": f"P{n}", "revenueMinor": str(rng.randint(0, 200000)), "costOfSalesMinor": str(rng.randint(0, 90000)), "operatingExpenseMinor": str(rng.randint(0, 60000)),
                                 "capexMinor": str(rng.randint(0, 20000)), "debtRepaymentMinor": str(rng.randint(0, 8000))} for n in range(5)]
            result = three_statements(model)
            cash, equity, spent = numbers(result["opening"])["cash"], numbers(result["opening"])["retained"], 0
            before = numbers(result["opening"])
            for row, given in zip(result["periods"], model["periods"]):
                income, flow, sheet = numbers(row["income"]), numbers(row["cashFlow"]), numbers(row["balanceSheet"])
                # Cash counted directly from what was collected and paid, not from net income.
                collected = int(given["revenueMinor"]) + before["receivables"] - sheet["receivables"]
                bought = int(given["costOfSalesMinor"]) + sheet["inventory"] - before["inventory"]
                paid = bought + before["payables"] - sheet["payables"]
                cash += collected - paid - int(given["operatingExpenseMinor"]) - income["interest"] - income["tax"] - int(given["capexMinor"])
                cash += sheet["term"] - before["term"] + sheet["revolver"] - before["revolver"]
                equity += income["netIncome"]
                self.assertEqual((sheet["cash"], flow["closingCash"], sheet["retained"]), (cash, cash, equity))
                self.assertEqual(sheet["totalAssets"], sheet["totalLiabilitiesAndEquity"])
                self.assertGreaterEqual(cash, int(model["terms"]["minimumCashMinor"]))
                debts = before["term"] + before["revolver"], sheet["term"] + sheet["revolver"]
                base = Fraction(sum(debts), 2) if model["terms"]["interestBasis"] == "average" else debts[0]
                self.assertEqual(income["interest"], round(base * model["terms"]["interestBps"] * model["terms"]["monthsPerPeriod"] / 120000))
                # Drawn only when cash would otherwise fall below the minimum.
                self.assertTrue(sheet["revolver"] == 0 or cash == int(model["terms"]["minimumCashMinor"]))
                drew += sheet["revolver"] > 0
                before = sheet
                settled += 1
        self.assertEqual(settled, 2000)
        self.assertGreater(drew, 200)

    def test_every_asset_is_written_off_exactly(self):
        model = changed((("periods",), [{**CASE["periods"][0], "id": f"P{n}", "capexMinor": "100" if n == 0 else "0", "debtRepaymentMinor": "0"} for n in range(9)]),
                        (("opening", "ppeMinor"), "30001"), (("opening", "cashMinor"), "9999"), (("terms", "assetLifePeriods"), 7))
        self.assertEqual(three_statements(model)["periods"][-1]["balanceSheet"]["ppeMinor"], "0")


class Perpetuity(unittest.TestCase):
    def test_growth_must_stay_below_the_discount_rate(self):
        self.assertEqual(perpetuity_value("10000", 200, 1000), {"use": "research_only", "valueMinor": "125000"})
        self.assertEqual(perpetuity_value("1", 999, 1000)["valueMinor"], "10000")
        for growth in (1000, 1001):
            with self.assertRaises(NumericalError) as caught:
                perpetuity_value("10000", growth, 1000)
            self.assertEqual(caught.exception.code, "TERMINAL_GROWTH_NOT_BELOW_DISCOUNT")
        with self.assertRaises(NumericalError):
            perpetuity_value("0", 0, 1000)


if __name__ == "__main__":
    unittest.main()
