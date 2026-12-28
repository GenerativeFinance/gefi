"""sentiment-signal-1.1.0's declaration held to its engine, frozen study and registered experiment (#184). Made-up reports only."""
import unittest

from test_venture_declarations import Declared
import build_news_signal_110_declaration as build  # its folder is on the path since the import above


class NewsSignal110Declaration(Declared, unittest.TestCase):
    NAME = "sentiment-signal-1.1.0"
    BUILDER = build

    def test_files_and_pins(self):
        self.check_files()
        self.check_pins()

    def test_every_frozen_case_conforms_or_is_a_declared_refusal(self):
        self.check_frozen_cases(27, 2)

    def test_every_registered_case_conforms_or_is_a_declared_refusal(self):
        self.check_registered_grid()

    def test_other_shapes_are_refused(self):
        for name, change in {
            "extra key": lambda d: d.update(extra=1), "missing key": lambda d: d.pop("labels"), "no companies": lambda d: d.update(issuerIds=[]), "report as a text": lambda d: d["documents"].append("x"), "report without a version": lambda d: d["documents"][0].update(versions=[]),
            "score as a number": lambda d: d["labels"][0].update(score=0.5), "score above one": lambda d: d["labels"][0].update(score="1.1"), "threshold of zero": lambda d: d.update(agreementThreshold="0.0"), "time without a zone": lambda d: d.update(decisionTime="2026-03-10T12:00:00")}.items():
            with self.subTest(case=name):
                self.assertFalse(self.input.is_valid(self.changed(change)))
                self.refused(self.changed(change))
        for key in self.published["output"]:
            self.assertFalse(self.output.is_valid({k: v for k, v in self.published["output"].items() if k != key}), key)


if __name__ == "__main__":
    unittest.main()
