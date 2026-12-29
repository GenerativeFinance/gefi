"""securitization-1.2.0's declaration held to its engine, frozen study and registered experiment (#162). Made-up inputs only."""
import unittest

from test_venture_declarations import Declared
import build_securitization_120_declaration as build  # its folder is on the path since the import above


class Securitization120Declaration(Declared, unittest.TestCase):
    NAME = "securitization-1.2.0"
    BUILDER = build

    def test_files_and_pins(self):
        self.check_files()
        self.check_pins()

    def test_every_frozen_case_conforms_or_is_a_declared_refusal(self):
        self.check_frozen_cases(14, 2)

    def test_every_registered_case_conforms_or_is_a_declared_refusal(self):
        self.check_registered_grid()

    def test_the_most_periods_notes_and_tests(self):
        def largest(periods):
            def change(data):
                data["tranches"] = [{"id": f"n{i}", "priority": i + 1, "openingBalanceMinor": "8000", "couponPpmAnnual": 30_000 + i} for i in range(12)]
                data["triggers"] = [{"id": f"t{i}", "kind": kind, "trancheId": f"n{i % 12}", "thresholdPpm": 1_000_000} for i, kind in enumerate(["overcollateralization", "interest_coverage"] * 12)]
                data["pool"] = {"kind": "constant_rate_projection", "openingBalanceMinor": "100000", "periodCount": periods, "periodDays": 30, "couponPpmAnnual": 80_000, "scheduledAmortisationPpm": 5_000,
                                "prepaymentPpm": 5_000, "defaultPpm": 1_000, "recoveryRatePpm": 400_000, "recoveryLagPeriods": 6}
            return self.changed(change)
        self.assertEqual(len(self.run_valid(largest(480))["periods"]), 480)
        self.assertFalse(self.input.is_valid(largest(481)))
        self.refused(largest(481))

    def test_other_shapes_are_refused(self):
        self.check_structural({"no notes": lambda d: d.update(tranches=[]), "unknown test": lambda d: d["triggers"][0].update(kind="delinquency"), "unknown pool": lambda d: d["pool"].update(kind="fitted"),
                               "no periods": lambda d: d["pool"].update(periods=[]), "negative loss": lambda d: d["pool"]["periods"][0].update(defaultMinor="-1")})
        for key in self.published["output"]:
            self.assertFalse(self.output.is_valid({k: v for k, v in self.published["output"].items() if k != key}), key)


if __name__ == "__main__":
    unittest.main()
