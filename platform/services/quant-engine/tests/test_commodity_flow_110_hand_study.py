"""The frozen hand study of commodity-flow-interface-1.1.0, and what it keeps from version 1.0.0 (#118)."""
import copy
from fractions import Fraction
import json
import random
import unittest
from pathlib import Path

from gefi_quant.commodity_flow_110 import estimate_observed_flows
from gefi_quant.commodity_flow_interface import estimate_observed_flows as flows_100
from reference_study import execute

SPEC = json.loads((Path(__file__).parent / "reference_studies/commodity-flow-110-2026-12-28-inputs.json").read_text())
CASES = {case["id"]: case["input"] for case in SPEC["cases"]}


def arrived(result):
    return sum(Fraction(cell["observedQuantity"]) for cell in result["cells"])


class CommodityFlowHandStudy(unittest.TestCase):
    def test_every_hand_check_holds(self):
        self.assertEqual(len(execute(SPEC)), 25)

    def test_without_revisions_the_answer_is_that_of_1_0_0(self):
        rng = random.Random(118)
        for _ in range(60):
            data = copy.deepcopy(CASES["two_records_of_one_ship"])
            row = data["observations"][0]
            data["observations"] = []
            for n in range(rng.randint(0, 25)):
                left, days = rng.randint(1, 12), rng.randint(0, 9)
                data["observations"].append({**row, "recordId": f"r{n}", "vesselId": f"ship-{rng.randint(1, 4)}", "sourceType": rng.choice(["ais", "satellite"]), "dischargePort": rng.choice(["P", "Q", "R", "S"]),
                                             "departedAt": f"2026-01-{left:02d}T00:00:00Z", "arrivedAt": f"2026-01-{left + days:02d}T00:00:00Z", "receivedAt": f"2026-01-{rng.randint(5, 31):02d}T00:00:00Z", "quantity": str(rng.randint(0, 999))})
            old, new = flows_100(data), estimate_observed_flows(data)
            self.assertEqual({key for key in old if old[key] != new[key]}, {"modelVersion", "limitations"})

    def test_a_ship_counts_once_at_every_moment(self):
        data = copy.deepcopy(CASES["one_ship_whose_record_changes_twice"])
        for day in range(1, 32):
            data["asOf"] = f"2026-01-{day:02d}T00:00:00Z"
            with self.subTest(day=day):
                self.assertEqual(arrived(estimate_observed_flows(data)), 100 if 7 <= day < 8 or day >= 15 else 0)
        self.assertEqual(arrived(flows_100(data)), 200, "version 1.0.0 counts the ship twice")


if __name__ == "__main__":
    unittest.main()
