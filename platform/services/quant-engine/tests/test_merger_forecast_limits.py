"""GF-M21 merger forecast and GF-M22 share results: limits and refusals (#1236)."""

import copy
import unittest

from gefi_quant.accretion_dated import accretion_dilution_dated_forecast
from gefi_quant.accretion_forecast import accretion_dilution_forecast, accretion_dilution_sensitivity
from gefi_quant.cash import NumericalError
from gefi_quant.merger_forecast import merger_forecast
from merger_accrual_cases import reference_accrual_cases
from test_accretion_dated import config as dated_config
from test_accretion_forecast import CASES as SHARE_CASES, GRIDS
from test_merger_forecast import CASES


def reference():
    return copy.deepcopy(CASES[0]["input"])


def ratio(numerator, denominator=1):
    return {"numerator": str(numerator), "denominator": str(denominator)}


class Refusals(unittest.TestCase):
    def refused(self, code, call, c):
        with self.assertRaises(NumericalError) as caught:
            call(c)
        self.assertEqual(caught.exception.code, code)


class MergerForecastLimits(Refusals):
    def test_the_parts_belong_together(self):
        self.refused("MERGER_FORECAST_POLICY", merger_forecast, {**reference(), "forecastPolicy": "other"})
        c = reference()
        c["stepup"]["allocation"]["transactionExpenseMinor"] = "6"
        self.refused("STEPUP_TRANSACTION_CONTEXT", merger_forecast, c)
        # One more asset and one more liability leave the same equity of 40.
        c = reference()
        c["stepup"]["bookAssets"][0]["bookValueMinor"] = "61"
        c["stepup"]["bookLiabilities"][0]["bookValueMinor"] = "16"
        self.refused("TARGET_STEPUP_BOOK_CONTEXT", merger_forecast, c)

    def test_the_loan_belongs_to_the_deal(self):
        for change in ({"currency": "EUR"}, {"minorDigits": 0}, {"openingCashMinor": "5"}):
            c = reference()
            c["acquisitionDebt"].update(change)
            self.refused("ACQUISITION_DEBT_CONTEXT", merger_forecast, c)
        for field in ("openingUnpaidInterestMinor", "openingUnpaidFeesMinor"):
            c = reference()
            c["acquisitionDebt"]["facilities"][0][field] = "1"
            self.refused("ACQUISITION_DEBT_ARREARS", merger_forecast, c)
        for change in ({"operatingCashFlowMinor": "1"}, {"startDate": "2026-01-02"}):
            c = reference()
            c["acquisitionDebt"]["periods"][0].update(change)
            self.refused("FORECAST_DEBT_GRID", merger_forecast, c)

    def test_periods(self):
        # The start of the first, its end, a gap after it, and an end after the three months of the forecast.
        for index, field, value in ((0, "startDate", "2026-01-02"), (0, "endExclusive", "2026-01-31"),
                                    (1, "startDate", "2026-02-02"), (2, "endExclusive", "2026-04-02")):
            c = reference()
            for rows in (c["periods"], c["acquisitionDebt"]["periods"]):
                rows[index][field] = value
            self.refused("MERGER_FORECAST_GRID", merger_forecast, c)

    def test_a_charge_on_the_day_after_a_period(self):
        # The first period ends before 31 January, so the charges of that day are in the second.
        c = reference()
        c["transaction"]["periodEndExclusive"] = "2026-01-31"
        for rows in (c["periods"], c["acquisitionDebt"]["periods"]):
            rows[0]["endExclusive"] = rows[1]["startDate"] = "2026-01-31"
        c["periods"][0]["targetBookAmortizationIncludedMinor"] = "0"
        c["periods"][1]["targetBookAmortizationIncludedMinor"] = "40"
        found = merger_forecast(c)["periods"]
        self.assertEqual([p["incrementalPretaxAmortizationMinor"] for p in found], ["0", "27", "13"])

    def test_a_whole_period_has_one_buyer_income(self):
        c = reference()
        c["periods"][0]["buyerPostCloseNetIncomeMinor"] = "9"
        self.refused("BUYER_POSTCLOSE_EARNINGS_CONTEXT", merger_forecast, c)

    def test_loan_fees_lower_income_and_cash(self):
        c = reference()
        c["acquisitionDebt"]["periods"][0]["actions"][0]["fixedFeeMinor"] = "3"
        found = merger_forecast(c)["periods"][0]
        self.assertEqual((found["reportedNetIncomeExactMinor"], found["closingCashMinor"]), (ratio(-11), "478"))
        self.assertEqual(found["postCloseNetIncomeExcludingAlreadyBookedClosingFeesExactMinor"], ratio(-1))

    def test_lost_interest_counts_for_the_owned_part(self):
        # The deal closes on 16 January, so 16 of 31 days count: 10 of cash at 50%.
        c = copy.deepcopy(reference_accrual_cases()["cases"][-1]["input"]["forecast"])
        c["periods"][0]["afterTaxCashYieldPpmPerPeriod"] = 500000
        self.assertEqual(merger_forecast(c)["periods"][0]["lostCashYieldExactMinor"], ratio(80, 31))


class ShareResultLimits(Refusals):
    def test_split_events(self):
        c = copy.deepcopy(SHARE_CASES[0]["input"])
        event = {"date": "2026-01-01", "numerator": 2, "denominator": 1}
        self.refused("SPLIT_REPORT_BOUNDARY_REQUIRED", accretion_dilution_forecast, {**c, "splitEvents": [event] * 2})
        self.refused("SPLIT_EVENT_LIMIT", accretion_dilution_forecast, {**c, "splitEvents": [event] * 121})
        self.refused("SPLIT_EVENT_LIMIT", accretion_dilution_dated_forecast, {**dated_config(), "splitEvents": [event] * 121})

    def test_an_axis_value_appears_once(self):
        c = copy.deepcopy(GRIDS[0]["input"])
        self.refused("SENSITIVITY_AXIS_ORDER", accretion_dilution_sensitivity, {**c, "cashMixPpm": [0, 0]})

    def test_the_number_of_loans_counts_for_the_size_limit(self):
        # 125 cells of 3 periods with 14 loans are 5,250 steps.
        c = copy.deepcopy(GRIDS[0]["input"])
        c.update(priceMultipliersPpm=[1000000 + i for i in range(5)], cashMixPpm=[0, 1, 2, 3, 4],
                 synergyChangesMinor=["0", "1", "2", "3", "4"])
        debt = c["baseForecast"]["acquisitionDebt"]
        for i in range(1, 14):
            debt["facilities"].append({**debt["facilities"][0], "id": "loan%d" % i, "priority": i, "openingPrincipalMinor": "0"})
            for period in debt["periods"]:
                period["actions"].append({"facilityId": "loan%d" % i, "drawMinor": "0", "scheduledPrincipalMinor": "0", "fixedFeeMinor": "0"})
        self.refused("SENSITIVITY_RESOURCE_LIMIT", accretion_dilution_sensitivity, c)


if __name__ == "__main__":
    unittest.main()
