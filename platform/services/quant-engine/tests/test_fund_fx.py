import copy
from fractions import Fraction
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.fund_fx import fund_performance_fx
from gefi_quant.fund_performance import fund_performance
from gefi_quant.fund_pme import fund_pme
from reference_study import execute

STUDIES = Path(__file__).with_name("reference_studies")
GROSS = "portfolio_before_fund_fees_expenses_carry"
NET = "investor_after_all_fees_expenses_carry"


def flow(i, d, c, dist, cur):
    return {"id": i, "date": d, "contributionMinor": str(c),
            "distributionMinor": str(dist), "currency": cur}


def series(basis, nav, cur, flows, mark="2027-01-01"):
    return {"basis": basis, "residualValueMinor": str(nav), "residualCurrency": cur,
            "markDate": mark, "flows": flows}


def config(gross, net, rates, currencies, reporting="USD", digits=2, asof="2027-01-01",
           residual_rule="as_of_date", max_age=0):
    return {
        "performance": {"currency": reporting, "minorDigits": digits, "asOfDate": asof,
                        "maxMarkAgeDays": max_age, "stalePolicy": "block",
                        "markPolicy": "carry_mark_to_asof_with_age", "gross": gross, "net": net},
        "sourceCurrencies": currencies,
        "fx": {"sourceId": "caller-fx-1", "quoteConvention": "reporting_major_per_source_major",
               "rates": [{"currency": c, "date": d, "rate": r} for c, d, r in rates]},
        "conversionPolicy": {"flowRateDate": "flow_date", "residualRateDate": residual_rule,
                             "rounding": "half_even_per_amount"},
        "requestedAssurance": "none",
    }


EUR_RATES = [("EUR", "2026-01-01", "1.10"), ("EUR", "2026-07-01", "1.20"),
             ("EUR", "2026-12-31", "1.20"), ("EUR", "2027-01-01", "1.25")]


def eur_config(**kw):
    """Gross in EUR (needs rates); net already in USD (identity conversion)."""
    gross = series(GROSS, 90000, "EUR", [flow("c1", "2026-01-01", 100000, 0, "EUR"),
                                         flow("d1", "2026-07-01", 0, 30000, "EUR")])
    net = series(NET, 100000, "USD", [flow("c1", "2026-01-01", 115000, 0, "USD"),
                                      flow("d1", "2026-07-01", 0, 34000, "USD")])
    return config(gross, net, EUR_RATES, {"EUR": 2}, **kw)


def frac(value):
    return Fraction(int(value["numerator"]), int(value["denominator"]))


