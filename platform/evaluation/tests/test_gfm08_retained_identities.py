"""GF-M08 (#121) retained competing-risk attempts: per-horizon error and mass identities, read only.

Nothing is refitted, rescored or rewritten. Each population's model, baseline and observed curves must satisfy the
competing-risk mass identity, and every reported error must be the estimate minus the observed value. The recorded
final outcomes stay as measured.
"""
import json
from pathlib import Path
import unittest

RESULTS = Path(__file__).resolve().parents[1] / "results" / "gfm08-mortgage-competing-risk"
RISKS = ("cumulativeDefault", "cumulativePrepay")
CURVES = ("model", "baseline", "observed")
TOLERANCE = 1e-12
MASS_TOLERANCE = 1e-9


def attempt(stage):
    return json.loads((RESULTS / f"{stage}-attempt-1.json").read_bytes())


class Gfm08RetainedIdentities(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.attempts = {stage: attempt(stage) for stage in ("development", "final")}

    def test_stage_populations(self):
        self.assertEqual(sorted(self.attempts["development"]["populations"]), ["validation"])
        self.assertEqual(sorted(self.attempts["final"]["populations"]), ["futureTime", "heldOutServicers", "laterVintages"])
        for stage, record in self.attempts.items():
            self.assertEqual(record["dataset"]["generator"], "synthetic-mortgage-dgp-1.0.0", stage)

    def test_errors_are_estimate_minus_observed(self):
        checked = 0
        for stage, record in self.attempts.items():
            for population, values in record["populations"].items():
                for horizon, row in values["byHorizon"].items():
                    for estimate in ("model", "baseline"):
                        for risk in RISKS:
                            with self.subTest(stage=stage, population=population, horizon=horizon, estimate=estimate, risk=risk):
                                expected = row[estimate][risk] - row["observed"][risk]
                                self.assertAlmostEqual(row[estimate + "Error"][risk], expected, delta=TOLERANCE)
                                checked += 1
        self.assertGreater(checked, 0)

    def test_competing_risk_mass_is_one(self):
        for stage, record in self.attempts.items():
            for population, values in record["populations"].items():
                self.assertEqual(values["ajIdentityViolations"], 0)
                for horizon, row in values["byHorizon"].items():
                    for curve in CURVES:
                        with self.subTest(stage=stage, population=population, horizon=horizon, curve=curve):
                            total = row[curve]["survival"] + sum(row[curve][risk] for risk in RISKS)
                            self.assertAlmostEqual(total, 1, delta=MASS_TOLERANCE)

    def test_recorded_outcomes_stay_as_measured(self):
        final = self.attempts["final"]["decision"]["criteria"]
        self.assertEqual(final["cash-flow-error-later-vintages"], "passed")
        self.assertEqual(final["cash-flow-error-future-time"], "failed")
        self.assertEqual(final["cash-flow-error-held-out-servicers"], "failed")
        self.assertEqual(final["ibs-default-future-time"], "failed")
        for integrity in ("split-violation-count", "censoring-accounting-violation-count", "reconciliation-violation-count",
                          "reexecution-mismatch-count", "producer-cross-check-mismatch-count"):
            self.assertEqual(final[integrity], "passed", integrity)
        development = self.attempts["development"]["decision"]["criteria"]
        self.assertEqual(development["cash-flow-error-future-time"], "not_evaluated_in_stage")
        self.assertEqual(development["cash-flow-error-later-vintages"], "inconclusive")


if __name__ == "__main__":
    unittest.main()
