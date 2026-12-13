"""PR-tier checks of the GF-M51 (#163) trend-following experiment pipeline.

The full stages run with `gfm51_trend_experiment.py --stage ...` (a few minutes each). These tests use a
couple of development-seed markets and the stored attempt files; they never generate the final seed.
"""
import copy
import json
import random
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "services" / "quant-engine"))

import gfm51_trend_experiment as x  # noqa: E402
import synthetic_futures_trend_dgp as dgp  # noqa: E402
from gefi_quant import trend_following as tf  # noqa: E402

PROTOCOL = json.loads(x.PROTOCOL.read_text())
SEED = PROTOCOL["dgp"]["seeds"]["development"]
PARTS = {k: v for k, v in PROTOCOL["partitions"].items() if isinstance(v, dict)}


class Generator(unittest.TestCase):
    def test_deterministic_and_roll_format(self):
        a, b = dgp.market("trend", SEED, "T-M000"), dgp.market("trend", SEED, "T-M000")
        self.assertEqual(a["bars"], b["bars"])
        bars = a["bars"]
        self.assertEqual(len(bars), dgp.PARAMS["bars"])
        for t in range(1, len(bars)):
            rolled = bars[t]["contractId"] != bars[t - 1]["contractId"]
            self.assertEqual(rolled, bars[t]["rollFromClose"] is not None)
            self.assertEqual(rolled, t % dgp.PARAMS["rollEveryBars"] == 0)

    def test_null_world_has_no_drift(self):
        m = dgp.market("null", SEED, "N-M000")
        self.assertEqual(set(m["driftStates"]), {0})
        self.assertEqual(m["structure"]["dailyDrift"], 0.0)
        self.assertEqual(set(dgp.market("trend", SEED, "T-M001")["driftStates"]) - {1, -1}, set())


class Market(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.m = dgp.market("trend", SEED, "T-M002")
        cls.params = PROTOCOL["selection"]["candidates"][0]
        cls.out = tf.trend_following(x.producer_input(PROTOCOL, cls.m["bars"], cls.params))

    def test_replay_matches_producer_for_every_rule(self):
        for params in PROTOCOL["selection"]["candidates"]:
            out = tf.trend_following(x.producer_input(PROTOCOL, self.m["bars"], params))
            bad, _ = x.replay_mismatches(PROTOCOL, self.m["bars"], params, out)
            self.assertEqual(bad, 0, params)

    def test_replay_detects_a_changed_exposure(self):
        bad = copy.deepcopy(self.out)
        t = next(i for i, b in enumerate(bad["bars"]) if b["exposureOverNextInterval"] != "0.000000000000")
        bad["bars"][t]["exposureOverNextInterval"] = "0.000000000000"
        self.assertGreaterEqual(x.replay_mismatches(PROTOCOL, self.m["bars"], self.params, bad)[0], 1)

    def test_exposure_is_lagged_signal(self):
        r = x.replay(PROTOCOL, self.m["bars"], self.params)
        lag = PROTOCOL["strategy"]["executionLagBars"]
        for t in range(lag, len(r["weights"])):
            s = r["signals"][t - lag + 1]
            self.assertEqual(r["weights"][t], 0 if s is None else s)

    def test_lookahead_check_passes_and_detects(self):
        errors = {"numerical": x.Counter(), "unexpected": []}
        self.assertEqual(x.lookahead(PROTOCOL, self.m["bars"], self.params, self.out, [400, 700], errors), 0)
        forged = copy.deepcopy(self.out)
        forged["bars"][350]["signal"] = 0 if forged["bars"][350]["signal"] else 1
        self.assertEqual(x.lookahead(PROTOCOL, self.m["bars"], self.params, forged, [400, 700], errors), 2)
        self.assertEqual(errors["unexpected"], [])

    def test_plants(self):
        errors = {"numerical": x.Counter(), "unexpected": []}
        failures, details = x.plants(PROTOCOL, self.m["bars"], errors)
        self.assertEqual((failures, len(details)), (0, 4))
        self.assertEqual(errors["unexpected"], [])

    def test_score_market_window_and_row(self):
        errors = {"numerical": x.Counter(), "unexpected": []}
        row = x.score_market(PROTOCOL, self.m, self.params, errors, checks=True, rng=random.Random(1))
        self.assertEqual(row["replayMismatches"], 0)
        self.assertEqual(row["lookaheadViolations"], 0)
        # MA 20/100 first signal at bar 99, lag 1: intervals (99, 100] ... (998, 999]
        self.assertEqual(row["scoredIntervals"], len(self.m["bars"]) - 1 - 99)
        self.assertAlmostEqual(row["sharpeDifference"], row["sharpe"] - row["holdSharpe"])

    def test_isolation(self):
        self.assertEqual(x.isolation(PROTOCOL, self.m)[0], 0)


class Bootstrap(unittest.TestCase):
    def test_deterministic_and_ordered(self):
        spec = {**PROTOCOL["bootstrap"], "replications": 200}
        values = [(i % 7 - 2) / 10 for i in range(30)]
        a = x.bootstrap(values, spec)
        self.assertEqual(a, x.bootstrap(values, spec))
        self.assertLessEqual(a[0]["lower"], a[0]["upper"])

    def test_too_few_markets(self):
        self.assertEqual(x.bootstrap([0.1] * 19, PROTOCOL["bootstrap"]), (None, 19))


class Protocol(unittest.TestCase):
    def test_registered_shape(self):
        self.assertEqual(PROTOCOL["registration"], "registered")
        self.assertEqual(PROTOCOL["engine"]["modules"], x.VERSIONS)
        self.assertEqual(PROTOCOL["dgp"]["version"], dgp.VERSION)
        self.assertEqual(len({v["prefix"] for v in PARTS.values()}), len(PARTS))
        primary = PROTOCOL["criteria"][0]
        m = {"id": primary["metricId"], "value": 0.0, "unit": primary["unit"], "interval": [-0.1, 0.1]}
        self.assertEqual(x.criterion_outcome(primary, m), "inconclusive")
        self.assertEqual(x.criterion_outcome(primary, {**m, "interval": [0.01, 0.1]}), "passed")
        self.assertEqual(x.criterion_outcome(primary, {**m, "interval": [-0.1, 0.0]}), "failed")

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
            best = max(range(len(grid)), key=lambda i: (grid[i]["meanSharpe"], -i))
            self.assertEqual(r["selection"]["chosen"], grid[best]["parameters"])
            if r["stage"] == "final":
                self.assertFalse(r["treeDirty"])
                self.assertEqual(r["producerVersions"], PROTOCOL["engine"]["modules"])


if __name__ == "__main__":
    unittest.main()