class FundFxTests(unittest.TestCase):
    def test_eur_gross_converted_at_flow_and_asof_rates(self):
        # 100000 EUR cents * 1.10 = 110000; 30000 * 1.20 = 36000; NAV 90000 * 1.25 = 112500.
        # DPI 36000/110000 = 18/55, RVPI 112500/110000 = 45/44, TVPI 148500/110000 = 27/20.
        # Net is USD: TVPI (34000 + 100000)/115000 = 134/115, no rates required.
        result = fund_performance_fx(eur_config())
        self.assertEqual(result["computationStatus"], "computed_provisional")
        gross = result["fundPerformance"]["gross"]
        self.assertEqual((gross["paidInMinor"], gross["distributedMinor"],
                          gross["residualValueMinor"]), ("110000", "36000", "112500"))
        self.assertEqual([frac(gross[k]) for k in ("dpi", "rvpi", "tvpi")],
                         [Fraction(18, 55), Fraction(45, 44), Fraction(27, 20)])
        self.assertEqual(frac(result["fundPerformance"]["net"]["tvpi"]), Fraction(134, 115))
        self.assertEqual(result["gross"]["rateCoverage"]["requiredRateCount"], 3)
        self.assertEqual(result["net"]["rateCoverage"]["requiredRateCount"], 0)
        self.assertEqual(result["gross"]["residualValue"]["rateDate"], "2027-01-01")
        self.assertEqual(result["gross"]["residualValue"]["rate"], "1.25")
        self.assertIsNone(result["net"]["records"][0]["rate"])
        for name in ("gross", "net"):
            self.assertEqual(frac(result[name]["totals"]["roundingResidualTotalMinor"]), 0)
            self.assertEqual(frac(result[name]["ratioRoundingEffect"]["tvpi"]["delta"]), 0)

    def test_jpy_half_even_rounding_and_residuals(self):
        # JPY has 0 digits, USD 2: scale 100. 12345 * 0.0067 * 100 = 8271.15 -> 8271 (-3/20);
        # 1001 * 0.0065 * 100 = 650.65 -> 651 (+7/20); 5 * 0.005 * 100 = 2.5 -> 2 (even, -1/2);
        # 7 * 0.005 * 100 = 3.5 -> 4 (even, +1/2). NAV 0 -> 0. Total -3/20+7/20-1/2+1/2 = 1/5.
        gross = series(GROSS, 0, "JPY", [flow("a", "2026-01-01", 12345, 0, "JPY"),
                                         flow("b", "2026-03-01", 0, 1001, "JPY"),
                                         flow("c", "2026-05-01", 5, 7, "JPY")])
        net = copy.deepcopy(gross)
        net["basis"] = NET
        rates = [("JPY", "2026-01-01", "0.0067"), ("JPY", "2026-03-01", "0.0065"),
                 ("JPY", "2026-05-01", "0.005"), ("JPY", "2027-01-01", "0.0066")]
        result = fund_performance_fx(config(gross, net, rates, {"JPY": 0}))
        records = result["gross"]["records"]
        self.assertEqual(records[0]["contribution"]["roundedMinor"], "8271")
        self.assertEqual(frac(records[0]["contribution"]["roundingResidualMinor"]), Fraction(-3, 20))
        self.assertEqual(frac(records[0]["contribution"]["exactMinor"]), Fraction(165423, 20))
        self.assertEqual(records[1]["distribution"]["roundedMinor"], "651")
        self.assertEqual(frac(records[1]["distribution"]["roundingResidualMinor"]), Fraction(7, 20))
        self.assertEqual((records[2]["contribution"]["roundedMinor"],
                          records[2]["distribution"]["roundedMinor"]), ("2", "4"))
        totals = result["gross"]["totals"]
        self.assertEqual(frac(totals["roundingResidualTotalMinor"]), Fraction(1, 5))
        self.assertEqual(frac(totals["maxAbsRoundingResidualMinor"]), Fraction(1, 2))
        self.assertEqual(result["fundPerformance"]["gross"]["paidInMinor"], "8273")

    def test_ratio_rounding_effect_is_reported(self):
        # EUR cents at 1.10: contribution 3 -> 3.3 -> 3; at 1.50: distribution 1 -> 1.5 -> 2.
        # Exact DPI = 1.5/3.3 = 5/11; reported DPI = 2/3; delta = 2/3 - 5/11 = 7/33.
        gross = series(GROSS, 0, "EUR", [flow("c", "2026-01-01", 3, 0, "EUR"),
                                         flow("d", "2026-06-01", 0, 1, "EUR")])
        net = copy.deepcopy(gross)
        net["basis"] = NET
        rates = [("EUR", "2026-01-01", "1.10"), ("EUR", "2026-06-01", "1.50"),
                 ("EUR", "2027-01-01", "1.25")]
        dpi = fund_performance_fx(config(gross, net, rates, {"EUR": 2}))["gross"][
            "ratioRoundingEffect"]["dpi"]
        self.assertEqual(dpi["status"], "compared")
        self.assertEqual(frac(dpi["unroundedExact"]), Fraction(5, 11))
        self.assertEqual(frac(dpi["reported"]), Fraction(2, 3))
        self.assertEqual(frac(dpi["delta"]), Fraction(7, 33))

    def test_contribution_rounded_to_zero_is_not_comparable(self):
        # 1 JPY * 0.004 * 100 = 0.4 USD cents -> 0: slice 1 sees zero paid-in (undefined),
        # while the exact paid-in is 2/5; the comparison is flagged, not silently zero.
        gross = series(GROSS, 1000, "JPY", [flow("c", "2026-01-01", 1, 0, "JPY")])
        net = copy.deepcopy(gross)
        net["basis"] = NET
        rates = [("JPY", "2026-01-01", "0.004"), ("JPY", "2027-01-01", "0.0066")]
        result = fund_performance_fx(config(gross, net, rates, {"JPY": 0}))
        gross_out = result["gross"]
        self.assertEqual(gross_out["totals"]["nonzeroRoundedToZero"], ["c"])
        self.assertTrue(gross_out["records"][0]["contribution"]["nonzeroRoundedToZero"])
        self.assertEqual(frac(gross_out["totals"]["exactPaidInMinor"]), Fraction(2, 5))
        self.assertEqual(result["fundPerformance"]["gross"]["dpi"]["status"], "undefined")
        effect = gross_out["ratioRoundingEffect"]["tvpi"]
        self.assertEqual((effect["status"], effect["reason"]),
                         ("not_comparable", "paid_in_rounded_to_zero"))
        self.assertIsNone(effect["delta"])

    def test_missing_rate_is_unavailable_not_interpolated(self):
        c = eur_config()
        del c["fx"]["rates"][1]  # 2026-07-01 distribution rate; 2026-01-01 and later exist
        result = fund_performance_fx(c)
        self.assertEqual(result["computationStatus"], "unavailable_missing_fx_rate")
        self.assertIsNone(result["fundPerformance"])
        self.assertIsNone(result["convertedPerformanceConfig"])
        gross = result["gross"]
        self.assertEqual(gross["status"], "unavailable_missing_fx_rate")
        self.assertEqual(gross["rateCoverage"]["missingRates"],
                         [{"currency": "EUR", "date": "2026-07-01"}])
        self.assertEqual((gross["rateCoverage"]["coveredRateCount"],
                          gross["rateCoverage"]["requiredRateCount"]), (2, 3))
        self.assertIsNone(gross["records"])
        self.assertEqual(result["net"]["status"], "converted")  # USD net needs no rate

    def test_residual_rate_date_policy_mark_date(self):
        # Mark 2026-12-31 (age 1 day <= 31): NAV 90000 * 1.20 = 108000 instead of 112500.
        c = eur_config(residual_rule="mark_date", max_age=31)
        c["performance"]["gross"]["markDate"] = "2026-12-31"
        result = fund_performance_fx(c)
        self.assertEqual(result["gross"]["residualValue"]["rateDate"], "2026-12-31")
        self.assertEqual(result["fundPerformance"]["gross"]["residualValueMinor"], "108000")
        self.assertEqual(result["fundPerformance"]["gross"]["markFreshness"]["ageDays"], 1)
        # (36000 + 108000) / 110000 = 144/110 = 72/55.
        self.assertEqual(frac(result["fundPerformance"]["gross"]["tvpi"]), Fraction(72, 55))

    def test_scale_down_to_zero_digit_reporting_currency(self):
        # USD cents into JPY (0 digits): 12345 * 150.5 / 100 = 18579.225 -> 18579 (-9/40).
        gross = series(GROSS, 0, "JPY", [flow("c", "2026-01-01", 12345, 0, "USD")])
        net = copy.deepcopy(gross)
        net["basis"] = NET
        result = fund_performance_fx(config(gross, net, [("USD", "2026-01-01", "150.5")],
                                            {"USD": 2}, reporting="JPY", digits=0))
        row = result["gross"]["records"][0]["contribution"]
        self.assertEqual(row["roundedMinor"], "18579")
        self.assertEqual(frac(row["roundingResidualMinor"]), Fraction(-9, 40))

    def test_fx_moves_irr_and_composes_with_pme(self):
        # 100000 EUR cents at 1.00 on 2026-01-01; NAV 100000 at 1.10 on 2027-01-01 (365 days):
        # local return 0, USD IRR = 110000/100000 - 1 = 0.1. Flat index: PME = TVPI = 11/10.
        gross = series(GROSS, 100000, "EUR", [flow("c", "2026-01-01", 100000, 0, "EUR")])
        net = copy.deepcopy(gross)
        net["basis"] = NET
        rates = [("EUR", "2026-01-01", "1.00"), ("EUR", "2027-01-01", "1.10")]
        result = fund_performance_fx(config(gross, net, rates, {"EUR": 2}))
        self.assertAlmostEqual(result["fundPerformance"]["gross"]["irr"]["annualRate"], 0.1,
                               delta=1e-12)
        converted = result["convertedPerformanceConfig"]
        self.assertEqual(result["fundPerformance"], fund_performance(converted))
        pme = fund_pme({"performance": converted, "requestedAssurance": "none", "index": {
            "indexId": "idx", "sourceId": "src", "returnBasis": "total_return",
            "levels": [{"date": "2026-01-01", "level": "100"}, {"date": "2027-01-01", "level": "100"}]}})
        self.assertEqual(frac(pme["gross"]["ksPme"]["value"]), Fraction(11, 10))

    def test_reporting_currency_only_is_identity(self):
        c = eur_config()
        c["performance"]["gross"] = copy.deepcopy(c["performance"]["net"])
        c["performance"]["gross"]["basis"] = GROSS
        c["fx"]["rates"] = []
        result = fund_performance_fx(c)
        plain = copy.deepcopy(c["performance"])
        for name in ("gross", "net"):
            del plain[name]["residualCurrency"]
        self.assertEqual(result["fundPerformance"], fund_performance(plain))

    def test_rates_after_asof_ignored_and_listed(self):
        c = eur_config()
        c["fx"]["rates"].append({"currency": "EUR", "date": "2027-02-01", "rate": "9"})
        result = fund_performance_fx(c)
        self.assertEqual(result["fx"]["ignoredAfterAsOf"], [{"currency": "EUR", "date": "2027-02-01"}])
        self.assertEqual((result["fx"]["ratesSupplied"], result["fx"]["ratesThroughAsOf"]), (5, 4))
        self.assertEqual(result["fundPerformance"]["gross"]["residualValueMinor"], "112500")

    def test_invalid_inputs(self):
        cases = [
            ("INPUT_FIELDS", lambda c: c.update(extra=1)),
            ("FX_CURRENCY_UNDECLARED", lambda c: c["performance"]["net"]["flows"][0].update(currency="GBP")),
            ("FX_CURRENCY_UNDECLARED", lambda c: c["performance"]["gross"].update(residualCurrency="GBP")),
            ("FX_REPORTING_CURRENCY", lambda c: c["sourceCurrencies"].update(USD=2)),
            ("FX_REPORTING_CURRENCY", lambda c: c["fx"]["rates"].append(
                {"currency": "USD", "date": "2026-01-01", "rate": "1"})),
            ("NONPOSITIVE_FX_RATE", lambda c: c["fx"]["rates"][0].update(rate="0")),
            ("INVALID_DECIMAL", lambda c: c["fx"]["rates"][0].update(rate=1.1)),
            ("DUPLICATE_FX_RATE", lambda c: c["fx"]["rates"].append(dict(c["fx"]["rates"][0]))),
            ("FX_QUOTE_CONVENTION", lambda c: c["fx"].update(quoteConvention="source_per_reporting")),
            ("FX_CONVERSION_POLICY", lambda c: c["conversionPolicy"].update(residualRateDate="latest")),
            ("INVALID_CURRENCY", lambda c: c["sourceCurrencies"].update(eur=2)),
            ("INPUT_FIELDS", lambda c: c["performance"]["gross"].pop("residualCurrency")),
            # Slice-1 record checks still raise when a missing rate would stop conversion.
            ("DUPLICATE_FLOW", lambda c: (c["fx"]["rates"].pop(1), c["performance"]["gross"]["flows"]
                                          .append(copy.deepcopy(c["performance"]["gross"]["flows"][0])))),
            ("STALE_MARK", lambda c: c["performance"]["gross"].update(markDate="2026-12-31")),
        ]
        for code, mutate in cases:
            c = eur_config()
            mutate(c)
            with self.assertRaises(NumericalError) as caught:
                fund_performance_fx(c)
            self.assertEqual(caught.exception.code, code)

    def test_proof_required_blocked_and_input_unchanged(self):
        c = eur_config()
        before = copy.deepcopy(c)
        result = fund_performance_fx(c)
        self.assertEqual(c, before)
        self.assertEqual((result["model"], result["modelVersion"], result["experimentStatus"]),
                         ("GF-M40", "fund-fx-1.0.0", "not_run"))
        self.assertIn("roundingResidualMinor", result["units"])
        c["requestedAssurance"] = "proof_required"
        result = fund_performance_fx(c)
        self.assertEqual((result["computationStatus"], result["code"]),
                         ("blocked", "UNSUPPORTED_CAPABILITY"))
        self.assertNotIn("gross", result)

    def test_reference_study_executes(self):
        spec = json.loads((STUDIES / "fund-fx-2026-12-04-inputs.json").read_text())
        self.assertEqual(spec["profile"], "fund-fx-2026-12-04")
        self.assertEqual(len(execute(spec)), 8)


if __name__ == "__main__":
    unittest.main()
