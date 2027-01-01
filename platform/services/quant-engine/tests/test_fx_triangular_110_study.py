"""The frozen, hand-calculated study of fx-triangular-cycle-1.1.0 (#174). Made-up quotes only."""
import json
import unittest
from fractions import Fraction
from pathlib import Path

from gefi_quant import fx_triangular as first, fx_triangular_110 as corrected
from reference_study import execute

SPEC = json.loads((Path(__file__).parent / "reference_studies/fx-triangular-110-2027-01-01-inputs.json").read_text())


class FxTriangular110Study(unittest.TestCase):
    def test_every_hand_check_holds(self):
        self.assertEqual(len(execute(SPEC)), 19)

    def test_only_the_rounding_rule_differs_from_the_first_version(self):
        for case in SPEC["cases"]:
            if any(check["path"] == "errorCode" for check in case["checks"]) or case["id"] == "proof-required-blocked":
                continue
            with self.subTest(case=case["id"]):
                now = corrected.fx_triangular(case["input"])
                plain = {**case["input"], "quotes": [{k: v for k, v in q.items() if k != "roundedToDecimals"} for q in case["input"]["quotes"]]}
                before = first.fx_triangular(plain)
                for cycle, old in zip(now["cycles"], before["cycles"], strict=True):
                    worst = cycle.pop("leastFavourableNetBps")["exact"]
                    if cycle["status"] == "rejected_within_rounding":
                        self.assertLessEqual(Fraction(int(worst["numerator"]), int(worst["denominator"])), Fraction(case["input"]["minNetBps"]))
                        cycle["status"] = "opportunity"
                    self.assertEqual(cycle, old)


if __name__ == "__main__":
    unittest.main()
