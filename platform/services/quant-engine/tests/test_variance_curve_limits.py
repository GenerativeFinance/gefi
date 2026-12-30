"""Boundaries and refusals of the Black variance curve (#1236).

Total variance is volatility squared times years. All forwards are 100 and all
discount factors 1. With the strike at the forward, an option costs
100 erf(sqrt(variance / 8)).
"""

import math
import unittest
from fractions import Fraction as F

from black_curve_reference_inputs import config, query, quote_input
from gefi_quant.black_variance_curve import (
    _grid_diagnostics,
    _pava,
    black_variance_curve,
)
from gefi_quant.cash import NumericalError
from gefi_quant.quote_iv import artifact_digest, quote_iv


def at_the_money(variance):
    return 100 * math.erf(math.sqrt(variance / 8))


def curve(quotes, **changes):
    """A curve through quotes that have their own prices, all with weight 1."""
    c = config()
    c["quoteArtifact"] = quote_iv({**quote_input(["one20-100"]), "quotes": quotes})
    c["observationWeights"] = [
        {"quoteId": q["id"], "weight": "1", "role": "calibration"} for q in quotes
    ]
    c.update(maximumWeightedVarianceRMSE="1", maximumAbsolutePriceResidual="100")
    return {**c, **changes}


class VarianceCurveLimits(unittest.TestCase):
    def refused(self, code, c):
        with self.assertRaises(NumericalError) as caught:
            black_variance_curve(c)
        self.assertEqual(caught.exception.code, code)

    def test_changed_text_in_a_quote_result(self):
        c = config()
        artifact = c["quoteArtifact"]
        artifact["quotes"][0]["status"] = "checked"
        artifact.pop("artifactSha256")
        artifact["artifactSha256"] = artifact_digest(artifact)
        self.refused("QUOTE_ARTIFACT_REPLAY_MISMATCH", c)

    def test_refused_settings(self):
        self.refused("DIAGNOSTIC_GRID", {**config(), "diagnosticMoneyness": ["1", "0.8", "1.2"]})
        c = config()
        c["observationWeights"][0]["role"] = "test"
        self.refused("WEIGHT_CONTEXT", c)

    def test_merging(self):
        one = [F(1), F(1)]
        self.assertEqual(_pava([F(1), F(1)], one, F(4), 15)[2], 0)
        fitted, _, merges = _pava([F(3), F(1)], one, F(4), 1)
        self.assertEqual((fitted, merges), ([2, 2], 1))

    def test_call_price_checks(self):
        def failed(*points):
            row = _grid_diagnostics(list(points), 1e-10)
            names = ("bounds", "monotonicity", "verticalSpread", "convexity")
            return [n for n in names if not row[n + "Passed"]]

        self.assertEqual(failed((0.8, 0.3), (1, 0.15), (1.2, 0.1)), [])
        # With the strike at half the forward, a call is worth at least 0.5.
        self.assertEqual(failed((0.5, 0.4), (0.7, 0.3)), ["bounds"])
        self.assertEqual(failed((0.8, 0.5), (1, 0.6)), ["monotonicity", "verticalSpread"])
        self.assertEqual(failed((0.8, 0.9), (1, 0.5)), ["verticalSpread"])

    def test_weighted_errors(self):
        # Variances 0.16 and 0.02 with weights 3 and 1 are both fitted at 0.125.
        c = config(("one40", "two10"))
        c["observationWeights"][0]["weight"] = "3"
        r = black_variance_curve(c)
        expected = math.sqrt((3 * 0.035**2 + 0.105**2) / 4)
        self.assertAlmostEqual(r["weightedTotalVarianceRMSE"], expected, places=8)
        first, second = (at_the_money(0.125) - at_the_money(w) for w in (0.16, 0.02))
        expected = math.sqrt((3 * first**2 + second**2) / 4)
        self.assertAlmostEqual(r["weightedPriceRMSE"], expected, places=6)

    def test_a_price_that_is_too_low(self):
        c = config(("one20-100",))
        c.update(maximumTotalVariance="0.01", maximumAbsolutePriceResidual="100")
        r = black_variance_curve(c)
        expected = at_the_money(0.04) - at_the_money(0.01)
        self.assertAlmostEqual(r["maximumAbsolutePriceResidual"], expected, places=6)
        # The variance is 0.03 too low, and only 0.0001 is allowed.
        failed = [name for name, passed in r["requiredDiagnostics"].items() if not passed]
        self.assertEqual(failed, ["weightedVarianceRMSE"])

    def test_held_out_quotes(self):
        c = config(("one20-80", "one40", "two20"))
        for entry in c["observationWeights"][1:]:
            entry["role"] = "holdout"
        r = black_variance_curve(c)
        # The curve follows the 20% quote only, and ends after one year.
        knots = r["candidateCurve"]["knots"]
        self.assertEqual(len(knots), 1)
        self.assertAlmostEqual(knots[0]["totalVariance"], 0.04, places=8)
        expected = at_the_money(0.16) - at_the_money(0.04)
        self.assertAlmostEqual(r["maximumAbsolutePriceResidual"], expected, places=6)
        self.assertEqual(r["holdout"]["comparedQuotes"], 1)
        self.assertEqual(r["holdout"]["status"], "inconclusive_outside_calibrated_horizon")

    def test_puts(self):
        call = quote_input(["one20-80"])["quotes"][0]
        value = f"{float(call['bid']) - 20:.12f}"  # parity: call less 100 - 80
        put = {**call, "optionType": "put", "bid": value, "ask": value}
        self.assertTrue(black_variance_curve(curve([put]))["accepted"])

    def test_a_call_is_used_before_a_put(self):
        low, call = quote_input(["one20-80", "one20-100"])["quotes"]
        put = {**call, "id": "a-put", "optionType": "put", "bid": "7", "ask": "10"}
        r = black_variance_curve(curve([low, put, call]))
        slope = (float(call["bid"]) - float(low["bid"])) / 100 / 0.2
        self.assertAlmostEqual(r["inputMidpointGridDiagnostics"][0]["slopes"][0], slope, places=9)

    def test_variance_does_not_go_below_zero(self):
        other, zero = quote_input(["one20-80", "one20-100"])["quotes"]
        zero.update(bid="0", ask="0")
        r = black_variance_curve(curve([zero, other]))
        change = r["parameterSensitivity"][0]
        self.assertEqual(change["downTotalVarianceDeltas"], [{"numerator": "0", "denominator": "1"}])
        self.assertEqual(change["upTotalVarianceDeltas"][0], {"numerator": "1", "denominator": "2000000"})
        only = black_variance_curve(curve([zero]))["curve"]["knots"][0]
        self.assertTrue(only["lowerBoundActive"])

    def test_a_small_change_that_needs_another_merge(self):
        first, second = quote_input(["one20-100", "two20"])["quotes"]
        second.update(bid=f"{at_the_money(0.045):.12f}", ask=f"{at_the_money(0.045):.12f}")
        # Raising 0.04 by 0.01 passes 0.045, and no merge is allowed.
        r = black_variance_curve(curve([first, second], maxMerges=0, sensitivityBump="0.01"))
        failed = [name for name, passed in r["requiredDiagnostics"].items() if not passed]
        self.assertEqual(failed, ["parameterSensitivity"])

    def test_a_question_with_the_wrong_time(self):
        c = {**config(), "queries": [query("q", "2026-01-01", "0.9")]}
        self.assertEqual(black_variance_curve(c)["queryResults"][0]["code"], "QUERY_CONTEXT")


if __name__ == "__main__":
    unittest.main()
