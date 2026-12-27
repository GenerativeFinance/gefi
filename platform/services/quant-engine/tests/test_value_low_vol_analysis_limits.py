"""GF-M69 analysis: limits of the price dates and of the variants (#1236)."""

import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.value_low_vol_analysis import value_low_vol_analysis
from test_value_low_vol_analysis import by_id, config


class AnalysisLimits(unittest.TestCase):
    def test_a_close_on_the_date_itself(self):
        found = by_id(value_low_vol_analysis(config()))["P"]
        self.assertEqual((found["latestCloseDate"], found["priceAgeDays"]), ("2026-06-30", 0))

    def test_the_number_of_variants(self):
        c = config()
        c["lookbackVariants"] = [dict(lookbackReturns=2, annualisationPeriods=252, returnFrequency="daily")] * 20
        self.assertEqual(len(value_low_vol_analysis(c)["lookbackSensitivity"]), 20)
        c["lookbackVariants"] *= 2
        with self.assertRaises(NumericalError) as caught:
            value_low_vol_analysis(c)
        self.assertEqual(caught.exception.code, "LOOKBACK_VARIANTS")


if __name__ == "__main__":
    unittest.main()
