"""PR-tier checks of the GF-M07 (#120) liquidity early-warning experiment pipeline.

The full stages run with `gfm07_liquidity_experiment.py --stage ...` (about 10 seconds each). These tests
use a few development-seed firms and the stored attempt files; they never generate the final seed.
"""
import copy
import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "services" / "quant-engine"))

import gfm07_liquidity_experiment as x  # noqa: E402
import synthetic_liquidity_firms_dgp as dgp  # noqa: E402
from gefi_quant import liquidity_stress as ls  # noqa: E402

PROTOCOL = json.loads(x.PROTOCOL.read_text())
SEED = PROTOCOL["dgp"]["seeds"]["development"]


class Firms(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.firms = dgp.population("TT", SEED, 12)

    def test_deterministic(self):
        again = dgp.population("TT", SEED, 12)
        self.assertEqual(x.sha256(x.canonical(self.firms)), x.sha256(x.canonical(again)))
        self.assertEqual(dgp.realise(SEED, self.firms[0]), dgp.realise(SEED, again[0]))

    def test_every_ladder_passes_the_runner_checks(self):
        for f in self.firms:
            days = []
            for level in range(len(PROTOCOL["scenarios"])):
                cfg = x.ladder_input(PROTOCOL, f, level)
                out = ls.liquidity_stress(cfg)
                self.assertEqual(x.reconciliation(cfg, out), 0)
                self.assertEqual(x.replay_mismatches(cfg, out), 0)
                self.assertEqual(x.collateral_duplicates(cfg, out), 0)
                self.assertEqual(out["scenario"], cfg["scenario"])
                days.append(out["daysCovered"])
            self.assertEqual(days, sorted(days, reverse=True))

    def test_checks_detect_tampering(self):
        f = self.firms[0]
        cfg = x.ladder_input(PROTOCOL, f, 2)
        out = ls.liquidity_stress(cfg)
        bad = copy.deepcopy(out)
        bad["periods"][0]["free"]["closingMinor"] = str(int(bad["periods"][0]["free"]["closingMinor"]) + 1)
        self.assertGreater(x.reconciliation(cfg, bad), 0)
        bad = copy.deepcopy(out)
        bad["daysCovered"] += 1
        self.assertGreater(x.replay_mismatches(cfg, bad), 0)

    def test_plants(self):
        errors = {"numerical": x.Counter(), "unexpected": []}
        n, details = x.plants(PROTOCOL, self.firms[0], errors)
        self.assertEqual((n, len(details)), (0, 4))
        self.assertEqual(errors["unexpected"], [])

    def test_baseline_and_flags(self):
        f = self.firms[0]
        b = x.baseline_days(PROTOCOL, f, 0)
        self.assertTrue(b is None or b > 0)
        out = ls.liquidity_stress(x.ladder_input(PROTOCOL, f, 0))
        self.assertEqual(set(x.flags(PROTOCOL, f, 0, out)), {"ladder", "baseline"})


class Scoring(unittest.TestCase):
    def test_balanced_accuracy(self):
        self.assertEqual(x.balanced_accuracy([True, False, True, False], [True, False, False, False]), (1 + 2 / 3) / 2)
        self.assertIsNone(x.balanced_accuracy([True], [True]))

    def test_bootstrap(self):
        rows = [{"realisedFail": i % 3 == 0, "ladderFlag": i % 3 == 0 or i % 7 == 0, "baselineFlag": i % 5 == 0} for i in range(60)]
        spec = {**PROTOCOL["bootstrap"], "replications": 200}
        a = x.bootstrap(rows, spec)
        self.assertEqual(a, x.bootstrap(rows, spec))
        self.assertLessEqual(a[0]["lower"], a[0]["upper"])
        self.assertEqual(x.bootstrap(rows[:19], PROTOCOL["bootstrap"]), (None, 19))


class Protocol(unittest.TestCase):
    def test_registered_shape(self):
        self.assertEqual(PROTOCOL["registration"], "registered")
        self.assertEqual(PROTOCOL["engine"]["modules"], x.VERSIONS)
        self.assertEqual(PROTOCOL["dgp"]["version"], dgp.VERSION)
        s = PROTOCOL["scenarios"]
        for a, b in zip(s, s[1:]):  # each scenario at least as severe as the previous in every coefficient
            self.assertLessEqual(float(b["inflowMultiplier"]), float(a["inflowMultiplier"]))
            self.assertGreaterEqual(float(b["outflowMultiplier"]), float(a["outflowMultiplier"]))
            self.assertGreaterEqual(b["inflowDelayDays"], a["inflowDelayDays"])
            self.assertGreaterEqual(float(b["collateralHaircut"]), float(a["collateralHaircut"]))
        primary = PROTOCOL["criteria"][0]
        m = {"id": primary["metricId"], "value": 0.0, "unit": primary["unit"], "interval": [-0.1, 0.1]}
        self.assertEqual(x.criterion_outcome(primary, m), "inconclusive")
        self.assertEqual(x.criterion_outcome(primary, {**m, "interval": [0.01, 0.1]}), "passed")

    def test_isolation(self):
        n, checks = x.isolation(PROTOCOL, dgp.firm("TT", SEED, 0))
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
            h = r["holdout"]
            for method in ("ladder", "baseline"):
                self.assertEqual(sum(h[method][k] for k in ("truePositive", "falsePositive", "falseNegative", "trueNegative")), h["firms"])
            grid = r["selection"]["grid"]
            best = max(range(len(grid)), key=lambda i: (grid[i]["ladderBalancedAccuracy"], -i))
            self.assertEqual(r["selection"]["ladderLevel"], best)
            if r["stage"] == "final":
                self.assertFalse(r["treeDirty"])


if __name__ == "__main__":
    unittest.main()
