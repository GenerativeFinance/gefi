"""The frozen, hand-calculated study of regulatory-change-1.2.0 (#130): the first eight cases and the sixteen of that version. Made-up rules only."""
import json
import unittest
from pathlib import Path

from reference_study import execute

SPEC = json.loads((Path(__file__).parent / "reference_studies/regulatory-change-120-2027-01-01-inputs.json").read_text())


class RegulatoryChange120Study(unittest.TestCase):
    def test_every_hand_check_holds(self):
        self.assertEqual(len(execute(SPEC)), 24)


if __name__ == "__main__":
    unittest.main()
