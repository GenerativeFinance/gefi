"""Exact output/constraint references, independent of rank and return scoring."""
from copy import deepcopy
from fractions import Fraction as F
import json
import unittest

from gfm52_exposure_check import FIXTURE, build, check_native, constrain, projection, readback
from gefi_quant.cross_sectional_reversion import cross_sectional_reversion


class ReversionExposureCheckTests(unittest.TestCase):
    def setUp(self):
        self.spec = json.loads(FIXTURE.read_bytes())

    def test_all_frozen_references_and_retained_numeric_records_match(self):
        result = build()
        archived = json.loads(FIXTURE.parents[1].joinpath("results/gfm52-exposure-check/output.json").read_bytes())
        for key in ("records", "producerOutputs", "criteria", "fixtureSha256"):
            self.assertEqual(result[key], archived[key])
        self.assertEqual(len(result["records"]), 10)

    def test_hand_cap_weights_residuals_and_concentration(self):
        case = self.spec["cases"][0]
        output = cross_sectional_reversion(case["config"])
        result = readback(case, case["stages"][1], output, self.spec)
        p = result["profile"]
        self.assertEqual(p["weights"], {"A": "1/4", "B": "1/8", "C": "-1/4", "D": "-1/4"})
        self.assertEqual((p["gross"], p["net"], p["maxGrossShare"], p["hhiGross"]), ("7/8", "-1/8", "2/7", "13/49"))
        self.assertEqual(p["factors"]["style"]["contributions"], {"A": "1/4", "B": "-1/8", "C": "-1/4", "D": "0"})
        self.assertEqual(result["readerStatus"], "failed")

    def test_borrow_exclusion_can_increase_concentration_and_leave_style_risk(self):
        case = self.spec["cases"][1]
        out = cross_sectional_reversion(case["config"])
        p = readback(case, case["stages"][0], out, self.spec)["profile"]
        self.assertEqual((p["net"], p["factors"]["style"]["full"], p["maxAbsWeight"], p["hhiGross"]), ("0", "1/4", "1/2", "13/32"))
        self.assertGreater(F(p["hhiGross"]), F(9, 32))

    def test_no_short_side_and_zero_portfolio_are_not_active_neutral_claims(self):
        case = self.spec["cases"][0]
        out = cross_sectional_reversion(case["config"])
        value = readback(case, case["stages"][3], out, self.spec)
        self.assertEqual(value["profile"]["net"], "3/8")
        self.assertTrue(value["profile"]["positiveGrossNeutralityImpossibleWithRetainedSide"])
        self.assertIn("cannot be attained", value["readerReason"])
        zero = self.spec["cases"][2]
        value = readback(zero, zero["stages"][0], cross_sectional_reversion(zero["config"]), self.spec)
        self.assertEqual(value["readerStatus"], "blocked")
        self.assertIsNone(value["profile"]["hhiGross"])

    def test_missing_loadings_are_null_even_when_all_style_fields_are_omitted(self):
        for case in self.spec["cases"][3:5]:
            value = readback(case, case["stages"][0], cross_sectional_reversion(case["config"]), self.spec)
            self.assertEqual(value["readerStatus"], "inconclusive")
            self.assertIsNone(value["profile"]["factors"]["style"]["full"])
            self.assertIsNone(next(m for m in value["readerMetrics"] if m["id"] == "factor-residual-style")["value"])
            self.assertTrue(value["profile"]["factors"]["style"]["missing"])

    def test_sub_display_residual_is_not_promoted_to_zero(self):
        case = self.spec["cases"][5]
        out = cross_sectional_reversion(case["config"])
        self.assertEqual(F(out["rebalances"][0]["factorExposure"]["style"]), 0)
        value = readback(case, case["stages"][0], out, self.spec)
        self.assertEqual(value["profile"]["factors"]["style"]["full"], "-1/4000000000000")
        self.assertEqual(value["readerStatus"], "failed")
        self.assertEqual(next(m for m in value["readerMetrics"] if m["id"] == "factor-residual-style")["value"], -2.5e-13)

    def test_mismatched_model_config_weights_dates_factors_and_missing_flags_refuse(self):
        case = self.spec["cases"][0]
        out = cross_sectional_reversion(case["config"])
        for mutate in (lambda x: x.update(modelVersion="unknown"),
                       lambda x: x.update(configurationSha256="0" * 64),
                       lambda x: x["rebalances"].clear(),
                       lambda x: x["rebalances"][0].update(tradeDate="2027-04-08"),
                       lambda x: x["rebalances"][0]["weights"].update(A="0.5"),
                       lambda x: x["rebalances"][0]["factorExposure"].update(style="1"),
                       lambda x: x["rebalances"][0].update(factorLoadingsMissing=["style"])):
            bad = deepcopy(out); mutate(bad)
            with self.assertRaises(ValueError): check_native(case, bad, self.spec)

    def test_input_immutability_and_constraint_policy_refusals(self):
        case = self.spec["cases"][0]; before = deepcopy(case)
        out = cross_sectional_reversion(case["config"])
        for stage in case["stages"]: readback(case, stage, out, self.spec)
        self.assertEqual(before, case)
        weights = {k: F(v) for k, v in case["nativeWeights"].items()}
        for cap, exclusions in [("0", []), ("-1", []), (None, ["UNKNOWN"]), (None, ["A"]), (None, ["C", "C"])]:
            with self.assertRaises(ValueError): constrain(weights, cap, exclusions)


if __name__ == "__main__":
    unittest.main()
