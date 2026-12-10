"""GF-M04 held-out error by tenor, reconciled against the declared baselines from the retained bytes.

Read-only: nothing is regenerated, rescored or rewritten. The unchanged baseline's point error at a tenor is the
realised change itself, so its RMSE is recomputed from the retained origins without the study code. The registered
criterion is the paired joint energy score; the per-tenor point comparison below is descriptive and is pinned so a
changed attempt cannot silently alter it.
"""
import hashlib
import json
import math
from pathlib import Path
import unittest

EVALUATION = Path(__file__).resolve().parents[1]
PROTOCOL = EVALUATION / "protocols" / "gfm04-joint-scenarios-v1.json"
RESULTS = EVALUATION / "results" / "gfm04-joint-scenarios"
STAGES = ("development", "final")
TOLERANCE = 1e-9


def load(stage):
    return json.loads((RESULTS / f"{stage}-attempt-1.json").read_bytes())


def rmse(errors):
    errors = list(errors)
    return math.sqrt(sum(e * e for e in errors) / len(errors))


class TenorErrorReconciliationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.raw = PROTOCOL.read_bytes()
        cls.plan = json.loads(cls.raw)
        cls.index = {t: cls.plan["tenors"].index(t) for t in cls.plan["scoredTenors"]}
        cls.attempts = {stage: load(stage) for stage in STAGES}

    def test_attempts_bind_the_registered_protocol_and_scored_tenors(self):
        digest = hashlib.sha256(self.raw).hexdigest()
        self.assertEqual(self.plan["scoredTenors"], [12, 60, 120])
        self.assertEqual(self.plan["compounding"], "continuous")
        self.assertEqual(self.plan["horizonMonths"], 1)
        for stage, attempt in self.attempts.items():
            with self.subTest(stage=stage):
                self.assertEqual(attempt["protocolSha256"], digest)
                self.assertEqual(attempt["stage"], stage)
                self.assertEqual(len(attempt["observations"]), self.plan["data"][stage]["size"])

    def test_realised_curve_is_current_plus_change(self):
        for stage, attempt in self.attempts.items():
            for row in attempt["observations"]:
                origin = row["origin"]
                for actual, current, change in zip(row["actualBp"], origin["currentBp"], origin["changeBp"], strict=True):
                    self.assertAlmostEqual(actual, current + change, delta=TOLERANCE, msg=f"{stage} {origin['id']}")

    def test_unchanged_baseline_rmse_is_the_realised_change(self):
        for stage, attempt in self.attempts.items():
            rows = attempt["observations"]
            for tenor, i in self.index.items():
                with self.subTest(stage=stage, tenor=tenor):
                    expected = rmse(row["origin"]["changeBp"][i] for row in rows)
                    retained = attempt["summary"]["unchanged"]["tenors"][str(tenor)]["rmseBp"]
                    self.assertAlmostEqual(retained, expected, delta=TOLERANCE)

    def test_forward_implied_baseline_rmse_recomputes_from_its_retained_point(self):
        scored = self.plan["scoredTenors"]
        for stage, attempt in self.attempts.items():
            rows = attempt["observations"]
            for j, tenor in enumerate(scored):
                with self.subTest(stage=stage, tenor=tenor):
                    errors = []
                    for row in rows:
                        (point,) = row["benchmarksBp"]["forwardImplied"]
                        errors.append(point[j] - row["actualBp"][self.index[tenor]])
                    retained = attempt["summary"]["forwardImplied"]["tenors"][str(tenor)]["rmseBp"]
                    self.assertAlmostEqual(retained, rmse(errors), delta=TOLERANCE)

    def test_every_summary_rmse_is_the_root_mean_of_its_row_errors(self):
        for stage, attempt in self.attempts.items():
            rows = attempt["observations"]
            for method, summary in attempt["summary"].items():
                for j, tenor in enumerate(self.plan["scoredTenors"]):
                    with self.subTest(stage=stage, method=method, tenor=tenor):
                        squared = [row["scores"][method]["tenors"][j]["squaredErrorBp"] for row in rows]
                        self.assertAlmostEqual(summary["tenors"][str(tenor)]["rmseBp"],
                                               math.sqrt(sum(squared) / len(squared)), delta=TOLERANCE)

    def test_recorded_point_error_ordering_against_the_baseline(self):
        # Descriptive, not a criterion: the conditional joint median is a worse point forecast than the unchanged
        # curve at every scored tenor, while the registered joint energy comparison passes.
        for stage, attempt in self.attempts.items():
            self.assertEqual(attempt["status"], "passed")
            self.assertLess(attempt["pairedEnergyInterval"]["upper"], 0)
            summary = attempt["summary"]
            self.assertLess(summary["conditionalJoint"]["energyBp"], summary["unchanged"]["energyBp"])
            for tenor in self.plan["scoredTenors"]:
                with self.subTest(stage=stage, tenor=tenor):
                    self.assertGreater(summary["conditionalJoint"]["tenors"][str(tenor)]["rmseBp"],
                                       summary["unchanged"]["tenors"][str(tenor)]["rmseBp"])


if __name__ == "__main__":
    unittest.main()
