"""PR-tier checks of the GF-M14 (#127) payment-routing experiment pipeline.

The full stages run with `gfm14_payment_routing_experiment.py --stage ...` (about 25 seconds each). These
tests use a few development-seed days and the stored attempt files; they never generate the final seed.
"""
import copy
import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "services" / "quant-engine"))

import gfm14_payment_routing_experiment as x  # noqa: E402
import synthetic_payment_corridor_dgp as dgp  # noqa: E402
from gefi_quant import payment_router as pr  # noqa: E402

PROTOCOL = json.loads(x.PROTOCOL.read_text())
SEED = PROTOCOL["dgp"]["seeds"]["development"]


class World(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.world = dgp.World(SEED, 6)
        cls.payments = cls.world.payments("TT", 0, 3, 8)
        cls.recs = [pr.recommend_route(x.router_input(PROTOCOL, p, 3)) for p in cls.payments]

    def test_deterministic(self):
        again = dgp.World(SEED, 6).payments("TT", 0, 3, 8)
        self.assertEqual(x.sha256(x.canonical([p["router"] for p in self.payments])),
                         x.sha256(x.canonical([p["router"] for p in again])))

    def test_inputs_are_valid_and_point_in_time(self):
        for p, rec in zip(self.payments, self.recs):
            self.assertEqual(rec["computationStatus"], "computed_provisional")
            request = x.ts(p["router"]["payment"]["requestTime"])
            future = [h for h in p["router"]["hops"] if h["fxQuote"] and x.ts(h["fxQuote"]["quotedAt"]) > request]
            self.assertEqual(rec["withheldQuotes"]["count"], len(future))

    def test_execution_reproduces_and_shares_hops(self):
        p, rec = next((p, r) for p, r in zip(self.payments, self.recs) if r["recommendedRoute"])
        ids = [h["hopId"] for h in rec["recommendedRoute"]["hops"]]
        self.assertEqual(self.world.execute(p, ids), dgp.World(SEED, 6).execute(p, ids))
        self.assertGreaterEqual(self.world.execute(p, ids)["landedMinor"], 0)

    def test_recommended_routes_pass_the_runner_checks(self):
        for p, rec in zip(self.payments, self.recs):
            if rec["recommendedRoute"]:
                self.assertEqual(x.leg_mismatches(p, rec["recommendedRoute"]), 0)
                self.assertEqual(x.feasibility_violations(p, rec), [])

    def test_checks_detect_tampering(self):
        p, rec = next((p, r) for p, r in zip(self.payments, self.recs)
                      if r["recommendedRoute"] and any(leg["quote"] for leg in r["recommendedRoute"]["hops"]))
        bad = copy.deepcopy(rec)
        bad["recommendedRoute"]["landedAmountMinor"] = str(int(bad["recommendedRoute"]["landedAmountMinor"]) + 1)
        self.assertGreater(x.leg_mismatches(p, bad["recommendedRoute"]), 0)
        q = copy.deepcopy(p)
        hop = next(h for h in q["router"]["hops"] if h["hopId"] == rec["recommendedRoute"]["hops"][0]["hopId"])
        hop["available"] = False
        self.assertIn(f"{hop['hopId']}:available", x.feasibility_violations(q, rec))

    def test_plants_do_not_leak(self):
        errors = {"numerical": x.Counter(), "unexpected": []}
        applied = 0
        for p, rec in zip(self.payments, self.recs):
            if rec["recommendedRoute"]:
                ok, leaked = x.planted_expiry(PROTOCOL, p, rec, 3, errors)
                applied += ok
                self.assertFalse(leaked)
            self.assertFalse(x.planted_future_quote(PROTOCOL, p, rec, 3, errors))
        self.assertGreater(applied, 0)
        self.assertEqual(errors["unexpected"], [])


class Bootstrap(unittest.TestCase):
    def rows(self, days):
        return [{"day": d, "realisedSavingsBps": float(d % 5 - 1)} for d in range(days) for _ in range(3)]

    def test_deterministic_and_ordered(self):
        spec = {**PROTOCOL["bootstrap"], "replications": 200}
        a = x.bootstrap(self.rows(30), spec)
        self.assertEqual(a, x.bootstrap(self.rows(30), spec))
        self.assertEqual(a[1], 30)
        self.assertLessEqual(a[0]["lower"], a[0]["upper"])

    def test_too_few_days(self):
        self.assertEqual(x.bootstrap(self.rows(19), PROTOCOL["bootstrap"]), (None, 19))


class Protocol(unittest.TestCase):
    def test_registered_shape(self):
        self.assertEqual(PROTOCOL["registration"], "registered")
        self.assertEqual(PROTOCOL["engine"]["modules"], x.VERSIONS)
        self.assertEqual(PROTOCOL["dgp"]["version"], dgp.VERSION)
        self.assertLessEqual(PROTOCOL["router"]["replayChunk"], 200)
        self.assertTrue(all(c["operator"] in ("gte", "lte", "eq") for c in PROTOCOL["criteria"]))
        primary = PROTOCOL["criteria"][0]
        m = {"id": primary["metricId"], "value": 0.0, "unit": primary["unit"], "interval": [-1.0, 1.0]}
        self.assertEqual(x.criterion_outcome(primary, m), "inconclusive")
        self.assertEqual(x.criterion_outcome(primary, {**m, "interval": [0.5, 1.0]}), "passed")
        self.assertEqual(x.criterion_outcome(primary, {**m, "interval": [-1.0, 0.0]}), "failed")

    def test_isolation(self):
        p = dgp.World(SEED, 2).payments("TT", 0, 1, 1)[0]
        n, checks = x.isolation(PROTOCOL, p, 3)
        self.assertEqual(n, 0)
        self.assertEqual(len(checks), 2)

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
            self.assertEqual(h["comparable"], r["metrics"]["realised-savings-bps"]["denominator"])
            self.assertEqual(h["comparable"] + h["routedWithoutBaseline"], h["results"].get("route_recommended", 0))
            grid = r["selection"]["grid"]
            best = max(range(len(grid)), key=lambda i: (grid[i]["meanRealisedSavingsBps"] or float("-inf"), -i))
            self.assertEqual(r["selection"]["chosenMaxHops"], grid[best]["maxHops"])
            if r["stage"] == "final":
                self.assertFalse(r["treeDirty"])
                self.assertEqual(r["producerVersions"], PROTOCOL["engine"]["modules"])


if __name__ == "__main__":
    unittest.main()
