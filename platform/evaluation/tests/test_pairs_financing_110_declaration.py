"""pairs-financing-ledger-1.1.0's declaration held to its engine, frozen study and registered grid (#170). Made-up inputs only."""
import json
import unittest
from itertools import product

from test_venture_declarations import DECLARATIONS, PLATFORM, Declared
import build_pairs_financing_110_declaration as build  # its folder is on the path since the import above
from gfm_measures.gf_m58 import cents, grid_input


class PairsFinancing110Declaration(Declared, unittest.TestCase):
    NAME = "pairs-financing-ledger-1.1.0"
    BUILDER = build

    def test_files_pins_and_codes(self):
        self.check_files()
        self.check_pins()

    def test_every_frozen_case_conforms_or_is_a_declared_refusal(self):
        self.check_frozen_cases(17, 2)

    def test_every_registered_grid_case_conforms(self):
        plan = json.loads((PLATFORM / "evaluation/gfm_protocols/plans/GF-M58.json").read_text())
        grid, actions, states = plan["population"]["perturbationGrid"], set(), set()
        for parts in product(*(grid[name] for name in ("markets", "limits", "lookbackBars", "fillDelayBars", "terms"))):
            with self.subTest(case=[part if isinstance(part, int) else part["id"] for part in parts]):
                out = self.run_valid(grid_input(self.published["input"], grid, *parts))
                actions |= {row["action"] for row in out["decisions"]}
                states |= {row["status"] for row in out["trades"]}
        self.assertEqual((len(actions), len(states)), (8, 3))  # every declared action and status occurs

    def test_the_input_is_that_of_the_earlier_version(self):
        earlier = json.loads((DECLARATIONS / "pairs-financing-ledger-1.0.0-example.json").read_text())["input"]
        self.assertEqual(self.run_valid(earlier)["modelVersion"], self.NAME)

    def test_the_longest_replay_and_one_bar_more(self):
        def long(bars):
            def change(data):
                x = [5000 + (k * k * 7 + 3 * k) % 97 for k in range(bars + 20)]
                data["signal"].update(x=cents(x), y=cents([2 * v + (k * k * 11 + k) % 89 for k, v in enumerate(x)]), formation={"start": 0, "end": 20}, evaluation={"start": 20, "end": bars + 20})
                for terms in data["terms"].values():
                    terms.update(borrowAvailable=[True] * (bars + 20), borrowPerBar=["0.0001"] * (bars + 20), fundingPerBar=["0.0001"] * (bars + 20))
            return self.changed(change)
        self.assertEqual(len(self.run_valid(long(2000))["rows"]), 2000)
        self.assertEqual(self.refused(long(2001)), "EVALUATION_TOO_LONG")

    def test_other_shapes_are_refused(self):
        for change in (lambda d: d.update(extra=1), lambda d: d["signal"].update(lookbackBars=4), lambda d: d["terms"].pop("x"), lambda d: d.update(currency="usd")):
            self.assertFalse(self.input.is_valid(self.changed(change)))
        for key in self.published["output"]:
            self.assertFalse(self.output.is_valid({k: v for k, v in self.published["output"].items() if k != key}), key)


if __name__ == "__main__":
    unittest.main()
