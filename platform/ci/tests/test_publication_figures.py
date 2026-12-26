"""Every figure in a research publication is recomputed from its inputs (Refs #1534)."""
import copy
import json
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "evaluation"), str(ROOT / "services/quant-engine")]
import publication_figures as figures  # noqa: E402


class PublicationFiguresTests(unittest.TestCase):
    def setUp(self):
        self.registry = json.loads(figures.REGISTRY.read_text())

    def test_every_figure_matches_a_fresh_calculation(self):
        rows = list(figures.check(self.registry))
        self.assertGreaterEqual(len(rows), 7)
        self.assertEqual([row for row in rows if row[4]], [])

    def test_a_changed_source_is_named(self):
        changed = copy.deepcopy(self.registry)
        changed["studies"][0]["revisions"][0]["source"]["sha256"] = "0" * 64
        self.assertTrue(all(row[4] == "the source file changed" for row in figures.check(changed)))

    def test_a_figure_that_does_not_recompute_is_named(self):
        import gefi_quant.runway as runway
        original = runway.plan_runway

        def altered(config):
            result = original(config)
            result["projection"]["zeroCashCrossing"]["date"] = "2026-03-30"
            return result

        runway.plan_runway = altered
        try:
            problems = {row[2] for row in figures.check(self.registry) if row[4]}
        finally:
            runway.plan_runway = original
        self.assertEqual(problems, {"zeroDelay", "zeroNoFunding"})


if __name__ == "__main__":
    unittest.main()
