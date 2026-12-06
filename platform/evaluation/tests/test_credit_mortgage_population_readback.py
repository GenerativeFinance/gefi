"""Population identities from retained reports, without fresh model execution."""
import json
import unittest
from pathlib import Path

from credit_mortgage_population_readback import build_readback, population_identity


class RetainedPopulationTest(unittest.TestCase):
    def test_generators_reproduce_retained_membership_and_outcomes(self):
        artifact = Path(__file__).resolve().parents[1] / "results/credit-mortgage-population-readback-1.json"
        expected = json.loads(artifact.read_bytes())
        actual = build_readback()
        self.assertEqual(actual, expected)
        self.assertEqual(actual["modelExecution"], "not_run")
        credit, mortgage = actual["studies"]
        self.assertEqual(credit["registeredStatus"], "inconclusive")
        self.assertEqual(mortgage["registeredStatus"], "failed")

    def test_membership_digest_binds_labels_but_not_iteration_order(self):
        rows = [{"id": "a", "label": 1}, {"id": "b", "label": 0}]

        def key(row):
            return row["id"]

        self.assertEqual(population_identity(rows, key), population_identity(list(reversed(rows)), key))
        self.assertNotEqual(population_identity(rows, key), population_identity([dict(rows[0], label=0), rows[1]], key))
        with self.assertRaisesRegex(ValueError, "unique population member keys"):
            population_identity([rows[0], rows[0]], key)
