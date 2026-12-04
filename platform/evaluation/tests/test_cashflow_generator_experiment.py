"""Bounded PR-tier checks of the ENG-28 (#87) experiment pipeline.

The full development and final stages are run by `cashflow_generator_experiment.py --stage ...`;
these tests use a reduced population and never touch the holdout entities.
"""
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "services" / "quant-engine"))

import cashflow_generator_experiment as x  # noqa: E402
import synthetic_cashflow_dgp as dgp  # noqa: E402

PROTOCOL = json.loads(x.PROTOCOL.read_text())
SMALL = {"dgp.entities": 10, "partitions.development.entityRange": [0, 8],
         "partitions.development.origins": ["2023-01", "2023-04"], "paths": 40, "seeds.dispersion": [8702],
         "bootstrap.replications": 200}


class Scoring(unittest.TestCase):
    def test_crps_known_answers(self):
        # Samples {0, 1}, y = 0: E|X - y| = 1/2, E|X - X'| = 1/2, CRPS = 1/2 - 1/4.
        self.assertAlmostEqual(x.crps([0, 1], 0), 0.25)
        self.assertAlmostEqual(x.crps([3, 3, 3], 5), 2.0)  # point mass: absolute error
        self.assertAlmostEqual(x.crps([1, 0], 0), x.crps([0, 1], 0))

    def test_quantile_and_pinball(self):
        self.assertEqual(x.quantile(list(range(1, 101)), 0.05), 5)
        self.assertEqual(x.quantile(list(range(1, 101)), 0.95), 95)
        self.assertAlmostEqual(x.pinball(10, 4, 0.05), 5.7)  # (0.05 - 1)(4 - 10)
        self.assertAlmostEqual(x.pinball(10, 14, 0.05), 0.2)

    def test_cluster_bootstrap_resamples_entities(self):
        same = x.cluster_bootstrap({"a": [1.0, 1.0], "b": [1.0]}, 200, 1, 0.95)
        self.assertEqual((same["lower"], same["upper"], same["clusters"]), (1.0, 1.0, 2))
        self.assertIsNone(x.cluster_bootstrap({"a": [1.0]}, 200, 1, 0.95))
        spread = x.cluster_bootstrap({"a": [-1.0], "b": [1.0]}, 400, 2, 0.95)
        self.assertEqual((spread["lower"], spread["upper"]), (-1.0, 1.0))

    def test_status_rule(self):
        base = {c["metricId"]: {"value": c["threshold"] if c["operator"] in ("eq", "le") else
                                (sum(c["threshold"]) / 2 if c["operator"] == "within" else -1.0)}
                for c in PROTOCOL["criteria"]}
        base["scaled-crps-difference"]["interval"] = {"lower": -2.0, "upper": -1.0}
        self.assertEqual(x.decide(PROTOCOL, {"metrics": base})["status"], "passed")
        base["scaled-crps-difference"]["interval"] = {"lower": -1.0, "upper": 1.0}
        self.assertEqual(x.decide(PROTOCOL, {"metrics": base})["status"], "inconclusive")
        base["coverage-90"]["value"] = 0.5
        self.assertEqual(x.decide(PROTOCOL, {"metrics": base})["status"], "failed")
        base["generator-output-missing-count"]["value"] = 1
        self.assertEqual(x.decide(PROTOCOL, {"metrics": base})["status"], "incomplete")
        del base["coverage-50"]
        base["generator-output-missing-count"]["value"] = 0
        decision = x.decide(PROTOCOL, {"metrics": base})
        self.assertEqual((decision["status"], decision["criteria"]["coverage-50"]), ("incomplete", "missing"))
        self.assertFalse(decision["proofOverridesStatus"])


