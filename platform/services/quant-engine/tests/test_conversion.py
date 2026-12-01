import copy
from fractions import Fraction
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.conversion import convert_instruments
from record_model_evidence import assert_subset

CASES = json.loads(Path(__file__).with_name("conversion-fixtures.json").read_text())[
    "cases"
]


def fraction(row):
    return Fraction(int(row["numerator"]), int(row["denominator"]))


class ConversionTests(unittest.TestCase):
    def test_hand_conversion_prices_and_simultaneous_denominators(self):
        for case in CASES:
            result = convert_instruments(case["input"])
            assert_subset(case["expected"], result, 0)
            self.assertEqual(result["shareResidual"]["numerator"], "0")
            ownership = fraction(result["baseOwnership"]) + fraction(
                result["newMoneyOwnership"]
            )
            for row in result["instruments"]:
                self.assertEqual(
                    fraction(row["conversionShares"])
                    * fraction(row["conversionPriceExactMinorPerShare"]),
                    int(row["conversionAmountMinor"]),
                )
                self.assertEqual(row["amountResidualExactMinor"]["numerator"], "0")
                ownership += fraction(row["postFinancingOwnership"])
            self.assertEqual(ownership, 1)

    def test_note_zero_interest_and_leap_day(self):
        config = copy.deepcopy(CASES[4]["input"])
        config["instruments"][0]["annualInterestPpm"] = 0
        self.assertEqual(
            convert_instruments(config)["instruments"][0]["accruedInterestMinor"], "0"
        )
        config["instruments"][0].update(
            issuedOn="2024-02-28", annualInterestPpm=100000, dayCount="ACT/ACT_ISDA"
        )
        config["conversionDate"] = "2024-03-01"
        # 3600 * 0.1 * 2 / 366 = 1.967... minor units, rounds to 2.
        self.assertEqual(
            convert_instruments(config)["instruments"][0]["accruedInterestMinor"], "2"
        )

    def test_circular_singular_and_missing_clauses_block(self):
        config = copy.deepcopy(CASES[3]["input"])
        for row in config["instruments"]:
            row["principalMinor"] = "600"
        with self.assertRaisesRegex(
            NumericalError, "CIRCULAR_CONVERSION_NO_UNIQUE_FINITE_SOLUTION"
        ):
            convert_instruments(config)
        for mutate in [
            lambda c: c["instruments"][0].pop("capitalizationPolicy"),
            lambda c: c["instruments"][0].update(interestTreatment=None),
            lambda c: c["instruments"][0].update(
                capitalizationPolicy="custom_circular_dependency"
            ),
            lambda c: c.update(newInvestmentMinor="99"),
        ]:
            config = copy.deepcopy(CASES[0]["input"])
            mutate(config)
            with self.assertRaises(NumericalError):
                convert_instruments(config)


if __name__ == "__main__":
    unittest.main()
