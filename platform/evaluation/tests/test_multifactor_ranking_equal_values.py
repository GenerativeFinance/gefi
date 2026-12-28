"""multifactor-ranking-1.1.0: equal values in a group score zero, and nothing else changes from 1.0.0 (#179)."""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import sys
import unittest

from jsonschema import Draft202012Validator

PLATFORM = Path(__file__).resolve().parents[2]
QUANT = PLATFORM / "services/quant-engine"
sys.path[:0] = [str(QUANT), str(QUANT / "tests")]

from gefi_quant import multifactor_ranking as old, multifactor_ranking_110 as new  # noqa: E402
from test_m67_multifactor_ranking import cases  # noqa: E402

DECLARATIONS = QUANT / "declarations"


def panel(values):
    """One factor, compared within sectors. `values` maps a sector to its companies' values."""
    names = [(f"{sector}{i}", sector, v) for sector, vs in values.items() for i, v in enumerate(vs)]
    return {"asOfDate": "2027-03-01", "universe": [{"id": n, "sector": s, "eligibleFrom": "2020-01-01", "eligibleTo": None} for n, s, _ in names],
            "factors": [{"id": "value", "direction": "higher_better", "weight": "1"}], "weightsApprovedBy": "committee",
            "policy": {"winsorizeLowerQuantile": "0", "winsorizeUpperQuantile": "1", "standardization": "population_zscore",
                       "sectorNeutral": True, "minimumFactorCoverage": 1, "missingPolicy": "renormalize_available_weights",
                       "maxObservationAgeDays": 365},
            "observations": [{"securityId": n, "factor": "value", "value": v, "periodEnd": "2026-12-31", "publishedDate": "2027-02-15",
                              "sourceId": "s"} for n, _, v in names],
            "evaluation": None, "requestedAssurance": "none"}


def load(name):
    return json.loads((DECLARATIONS / name).read_text())


class EqualValuesTests(unittest.TestCase):
    def test_equal_values_tie(self):
        request = panel({"A": ["0.05"] * 3, "B": ["0.05"] * 2})
        ranking = new.multifactor_ranking(request)
        self.assertEqual([(r["score"], r["rank"]) for r in ranking["ranking"]], [(0.0, 1)] * 5)
        self.assertEqual(ranking["tieGroups"], [["A0", "A1", "A2", "B0", "B1"]])
        self.assertEqual([(n["mean"], n["standardDeviation"], n["degenerate"]) for n in ranking["normalisation"]], [(0.05, 0.0, True)] * 2)
        # The kept 1.0.0 behaviour: sector A drops below sector B.
        self.assertEqual([(r["id"], r["score"]) for r in old.multifactor_ranking(request)["ranking"]][2:],
                         [("A0", -1.0), ("A1", -1.0), ("A2", -1.0)])

    def test_every_group_size_and_value(self):
        for size in range(2, 60):
            for cents in range(-60, 61):
                scores, info = new.normalise({str(i): cents / 100 for i in range(size)}, 0.0, 1.0)
                self.assertEqual((set(scores.values()), info["degenerate"]), ({0.0}, True), (size, cents))

    def test_values_made_equal_by_the_outlier_cut(self):
        # With both cuts at 0.05, the outer values become 0.05 as well.
        scores, info = new.normalise({"a": -9.0, "b": 0.05, "c": 0.05, "d": 0.05, "e": 0.05, "f": 0.05, "g": 9.0}, 0.2, 0.8)
        self.assertEqual((set(scores.values()), info["clippedCount"], info["degenerate"]), ({0.0}, 2, True))

    def test_a_small_real_difference_still_counts(self):
        scores, info = new.normalise({"a": 0.05, "b": 0.0501}, 0.0, 1.0)
        self.assertFalse(info["degenerate"])
        self.assertAlmostEqual(scores["a"], -1)
        self.assertAlmostEqual(scores["b"], 1)

    def test_other_results_are_those_of_1_0_0(self):
        compared = 0
        for case in cases():
            with self.subTest(case["id"]):
                try:
                    before = old.multifactor_ranking(deepcopy(case["input"]))
                except old.NumericalError as error:
                    with self.assertRaises(old.NumericalError) as raised:
                        new.multifactor_ranking(deepcopy(case["input"]))
                    self.assertEqual(raised.exception.code, error.code)
                    continue
                after = new.multifactor_ranking(deepcopy(case["input"]))
                self.assertEqual(after.pop("modelVersion"), "multifactor-ranking-1.1.0")
                before.pop("modelVersion")
                self.assertEqual(after, before)
                compared += 1
        self.assertEqual(compared, 7)


class DeclarationTests(unittest.TestCase):
    def test_pins_and_example(self):
        d, example = load(new.VERSION + ".json"), load(new.VERSION + "-example.json")
        producer = d["producer"]
        for pinned in (producer, *producer["dependencies"], d["evidence"]["historical"]):
            self.assertEqual(sha256((PLATFORM / pinned["path"]).read_bytes()).hexdigest(), pinned["sha256"], pinned["path"])
        for schema, value in ((d["inputSchema"], example["input"]), (d["outputSchema"], example["output"])):
            Draft202012Validator.check_schema(schema)
            Draft202012Validator(schema).validate(value)
        self.assertEqual(new.multifactor_ranking(deepcopy(example["input"])), example["output"])
        # The published example is the case that 1.0.0 gets wrong.
        self.assertEqual({r["score"] for r in example["output"]["ranking"]}, {0.0})

    def test_schemas_are_those_of_1_0_0(self):
        before, after = load(old.VERSION + ".json"), load(new.VERSION + ".json")
        self.assertEqual(after["inputSchema"], before["inputSchema"])
        self.assertEqual(json.dumps(after["outputSchema"]).replace(new.VERSION, old.VERSION), json.dumps(before["outputSchema"]))


if __name__ == "__main__":
    unittest.main()
