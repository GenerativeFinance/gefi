"""commodity-flow-interface-1.1.0's declaration held to its engine, frozen study and registered experiment (#118). Made-up voyages only."""
import unittest

from test_venture_declarations import Declared
import build_commodity_flow_110_declaration as build  # its folder is on the path since the import above


class CommodityFlow110Declaration(Declared, unittest.TestCase):
    NAME = "commodity-flow-interface-1.1.0"
    BUILDER = build

    def test_files_and_pins(self):
        self.check_files()
        self.check_pins()

    def test_every_frozen_case_conforms_or_is_a_declared_refusal(self):
        self.check_frozen_cases(25, 4)

    def test_every_registered_case_conforms_or_is_a_declared_refusal(self):
        self.check_registered_grid()

    def test_other_shapes_are_refused(self):
        for name, change in {
            "extra key": lambda d: d.update(extra=1), "missing key": lambda d: d.pop("weeks"), "no corridors": lambda d: d.update(corridors=[]), "records as a text": lambda d: d.update(observations="all"), "record as a text": lambda d: d["observations"].append("x"),
            "quantity as a number": lambda d: d["observations"][0].update(quantity=5), "unit as a word": lambda d: d["canonicalUnits"].update(grain="bushels"), "week without its letter": lambda d: d.update(weeks=["2026-02"])}.items():
            with self.subTest(case=name):
                self.assertFalse(self.input.is_valid(self.changed(change)))
                self.refused(self.changed(change))
        for key in self.published["output"]:
            self.assertFalse(self.output.is_valid({k: v for k, v in self.published["output"].items() if k != key}), key)


if __name__ == "__main__":
    unittest.main()
