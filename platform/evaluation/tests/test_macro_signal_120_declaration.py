"""macro-signal-1.2.0's declaration held to its engine, frozen study and registered experiment (#167). Made-up inputs only."""
from datetime import date, timedelta
import unittest

from test_venture_declarations import Declared
import build_macro_signal_120_declaration as build  # its folder is on the path since the import above


class MacroSignal120Declaration(Declared, unittest.TestCase):
    NAME = "macro-signal-1.2.0"
    BUILDER = build

    def test_files_and_pins(self):
        self.check_files()
        self.check_pins()

    def test_every_frozen_case_conforms_or_is_a_declared_refusal(self):
        self.check_frozen_cases(17, 3)

    def test_every_registered_case_conforms_or_is_a_declared_refusal(self):
        self.check_registered_grid()

    def test_the_most_events(self):
        def many(count):
            def change(data):
                event = data["events"][0]
                days = [date(2025, 2, 14) + timedelta(k) for k in range(count)]
                data["events"] = [{**event, "id": f"e{k}", "signalOn": str(day), "tradeOn": str(day + timedelta(1))} for k, day in enumerate(days)]
            return self.changed(change)
        self.assertEqual(self.run_valid(many(2000))["summary"]["events"], 2000)
        self.assertFalse(self.input.is_valid(many(2001)))
        self.refused(many(2001))

    def test_other_shapes_are_refused(self):
        for name, change in {
            "extra key": lambda d: d.update(extra=1), "missing key": lambda d: d.pop("policy"), "no series": lambda d: d.update(series=[]), "no releases": lambda d: d.update(releases=[]), "sign of zero": lambda d: d["series"][0].update(sign=0),
            "period as a word": lambda d: d["releases"][0].update(period="January"), "value as a number": lambda d: d["releases"][0].update(value=3.2), "long delay": lambda d: d["policy"].update(tradeLagDays=91)}.items():
            with self.subTest(case=name):
                self.assertFalse(self.input.is_valid(self.changed(change)))
                self.refused(self.changed(change))
        for key in self.published["output"]:
            self.assertFalse(self.output.is_valid({k: v for k, v in self.published["output"].items() if k != key}), key)


if __name__ == "__main__":
    unittest.main()
