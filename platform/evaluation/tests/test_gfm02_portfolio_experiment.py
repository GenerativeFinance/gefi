"""PR-tier checks of the GF-M02 (#115) minimum-variance experiment pipeline.

The full stages run with `gfm02_portfolio_experiment.py --stage ...` (about 8 minutes each). These tests
use one development-seed universe, a couple of rebalances and the stored attempt files; they never
generate the final seed.
"""
import copy
import json
import sys
import unittest
from fractions import Fraction as F
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "services" / "quant-engine"))

import gfm02_portfolio_experiment as x  # noqa: E402
import synthetic_asset_returns_dgp as dgp  # noqa: E402
from gefi_quant import portfolio_optimiser as po  # noqa: E402

PROTOCOL = json.loads(x.PROTOCOL.read_text())
SEED = PROTOCOL["dgp"]["seeds"]["development"]


class Universe(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.uni = dgp.universe(SEED, 0)
        cls.cfg = x.optimiser_input(PROTOCOL, cls.uni["returns"], 180, 60, F(0))
        cls.out = po.portfolio_optimiser(cls.cfg)

    def test_deterministic_and_shaped(self):
        again = dgp.universe(SEED, 0)
        self.assertEqual(self.uni["returns"], again["returns"])
        self.assertEqual(len(self.uni["returns"]), PROTOCOL["dgp"]["months"])
        self.assertTrue(all(len(r) == 4 and min(r) >= -0.95 for r in self.uni["returns"]))

    def test_input_uses_only_past_months(self):
        m = self.cfg["market"]
        self.assertEqual(m["asOfDate"], "2016-01-01")  # month 180 from 2001-01
        self.assertEqual(m["covarianceAsOfDate"], "2015-12-31")
        self.assertEqual(m["covariance"], x.covariance(self.uni["returns"][120:180]))
        self.assertEqual(m["covariance"][0][1], m["covariance"][1][0])

    def test_solution_passes_exact_checks(self):
        self.assertEqual(self.out["computationStatus"], "optimal")
        self.assertEqual(x.exactness(self.cfg, self.out), [])

    def test_exact_checks_detect_a_suboptimal_answer(self):
        bad = copy.deepcopy(self.out)
        w = [F(1, 4)] * 4
        for item, v in zip(bad["weights"], w):
            item["weight"] = {"numerator": str(v.numerator), "denominator": str(v.denominator)}
        self.assertIn("kkt", x.exactness(self.cfg, bad))
        self.assertIn("variance_identity", x.exactness(self.cfg, bad))

    def test_plants(self):
        errors = {"numerical": x.Counter(), "unexpected": []}
        failures, turnover, details = x.plants(self.cfg, None, PROTOCOL["plants"]["turnoverCap"], errors)
        self.assertEqual((failures, turnover), (0, 0))
        self.assertEqual(len(details), 4)
        prev = x.current_weights(x.weights(self.out))
        self.assertEqual(sum(F(v) for v in prev), 1)
        nxt = x.optimiser_input(PROTOCOL, self.uni["returns"], 186, 60, F(0))
        failures, turnover, details = x.plants(nxt, prev, PROTOCOL["plants"]["turnoverCap"], errors)
        self.assertEqual((failures, turnover, len(details)), (0, 0, 1))
        self.assertEqual(errors["unexpected"], [])

    def test_universe_run_reports_reductions(self):
        errors = {"numerical": x.Counter(), "unexpected": []}
        row, check = x.run_universe(PROTOCOL, self.uni, [180, 186], 60, F(0), errors, checks=True)
        self.assertEqual(len(row["months"]), 12)
        self.assertLess(row["reduction"], 1)
        self.assertEqual(check["exactness"], [])
        self.assertEqual(check["planted"], 0)


class Bootstrap(unittest.TestCase):
    def test_deterministic_and_ordered(self):
        spec = {**PROTOCOL["bootstrap"], "replications": 200}
        values = [(i % 7 - 2) / 10 for i in range(30)]
        a = x.bootstrap(values, spec)
        self.assertEqual(a, x.bootstrap(values, spec))
        self.assertEqual(a[1], 30)
        self.assertLessEqual(a[0]["lower"], a[0]["upper"])

    def test_too_few_universes(self):
        self.assertEqual(x.bootstrap([0.1] * 19, PROTOCOL["bootstrap"]), (None, 19))


class Protocol(unittest.TestCase):
    def test_registered_shape(self):
        self.assertEqual(PROTOCOL["registration"], "registered")
        self.assertEqual(PROTOCOL["engine"]["modules"], x.VERSIONS)
        self.assertEqual(PROTOCOL["dgp"]["version"], dgp.VERSION)
        self.assertTrue(all(c["operator"] in ("gte", "lte", "eq") for c in PROTOCOL["criteria"]))
        primary = PROTOCOL["criteria"][0]
        m = {"id": primary["metricId"], "value": 0.0, "unit": primary["unit"], "interval": [-0.1, 0.1]}
        self.assertEqual(x.criterion_outcome(primary, m), "inconclusive")
        self.assertEqual(x.criterion_outcome(primary, {**m, "interval": [0.01, 0.1]}), "passed")
        self.assertEqual(x.criterion_outcome(primary, {**m, "interval": [-0.1, 0.0]}), "failed")
        tr, ho = (PROTOCOL["partitions"][k]["holdMonths"] for k in ("training", "holdout"))
        self.assertLessEqual(tr[1], ho[0])
        self.assertGreaterEqual(tr[0], max(PROTOCOL["model"]["windowGrid"]))

    def test_isolation(self):
        n, checks = x.isolation(PROTOCOL, dgp.universe(SEED, 0), 180)
        self.assertEqual((n, len(checks)), (0, 1))

    def test_stored_attempts_are_consistent(self):
        files = sorted(x.RESULTS.glob("*-attempt-*.json"))
        self.assertTrue(files)
        for f in files:
            r = json.loads(f.read_text())
            c = r["contract"]
            self.assertEqual(c["states"]["proof"], "not_run")
            self.assertEqual(c["states"]["computation"], x.contract_status(c["criteria"], c["metrics"]))
            self.assertEqual(r["seed"], PROTOCOL["dgp"]["seeds"][r["stage"]])
            self.assertEqual(r["protocolSha256"], x.sha256(x.canonical(PROTOCOL)))
            grid = r["selection"]["grid"]
            best = max(grid, key=lambda g: (g["meanReduction"], -g["windowMonths"], -float(F(g["ridgeMultiple"]))))
            self.assertEqual((r["selection"]["chosenWindowMonths"], r["selection"]["chosenRidgeMultiple"]),
                             (best["windowMonths"], best["ridgeMultiple"]))
            if r["stage"] == "final":
                self.assertFalse(r["treeDirty"])
                self.assertEqual(r["producerVersions"], PROTOCOL["engine"]["modules"])


if __name__ == "__main__":
    unittest.main()
