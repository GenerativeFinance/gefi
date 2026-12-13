import copy
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.macro_nowcast import evaluate_nowcasts
from gefi_quant.macro_release_calendar import nowcast_release_calendar

FIXTURE = Path(__file__).resolve().parents[1] / "fixtures/gfm01-release-calendar-v1.json"


def run_fixture(fixture):
    target = fixture["firstRelease"]
    predictions, rows = {}, []
    previous = None
    for case in fixture["origins"]:
        request = {"calendarVersion": fixture["calendarVersion"], "nowcast": {
            **fixture["request"], "origin": case["origin"], "previousOrigin": previous,
        }}
        result = nowcast_release_calendar(request)["forecast"]
        predictions[case["id"]] = result
        if result["estimate"] is not None:
            rows.append({
                "geography": result["target"]["geography"], "horizon": case["id"],
                "forecast": result["estimate"], "lower": result["interval"]["lower"],
                "upper": result["interval"]["upper"], "baseline": result["benchmark"]["value"],
                "actual": target["value"], "actualPublishedAt": target["publishedAt"],
                "forecastOrigin": case["origin"],
                "previousForecast": result["news"]["previousEstimate"] if result["news"] else None,
            })
        previous = case["origin"]
    return {"predictions": predictions, "evaluation": evaluate_nowcasts({"registration": fixture["evaluation"], "rows": rows})}


class MacroReleaseCalendarTests(unittest.TestCase):
    def setUp(self):
        self.fixture = json.loads(FIXTURE.read_text())
        self.config = {"calendarVersion": self.fixture["calendarVersion"], "nowcast": {
            **self.fixture["request"], "origin": "2022-08-03T00:00:00Z", "previousOrigin": None,
        }}

    def test_late_release_revision_and_missing_middle_month(self):
        predictions = run_fixture(self.fixture)["predictions"]
        for case in self.fixture["origins"]:
            with self.subTest(case=case["id"]):
                forecast = predictions[case["id"]]
                self.assertEqual(forecast["estimate"], case["expectedEstimate"])
                self.assertEqual(forecast["benchmark"]["value"], case["expectedBaseline"])
                self.assertEqual(forecast["horizon"]["indicatorMonthsAvailable"]["activity"], case["observedMonths"])
                self.assertEqual(forecast["informationSet"]["trainingPeriodsExcluded"], ["2022Q2"])
        self.assertIsNone(predictions["before-late-release"]["interval"])
        revision = predictions["revised-indicator"]["news"]
        self.assertEqual((revision["revision"], revision["indicatorContributions"]["activity"]), ("2.000000000000", "2.000000000000"))

    def test_exact_errors_and_coverage_under_structural_break(self):
        evaluated = run_fixture(self.fixture)["evaluation"]
        actual = evaluated["overall"]
        expected = self.fixture["expectedScores"]
        self.assertEqual(actual["model"]["count"], expected["count"])
        self.assertEqual(actual["model"]["mae"], expected["modelMae"])
        self.assertEqual(actual["model"]["rmse"], expected["modelRmse"])
        self.assertEqual(actual["baseline"]["mae"], expected["baselineMae"])
        self.assertEqual(actual["intervalCoverage"], expected["coverage"])
        self.assertFalse(evaluated["criteria"]["met"])

    def test_future_canary_keeps_predictions_and_benchmark_unchanged(self):
        before = nowcast_release_calendar(self.config)["forecast"]
        after_config = copy.deepcopy(self.config)
        after_config["nowcast"]["releases"][-1]["value"] = "999"
        after = nowcast_release_calendar(after_config)["forecast"]
        self.assertNotEqual(before.pop("configurationSha256"), after.pop("configurationSha256"))
        self.assertEqual(before, after)

    def test_cross_geography_tape_and_released_target_are_rejected(self):
        corrupt = copy.deepcopy(self.config)
        corrupt["nowcast"]["releases"][0]["geography"] = "wrong-region"
        with self.assertRaises(NumericalError) as wrong_geography:
            nowcast_release_calendar(corrupt)
        self.assertEqual(wrong_geography.exception.code, "GEOGRAPHY_MISMATCH")
        self.config["nowcast"]["origin"] = self.fixture["firstRelease"]["publishedAt"]
        with self.assertRaises(NumericalError) as already_released:
            nowcast_release_calendar(self.config)
        self.assertEqual(already_released.exception.code, "TARGET_ALREADY_RELEASED")

    def test_irregular_monthly_observations_do_not_allow_weekly_input(self):
        self.config["nowcast"]["indicators"][0]["frequency"] = "weekly"
        with self.assertRaises(NumericalError) as wrong_frequency:
            nowcast_release_calendar(self.config)
        self.assertEqual(wrong_frequency.exception.code, "UNSUPPORTED_OPTION")
