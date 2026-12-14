"""Use different errors by horizon so cross-group mixing cannot hide behind an overall score."""
from itertools import permutations
import unittest

from gefi_quant.macro_nowcast import evaluate_nowcasts


def inputs():
    common = dict(forecastOrigin="2024-02-15T00:00:00Z", actualPublishedAt="2024-04-30T00:00:00Z")
    return dict(
        registration=dict(id="coverage-v1", registeredAt="2024-01-01T00:00:00Z", splitId="rolling-2024",
                          informationCutoff="2024-01-31T00:00:00Z", baselineId="prior",
                          thresholds=dict(maxRelativeMae="1")),
        rows=[
            dict(common, geography="US", horizon="m1", forecast="2", lower="1", upper="3",
                 actual="3", baseline="3", previousForecast="1.5"),
            dict(common, geography="EA", horizon="m1", forecast="4", lower="3", upper="5",
                 actual="5", baseline="5", previousForecast=None),
            dict(common, geography="US", horizon="m3", forecast="5", lower="4", upper="6",
                 actual="1", baseline="3", previousForecast=None),
        ],
    )


class NowcastSliceTests(unittest.TestCase):
    def test_metrics_are_local_to_each_group_and_invariant_to_row_order(self):
        # Model errors are -1, -1, +4. Absolute baseline errors are 0, 0, 2.
        request = inputs()
        for rows in permutations(request["rows"]):
            out = evaluate_nowcasts({**request, "rows": list(rows)})
            overall = out["overall"]
            self.assertEqual(overall["model"]["count"], 3)
            self.assertEqual(overall["model"]["mae"], "2.000000000000")
            self.assertEqual(overall["relativeMae"], "3.000000000000")
            self.assertEqual(overall["intervalCoverage"], "0.666666666667")
            self.assertEqual(overall["meanAbsoluteRevision"], "0.500000000000")
            self.assertIs(out["criteria"]["met"], False)
            near, far = out["byHorizon"]["m1"], out["byHorizon"]["m3"]
            self.assertEqual((near["model"]["count"], far["model"]["count"]), (2, 1))
            self.assertEqual(near["model"]["bias"], "-1.000000000000")
            self.assertEqual(far["model"]["bias"], "4.000000000000")
            self.assertEqual(near["intervalCoverage"], "1.000000000000")
            self.assertEqual(far["intervalCoverage"], "0.000000000000")
            self.assertIsNone(near["relativeMae"])
            self.assertEqual(far["relativeMae"], "2.000000000000")
            self.assertIsNone(far["meanAbsoluteRevision"])
            self.assertEqual(out["byGeography"]["US"]["intervalCoverage"], "0.500000000000")
            self.assertIsNone(out["byGeography"]["EA"]["meanAbsoluteRevision"])

    def test_perfect_baseline_leaves_the_relative_decision_undefined(self):
        request = inputs()
        request["rows"] = request["rows"][:2]
        for perfect_model in (False, True):
            if perfect_model:
                for row in request["rows"]:
                    row["forecast"] = row["actual"]
            out = evaluate_nowcasts(request)
            self.assertIsNone(out["criteria"]["met"])
            self.assertIsNone(out["overall"]["relativeMae"])
            self.assertEqual(out["overall"]["baseline"]["mae"], "0.000000000000")
