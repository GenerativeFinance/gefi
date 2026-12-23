import json
from pathlib import Path
import unittest

from intelligence.local_runtime.common import Refusal
from intelligence.specialists import evaluation

SOURCE = "fd0991b8c3ae2f84d18db8264cd3ec2809b61392"
REPORT = Path(evaluation.__file__).with_name("evidence") / "bounded-retrieval-v1-observed.json"


class SpecialistEvaluationTests(unittest.TestCase):
    def test_pinned_population_and_retained_results_reproduce(self):
        actual = evaluation.run_study(evaluation.FIXTURE.read_bytes(), SOURCE)
        self.assertEqual(actual, json.loads(REPORT.read_bytes()))
        self.assertEqual(actual["status"], "passed")
        self.assertEqual(actual["foundation_weights"], "not_loaded")
        for mode, eligible in (("none", 0), ("domain", 8), ("model", 12)):
            row = actual["modes"][mode]
            self.assertEqual((row["checks_passed"], row["known_answers_completed"]), (22, eligible))
            self.assertEqual((row["negative_cases"], row["unexpected_results"]), (10, 0))

    def test_altered_hand_result_is_reported_as_a_failed_case(self):
        study = json.loads(evaluation.FIXTURE.read_bytes())
        study["tasks"][0]["expected"]["model"]["result"]["present_value"]["numerator"] = "999"
        actual = evaluation.run_study(json.dumps(study).encode(), SOURCE)
        self.assertEqual(actual["status"], "failed")
        self.assertEqual(actual["modes"]["model"]["checks_passed"], 21)
        row = actual["modes"]["model"]["rows"][0]
        self.assertEqual(row["receipt"]["result"]["present_value"]["numerator"], "1000")
        self.assertEqual(row["expected"]["result"]["present_value"]["numerator"], "999")

    def test_empty_and_duplicate_populations_are_rejected(self):
        study = json.loads(evaluation.FIXTURE.read_bytes())
        original = study["tasks"]
        for cases in ([], [original[0], original[0]]):
            study["tasks"] = cases
            with self.subTest(cases=len(cases)), self.assertRaisesRegex(Refusal, "study_population_invalid"):
                evaluation.run_study(json.dumps(study).encode(), SOURCE)

    def test_negative_cases_retain_no_result_and_all_roles_are_exercised(self):
        retained = json.loads(REPORT.read_bytes())
        model_rows = retained["modes"]["model"]["rows"]
        self.assertEqual(len({row["role"] for row in model_rows if row["check"] == "passed"}), 5)
        for mode in evaluation.MODES:
            denied = [row for row in retained["modes"][mode]["rows"] if row["kind"] == "negative"]
            self.assertTrue(all(row["receipt"]["result"] is None for row in denied))
