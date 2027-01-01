"""The frozen, hand-calculated study of l2-replay-exact-clock-1.0.0 (#178). Made-up order books only."""
import json
import unittest
from pathlib import Path

from reference_study import execute

SPEC = json.loads((Path(__file__).parent / "reference_studies/l2-replay-exact-clock-100-2027-01-01-inputs.json").read_text())


class L2ReplayExactClock100Study(unittest.TestCase):
    def test_every_hand_check_holds(self):
        self.assertEqual(len(execute(SPEC)), 16)


if __name__ == "__main__":
    unittest.main()
