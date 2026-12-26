"""GF-M01 nowcast rules that no quant-engine test checked before (#1236). Faults: ci/financial-faults/gfm01-macro-nowcast.json."""
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.macro_nowcast import nowcast
from test_macro_nowcast_boundaries import rel, request


class NowcastRules(unittest.TestCase):
    def refused(self, code, **changes):
        with self.assertRaises(NumericalError) as raised:
            nowcast(request(**changes))
        self.assertEqual(raised.exception.code, code)

    def with_release(self, code, **changes):
        self.refused(code, releases=[*request()["releases"], {**rel("ism", "2022-12", 1), **changes}])

    def test_periods_and_vintages(self):
        for period in ("2022-00", "2022-13", "2022-1"):
            self.with_release("INVALID_PERIOD", period=period)
        for quarter in ("2024Q0", "2024Q5"):
            self.refused("INVALID_PERIOD", targetPeriod=quarter)
        for vintage in (0, -1, True, 1.0, "1"):
            self.with_release("INVALID_INTEGER", vintage=vintage)
        for value in ("1000.1", "-1000.1"):
            with self.assertRaises(NumericalError):
                nowcast(request(releases=[*request()["releases"], rel("ism", "2022-12", value)]))
        nowcast(request(releases=[*request()["releases"], rel("ism", "2022-12", "1000")]))  # the limit itself is allowed

    def test_target_and_series_declarations(self):
        target = request()["target"]
        self.refused("INCONSISTENT_ANNUALISATION", target={**target, "annualisationFactor": 1})
        self.refused("INCONSISTENT_ANNUALISATION", target={**target, "compounding": "none"})
        indicator = request()["indicators"][0]
        self.refused("DUPLICATE_SERIES", indicators=[indicator, indicator])
        self.refused("DUPLICATE_SERIES", indicators=[{**indicator, "id": "gdp"}])
        self.refused("TRAINING_NOT_BEFORE_TARGET", trainingPeriods=["2023Q1", "2023Q1", "2023Q2", "2023Q3", "2023Q4"])

    def test_interval_level_range(self):
        for level in ("0.49", "0.991"):
            with self.assertRaises(NumericalError):
                nowcast(request(intervalLevel=level))
        # Half of five ranks, rounded up, is 3. The ordered residuals are 0.1, 0.2, 0.4 and 0.7 and the estimate is 12.55.
        self.assertEqual(nowcast(request(intervalLevel="0.5"))["interval"]["upper"], "12.950000000000")

    def test_a_training_quarter_with_two_months_is_left_out_and_named(self):
        # Without March 2023 the first quarter goes. The other three are x = 2, 3, 4 and y = 5, 8, 9:
        # the slope is 4 / 2 = 2, the intercept 22/3 - 6 = 4/3, and the estimate 4/3 + 2 * 5.5 = 37/3.
        r = nowcast(request(releases=[x for x in request()["releases"] if x["period"] != "2023-03"]))
        self.assertEqual(r["informationSet"]["trainingPeriodsExcluded"], ["2023Q1"])
        self.assertEqual((r["informationSet"]["trainingRows"], r["estimate"]), (3, "12.333333333333"))


if __name__ == "__main__":
    unittest.main()
