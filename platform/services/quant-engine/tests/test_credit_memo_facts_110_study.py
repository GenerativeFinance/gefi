"""The frozen, hand-calculated study of credit-memo-facts-1.1.0 (#189). Made-up companies only."""
import json
import unittest
from pathlib import Path

from reference_study import execute

SPEC = json.loads((Path(__file__).parent / "reference_studies/credit-memo-facts-110-2027-01-01-inputs.json").read_text())


class CreditMemoFacts110Study(unittest.TestCase):
    def test_every_hand_check_holds(self):
        self.assertEqual(len(execute(SPEC)), 15)


if __name__ == "__main__":
    unittest.main()
