"""GF-M07 (#120) model-local handoff: the retained attempts' bytes rebind from the public generator, and any
substitution is refused. No ladder or model code runs and the holdout is never scored."""
import ast
import hashlib
import json
from pathlib import Path
import sys
import unittest
from unittest import mock

EVALUATION = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(EVALUATION))
sys.path.insert(0, str(EVALUATION.parent / "services" / "quant-engine"))
import gfm07_research_handoff as handoff  # noqa: E402
from gefi_quant import liquidity_stress  # noqa: E402

RETAINED = {stage: (handoff.RESULTS / name).read_bytes() for stage, name in handoff.ATTEMPTS.items()}
PROTOCOL = json.loads(handoff.PROTOCOL.read_bytes())
CANONICAL = handoff.sha256(handoff.canonical(PROTOCOL))


def attempt(stage, mutate=None):
    report = json.loads(RETAINED[stage])
    if mutate:
        mutate(report)
    return handoff.read_attempt(PROTOCOL, CANONICAL, stage, json.dumps(report).encode())


class Gfm07ResearchHandoff(unittest.TestCase):
    def test_handoff_reproduces_the_retained_artifact_without_model_execution(self):
        # Any call into the producer or the runner's scoring would raise here.
        with mock.patch.object(liquidity_stress, "liquidity_stress", side_effect=AssertionError("producer called")):
            built = handoff.build_handoff()
        self.assertEqual(built, json.loads(handoff.HANDOFF.read_bytes()))
        self.assertEqual((built["modelExecution"], built["holdoutScoring"], built["admission"]), ("not_run", "not_run", "not_admitted_here"))
        imported = {n.module for n in ast.walk(ast.parse(Path(handoff.__file__).read_text())) if isinstance(n, ast.ImportFrom)}
        imported |= {a.name for n in ast.walk(ast.parse(Path(handoff.__file__).read_text())) if isinstance(n, ast.Import) for a in n.names}
        self.assertFalse(imported & {"gfm07_liquidity_experiment", "gefi_quant.liquidity_stress", "gefi_quant"})
        self.assertEqual(built["protocol"]["fileSha256"], hashlib.sha256(handoff.PROTOCOL.read_bytes()).hexdigest())

    def test_final_stays_inconclusive_and_development_passed(self):
        rows = {a["stage"]: a for a in json.loads(handoff.HANDOFF.read_bytes())["attempts"]}
        self.assertEqual({k: (v["recordedStatus"], v["rederivedStatus"]) for k, v in rows.items()},
                         {"development": ("passed", "passed"), "final": ("inconclusive", "inconclusive")})
        low, high = rows["final"]["primaryMetric"]["interval"]
        self.assertTrue(low < 0 < high)  # the interval straddles 0: neither passed nor failed under #73 gte
        for stage, row in rows.items():
            self.assertEqual(row["reportSha256"], hashlib.sha256(RETAINED[stage]).hexdigest())

    def test_partitions_are_entity_disjoint_and_labelled(self):
        final = next(a for a in json.loads(handoff.HANDOFF.read_bytes())["attempts"] if a["stage"] == "final")
        self.assertEqual(final["entityOverlap"], 0)
        self.assertEqual({k: (v["prefix"], v["members"], v["failedWithinHorizon"]) for k, v in final["partitions"].items()},
                         {"training": ("TR", 300, 65), "holdout": ("HO", 600, 152)})
        self.assertEqual(final["partitions"]["holdout"]["datasetSha256"][:8], "f498b53a")
        self.assertEqual(final["partitions"]["training"]["datasetSha256"][:8], "e323c8d1")

    def test_substitutions_are_refused(self):
        cases = {
            "final holdout dataset": lambda r: r["datasetSha256"].update(holdout="0" * 64),
            "final generator parameters": lambda r: r.update(generatorParamsSha256="0" * 64),
            "final protocol digest": lambda r: r.update(protocolSha256="0" * 64),
            "final seed": lambda r: r.update(seed=8),
            "final holdout horizon labels": lambda r: r["population"]["holdout"].update(realisedFailWithinHorizon=153),
            "final training firms": lambda r: r["population"]["training"].update(firms=299),
        }
        for field, mutate in cases.items():
            with self.subTest(field=field), self.assertRaisesRegex(handoff.HandoffMismatch, field):
                attempt("final", mutate)

    def test_status_relabel_is_refused_even_with_a_matching_contract_state(self):
        def relabel(r):
            r["contract"]["states"]["computation"] = "passed"
        with self.assertRaisesRegex(handoff.HandoffMismatch, "final contract status"):
            attempt("final", relabel)

        def shift(r):  # moving the recorded interval above 0 would re-derive passed, which the registration refuses
            m = next(x for x in r["contract"]["metrics"] if x["id"] == "balanced-accuracy-difference")
            m["interval"] = [0.001, 0.05]
            r["contract"]["states"]["computation"] = "passed"
        with self.assertRaisesRegex(handoff.HandoffMismatch, "final registered status"):
            attempt("final", shift)

    def test_retained_files_are_not_written(self):
        before = {p: p.read_bytes() for p in sorted(handoff.RESULTS.iterdir())}
        handoff.build_handoff()
        self.assertEqual({p: p.read_bytes() for p in sorted(handoff.RESULTS.iterdir())}, before)


    def test_final_cohort_and_label_boundaries(self):
        # From the public generator only. The held-out cohort is a firm namespace (entity rule, no time rule): ids are
        # exactly PREFIX-F0000..F(n-1). The warning label is strict: covered days < horizonDays (30), so a firm
        # covering 29 days is a failure and one covering exactly 30 is not; the frozen final draw has such edge firms.
        dgp = handoff.dgp
        seed, horizon = PROTOCOL["dgp"]["seeds"]["final"], PROTOCOL["warning"]["horizonDays"]
        order = PROTOCOL["ladder"]["settlementOrder"]
        self.assertEqual((seed, horizon, order), (7, 30, "inflows_before_outflows"))
        expected = {"training": ("TR", 300, 65, 124, 1, 1), "holdout": ("HO", 600, 152, 286, 2, 2)}
        ids = {}
        for name, (prefix, n, within, within90, edge29, edge30) in expected.items():
            part = PROTOCOL["partitions"][name]
            self.assertEqual((part["prefix"], part["firms"]), (prefix, n))
            pop = dgp.population(prefix, seed, n)
            ids[name] = {f["id"] for f in pop}
            self.assertEqual(ids[name], {f"{prefix}-F{i:04d}" for i in range(n)})
            covered = [dgp.realise(seed, f, order) for f in pop]
            days = [r["daysCovered"] for r in covered]
            self.assertEqual((days.count(horizon - 1), days.count(horizon)), (edge29, edge30))
            self.assertEqual(sum(d < horizon for d in days), within)
            self.assertEqual(sum(r["failedAccount"] is not None for r in covered), within90)
            # Failing inside the 30-day warning horizon implies failing inside the 90-day realisation.
            self.assertTrue(all(r["failedAccount"] is not None for r in covered if r["daysCovered"] < horizon))
        self.assertFalse(ids["training"] & ids["holdout"])
        final = next(a for a in json.loads(handoff.HANDOFF.read_bytes())["attempts"] if a["stage"] == "final")
        self.assertEqual({k: v["failedWithinHorizon"] for k, v in final["partitions"].items()}, {"training": 65, "holdout": 152})
        self.assertEqual(json.loads(handoff.HANDOFF.read_bytes())["cohortRule"]["holdout"], "entity")


if __name__ == "__main__":
    unittest.main()
