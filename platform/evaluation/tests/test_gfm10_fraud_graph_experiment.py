"""PR-tier checks of the GF-M10 (#123) experiment pipeline.

The full stages run with `gfm10_fraud_graph_experiment.py --stage ...` (about 3 minutes each).
These tests use hand-built rankings, a small development-seed population and the stored attempt
files. They never generate the final seed.
"""
import json
import random
import sys
import unittest
from datetime import datetime, timezone
from fractions import Fraction as F
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "services" / "quant-engine"))

import gfm10_fraud_graph_experiment as x  # noqa: E402
import synthetic_fraud_graph_dgp as dgp  # noqa: E402
from gefi_quant import fraud_graph_eval as fge  # noqa: E402

PROTOCOL = json.loads(x.PROTOCOL.read_text())
START = datetime(2030, 1, 1, tzinfo=timezone.utc)


class AveragePrecision(unittest.TestCase):
    def test_hand_computed_bounds(self):
        # Rank order: score 3 (fraud), 3 (legit), 2 (legit), 1 (fraud).
        items = [(3, True), (3, False), (2, False), (1, True)]
        value, lower, upper = x.ap_bounds(items)
        self.assertEqual(value, F(3, 4))   # (1/1 + 2/4) / 2
        self.assertEqual(lower, F(1, 2))   # tie group fraud-last: (1/2 + 2/4) / 2
        self.assertEqual(upper, F(3, 4))
        self.assertIsNone(x.ap_bounds([(1, False), (0, False)]))

    def test_matches_the_producer_definition(self):
        rng = random.Random(10)
        rows = [{"transactionId": f"t{i}", "ruleScore": rng.randint(0, 4), "label": rng.choice(["fraud", "legit", "legit"])}
                for i in range(300)]
        rows.sort(key=lambda r: (-r["ruleScore"], r["transactionId"]))
        pos = {r["transactionId"]: i for i, r in enumerate(rows)}
        mine = x.ap_bounds([(r["ruleScore"], r["label"] == "fraud") for r in rows])
        self.assertEqual(mine[0], fge._ap(rows, lambda r: pos[r["transactionId"]]))
        self.assertEqual(mine[1], fge._ap(rows, lambda r: (-r["ruleScore"], r["label"] == "fraud", pos[r["transactionId"]])))
        self.assertEqual(mine[2], fge._ap(rows, lambda r: (-r["ruleScore"], r["label"] != "fraud", pos[r["transactionId"]])))
        self.assertAlmostEqual(float(mine[0]), x.ap_bounds([(r["ruleScore"], r["label"] == "fraud") for r in rows],
                                                            exact=False)[0])


class Curves(unittest.TestCase):
    def test_budget_curve(self):
        ranked = [{"label": "fraud", "amountMinor": "500", "payerHistory": "established", "typology": "mule_forwarding"},
                  {"label": None, "amountMinor": "10", "payerHistory": "new", "typology": "legit"},
                  {"label": "legit", "amountMinor": "20", "payerHistory": "new", "typology": "legit"},
                  {"label": "fraud", "amountMinor": "1500", "payerHistory": "new", "typology": "bust_out"}]
        one, three, ten = x.curve(ranked, [1, 3, 10])
        self.assertEqual((one["truePositives"], one["precision"], one["recall"], one["fraudValueCapture"]), (1, 1.0, 0.5, 0.25))
        self.assertEqual((three["falsePositiveReviewVolume"], three["alertedUnlabelled"], three["precision"]), (1, 1, 0.5))
        self.assertEqual((ten["effectiveAlerts"], ten["recall"], ten["fraudValueCapture"]), (4, 1.0, 1.0))
        self.assertEqual(one["recallByTypology"]["bust_out"], {"fraud": 1, "truePositives": 0, "recall": 0.0})
        self.assertEqual(three["recallByPayerHistory"]["new"], {"fraud": 1, "truePositives": 0, "recall": 0.0})


