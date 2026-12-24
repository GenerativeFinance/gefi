"""GF-M01 macro-nowcast-evaluation-1.1.0: no target pooling and no duplicate forecasts (#114). Synthetic rows."""
from copy import deepcopy
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.macro_nowcast import evaluate_nowcasts as historical
from gefi_quant.macro_nowcast_evaluation_110 import VERSION, evaluate_nowcasts
from test_macro_nowcast import evaluation


def request():
    c = evaluation()
    for row in c["rows"]:
        row.update(targetId="gdp", targetPeriod="2024Q1", unit="percent")
    return c


class MacroNowcastEvaluationTests(unittest.TestCase):
    def refuse(self, c, code, field):
        with self.assertRaises(NumericalError) as caught:
            evaluate_nowcasts(c)
        self.assertEqual((caught.exception.code, caught.exception.field), (code, field))

    def test_one_target_keeps_the_1_0_0_scores(self):
        old, c = historical(evaluation()), request()
        before = deepcopy(c)
        result = evaluate_nowcasts(c)
        self.assertEqual(c, before)
        self.assertEqual((result["evaluationVersion"], result["experimentStatus"]), (VERSION, "not_run"))
        gdp = result["byTarget"]["gdp"]
        self.assertEqual({k: gdp[k] for k in ("overall", "byGeography", "byHorizon", "criteria")},
                         {k: old[k] for k in ("overall", "byGeography", "byHorizon", "criteria")})
        self.assertEqual((gdp["forecasts"], gdp["distinctOutcomes"], result["criteriaMetForEveryTarget"]), (2, 2, False))

    def test_a_large_unit_target_no_longer_hides_another(self):
        # GDP: model error 1, baseline 0.5 -> relative MAE 2. Payrolls: 100 against 1000 -> 0.1. Pooled: 101/1000.5.
        c = request()
        c["rows"] = [dict(c["rows"][0], baseline="0.5")]
        c["rows"].append(dict(c["rows"][0], targetId="payrolls", targetPeriod="2024-03", unit="thousand", forecast="1100",
                              lower="900", upper="1300", baseline="2000", actual="1000", previousForecast=None))
        plain = {**c, "rows": [{k: v for k, v in r.items() if k not in ("targetId", "targetPeriod", "unit")} for r in c["rows"]]}
        self.assertEqual((historical(plain)["overall"]["relativeMae"], historical(plain)["criteria"]["met"]),
                         ("0.100949525237", True))
        result = evaluate_nowcasts(c)
        self.assertEqual({k: v["overall"]["relativeMae"] for k, v in result["byTarget"].items()},
                         {"gdp": "2.000000000000", "payrolls": "0.100000000000"})
        self.assertIs(result["criteriaMetForEveryTarget"], False)
        self.assertNotIn("overall", result)

    def test_a_repeated_forecast_is_refused(self):
        c = request()
        c["rows"].append(deepcopy(c["rows"][0]))
        plain = {**c, "rows": [{k: v for k, v in r.items() if k not in ("targetId", "targetPeriod", "unit")} for r in c["rows"]]}
        self.assertEqual(historical(plain)["overall"]["model"]["count"], 3)
        self.refuse(c, "DUPLICATE_FORECAST", "rows.2")
        c["rows"][2]["forecast"] = "2.5"  # a second value for the same forecast is still the same forecast
        self.refuse(c, "DUPLICATE_FORECAST", "rows.2")

    def test_several_origins_are_kept_and_counted_as_one_outcome(self):
        c = request()
        c["rows"].append(dict(c["rows"][0], forecastOrigin="2024-03-15T00:00:00Z", horizon="m2", actual="1.0"))
        gdp = evaluate_nowcasts(c)["byTarget"]["gdp"]
        self.assertEqual((gdp["forecasts"], gdp["distinctOutcomes"]), (3, 2))

    def test_conflicting_facts_about_one_outcome_or_target_are_refused(self):
        for change, code, field in [({"actual": "9"}, "ACTUAL_CONFLICT", "rows.2.actual"),
                                    ({"actualPublishedAt": "2024-05-01T00:00:00Z"}, "ACTUAL_CONFLICT", "rows.2.actual"),
                                    ({"unit": "index"}, "TARGET_UNIT_CONFLICT", "rows.2.unit")]:
            c = request()
            c["rows"].append(dict(c["rows"][0], horizon="m2", **change))
            with self.subTest(change=change):
                self.refuse(c, code, field)

    def test_a_period_has_one_spelling(self):
        # The same quarter under a second name: once accepted as a second forecast with a contradictory actual.
        c = request()
        c["rows"].append(dict(c["rows"][0], targetPeriod="2024-Q1", actual="9"))
        self.refuse(c, "INVALID_PERIOD", "rows.2.targetPeriod")
        for period in ("2024Q0", "2024Q5", "2024q1", "Q1-2024", "2024Q01", "2024-00", "2024-13", "2024-3", "202403",
                       "2024-03-31", "2024", "24Q1", "x2024Q1"):
            c = request()
            c["rows"][1]["targetPeriod"] = period
            with self.subTest(period=period):
                self.refuse(c, "INVALID_PERIOD", "rows.1.targetPeriod")
        for period in ("2024Q1", "2024Q4", "2024-01", "2024-09", "2024-10", "2024-12"):
            c = request()
            for row in c["rows"]:
                row["targetPeriod"] = period
            with self.subTest(period=period):
                self.assertEqual(evaluate_nowcasts(c)["byTarget"]["gdp"]["forecasts"], 2)

    def test_1_0_0_refusals_keep_their_row_index(self):
        c = request()
        c["rows"][1]["lower"] = "2.5"
        self.refuse(c, "INTERVAL_ORDER", "rows.1")
        c = request()
        c["rows"][1]["targetPeriod"] = None
        self.refuse(c, "INVALID_ID", "rows.1.targetPeriod")
        c = request()
        del c["rows"][0]["unit"]
        self.refuse(c, "INPUT_FIELDS", "rows.0")

    def test_an_undefined_ratio_leaves_the_overall_answer_open(self):
        c = request()
        for row in c["rows"]:
            row["baseline"] = row["actual"]
        self.assertIsNone(evaluate_nowcasts(c)["criteriaMetForEveryTarget"])


if __name__ == "__main__":
    unittest.main()
