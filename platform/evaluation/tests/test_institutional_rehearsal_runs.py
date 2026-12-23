import json
import unittest

import institutional_rehearsal_runs as rehearsal


class InstitutionalRehearsalRunsTest(unittest.TestCase):
    def test_the_committed_runs_are_reproduced_exactly(self):
        self.assertEqual(rehearsal.runs(), json.loads(rehearsal.OUTPUT.read_text()))

    def test_the_scale_error_hides_most_of_the_funding_need(self):
        result = rehearsal.runs()
        need = {name: result[name]["fundingGap"]["base"]["minimumTimelyContributionMinor"] for name in ("asSupplied", "corrected")}
        # By hand: 1,000.00 + 10 x (1,250.00 - 300.10) = 10,499.00 and 1,949.90. Payroll is 11,000.00 and the reserve 1,000.00.
        self.assertEqual([result[name]["cashRun"]["closingMinor"] for name in need], ["1049900", "194990"])
        self.assertEqual(need, {"asSupplied": "150100", "corrected": "1005010"})

    def test_each_gap_names_its_own_cash_run(self):
        result = rehearsal.runs()
        runs = [result[name]["cashRun"]["runSha256"] for name in ("asSupplied", "corrected")]
        self.assertEqual([result[name]["fundingGap"]["sources"]["dated"]["artifactSha256"] for name in ("asSupplied", "corrected")], runs)
        self.assertNotEqual(*runs)


if __name__ == "__main__":
    unittest.main()
