import copy, json, unittest
from pathlib import Path
from gefi_quant.merger_forecast import merger_forecast
from gefi_quant.cash import NumericalError
from record_model_evidence import assert_subset
from reference_study import replay

CASES = json.loads(
    Path(__file__).with_name("merger-forecast-fixtures.json").read_text()
)["cases"]


class ForecastTests(unittest.TestCase):
    def test_hand_cash_stock_mixed_and_no_double_fee_or_amortization(self):
        for c in CASES:
            before = copy.deepcopy(c["input"])
            r = merger_forecast(c["input"])
            assert_subset(c["expected"], r, 0)
            self.assertEqual(before, c["input"])
            self.assertTrue(
                all(x["cashRollforwardResidualMinor"] == "0" for x in r["periods"])
            )

    def test_partial_leap_period_and_explicit_postclose_cash(self):
        c = copy.deepcopy(CASES[0]["input"])
        t = c["transaction"]
        t.update(
            periodStart="2024-01-01",
            periodEndExclusive="2024-03-01",
            closingDate="2024-02-01",
        )
        t["allocation"].update(
            valuationDate="2024-02-01", amortizationStartDate="2024-02-01"
        )
        c["stepup"]["allocation"] = copy.deepcopy(t["allocation"])
        c["periods"] = c["periods"][:1]
        c["periods"][0].update(
            startDate="2024-01-01",
            endExclusive="2024-03-01",
            buyerPostCloseNetIncomeMinor="5",
        )
        c["acquisitionDebt"]["periods"] = c["acquisitionDebt"]["periods"][:1]
        c["acquisitionDebt"]["periods"][0].update(
            startDate="2024-02-01", endExclusive="2024-03-01"
        )
        r = merger_forecast(c)["periods"][0]
        self.assertEqual(
            r["ownedPeriodFraction"], {"numerator": "29", "denominator": "60"}
        )
        self.assertEqual(
            r["weightedAverageUnitsExact"], {"numerator": "1229", "denominator": "12"}
        )
        self.assertEqual(
            r["reportedNetIncomeExactMinor"], {"numerator": "-271", "denominator": "30"}
        )
        self.assertEqual(r["closingCashMinor"], "480")

    def test_contract_horizon_book_charge_and_funding_constraints(self):
        for mode in ["book", "principal", "grid", "draw"]:
            c = copy.deepcopy(CASES[0]["input"])
            if mode == "book":
                c["periods"][0]["targetBookAmortizationIncludedMinor"] = "19"
            elif mode == "principal":
                c["acquisitionDebt"]["facilities"][0]["openingPrincipalMinor"] = "99"
            elif mode == "grid":
                c["periods"][-1]["endExclusive"] = "2026-05-01"
            else:
                c["acquisitionDebt"]["periods"][0]["actions"][0]["drawMinor"] = "1"
            with self.assertRaises(NumericalError):
                merger_forecast(c)
        c = copy.deepcopy(CASES[0]["input"])
        c["periods"][0]["buyerPostCloseOperatingCashMinor"] = "-1000"
        r = merger_forecast(c)
        self.assertEqual(r["computationStatus"], "blocked_debt_funding")
        self.assertGreater(r["uncomputedPeriodCount"], 0)

    def test_income_tax_assumptions_do_not_invent_cash_tax_receipts(self):
        c = copy.deepcopy(CASES[0]["input"])
        c["periods"][0].update(
            incomeInterestTaxShieldPpm=500000, incomeAmortizationTaxShieldPpm=500000
        )
        r = merger_forecast(c)["periods"][0]
        self.assertEqual(r["reportedNetIncomePostedMinor"], "-1")
        self.assertEqual(r["closingCashMinor"], "481")
        c["periods"][0]["cashTaxShieldMinor"] = "7"
        self.assertEqual(merger_forecast(c)["periods"][0]["closingCashMinor"], "488")

    def test_versioned_reference_study_replays(self):
        self.assertEqual(len(replay('merger-forecast-2026-12-04')), 7)
