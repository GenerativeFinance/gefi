"""The frozen hand study of yield-curve-forecast-1.0.0, and rules that hold for any history (#117)."""
import copy
import json
import random
import unittest
from decimal import Decimal
from pathlib import Path

from gefi_quant.yield_curve_forecast import curve_forecast
from reference_study import execute

SPEC = json.loads((Path(__file__).parent / "reference_studies/yield-curve-forecast-hand-2026-12-27-inputs.json").read_text())


def random_history(rng, count):
    data = copy.deepcopy(SPEC["cases"][0]["input"])
    row, level = data["curves"][0], 3.0
    data["curves"] = []
    for k in range(count):
        level += rng.uniform(-.2, .2)
        curve = copy.deepcopy(row)
        curve.update(curveId=f"c{k}", period=f"{2024 + k // 12}-{k % 12 + 1:02d}", asOf=f"{2024 + (k + 1) // 12}-{(k + 1) % 12 + 1:02d}-05T00:00:00Z")
        for point in curve["points"]:
            point["rate"] = f"{level + rng.uniform(-.5, .5):.2f}"
        data["curves"].append(curve)
    return {**data, "informationCutoff": "2030-01-01T00:00:00Z", "minHistory": 4, "horizonMonths": rng.randint(1, 3)}


class YieldCurveForecastHandStudy(unittest.TestCase):
    def test_every_hand_check_holds(self):
        self.assertEqual(len(execute(SPEC)), 14)

    def test_rates_that_are_all_higher_by_one_percent_give_a_forecast_that_is_higher_by_one_percent(self):
        rng = random.Random(117)
        for _ in range(40):
            data = random_history(rng, rng.randint(6, 20))
            higher = copy.deepcopy(data)
            for curve in higher["curves"]:
                for point in curve["points"]:
                    point["rate"] = str(Decimal(point["rate"]) + 1)
            for low, high in zip(curve_forecast(data)["points"], curve_forecast(higher)["points"]):
                for key in ("forecastRatePercent", "intervalLowPercent", "intervalHighPercent"):
                    self.assertEqual(None if low[key] is None else Decimal(low[key]) + 1, None if high[key] is None else Decimal(high[key]))
                self.assertEqual(low["changeFromOriginBp"], high["changeFromOriginBp"])


if __name__ == "__main__":
    unittest.main()
