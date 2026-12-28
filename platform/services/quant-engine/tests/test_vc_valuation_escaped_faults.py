"""#1236: GF-M32 vc-valuation-1.0.0 rules that no test protected.

Each test catches faults in ci/financial-faults/gfm32-vc-valuation.json that every earlier test
passed. The base case is worth 10,000 at exit with a 10x target, so its post-money is 1,000.
Expected values follow from the inputs by hand; the producer is unchanged. The last tests cover rules
that only stored study results noticed.
"""

import copy
from datetime import date, timedelta
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.vc_valuation import vc_valuation

CASE = json.loads(Path(__file__).with_name("vc-valuation-fixtures.json").read_text())["cases"][0]["input"]
START = date(2026, 1, 1)


def deal(**changes):
    config = copy.deepcopy(CASE)
    config.update(changes)
    return config


def annual(years, rate):
    return deal(exitDate=(START + timedelta(days=365 * years)).isoformat(),
                target={"kind": "annual_rate", "valuePpm": rate, "dayCount": "ACT/365F_whole_years"})


def rounds(*dates, dilution=0):
    return [{"date": d if isinstance(d, str) else d.isoformat(), "dilutionPpm": dilution} for d in dates]


class VcValuationEscapedFaults(unittest.TestCase):
    def refused(self, code, config):
        with self.assertRaises(NumericalError) as caught:
            vc_valuation(config)
        self.assertEqual(caught.exception.code, code)

    def test_the_exit_is_after_the_valuation_date(self):
        self.refused("EXIT_DATE_ORDER", deal(exitDate=CASE["valuationDate"]))

    def test_undeclared_metric_and_equity_policies_are_refused(self):
        self.refused("VALUATION_POLICY", deal(metricBasis="gross_profit"))
        self.refused("VALUATION_POLICY", deal(equityPolicy="enterprise_value"))

    def test_net_cash_adds_to_exit_equity(self):
        self.assertEqual(vc_valuation(deal(exitNetDebtMinor="-1000"))["impliedPostMoneyMinor"], "1100")

    def test_net_debt_above_enterprise_value_leaves_no_equity(self):
        result = vc_valuation(deal(exitNetDebtMinor="10001"))
        self.assertEqual(result["exitEquityValueExactMinor"], {"numerator": "0", "denominator": "1"})
        self.assertEqual(result["reason"], "no_exit_equity")
        self.assertIsNone(result["impliedPostMoneyMinor"])

    def test_an_annual_rate_covers_fifty_years_and_no_more(self):
        self.assertEqual(vc_valuation(annual(50, 0))["impliedPostMoneyMinor"], "10000")
        self.refused("WHOLE_365_DAY_YEARS_REQUIRED", annual(51, 0))

    def test_an_annual_rate_is_above_minus_one_hundred_percent(self):
        # A return of one millionth needs a post-money a million times the exit value.
        self.assertEqual(vc_valuation(annual(1, -999_999))["impliedPostMoneyMinor"], "10000000000")
        self.refused("INVALID_INTEGER", annual(1, -1_000_000))

    def test_fifty_dilution_rounds_and_no_more(self):
        days = [START + timedelta(days=i) for i in range(1, 52)]
        self.assertEqual(len(vc_valuation(deal(dilutionRounds=rounds(*days[:50])))["dilutionPath"]), 50)
        self.refused("DILUTION_LIMIT", deal(dilutionRounds=rounds(*days)))

    def test_dilution_rounds_are_strictly_ordered_before_the_exit(self):
        for name, dates in (("same day", ("2027-01-01", "2027-01-01")),
                            ("out of order", ("2028-01-01", "2027-01-01")),
                            ("on the exit date", (CASE["exitDate"],))):
            with self.subTest(name=name):
                self.refused("DILUTION_DATE_ORDER", deal(dilutionRounds=rounds(*dates)))

    def test_no_exit_equity_is_reported_before_full_dilution(self):
        result = vc_valuation(deal(exitNetDebtMinor="10000", dilutionRounds=rounds("2027-01-01", dilution=1_000_000)))
        self.assertEqual(result["reason"], "no_exit_equity")

    def test_post_money_rounds_half_to_even(self):
        # A 2x target on exits of 1,001 and 1,003 gives 500.5 and 501.5.
        for exit_value, expected in (("1001", "500"), ("1003", "502")):
            with self.subTest(exit_value=exit_value):
                config = deal(exitMetricMinor=exit_value, exitMultiplePpm=1_000_000)
                config["target"]["valuePpm"] = 2_000_000
                self.assertEqual(vc_valuation(config)["impliedPostMoneyMinor"], expected)

    def test_the_dilution_path_shows_cumulative_retention(self):
        result = vc_valuation(deal(dilutionRounds=rounds("2027-01-01", "2028-01-01", dilution=500_000)))
        self.assertEqual([row["retention"] for row in result["dilutionPath"]],
                         [{"numerator": "1", "denominator": "2"}, {"numerator": "1", "denominator": "4"}])

    def test_exact_pre_money_is_post_money_less_the_investment(self):
        self.assertEqual(vc_valuation(CASE)["impliedPreMoneyExactMinor"], {"numerator": "900", "denominator": "1"})

    def test_owning_the_whole_company_is_the_feasible_limit(self):
        self.assertEqual(vc_valuation(deal(investmentMinor="1000"))["feasibility"], "feasible")
        self.assertEqual(vc_valuation(deal(investmentMinor="1001"))["feasibility"], "infeasible_ownership_above_one")


if __name__ == "__main__":
    unittest.main()
