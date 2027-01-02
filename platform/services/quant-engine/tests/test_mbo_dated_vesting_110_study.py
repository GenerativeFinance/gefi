"""The frozen, hand-calculated study of mbo-1.1.0 (#137). A made-up buyout only."""
import json
import unittest
from pathlib import Path

from reference_study import execute

SPEC = json.loads((Path(__file__).parent / "reference_studies/mbo-dated-vesting-110-2027-01-01-inputs.json").read_text())


class MboDatedVesting110Study(unittest.TestCase):
    def test_every_hand_check_holds(self):
        self.assertEqual(len(execute(SPEC)), 19)


if __name__ == "__main__":
    unittest.main()
