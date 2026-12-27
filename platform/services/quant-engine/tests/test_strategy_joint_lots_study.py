"""The frozen, hand-calculated study of strategy-joint-lots-1.0.0 (#187). Made-up portfolios only."""
from copy import deepcopy
import json
import unittest
from pathlib import Path

from gefi_quant.strategy_joint_lots import construct_joint_lots
from reference_study import execute

SPEC = json.loads((Path(__file__).parent / "reference_studies/strategy-joint-lots-2026-12-27-inputs.json").read_text())


class StrategyJointLotsStudy(unittest.TestCase):
    def test_every_hand_check_holds(self):
        self.assertEqual(len(execute(SPEC)), 15)

    def test_the_order_in_which_assets_are_supplied_changes_nothing(self):
        for case in SPEC["cases"]:
            if case["id"].endswith(("_rejected", "_blocked")):
                continue
            data = deepcopy(case["input"])
            for rows in (data["construction"]["signals"], data["construction"]["portfolio"]["positions"], data["covarianceModel"]["assetIds"], data["covarianceModel"]["covariance"], *data["covarianceModel"]["covariance"]):
                rows.reverse()
            with self.subTest(case=case["id"]):
                first, second = construct_joint_lots(deepcopy(case["input"])), construct_joint_lots(data)
                self.assertEqual({**first, "configurationSha256": None}, {**second, "configurationSha256": None})


if __name__ == "__main__":
    unittest.main()
