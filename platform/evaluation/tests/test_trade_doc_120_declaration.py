"""trade-doc-recon-1.2.0's declaration held to its engine, frozen study and registered experiment (#126). Made-up documents only."""
import unittest

from test_venture_declarations import Declared
import build_trade_doc_120_declaration as build  # its folder is on the path since the import above


class TradeDoc120Declaration(Declared, unittest.TestCase):
    NAME = "trade-doc-recon-1.2.0"
    BUILDER = build

    def test_files_and_pins(self):
        self.check_files()
        self.check_pins()

    def test_every_frozen_case_conforms_or_is_a_declared_refusal(self):
        self.check_frozen_cases(25, 2)

    def test_every_registered_case_conforms_or_is_a_declared_refusal(self):
        self.check_registered_grid()

    def test_a_long_text_is_refused_also_when_its_number_is_doubtful(self):
        def change(data):
            data["documents"][0]["fields"][0]["rawValue"] = "USD 0," + "5" * 495
        self.assertEqual(self.refused(self.changed(change)), "INVALID_RAW_VALUE")

    def test_other_shapes_are_refused(self):
        for name, change in {
            "extra key": lambda d: d.update(extra=1), "missing key": lambda d: d.pop("ruleSet"), "no documents": lambda d: d.update(documents=[]), "documents as a text": lambda d: d.update(documents="all"), "document as a text": lambda d: d["documents"].append("x"),
            "field as a text": lambda d: d["documents"][0]["fields"].append("0,5"), "text as a number": lambda d: d["documents"][0]["fields"][0].update(rawValue=5), "unknown field": lambda d: d["documents"][0]["fields"][0].update(field="colour")}.items():
            with self.subTest(case=name):
                self.assertFalse(self.input.is_valid(self.changed(change)))
                self.refused(self.changed(change))
        for key in self.published["output"]:
            self.assertFalse(self.output.is_valid({k: v for k, v in self.published["output"].items() if k != key}), key)


if __name__ == "__main__":
    unittest.main()
