"""No original forecast/scoring/source execution; reader fixtures only."""
import copy
import json
import unittest
from unittest.mock import patch

import gfm04_interval_reader_fixture as r


class YieldIntervalReaderFixture(unittest.TestCase):
    def test_six_cells_have_independent_coverage_counts_and_explicit_unit(self):
        rows = r.build()["metrics"]
        by_id = {m["id"]: m for m in rows}
        for name, value, n in [("tenor12m-horizon1m", .75, 4), ("tenor60m-horizon1m", .6, 5),
                               ("tenor120m-horizon1m", .5, 2), ("tenor12m-horizon3m", 1, 3),
                               ("tenor60m-horizon3m", 1, 1), ("tenor120m-horizon3m", None, None)]:
            metric = by_id[f"observed-coverage80-{name}"]
            self.assertEqual((metric["value"], metric["denominator"], metric["unit"], metric["interval"]), (value, n, "proportion", None))
        self.assertEqual(by_id["predictive-band80-tenor60m-horizon1m"]["unit"], "percent")
        self.assertEqual(by_id["predictive-band80-tenor12m-horizon1m"]["unit"], "basis points")

    def test_zero_is_observed_and_missing_does_not_become_zero_coverage(self):
        rows = {m["id"]: m for m in r.build()["metrics"]}
        self.assertEqual(rows["predictive-band80-tenor120m-horizon1m"]["interval"], [0, 0])
        self.assertEqual(rows["sample-size-tenor120m-horizon1m"]["value"], 2)
        self.assertEqual(rows["sample-size-tenor120m-horizon3m"]["value"], 0)
        self.assertIsNone(rows["observed-coverage80-tenor120m-horizon3m"]["value"])
        self.assertEqual(rows["missing-targets-tenor120m-horizon3m"]["value"], 2)

    def test_fixture_expected_values_and_inputs_remain_immutable(self):
        spec = json.loads(r.FIXTURE.read_bytes())
        before = copy.deepcopy(spec)
        r.metrics_for(spec)
        self.assertEqual(spec, before)
        spec["cells"][0]["expected"]["sampleSize"] = 5
        with self.assertRaisesRegex(ValueError, "reference_mismatch"):
            r.metrics_for(spec)

    def test_duplicate_or_missing_grid_and_invalid_band_are_refused(self):
        for mutate, code in [(lambda s: s["cells"].append(copy.deepcopy(s["cells"][0])), "duplicate_tenor_horizon"),
                             (lambda s: s["cells"].pop(), "tenor_horizon_grid"),
                             (lambda s: s["cells"][0].update(lower=100), "band_order"),
                             (lambda s: s["cells"][0]["observations"][-1].update(missingReason=None), "missing_reason_identity")]:
            spec = json.loads(r.FIXTURE.read_bytes()); mutate(spec)
            with self.subTest(code=code), self.assertRaisesRegex(ValueError, code):
                r.metrics_for(spec)

    def test_accepted_one_horizon_data_is_not_silently_promoted_to_two(self):
        audit = r.audit_accepted()
        self.assertEqual(audit["retainedStatus"], "passed")
        self.assertEqual(audit["sharedContractMetricIds"], ["curve-domain-violations", "joint-energy-difference"])
        present = [c for c in audit["cells"] if c["horizonMonths"] == 1]
        missing = [c for c in audit["cells"] if c["horizonMonths"] == 3]
        self.assertEqual([c["recordedSummary"]["coverage80"] for c in present], [47/60, 48/60, 49/60])
        self.assertTrue(all(c["sampleSizeDerivedFromRetainedScoreRows"] == 60 for c in present))
        self.assertTrue(all(c["sampleSizeDerivedFromRetainedScoreRows"] is None and c["recordedSummary"] is None for c in missing))
        self.assertEqual(audit["newForecastScores"], 0)

    def test_build_cannot_call_original_forecaster_generator_or_scoring(self):
        import gfm04_joint_scenarios as original
        with patch.object(original, "run", side_effect=AssertionError("no scoring")), \
             patch.object(original, "data", side_effect=AssertionError("no generation")), \
             patch.object(original, "sample", side_effect=AssertionError("no sampling")):
            self.assertEqual(len(r.build()["metrics"]), 37)


if __name__ == "__main__":
    unittest.main()
