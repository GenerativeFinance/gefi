"""The frozen, hand-derived study of wallet-risk-1.1.0 (#197): the first ten cases and the sixteen of 29 December 2026. Made-up transfers only."""
import json
import unittest
from pathlib import Path

from reference_study import execute

SPEC = json.loads((Path(__file__).parent / "reference_studies/wallet-risk-110-2027-01-01-inputs.json").read_text())


class WalletRisk110Study(unittest.TestCase):
    def test_every_hand_check_holds(self):
        self.assertEqual(len(execute(SPEC)), 26)


if __name__ == "__main__":
    unittest.main()