class Bootstrap(unittest.TestCase):
    def rows(self, clusters):
        rng = random.Random(3)
        out = []
        for c in range(clusters):
            for k in range(5):
                fraud = rng.random() < 0.3
                out.append({"transactionId": f"c{c}-t{k}", "payer": f"account:c{c}", "ruleScore": rng.randint(0, 3) + 2 * fraud,
                            "amountMinor": str(rng.randint(100, 900)), "label": "fraud" if fraud else "legit"})
        graph = sorted(out, key=lambda r: (-r["ruleScore"], r["transactionId"]))
        amount = sorted(out, key=lambda r: (-int(r["amountMinor"]), r["transactionId"]))
        return graph, amount

    def test_interval_is_deterministic_and_brackets_the_estimate(self):
        graph, amount = self.rows(40)
        spec = {**PROTOCOL["bootstrap"], "replications": 200}
        a, n, diffs = x.bootstrap(graph, amount, lambda p: p, spec)
        b, _, _ = x.bootstrap(graph, amount, lambda p: p, spec)
        self.assertEqual(a, b)
        self.assertEqual(n, 40)
        self.assertEqual(len(diffs), 200)
        point = x.ap_bounds([(r["ruleScore"], r["label"] == "fraud") for r in graph])[1] \
            - x.ap_bounds([(int(r["amountMinor"]), r["label"] == "fraud") for r in amount])[2]
        self.assertLess(a["lower"], float(point))
        self.assertGreater(a["upper"], float(point))
        self.assertEqual(a["lower"], diffs[4])     # nearest rank: ceil(0.025 * 200) = 5th
        self.assertEqual(a["upper"], diffs[194])   # ceil(0.975 * 200) = 195th

    def test_too_few_clusters_gives_no_interval(self):
        graph, amount = self.rows(19)
        interval, n, _ = x.bootstrap(graph, amount, lambda p: p, PROTOCOL["bootstrap"])
        self.assertIsNone(interval)
        self.assertEqual(n, 19)

    def test_identity_clusters_ignore_payments_and_later_edges(self):
        t = START
        later = datetime(2031, 1, 1, tzinfo=timezone.utc)
        edges = [{"kind": "uses_device", "from": "account:a", "to": "device:d", "at": t},
                 {"kind": "uses_device", "from": "account:b", "to": "device:d", "at": t},
                 {"kind": "account_link", "from": "account:b", "to": "account:c", "at": t},
                 {"kind": "payment", "from": "account:c", "to": "account:e", "at": t},
                 {"kind": "account_link", "from": "account:e", "to": "account:f", "at": later}]
        find = x.identity_clusters(edges, later)
        self.assertEqual(len({find(a) for a in ("account:a", "account:b", "account:c")}), 1)
        self.assertNotEqual(find("account:c"), find("account:e"))
        self.assertNotEqual(find("account:e"), find("account:f"))


class Process(unittest.TestCase):
    def test_deterministic_disjoint_and_label_rules(self):
        a = dgp.population("dv", START, 900)
        self.assertEqual(x.sha256(x.canonical(a["edges"])), x.sha256(x.canonical(dgp.population("dv", START, 900)["edges"])))
        b = dgp.population("dw", START, 900)
        self.assertFalse(set(a["entities"]) & set(b["entities"]))
        at = {e["id"]: dgp.utc(e["at"]) for e in a["edges"]}
        for lab in a["labels"]:
            delay = (dgp.utc(lab["labelledAt"]) - at[lab["transactionId"]]).total_seconds()
            if lab["label"] == "legit":
                self.assertEqual(delay, dgp.LEGIT_LABEL_DAYS * 86400)
            else:
                self.assertGreaterEqual(delay, 86400)
        typ = a["truth"]["paymentTypology"]
        self.assertEqual({lab["transactionId"] for lab in a["labels"] if lab["label"] == "fraud"},
                         {t for t, v in typ.items() if v != "legit"})
        self.assertTrue(all(START <= v < START.replace(month=3, day=2) for v in at.values()))
        prevalence = sum(v != "legit" for v in typ.values()) / len(typ)
        self.assertTrue(0.01 < prevalence < 0.04, prevalence)


class Protocol(unittest.TestCase):
    def test_registered_shape(self):
        self.assertEqual(PROTOCOL["registration"], "registered")
        self.assertEqual(PROTOCOL["engine"]["modules"], x.VERSIONS)
        self.assertEqual(PROTOCOL["dgp"]["version"], dgp.VERSION)
        self.assertTrue(all(c["operator"] in ("gte", "lte", "eq") for c in PROTOCOL["criteria"]))
        primary = PROTOCOL["criteria"][0]
        self.assertEqual(primary["threshold"], 5e-324)
        metric = {"id": primary["metricId"], "value": 0.1, "unit": primary["unit"], "interval": [0.0, 0.2]}
        self.assertEqual(x.criterion_outcome(primary, metric), "inconclusive")
        self.assertEqual(x.criterion_outcome(primary, {**metric, "interval": [5e-324, 0.2]}), "passed")
        self.assertEqual(x.criterion_outcome(primary, {**metric, "interval": [-0.2, 0.0]}), "failed")

    def test_stored_attempts_are_consistent(self):
        files = sorted(x.RESULTS.glob("*-attempt-*.json"))
        self.assertTrue(files)
        for f in files:
            r = json.loads(f.read_text())
            self.assertEqual(r["contract"]["states"]["proof"], "not_run")
            self.assertEqual(r["contract"]["states"]["computation"],
                             x.contract_status(r["contract"]["criteria"], r["contract"]["metrics"]))
            self.assertEqual(r["seed"], PROTOCOL["dgp"]["seeds"][r["stage"]])
            if r["stage"] == "final":
                self.assertFalse(r["treeDirty"])
                self.assertIsNotNone(r["protocolCommit"])


if __name__ == "__main__":
    unittest.main()
