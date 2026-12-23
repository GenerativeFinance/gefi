"""GF-M05 (#118) model-local digest and cutoff readback. The retained development and final attempts rebind to the
public generator byte for byte. Per-origin timing proves the nowcast chronology. Statuses re-derive under the
canonical evidence rule. Nothing is estimated, scored, admitted or rewritten."""
import ast
import copy
import hashlib
import json
from pathlib import Path
import sys
import unittest
from unittest import mock

EVALUATION = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(EVALUATION))
sys.path.insert(0, str(EVALUATION.parent / "services" / "quant-engine"))
import gfm05_missing_quantity as mq  # noqa: E402
import gfm05_research_handoff as handoff  # noqa: E402

STORED = json.loads(handoff.HANDOFF.read_bytes())
PLAN = json.loads(mq.PROTOCOL.read_bytes())


class Gfm05ResearchHandoff(unittest.TestCase):
    def test_handoff_reproduces_without_estimating_or_scoring(self):
        with mock.patch.object(mq, "estimate", side_effect=AssertionError("estimate called")), \
                mock.patch.object(mq, "run", side_effect=AssertionError("run called")), \
                mock.patch.object(mq, "estimate_observed_flows", side_effect=AssertionError("interface called")):
            self.assertEqual(handoff.build_handoff(), STORED)
        tree = ast.parse((EVALUATION / "gfm05_research_handoff.py").read_text())
        used = {n.attr for n in ast.walk(tree) if isinstance(n, ast.Attribute) and isinstance(n.value, ast.Name) and n.value.id == "mq"}
        self.assertEqual(used, {"PROTOCOL", "config", "data", "timestamp"})

    def test_digests_and_partitions(self):
        self.assertEqual(STORED["protocol"]["sha256"], hashlib.sha256(mq.PROTOCOL.read_bytes()).hexdigest())
        for attempt in STORED["attempts"]:
            stage = attempt["stage"]
            report = (handoff.RESULTS / handoff.ATTEMPTS[stage]).read_bytes()
            self.assertEqual(attempt["reportSha256"], hashlib.sha256(report).hexdigest())
            self.assertEqual(json.loads(report)["protocolSha256"], STORED["protocol"]["sha256"])
            parts = attempt["partitions"]
            self.assertEqual((parts["train"]["rows"], parts[stage]["rows"]), (60, {"development": 24, "final": 48}[stage]))
            self.assertFalse(set(parts["train"]["ports"]) & set(parts[stage]["ports"]))
            # Time boundary: every training row is fully available before the stage's first week start.
            self.assertLess(parts["train"]["latestAvailableOn"], parts[stage]["weekStarts"][0])
            self.assertEqual(parts[stage]["weekStarts"][0], PLAN["data"][stage]["firstMonday"])
        final = STORED["attempts"][1]["partitions"]["final"]
        self.assertEqual((final["weekStarts"], final["seed"]), (["2025-01-06", "2025-06-16"], 11830))

    def test_every_origin_is_a_nowcast_with_the_target_unavailable_at_the_cutoff(self):
        for stage in ("development", "final"):
            for row in mq.data(PLAN, stage):
                t = handoff.timing(row)
                self.assertLess(t["eventTime"], t["originAt"])
                self.assertTrue(all(r <= t["originAt"] < l for r in t["reportsReceivedAt"] for l in t["lateRevisionsReceivedAt"]))
                self.assertGreater(t["realisedAvailableAt"], t["originAt"])
        counts = {a["stage"]: (a["originTiming"]["rows"], a["originTiming"]["eventBeforeOrigin"]) for a in STORED["attempts"]}
        self.assertEqual(counts, {"development": (24, 24), "final": (48, 48)})
        self.assertIn("research_target_before_origin", STORED["sharedRouteBlocker"]["check"])
        self.assertEqual(STORED["admission"], "not_admitted_here")

    def test_status_rule_mirrors_the_canonical_evidence_rule(self):
        m = lambda value, interval=None: {"value": value, "unit": "u", "interval": interval}
        c = lambda op, t=0: {"unit": "u", "operator": op, "threshold": t}
        cases = [(c("lt"), m(-1, [-2, -0.5]), "passed"), (c("lt"), m(1, [0.5, 2]), "failed"), (c("lt"), m(0, [-1, 1]), "inconclusive"),
                 (c("gt"), m(1, [0.5, 2]), "passed"), (c("gt"), m(-1, [-2, -0.5]), "failed"), (c("gte"), m(0), "passed"),
                 (c("lte"), m(1), "failed"), (c("eq"), m(0), "passed"), (c("eq"), m(0, [-1, 1]), "inconclusive"),
                 (c("lt"), {"value": None, "unit": "u", "interval": None}, "inconclusive")]
        for criterion, metric, expected in cases:
            self.assertEqual(handoff.criterion_outcome(criterion, metric), expected, (criterion, metric))
        for attempt in STORED["attempts"]:
            self.assertEqual((attempt["recordedStatus"], attempt["rederivedStatus"]), ("passed", "passed"))
            self.assertLess(attempt["pairedCrpsInterval"][1], 0)

    def test_status_rule_exact_threshold_boundaries(self):
        # packages/schemas/src/domain/evidence.ts: `lt`/`gt` are strict, so a point at the threshold or an interval
        # touching it is inconclusive; `gte`/`lte` are inclusive at the threshold. No epsilon is applied.
        m = lambda value, interval=None: {"value": value, "unit": "u", "interval": interval}
        c = lambda op, t=0: {"unit": "u", "operator": op, "threshold": t}
        cases = [
            (c("lt"), m(0), "inconclusive"), (c("gt"), m(0), "inconclusive"),
            (c("lt", 2.5), m(2.5), "inconclusive"), (c("gt", -2.5), m(-2.5), "inconclusive"),
            (c("lt"), m(-0.5, [-1, 0]), "inconclusive"), (c("gt"), m(0.5, [0, 1]), "inconclusive"),
            (c("lt"), m(0.5, [0, 1]), "inconclusive"), (c("gt"), m(-0.5, [-1, 0]), "inconclusive"),
            (c("lt"), m(-1e-300, [-1, -1e-300]), "passed"), (c("gt"), m(1e-300, [1e-300, 1]), "passed"),
            (c("lt"), m(1e-300, [1e-300, 1]), "failed"), (c("gt"), m(-1e-300, [-1, -1e-300]), "failed"),
            (c("gte"), m(0), "passed"), (c("lte"), m(0), "passed"),
            (c("gte"), m(0.5, [0, 1]), "passed"), (c("lte"), m(-0.5, [-1, 0]), "passed"),
            (c("lt"), {"value": -1, "unit": "v", "interval": None}, "inconclusive"),
        ]
        for criterion, metric, expected in cases:
            with self.subTest(operator=criterion["operator"], threshold=criterion["threshold"], metric=metric):
                self.assertEqual(handoff.criterion_outcome(criterion, metric), expected)

    def test_model_documentation_keeps_the_blocker_and_the_s08_handoff_visible(self):
        doc = (EVALUATION / "GFM05-MISSING-QUANTITY.md").read_text()
        for needle in ("results/gfm05-research-handoff/handoff-1.json", "gfm05_research_handoff.py",
                       "research_target_before_origin", "ci/gfm-research-admission.mts", "not_admitted",
                       "availableAt > originAt", "S08", "cashflow_generator_experiment.py",
                       "working_capital_forecast_experiment.py", STORED["protocol"]["sha256"][:8]):
            self.assertIn(needle, doc)
        for attempt in STORED["attempts"]:
            self.assertIn(attempt["originTiming"]["timingSha256"][:8], doc)
            for part in attempt["partitions"].values():
                self.assertIn(part["rowsSha256"][:8], doc)
        self.assertIn("passed failed passed failed", doc)

    def test_substitutions_are_refused(self):
        protocol_sha = STORED["protocol"]["sha256"]
        original = json.loads((handoff.RESULTS / handoff.ATTEMPTS["final"]).read_bytes())
        mutations = {
            "training rows": lambda r: r["training"][0]["actualBarrels"].__setitem__(0, r["training"][0]["actualBarrels"][0] + 1),
            "origin rows": lambda r: r["observations"][0]["origin"].update(port="train-small"),
            "protocol digest": lambda r: r.update(protocolSha256="0" * 64),
            "contract status": lambda r: r.update(status="failed"),
            "criterion outcomes": lambda r: r["contract"]["criterionOutcomes"].update({"paired-crps-difference": "failed"}),
            "registered status": lambda r: (r["contract"]["metrics"][1].update(interval=[-1.0, 1.0]), r.update(status="inconclusive"),
                                            r["contract"]["criterionOutcomes"].update({"paired-crps-difference": "inconclusive"})),
        }
        for field, mutate in mutations.items():
            report = copy.deepcopy(original)
            mutate(report)
            with self.assertRaises(handoff.HandoffMismatch, msg=field):
                handoff.read_stage(PLAN, "final", json.dumps(report).encode(), protocol_sha)

    def test_missing_quantity_and_its_reasons_survive_readback(self):
        # Every retained observation keeps why quantity is absent at the cutoff: each reported voyage has one merged
        # duplicate and one late revision not yet received; unreported manifest voyages are the missing quantity.
        from fractions import Fraction
        for stage in ("development", "final"):
            report = json.loads((handoff.RESULTS / handoff.ATTEMPTS[stage]).read_bytes())
            rows = list(mq.data(PLAN, stage))
            self.assertEqual(len(rows), len(report["observations"]))
            for row, obs in zip(rows, report["observations"], strict=True):
                with self.subTest(stage=stage, port=row["port"], week=row["weekStart"]):
                    self.assertEqual(obs["origin"], row)
                    reported, actual = row["reportedCount"], row["actualBarrels"]
                    self.assertEqual(obs["knownManifestCount"], len(actual))
                    self.assertEqual(obs["asOfObserved"]["voyages"], reported)
                    self.assertEqual(obs["counts"], {"mergedDuplicates": reported, "notYetReceived": reported,
                                                     "provisionalArrival": 0, "supersededRevisions": 0, "unmappedLane": 0})
                    self.assertEqual(Fraction(obs["asOfObserved"]["observedQuantity"]), sum(actual[:reported]))
                    self.assertEqual(Fraction(obs["realizedTotalBarrels"]), sum(actual))
                    self.assertGreater(len(actual) - reported, 0)
            self.assertEqual(report["priceImpact"], {"status": "unavailable", "reason": "SEPARATE_VERSIONED_MODEL_REQUIRED"})

    def test_held_out_summaries_keep_every_row_in_the_denominator(self):
        # Read only: each retained per-row score re-derives from its retained sample paths, and every stage summary
        # is the mean over all rows (24 development, 48 final). No row is dropped, no unit is changed (barrels).
        from statistics import mean
        from cashflow_generator_experiment import crps, quantile
        for stage, rows in (("development", 24), ("final", 48)):
            report = json.loads((handoff.RESULTS / handoff.ATTEMPTS[stage]).read_bytes())
            observations = report["observations"]
            self.assertEqual(len(observations), rows)
            for obs in observations:
                total = obs["realizedTotalBarrels"]
                self.assertEqual(obs["asOfObserved"]["unit"], "barrels")
                for name, paths in obs["samples"].items():
                    lower, centre, upper = (quantile(paths, q) for q in (0.1, 0.5, 0.9))
                    self.assertEqual(obs["scores"][name], {
                        "crpsBarrels": crps(paths, total), "maeBarrels": abs(centre - total),
                        "coverage80": int(lower <= total <= upper), "widthBarrels": upper - lower,
                        "distinctTotals": len(set(paths))})
            methods = list(observations[0]["scores"])
            self.assertEqual(methods, ["observedOnly", "countScaled", "pooled", "conditional"])
            self.assertEqual(report["summary"], {name: {key: mean(o["scores"][name][key] for o in observations)
                                                        for key in observations[0]["scores"][name]} for name in methods})
            metrics = {m["id"]: m for m in report["contract"]["metrics"]}
            self.assertEqual({m["denominator"] for m in metrics.values()}, {rows})
            self.assertEqual(metrics["paired-crps-difference"]["unit"], "barrels")
            self.assertEqual(metrics["paired-crps-difference"]["value"], mean(
                o["scores"]["conditional"]["crpsBarrels"] - o["scores"]["observedOnly"]["crpsBarrels"] for o in observations))
            # The bootstrap resamples week clusters; every row belongs to one retained cluster.
            self.assertEqual(report["pairedCrps"]["clusters"], len({o["origin"]["weekStart"] for o in observations}))

    def test_retained_files_are_not_written(self):
        paths = [mq.PROTOCOL, *(handoff.RESULTS / name for name in handoff.ATTEMPTS.values())]
        before = {p: hashlib.sha256(p.read_bytes()).hexdigest() for p in paths}
        handoff.build_handoff()
        self.assertEqual({p: hashlib.sha256(p.read_bytes()).hexdigest() for p in paths}, before)


if __name__ == "__main__":
    unittest.main()
