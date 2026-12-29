"""The frozen study of fixed-income-arb-1.0.1, and how its label differs from 1.0.0 (#172)."""
import copy
import json
import unittest
from decimal import Decimal
from pathlib import Path

from gefi_quant.fixed_income_arb import fixed_income_arb as earlier
from gefi_quant.fixed_income_arb_101 import fixed_income_arb
from reference_study import execute

STUDY = "fixed-income-arb-101-2026-12-27"
SPEC = json.loads((Path(__file__).parent / f"reference_studies/{STUDY}-inputs.json").read_text())
SPREAD_FIELDS = {"entrySpreadBps", "spreadBps", "convergence", "modelVersion"}


def without_spread(value):
    if isinstance(value, dict):
        return {k: without_spread(v) for k, v in value.items() if k not in SPREAD_FIELDS}
    return [without_spread(v) for v in value] if isinstance(value, list) else value


class FixedIncomeArb101Study(unittest.TestCase):
    def test_every_hand_check_holds(self):
        self.assertEqual(len(execute(SPEC)), 7)

    def test_equal_moves_never_change_the_label(self):
        base = SPEC["cases"][0]["input"]
        wrong_before = 0
        for long_yield in ("0.046", "0.0325", "0.051"):
            for gap in (5, 10, 15, 20, 37):
                for move in range(-100, 101, 10):
                    data = copy.deepcopy(base)
                    y = Decimal(long_yield)
                    pair = {"longYield": str(y), "shortYield": str(y - Decimal(gap) / 10000)}
                    data["entry"].update(pair)
                    mark = {**base["paths"][0]["marks"][0], **{k: str(Decimal(v) + Decimal(move) / 10000) for k, v in pair.items()}}
                    data["paths"] = [{"id": "move", "marks": [mark]}]
                    for target, label in (("2", "non_convergence_partial"), (str(gap), "converged")):
                        data["entry"]["targetSpreadBps"] = target
                        self.assertEqual(fixed_income_arb(data)["paths"][0]["convergence"], label, (pair, move, target))
                        wrong_before += earlier(data)["paths"][0]["convergence"] != label
        self.assertGreater(wrong_before, 100)  # 1.0.0 is kept, with this fault

    def test_only_the_spread_and_its_label_differ_from_the_earlier_version(self):
        for case in SPEC["cases"]:
            if case["id"] == "unsupported_day_count_rejected":
                continue
            data = copy.deepcopy(case["input"])
            with self.subTest(case=case["id"]):
                self.assertEqual(without_spread(fixed_income_arb(data)), without_spread(earlier(data)))
                self.assertEqual(data, case["input"])


if __name__ == "__main__":
    unittest.main()
