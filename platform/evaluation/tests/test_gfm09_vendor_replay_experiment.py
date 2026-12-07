"""PR-tier checks of the GF-M09 (#122) incident-replay experiment pipeline.

The full stages run with `gfm09_vendor_replay_experiment.py --stage ...` (seconds each). These tests
use hand-built inputs, the development seed and the stored attempt files; they never generate the
final seed.
"""
import json
import sys
import unittest
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "services" / "quant-engine"))

import gfm09_vendor_replay_experiment as x  # noqa: E402
import synthetic_vendor_risk_dgp as dgp  # noqa: E402
from gefi_quant import vendor_risk as vr  # noqa: E402

PROTOCOL = json.loads(x.PROTOCOL.read_text())
T = date(2028, 1, 1)


def incident(i, v, occurred, severity="material", reported=None):
    return {"id": i, "vendorId": v, "occurredOn": occurred, "reportedOn": reported or occurred, "severity": severity}


class MatchedWorkload(unittest.TestCase):
    def test_top_k_with_null_last_and_pessimistic_ties(self):
        material = [incident("I1", "B", "2028-02-01")]  # B has an upcoming material incident
        scores = {"A": 0.5, "B": 0.3, "C": 0.3, "D": None}
        alerts, tied = x.matched_alerts(scores, 2, material, T, 90)
        self.assertEqual(alerts, ["A", "C"])  # B and C tie at the cut; C (no upcoming incident) is taken
        self.assertTrue(tied)
        self.assertEqual(x.matched_alerts(scores, 3, material, T, 90), (["A", "B", "C"], False))
        self.assertEqual(x.matched_alerts(scores, 4, material, T, 90)[0], ["A", "B", "C", "D"])
        self.assertEqual(x.matched_alerts(scores, 0, material, T, 90), ([], False))
        self.assertEqual(x.matched_alerts({"A": None, "B": 0.0}, 1, [], T, 90)[0], ["B"])  # null below 0

    def test_detection_is_the_producer_rule(self):
        points = [date(2028, 1, 1), date(2028, 2, 1), date(2028, 3, 1)]
        material = [incident("I1", "A", "2028-02-15"), incident("I2", "B", "2028-02-01"), incident("I3", "C", "2028-06-15")]
        alerts = {points[0]: ["A"], points[1]: ["B"], points[2]: ["C"]}
        detected, n, tp = x.detect(alerts, material, points, 90)
        # I1: alert on 01-01 is within 90 days before; I2: alert on its own day does not count; I3: alert 106 days before
        self.assertEqual(detected, {"I1": True, "I2": False, "I3": False})
        self.assertEqual((n, tp), (3, 1))  # only (A, 01-01) is followed by a material incident within 90 days

    def test_baseline_alerts_use_reported_and_lookback(self):
        part = {"incidents": [incident("I1", "A", "2027-12-20", "minor", "2027-12-31"),
                              incident("I2", "B", "2027-12-20", "minor", "2028-01-05"),
                              incident("I3", "C", "2027-09-01", "minor"),
                              incident("I4", "D", "2027-12-31")]}
        self.assertEqual(x.baseline_alerts(part, {"A", "B", "C"}, T, 90), ["A"])


class Bootstrap(unittest.TestCase):
    def rep(self, vendors):
        material, comp, base = [], {}, {}
        for i in range(vendors):
            for j in range(2):
                iid = f"I{i}-{j}"
                material.append({"id": iid, "vendorId": f"V{i}"})
                comp[iid] = (i + j) % 3 == 0
                base[iid] = (i + j) % 2 == 0
        return {"material": material, "detected": {"composite": comp, "baseline": base}}

    def test_deterministic_percentile_interval(self):
        spec = {**PROTOCOL["bootstrap"], "replications": 200}
        a, n = x.bootstrap(self.rep(40), spec)
        self.assertEqual((a, n), x.bootstrap(self.rep(40), spec))
        self.assertEqual(n, 40)
        self.assertLessEqual(a["lower"], a["upper"])

    def test_too_few_clusters(self):
        self.assertEqual(x.bootstrap(self.rep(19), PROTOCOL["bootstrap"]), (None, 19))


class Partitions(unittest.TestCase):
    def test_split_cutoff_and_producer_format(self):
        pop = dgp.population(900)
        train = x.partition(pop, False, "2027-12-31")
        hold = x.partition(pop, True)
        self.assertFalse({v["id"] for v in train["vendors"]} & {v["id"] for v in hold["vendors"]})
        self.assertEqual(len(train["vendors"]) + len(hold["vendors"]), len(pop["vendors"]))
        self.assertTrue(all(e["observedOn"] <= "2027-12-31" for e in train["evidence"]))
        self.assertTrue(all(i["reportedOn"] <= "2027-12-31" for i in train["incidents"]))
        self.assertTrue(all(isinstance(v["annualSpendMinor"], str) for v in hold["vendors"]))
        self.assertEqual(x.monthly("2028-11-01", "2029-02-01"),
                         [date(2028, 11, 1), date(2028, 12, 1), date(2029, 1, 1), date(2029, 2, 1)])
        for entry in PROTOCOL["ruleGrid"]:
            vr._rules(x.rule_set(PROTOCOL, entry))

    def test_process_is_deterministic(self):
        a, b = dgp.population(900), dgp.population(900)
        self.assertEqual(x.sha256(x.canonical(a["incidents"])), x.sha256(x.canonical(b["incidents"])))
        self.assertTrue(all(i["reportedOn"] >= i["occurredOn"] for i in a["incidents"]))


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

    def test_stored_attempts_are_consistent(self):
        files = sorted(x.RESULTS.glob("*-attempt-*.json"))
        self.assertTrue(files)
        for f in files:
            r = json.loads(f.read_text())
            self.assertEqual(r["contract"]["states"]["proof"], "not_run")
            self.assertEqual(r["contract"]["states"]["computation"],
                             x.contract_status(r["contract"]["criteria"], r["contract"]["metrics"]))
            self.assertEqual(r["seed"], PROTOCOL["dgp"]["seeds"][r["stage"]])
            h = r["holdout"]
            self.assertEqual(h["composite"]["alerts"], h["baseline"]["alerts"])  # matched workload
            if r["stage"] == "final":
                self.assertFalse(r["treeDirty"])
                self.assertIsNotNone(r["protocolCommit"])


if __name__ == "__main__":
    unittest.main()
