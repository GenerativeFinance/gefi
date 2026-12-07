"""PR-tier checks of the GF-M15 (#128) KYB entity-resolution experiment pipeline.

The full stages run with `gfm15_kyb_experiment.py --stage ...` (about a second each). These tests use
hand-built graphs, a small development-seed population and the stored attempt files; they never
generate the final seed.
"""
import json
import sys
import unittest
from fractions import Fraction as F
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "services" / "quant-engine"))

import gfm15_kyb_experiment as x  # noqa: E402
import synthetic_kyb_graph_dgp as dgp  # noqa: E402
from gefi_quant import kyb_graph as kg  # noqa: E402

PROTOCOL = json.loads(x.PROTOCOL.read_text())
TYPES = {"S": "organisation", "H": "organisation", "P1": "person", "P2": "person"}
EDGES = [("H", "S", F(6, 10)), ("P2", "S", F(4, 10)), ("P1", "H", F(1, 2)), ("P2", "H", F(1, 2))]


class Truth(unittest.TestCase):
    def test_completeness_counts_organisations_only(self):
        self.assertTrue(x.truly_complete("S", EDGES, TYPES))
        self.assertFalse(x.truly_complete("S", EDGES[:-1], TYPES))  # H only half attributed
        self.assertFalse(x.truly_complete("S", EDGES + [("S", "H", F(1, 10))], TYPES))  # cycle

    def test_effective_ownership_and_paths(self):
        self.assertEqual(x.effective("S", EDGES), {"H": F(3, 5), "P1": F(3, 10), "P2": F(7, 10)})
        self.assertEqual(sorted(x.simple_paths("S", EDGES)),
                         [(("H", "S"), F(3, 5)), (("P1", "H", "S"), F(3, 10)), (("P2", "H", "S"), F(3, 10)),
                          (("P2", "S"), F(2, 5))])
        cyclic = x.effective("S", EDGES + [("S", "H", F(1, 10))])
        self.assertTrue(all(v is None for v in cyclic.values()))

    def test_truth_at_cutoff_drops_edges_without_a_current_report(self):
        case = {"records": [{"id": "a", "observedDate": "2027-01-01"}, {"id": "b", "observedDate": "2027-01-01"},
                            {"id": "c", "observedDate": "2028-02-01"}],
                "ownershipEdges": [{"id": "x1", "owner": "a", "owned": "b", "observedDate": "2027-01-02"},
                                   {"id": "x2", "owner": "c", "owned": "b", "observedDate": "2027-01-02"},
                                   {"id": "x3", "owner": "a", "owned": "b", "observedDate": "2028-01-05"}]}
        truth = {"edges": [["A", "B", 2500], ["C", "B", 5000]], "edgeReports": {"A>B": ["x1", "x3"], "C>B": ["x2"]}}
        self.assertEqual(x.truth_at_cutoff(case, truth, "2027-12-31"), [("A", "B", F(1, 4))])


class Pairs(unittest.TestCase):
    def test_pairs_and_counts(self):
        truth = x.pairs_of([["a", "b", "c"], ["d"]], {"a", "b", "c", "d"})
        pred = x.pairs_of([["a", "b"], ["c", "d"]], {"a", "b", "c", "d"})
        self.assertEqual(x._tpfpfn(pred, truth), (1, 1, 2))
        self.assertEqual(x.pairs_of([["a", "b", "z"]], {"a", "b"}), {("a", "b")})
        self.assertAlmostEqual(x.f1(1, 1, 2), 2 / 5)
        self.assertIsNone(x.f1(0, 0, 0))

    def test_review_threshold_never_exceeds_merge(self):
        self.assertEqual(x.rules(PROTOCOL, "0.5")["reviewThreshold"], "0.5")
        self.assertEqual(x.rules(PROTOCOL, "0.9")["reviewThreshold"], "0.5")


class Bootstrap(unittest.TestCase):
    def rows(self, n):
        return [{"model": (3 + i % 2, 1, 1), "baseline": (2, 2, 2 + i % 3)} for i in range(n)]

    def test_deterministic_and_ordered(self):
        spec = {**PROTOCOL["bootstrap"], "replications": 200}
        a = x.bootstrap(self.rows(30), spec)
        self.assertEqual(a, x.bootstrap(self.rows(30), spec))
        self.assertEqual(a[1], 30)
        self.assertLessEqual(a[0]["lower"], a[0]["upper"])

    def test_too_few_cases(self):
        self.assertEqual(x.bootstrap(self.rows(19), PROTOCOL["bootstrap"]), (None, 19))


class Population(unittest.TestCase):
    def setUp(self):
        self.pop = dgp.population("TT", PROTOCOL["dgp"]["seeds"]["development"], 12, "2027-06-30")

    def test_deterministic(self):
        again = dgp.population("TT", PROTOCOL["dgp"]["seeds"]["development"], 12, "2027-06-30")
        self.assertEqual(x.sha256(x.canonical(self.pop)), x.sha256(x.canonical(again)))

    def test_cases_are_valid_producer_input(self):
        for case in self.pop["cases"]:
            t = self.pop["truth"][case["id"]]
            self.assertEqual(t["entityOf"][case["subject"]], t["subjectEntity"])
            subject = next(r for r in case["records"] if r["id"] == case["subject"])
            self.assertLessEqual(subject["observedDate"], "2027-06-30")  # the subject is always current
            out = kg.analyse_kyb_graph(x.analyse_input(PROTOCOL, case, "2027-06-30", "0.8"))
            self.assertEqual(out["computationStatus"], "computed_provisional")
            for o, d, bp in t["edges"]:
                self.assertTrue(0 < bp <= 10000)
                self.assertEqual(t["types"][d], "organisation")
            for owned in {d for _, d, _ in t["edges"]}:
                self.assertLessEqual(sum(bp for _, d, bp in t["edges"] if d == owned), 10000)


class Protocol(unittest.TestCase):
    def test_registered_shape(self):
        self.assertEqual(PROTOCOL["registration"], "registered")
        self.assertEqual(PROTOCOL["engine"]["modules"], x.VERSIONS)
        self.assertEqual(PROTOCOL["dgp"]["version"], dgp.VERSION)
        self.assertEqual(PROTOCOL["matchRules"]["legalFormTokens"], dgp.PARAMS["legalFormTokens"])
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
            c = r["contract"]
            self.assertEqual(c["states"]["proof"], "not_run")
            self.assertEqual(c["states"]["computation"], x.contract_status(c["criteria"], c["metrics"]))
            self.assertEqual(r["seed"], PROTOCOL["dgp"]["seeds"][r["stage"]])
            self.assertEqual(r["protocolSha256"], x.sha256(x.canonical(PROTOCOL)))
            h = r["holdout"]
            self.assertEqual(h["model"]["truePositives"] + h["model"]["falseNegatives"],
                             h["exactNameBaseline"]["truePositives"] + h["exactNameBaseline"]["falseNegatives"])
            grid = r["selection"]["grid"]
            best = max(range(len(grid)), key=lambda i: (grid[i]["f1"] or 0.0, i))
            self.assertEqual(r["selection"]["chosenMergeThreshold"], grid[best]["mergeThreshold"])
            if r["stage"] == "final":
                self.assertFalse(r["treeDirty"])
                self.assertEqual(r["producerVersions"], PROTOCOL["engine"]["modules"])


if __name__ == "__main__":
    unittest.main()
