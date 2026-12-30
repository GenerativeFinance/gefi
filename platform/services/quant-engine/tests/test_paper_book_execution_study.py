"""The frozen, hand-calculated study of paper-book-execution-1.0.0 (#185). Made-up orders and quotes only."""
from copy import deepcopy
import json
import unittest
from pathlib import Path

from gefi_quant.paper_book_execution import replay_paper_execution
from reference_study import execute

SPEC = json.loads((Path(__file__).parent / "reference_studies/paper-book-execution-2026-12-27-inputs.json").read_text())


class PaperBookExecutionStudy(unittest.TestCase):
    def test_every_hand_check_holds(self):
        self.assertEqual(len(execute(SPEC)), 15)

    def test_the_order_in_which_delays_are_supplied_changes_nothing(self):
        data = deepcopy(SPEC["cases"][0]["input"])
        first = replay_paper_execution(data)
        data["latencyBuckets"].reverse()
        self.assertEqual({**first, "configurationSha256": None}, {**replay_paper_execution(data), "configurationSha256": None})


if __name__ == "__main__":
    unittest.main()
