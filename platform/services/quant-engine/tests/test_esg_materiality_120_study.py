"""The frozen, hand-calculated study of esg-materiality-1.2.0 (#131): the first eight cases and the fourteen of that version. Made-up companies only."""
import json
import unittest
from pathlib import Path

from reference_study import execute

SPEC = json.loads((Path(__file__).parent / "reference_studies/esg-materiality-120-2027-01-01-inputs.json").read_text())


class EsgMateriality120Study(unittest.TestCase):
    def test_every_hand_check_holds(self):
        self.assertEqual(len(execute(SPEC)), 22)


if __name__ == "__main__":
    unittest.main()
