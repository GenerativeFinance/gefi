"""filing-sentiment-1.1.0's declaration held to its engine, frozen study and registered experiment (#116). Made-up texts only."""
import unittest

from test_venture_declarations import Declared
import build_filing_sentiment_110_declaration as build  # its folder is on the path since the import above


class FilingSentiment110Declaration(Declared, unittest.TestCase):
    NAME = "filing-sentiment-1.1.0"
    BUILDER = build

    def test_files_and_pins(self):
        self.check_files()
        self.check_pins()

    def test_every_frozen_case_conforms_or_is_a_declared_refusal(self):
        self.check_frozen_cases(27, 2)

    def test_every_registered_case_conforms_or_is_a_declared_refusal(self):
        self.check_registered_grid()

    def test_a_filing_that_cannot_be_read_has_no_change(self):
        result = self.published["output"]
        self.assertTrue(self.output.is_valid({**result, "previousComparison": {**result["previousComparison"], "termCountChange": None, "netToneChange": None}}))

    def test_other_shapes_are_refused(self):
        for name, change in {
            "extra key": lambda d: d.update(extra=1), "missing key": lambda d: d.pop("lexicon"), "no sections": lambda d: d["filing"].update(sections=[]), "sections as a text": lambda d: d["filing"].update(sections="all"), "section as a text": lambda d: d["filing"]["sections"].append("x"),
            "text as a number": lambda d: d["filing"]["sections"][0].update(text=5), "term with a capital letter": lambda d: d["lexicon"]["categories"]["negative"].append("Loss"), "previous filing as a text": lambda d: d["previousFilings"].append("x")}.items():
            with self.subTest(case=name):
                self.assertFalse(self.input.is_valid(self.changed(change)))
                self.refused(self.changed(change))
        for key in self.published["output"]:
            self.assertFalse(self.output.is_valid({k: v for k, v in self.published["output"].items() if k != key}), key)


if __name__ == "__main__":
    unittest.main()
