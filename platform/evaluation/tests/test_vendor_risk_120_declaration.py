"""vendor-risk-1.2.0's declaration held to its engine, frozen study and registered experiment (#122). Made-up vendors only."""
import unittest

from test_venture_declarations import Declared
import build_vendor_risk_120_declaration as build  # its folder is on the path since the import above


class VendorRisk120Declaration(Declared, unittest.TestCase):
    NAME = "vendor-risk-1.2.0"
    BUILDER = build

    def test_files_and_pins(self):
        self.check_files()
        self.check_pins()

    def test_every_frozen_case_conforms_or_is_a_declared_refusal(self):
        self.check_frozen_cases(20, 2)

    def test_every_registered_case_conforms_or_is_a_declared_refusal(self):
        self.check_registered_grid()

    def test_the_most_vendors(self):
        def many(count):
            return self.changed(lambda data: data.update(vendors=[{**data["vendors"][0], "id": f"v{k}", "legalName": f"Vendor {k}", "taxId": None} for k in range(count)], evidence=[], incidents=[], incidentCoverage=[]))
        self.assertEqual(len(self.run_valid(many(2000))["vendors"]), 2000)
        self.assertFalse(self.input.is_valid(many(2001)))
        self.refused(many(2001))

    def test_other_shapes_are_refused(self):
        for name, change in {
            "extra key": lambda d: d.update(extra=1), "missing key": lambda d: d.pop("incidentCoverage"), "no vendors": lambda d: d.update(vendors=[]), "unknown part": lambda d: d["evidence"][0].update(component="legal"),
            "score as a number": lambda d: d["evidence"][0].update(riskScore=0.5), "long look-back": lambda d: d["ruleSet"].update(incidentLookbackDays=3661), "country in words": lambda d: d["vendors"][0].update(country="Germany")}.items():
            with self.subTest(case=name):
                self.assertFalse(self.input.is_valid(self.changed(change)))
                self.refused(self.changed(change))
        for key in self.published["output"]:
            self.assertFalse(self.output.is_valid({k: v for k, v in self.published["output"].items() if k != key}), key)


if __name__ == "__main__":
    unittest.main()
