"""The frozen hand study of alt-data-1.0.0's admission, and what is true of every panel (#186)."""
import copy
import json
import random
import unittest
from pathlib import Path

from gefi_quant.alt_data import admit_snapshots
from reference_study import execute

SPEC = json.loads((Path(__file__).parent / "reference_studies/alt-data-admission-2026-12-28-inputs.json").read_text())
CASES = {case["id"]: case["input"] for case in SPEC["cases"]}


class AltDataAdmissionHandStudy(unittest.TestCase):
    def test_every_hand_check_holds(self):
        self.assertEqual(len(execute(SPEC)), 21)

    def test_what_comes_later_never_changes_the_panel(self):
        rng, before = random.Random(186), admit_snapshots(CASES["two_deliveries_and_a_licence_for_another_use"])["panel"]
        for _ in range(100):
            data = copy.deepcopy(CASES["two_deliveries_and_a_licence_for_another_use"])
            for _ in range(rng.randint(1, 5)):
                data["snapshots"][1]["observations"].append({"entityKey": rng.choice(["shop-a", "shop-b", "shop-c", "shop-x"]), "period": rng.choice(["2026-01-31", "2026-02-28", "2026-03-31"]),
                                                              "value": rng.choice([None, "7", "-3.25"]), "revisionPublishedOn": rng.choice(["2026-04-16", "2026-04-30", "2026-05-01", "2026-05-10"])})
            self.assertEqual(admit_snapshots(data)["panel"], before)

    def test_every_value_is_somewhere(self):
        for name, data in CASES.items():
            if data["requestedAssurance"] == "proof_required" or name in {"a_result_before_the_decision", "published_after_the_delivery", "two_names_for_one_company"}:
                continue
            result = admit_snapshots(data)
            admitted = sum(row["observationCount"] for row in result["snapshots"] if row["status"] == "admitted")
            with self.subTest(case=name):
                self.assertGreaterEqual(admitted, sum(result["revisionCounts"].values()) + len(result["panel"]))
                self.assertEqual(len(result["excludedRevisions"]), result["revisionCounts"]["afterDecisionRevisions"] + result["revisionCounts"]["postOutcomeRevisions"])


if __name__ == "__main__":
    unittest.main()
