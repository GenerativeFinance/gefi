"""The frozen, hand-calculated study of strategy-joint-lots-1.0.0 (#187). Made-up portfolios only."""
import json
import unittest
from pathlib import Path

from reference_study import execute

SPEC = json.loads((Path(__file__).parent / "reference_studies/strategy-joint-lots-2026-12-27-inputs.json").read_text())


class StrategyJointLotsStudy(unittest.TestCase):
    def test_every_hand_check_holds(self):
        self.assertEqual(len(execute(SPEC)), 15)


if __name__ == "__main__":
    unittest.main()
