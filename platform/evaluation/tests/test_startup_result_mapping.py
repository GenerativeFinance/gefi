"""Read back GF-M31's existing synthetic population through the registered runner."""

from copy import deepcopy
import json
from pathlib import Path
import sys
import unittest

from jsonschema import Draft202012Validator, FormatChecker

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import gfm_experiments as evidence


class StartupResultMappingTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.protocol, _ = evidence.load_protocol("GF-M31")
        spec = evidence.load_study(cls.protocol)
        cls.runner = evidence.Runner(spec)
        _, _, cls.reference = evidence.check_agreement(spec, cls.runner)
        evidence.measure_for("GF-M31")(cls.protocol, spec, cls.runner, cls.reference)
        cls.inputs = {case["id"]: case["input"] for case in spec["cases"]}
        declaration_path = evidence.QUANT / "declarations/startup-1.0.0.json"
        cls.declaration = json.loads(declaration_path.read_bytes())
        cls.output = Draft202012Validator(cls.declaration["outputSchema"], format_checker=FormatChecker())

    def mapped_result(self, config):
        matches = [json.loads(raw) for supplied, raw, unchanged in self.runner.calls
                   if unchanged and supplied == config]
        self.assertEqual(len(matches), 1)
        return matches[0]

    def assert_cash_mapping(self, config, result, closing, first_burn):
        self.output.validate(result)
        self.assertEqual((result["model"], result["modelVersion"], result["experimentStatus"]),
                         ("GF-M31", "startup-1.0.0", "not_run"))
        self.assertEqual((result["currency"], result["minorDigits"]), ("USD", 2))
        projection = result["projection"]
        points = projection["points"]
        self.assertEqual(points[0]["closingMinor"], config["openingCashMinor"])
        self.assertEqual(points[-1]["closingMinor"], closing[-1])
        self.assertEqual([row["closingCashMinor"] for row in result["periods"]], closing)
        self.assertEqual([row["closingMinor"] for row in projection["periods"]], closing)
        for row in result["periods"]:
            with self.subTest(period=row["startDate"]):
                last_point = next(point for point in reversed(points)
                                  if point["date"] < row["endExclusive"])
                self.assertEqual(row["closingCashMinor"], last_point["closingMinor"])

        first = projection["periods"][0]
        equity = sum(int(event["amountMinor"]) for event in config["funding"]
                     if first["startDate"] <= event["date"] < first["endExclusive"])
        self.assertEqual(int(first["outflowsMinor"]) - int(first["inflowsMinor"]) + equity, first_burn)
        self.assertEqual(projection["currentNetBurnMinor"], str(first_burn))
        self.assertEqual(result["staticRunwayBasis"], "first_projected_month_operating_cash_excludes_equity")
        self.assertEqual(projection["staticRunway"], {
            "status": "finite", "numerator": config["openingCashMinor"],
            "denominator": str(first_burn), "unit": "months",
        })

        for name, first_crossing in (("thresholdCrossing", lambda n: n < int(config["thresholdMinor"])),
                                     ("zeroCashCrossing", lambda n: n <= 0)):
            expected = {"status": "not_reached", "date": None, "pointIndex": None}
            for index, point in enumerate(points):
                if first_crossing(int(point["closingMinor"])):
                    expected = {"status": "observed", "date": point["date"], "pointIndex": index}
                    break
            self.assertEqual(projection[name], expected)

    def test_delayed_hire_maps_to_statement_and_projected_cash(self):
        self.assertEqual(self.declaration["modelDefinitionId"], self.protocol["modelDefinitionId"])
        self.assertEqual(self.declaration["producer"]["modelVersionId"], "startup-1_0_0")
        config = deepcopy(self.inputs["reference-cohorts-hire-equity"])
        config["hires"][0]["startDate"] = "2026-02-01"
        result = self.mapped_result(config)
        self.assertEqual([row["hiringCostMinor"] for row in result["periods"]], ["0", "310"])
        self.assert_cash_mapping(config, result, ["1100", "1565"], 400)

    def test_zero_revenue_preserves_costs_and_unobserved_crossings(self):
        config = deepcopy(self.inputs["reference-cohorts-hire-equity"])
        grid = self.protocol["population"]["perturbationGrid"]["zeroRevenue"]
        config["openingCustomers"] = grid["openingCustomers"]
        for period in config["periods"]:
            period["leads"] = grid["leadsEveryPeriod"]
        result = self.mapped_result(config)
        self.assertEqual([row["recognizedRevenueMinor"] for row in result["periods"]], ["0", "0"])
        self.assertEqual([row["receiptsMinor"] for row in result["periods"]], ["0", "0"])
        self.assert_cash_mapping(config, result, ["1240", "830"], 260)

    def test_registered_cohort_retention_and_threshold_have_distinct_effects(self):
        cohort_case = "higher-churn"
        result = self.reference[cohort_case]
        february = result["periods"][1]
        self.assertEqual(february["cohorts"], [
            {"cohort": "opening", "customers": 5},
            {"cohort": "0", "customers": 1},
            {"cohort": "1", "customers": 2},
        ])
        self.assertEqual((february["activeCustomers"], february["recognizedRevenueMinor"], february["receiptsMinor"]),
                         (8, "800", "1200"))
        self.assert_cash_mapping(self.inputs[cohort_case], result, ["940", "1530"], 560)

        threshold_case = "raised-threshold"
        result = self.reference[threshold_case]
        self.assert_cash_mapping(self.inputs[threshold_case], result, ["940", "1405"], 560)
        self.assertEqual(result["projection"]["thresholdCrossing"], {
            "status": "observed", "date": "2026-01-31", "pointIndex": 2,
        })
        self.assertEqual(result["projection"]["zeroCashCrossing"], {
            "status": "not_reached", "date": None, "pointIndex": None,
        })

    def test_nonpositive_burn_has_an_explicit_unbounded_runway(self):
        # Additional contract probe on synthetic inputs, outside the registered population.
        config = deepcopy(self.inputs["no-hire"])
        config["grossMarginPpm"] = 1_000_000
        for period in config["periods"]:
            period["operatingExpenseMinor"] = "0"
        result = self.runner.function(config)
        self.output.validate(result)
        self.assertEqual(result["projection"]["currentNetBurnMinor"], "0")
        self.assertEqual(result["projection"]["staticRunway"], {
            "status": "unbounded", "numerator": None, "denominator": None, "unit": "months",
        })
        self.assertEqual(result["forecastError"], {"status": "unavailable", "reason": "no_actual_observations"})
