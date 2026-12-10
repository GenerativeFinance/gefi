from copy import deepcopy
import unittest

from securitization_waterfall_evaluation import measure_waterfall, run_study


class SecuritizationWaterfallEvaluationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.report = run_study()

    def test_registered_population_and_exact_controls_pass(self):
        self.assertEqual(self.report["status"], "passed")
        self.assertEqual(set(self.report["contract"]["criterionOutcomes"].values()), {"passed"})
        self.assertEqual(len(self.report["observations"]), 8)
        observed = {case["id"]: case["observed"] for case in self.report["observations"]}
        self.assertEqual(observed["recovery-before-default"]["errorCode"], "RECOVERY_BEFORE_DEFAULT")
        self.assertEqual(observed["double-recovery"]["errorCode"], "DOUBLE_RECOVERY")
        self.assertEqual(self.report["contract"]["states"]["proof"], "not_run")
        self.assertEqual(self.report["contract"]["states"]["privacy"], "not_run")

    def test_independent_identities_catch_cash_priority_and_reserve_changes(self):
        case = self.report["observations"][0]
        inputs = case["input"]
        self.assertEqual(measure_waterfall(inputs, case["observed"]), (0, 0, 0))
        changed = deepcopy(case["observed"])
        period = changed["periods"][0]
        period["tranches"][0]["principalPaidMinor"] = "99"
        period["tranches"][1]["principalPaidMinor"] = "1"
        cash, priority, positions = measure_waterfall(inputs, changed)
        self.assertEqual(cash, 0)
        self.assertGreater(priority, 0)
        self.assertGreater(positions, 0)
        period["reserve"]["closingMinor"] = "21"
        period["residualMinor"] = str(int(period["residualMinor"]) + 1)
        cash, _, new_positions = measure_waterfall(inputs, changed)
        self.assertEqual(cash, 1)
        self.assertGreater(new_positions, positions)