class Pipeline(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.result = x.run(PROTOCOL, "development", overrides=SMALL)

    def test_synthetic_process_is_reproducible(self):
        spec = dict(PROTOCOL["dgp"], entities=3)
        self.assertEqual(dgp.generate(spec)["digest"], dgp.generate(spec)["digest"])
        self.assertNotEqual(dgp.generate(spec)["digest"], dgp.generate(dict(spec, seed=88))["digest"])

    def test_exact_invariants_hold_on_a_reduced_population(self):
        m = self.result["metrics"]
        self.assertGreater(self.result["population"]["scored"], 5)
        for key in ("accounting-identity-violation-count", "negative-flow-violation-count", "reexecution-mismatch-count",
                    "information-cutoff-violation-count", "generator-output-missing-count"):
            self.assertEqual(m[key]["value"], 0, key)
        self.assertGreater(m["accounting-identity-violation-count"]["denominator"], 0)
        self.assertEqual(set(self.result["decision"]["criteria"]), {c["id"] for c in PROTOCOL["criteria"]})
        self.assertEqual(self.result["proofStatus"], "unsupported")
        self.assertEqual(self.result["stage"], "development")

    def test_holdout_entities_and_labels_are_never_touched_in_development(self):
        entities = {u["entity"] for u in self.result["units"]}
        self.assertTrue(all(int(e[1:]) < 8 for e in entities))
        self.assertTrue(all(u["origin"] < "2025-01" for u in self.result["units"]))

    def test_excluded_units_are_listed_with_reasons(self):
        reasons = {e["reason"] for e in self.result["excludedUnits"]}
        self.assertLessEqual(reasons, {"ineligible_history", "label_missing"})
        self.assertEqual(self.result["population"]["excluded"], len(self.result["excludedUnits"]))

    def test_fold_manifest_checks_chronology(self):
        data = dgp.generate(dict(PROTOCOL["dgp"], entities=4))
        protocol = json.loads(json.dumps(PROTOCOL))
        protocol["partitions"]["development"]["entityRange"] = [0, 4]
        units, _ = x.build_units(data, protocol, "development")
        manifest = x.fold_manifest(units, protocol, "development")
        self.assertEqual(manifest["specId"], "eng28-development")
        too_long = dict(protocol, horizonMonths=7)  # labels beyond the 184-day declared horizon are refused
        with self.assertRaises(ValueError):
            x.fold_manifest(units, too_long, "development")

    def test_final_stage_requires_a_registered_protocol(self):
        with tempfile.TemporaryDirectory() as folder:
            draft = Path(folder) / "draft.json"
            draft.write_text(json.dumps(dict(PROTOCOL, registration="draft")))
            saved = x.PROTOCOL
            x.PROTOCOL = draft
            try:
                with self.assertRaises(SystemExit):
                    x.main(["--stage", "final"])
            finally:
                x.PROTOCOL = saved


def contract_outcome(criterion, metric):
    """The #73 evaluation rule (packages/schemas/src/domain/evidence.ts), re-stated for the check."""
    low, high = (metric["interval"] if metric["interval"] else (metric["value"], metric["value"]))
    t = criterion["threshold"]
    if criterion["operator"] == "gte":
        return "passed" if low >= t else "failed" if high < t else "inconclusive"
    if criterion["operator"] == "lte":
        return "passed" if high <= t else "failed" if low > t else "inconclusive"
    return "passed" if metric["value"] == t else "failed"


class ContractHandoff(unittest.TestCase):
    def test_contract_mapping_reproduces_every_registered_outcome(self):
        for name in ("development-attempt-1", "development-attempt-4", "final-attempt-1"):
            result = json.loads((x.RESULTS / f"{name}.json").read_text())
            contract = x.to_contract(PROTOCOL, result)
            metrics = {m["id"]: m for m in contract["metrics"]}
            for c in PROTOCOL["criteria"]:
                mapped = [k for k in contract["criteria"] if k["id"] in (c["id"], f"{c['id']}-lower", f"{c['id']}-upper")]
                outcomes = {contract_outcome(k, metrics[k["metricId"]]) for k in mapped}
                combined = "failed" if "failed" in outcomes else "inconclusive" if "inconclusive" in outcomes else "passed"
                self.assertEqual(combined, result["decision"]["criteria"][c["id"]], (name, c["id"]))
            for m in contract["metrics"]:
                self.assertTrue(m["denominator"] is None or m["denominator"] > 0)

    def test_stored_final_handoff_matches_the_result(self):
        result = json.loads((x.RESULTS / "final-attempt-1.json").read_text())
        stored = json.loads((x.RESULTS / "final-attempt-1.contract.json").read_text())
        self.assertEqual(stored, json.loads(json.dumps(x.to_contract(PROTOCOL, result))))
        self.assertEqual(stored["states"]["proof"], "not_run")


if __name__ == "__main__":
    unittest.main()
