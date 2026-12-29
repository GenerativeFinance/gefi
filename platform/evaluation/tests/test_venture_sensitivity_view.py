import json
import unittest

from venture_sensitivity_view import PLATFORM, STORED, STUDY, build, encode


class VentureSensitivityViewTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.report = build()
        cls.tables = cls.report["result"]["tables"]

    def row(self, driver, value):
        return next(row for row in self.tables[driver] if row["value"] == value)

    def test_the_stored_file_is_a_fresh_replay(self):
        self.assertEqual(STORED.read_text(), encode(self.report))
        # The public case, not the source file digest: additions to the module may not change this output.
        self.assertEqual((self.report["result"]["version"], self.report["result"]["modelVersion"]), ("venture-sensitivity-1.0.0", "vc-valuation-1.0.0"))

    def test_the_base_is_the_frozen_case_and_every_base_row_has_no_change(self):
        frozen = next(case for case in json.loads((PLATFORM / STUDY).read_text())["cases"] if case["id"] == "annual-rate-target")
        base = self.report["result"]["base"]
        self.assertEqual((base["impliedPostMoneyMinor"], base["impliedPreMoneyMinor"]), ("2411", "2311"))
        self.assertEqual(base["impliedPostMoneyMinor"], frozen["observed"]["impliedPostMoneyMinor"])
        config = self.report["input"]
        values = {"exitMultiplePpm": config["exitMultiplePpm"], "dilutionPpm": [row["dilutionPpm"] for row in config["dilutionRounds"]],
                  "exitDate": config["exitDate"], "targetPpm": config["target"]["valuePpm"]}
        for driver, value in values.items():
            self.assertEqual(self.row(driver, value)["changeInPostMoneyMinor"], "0", driver)

    def test_return_targets_by_hand(self):
        # Equity at exit 10,000 times retention 3/5 is 6,000. Divide by (1 + target) to the fifth power.
        for ppm, post in ((100_000, 3726), (200_000, 2411), (300_000, 1616), (1_500_000, 61)):
            self.assertEqual(self.row("targetPpm", ppm)["impliedPostMoneyMinor"], str(post))
            self.assertEqual(round(6000 / (1 + ppm / 1_000_000) ** 5), post)

    def test_rows_without_a_usable_value_keep_their_reason(self):
        states = [(driver, row["status"], row["reason"]) for driver, rows in self.tables.items() for row in rows if row["status"] != "computed"]
        self.assertEqual(states, [("dilutionPpm", "undefined", "full_future_dilution"), ("exitDate", "refused", "WHOLE_365_DAY_YEARS_REQUIRED"),
                                  ("targetPpm", "infeasible", "infeasible_ownership_above_one")])


if __name__ == "__main__":
    unittest.main()
