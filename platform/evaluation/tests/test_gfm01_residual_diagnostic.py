from pathlib import Path
from random import Random
from tempfile import TemporaryDirectory
import unittest

from gfm01_residual_diagnostic import analyse, empirical_samples, interval_scores, load_sources


class MacroResidualDiagnosticTests(unittest.TestCase):
    def test_maturity_and_horizon_gate(self):
        row = {"forecastOrigin": "2033-01-01T00:00:00Z", "forecast": "5", "horizon": "m1"}
        mature = {"actualPublishedAt": "2032-12-31T00:00:00Z", "forecast": "4", "actual": "7", "horizon": "m1"}
        other_horizon = {**mature, "horizon": "m2"}
        not_mature = {**mature, "actualPublishedAt": row["forecastOrigin"], "actual": "999"}
        draws, support = empirical_samples([mature, other_horizon, not_mature], row, True, Random(10))
        self.assertEqual(support, 1)
        self.assertEqual(set(draws), {8})

    def test_interval_penalty(self):
        self.assertAlmostEqual(interval_scores(1, 3, 4)["intervalScore"], 12)
        self.assertEqual(interval_scores(1, 3, 2)["intervalScore"], 2)

    def test_frozen_population_and_outcome_preserved(self):
        result = analyse(load_sources())
        self.assertEqual(result["originalFinalStatus"], "failed")
        self.assertEqual(set(result["targets"]), {"gdp_growth", "inflation", "unemployment"})
        self.assertTrue(all(len(target["rows"]) == 32 for target in result["targets"].values()))
        self.assertEqual(result, analyse(load_sources()))

    def test_changed_source_rejected(self):
        with TemporaryDirectory() as root:
            (Path(root) / "development-attempt-1.json").write_text("{}")
            with self.assertRaisesRegex(ValueError, "digest differs"):
                load_sources(Path(root))
