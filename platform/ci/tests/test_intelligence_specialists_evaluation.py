import json
from pathlib import Path
import unittest

from intelligence.local_runtime.common import Refusal
from intelligence.specialists import dispatch, evaluation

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

    def test_added_methods_study_reproduces_under_its_own_policy(self):
        retained = json.loads(REPORT.with_name("bounded-retrieval-v2-observed.json").read_bytes())
        actual = evaluation.run_study(evaluation.FIXTURE_V2.read_bytes(), retained["implementation_revision"])
        self.assertEqual(actual, retained)
        self.assertEqual((actual["status"], actual["policy_digest"]), ("passed", dispatch.POLICY_V2.digest))
        for mode, eligible in (("none", 0), ("domain", 8), ("model", 15)):
            row = actual["modes"][mode]
            self.assertEqual((row["checks_passed"], row["known_answers_completed"]), (27, eligible))
            self.assertEqual((row["negative_cases"], row["unexpected_results"]), (12, 0))
        # Every added method both answers a case and refuses or abstains in one role's name; none is left unexercised.
        answered = {task["request"]["tool"] for task in json.loads(evaluation.FIXTURE_V2.read_bytes())["tasks"] if task["kind"] == "known_answer"}
        self.assertEqual(answered, set(dispatch.POLICY_V2.tools) - set(dispatch.POLICY_V1.tools))

    def test_version_1_cases_give_the_same_answers_under_version_2(self):
        study = json.loads(evaluation.FIXTURE.read_bytes())
        study["schema"] = "gefi.intel.specialist-retrieval-study.v2"
        self.assertEqual(evaluation.run_study(json.dumps(study).encode(), SOURCE)["status"], "passed")
        study["schema"] = "gefi.intel.specialist-retrieval-study.v3"
        with self.assertRaisesRegex(Refusal, "study_plan_invalid"):
            evaluation.run_study(json.dumps(study).encode(), SOURCE)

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
