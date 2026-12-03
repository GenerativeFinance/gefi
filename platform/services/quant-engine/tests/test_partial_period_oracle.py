from copy import deepcopy
from fractions import Fraction
import hashlib
import json
from pathlib import Path
import unittest

from gefi_quant.accretion_forecast import accretion_dilution_forecast
from gefi_quant.cash import NumericalError
from record_partial_period_oracle import compare_partial
from record_transaction_oracle import cached_workbook, fraction
from transaction_partial_cases import reference_cases

ROOT = Path(__file__).parents[1]


class PartialPeriodOracleTests(unittest.TestCase):
    def test_native_evidence_replays_complete_outputs_and_inputs(self):
        record = json.loads((ROOT/"tests/partial-period-spreadsheet-observed.json").read_text())
        self.assertEqual(len(record["variants"]),18)
        count = 0
        for case in record["variants"]:
            supplied = deepcopy(case["input"])
            result = accretion_dilution_forecast(supplied)
            self.assertEqual(supplied,case["input"])
            self.assertEqual(result,case["observed"])
            workbook = ROOT/case["nativeArtifact"]
            self.assertEqual(hashlib.sha256(workbook.read_bytes()).hexdigest(),case["nativeWorkbookSha256"])
            sheets,formulas = cached_workbook(workbook)
            self.assertEqual(compare_partial(sheets,supplied,result),case["checks"])
            self.assertEqual(hashlib.sha256(json.dumps(formulas).encode()).hexdigest(),case["formulaSha256"])
            count += len(case["checks"])
        self.assertEqual(count,record["comparedCells"])

    def test_midmonth_hand_reference_and_explicit_postclose_income(self):
        supplied = reference_cases()[0]["input"]
        result = accretion_dilution_forecast(supplied)
        first = result["forecast"]["periods"][0]
        self.assertEqual(fraction(first["ownedPeriodFraction"]),Fraction(16,31))
        self.assertEqual(fraction(first["weightedAverageUnitsExact"]),Fraction(3180,31))
        self.assertEqual(fraction(first["reportedNetIncomeExactMinor"]),Fraction(125,31))
        self.assertEqual(fraction(first["postCloseNetIncomeExcludingAlreadyBookedClosingFeesExactMinor"]),Fraction(218,31))
        self.assertEqual([p["closingCashMinor"] for p in result["forecast"]["periods"]],["480","471","453"])
        self.assertEqual([p["incrementalPretaxAmortizationMinor"] for p in result["forecast"]["periods"]],["0","13","14"])
        self.assertEqual(fraction(result["periods"][0]["breakEvenFullPeriodAfterTaxSynergyMinor"]),Fraction(225,16))

    def test_leap_day_one_owned_day_and_no_interest_before_close(self):
        supplied = reference_cases()[1]["input"]
        result = accretion_dilution_forecast(supplied)
        first = result["forecast"]["periods"][0]
        self.assertEqual(fraction(first["ownedPeriodFraction"]),Fraction(1,29))
        self.assertEqual(fraction(first["weightedAverageUnitsExact"]),Fraction(2905,29))
        self.assertEqual(fraction(first["reportedNetIncomeExactMinor"]),Fraction(118,29))
        self.assertEqual(first["acquisitionInterestAccruedMinor"],"0")
        self.assertEqual(result["forecast"]["acquisitionDebtSchedule"]["periods"][0]["facilities"][0]["segments"][0]["startDate"],"2024-02-29")

    def test_cash_tax_is_separate_from_income_tax(self):
        cases = {c["id"]:c["input"] for c in reference_cases()}
        base = accretion_dilution_forecast(cases["mid_month_close"])["forecast"]["periods"]
        income = accretion_dilution_forecast(cases["income_tax_only"])["forecast"]["periods"]
        cash = accretion_dilution_forecast(cases["income_and_cash_tax"])["forecast"]["periods"]
        self.assertEqual([p["closingCashMinor"] for p in income],[p["closingCashMinor"] for p in base])
        self.assertEqual([p["closingCashMinor"] for p in cash],["487","485","467"])
        self.assertEqual(income[1]["reportedNetIncomeExactMinor"],cash[1]["reportedNetIncomeExactMinor"])

    def test_funding_failure_preserves_prefix_and_uncomputed_count(self):
        cases = {c["id"]:c["input"] for c in reference_cases()}
        for identity,count in [("first_period_funding_failure",2),("later_period_funding_failure",1)]:
            r = accretion_dilution_forecast(cases[identity])
            self.assertIsNone(r["periods"])
            self.assertEqual(r["forecast"]["uncomputedPeriodCount"],count)
            self.assertTrue(all(p["cashRollforwardResidualMinor"]=="0" for p in r["forecast"]["periods"]))
        r = accretion_dilution_forecast(cases["short_forecast_retains_unamortized_assets"])
        self.assertEqual(len(r["periods"]),2)
        self.assertEqual(r["forecast"]["periods"][-1]["acquisitionDebtClosingMinor"],"40")

    def test_exclusive_close_boundary_missing_and_invalid_inputs(self):
        for mode in ("end","missing","zero_price","negative_shares","tax"):
            c = deepcopy(reference_cases()[0]["input"])
            tx = c["forecast"]["transaction"]
            if mode=="end": tx["closingDate"]=tx["periodEndExclusive"]
            if mode=="missing": c["forecast"]["periods"][0]["targetPostCloseNetIncomeMinor"]=None
            if mode=="zero_price": tx["buyer"]["unitPriceNumerator"]="0"
            if mode=="negative_shares": tx["buyer"]["units"]="-1"
            if mode=="tax": c["forecast"]["periods"][0]["incomeInterestTaxShieldPpm"]=1000001
            before = deepcopy(c)
            with self.assertRaises(NumericalError): accretion_dilution_forecast(c)
            self.assertEqual(c,before)


if __name__ == "__main__":
    unittest.main()
