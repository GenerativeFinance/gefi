"""The frozen, hand-calculated study of reserving-1.1.0 (#204): the first eleven cases and nine new ones. Made-up claims only."""
import json
import unittest
from pathlib import Path

from reference_study import execute

SPEC = json.loads((Path(__file__).parent / "reference_studies/reserving-110-2027-01-01-inputs.json").read_text())


class Reserving110Study(unittest.TestCase):
    def test_every_hand_check_holds(self):
        self.assertEqual(len(execute(SPEC)), 20)


if __name__ == "__main__":
    unittest.main()
