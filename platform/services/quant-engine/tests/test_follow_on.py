import copy, json
from pathlib import Path
import unittest
from gefi_quant.cash import NumericalError
from gefi_quant.follow_on import follow_on
from record_model_evidence import assert_subset

CASES = json.loads(Path(__file__).with_name("follow-on-fixtures.json").read_text())[
    "cases"
]


class FollowOnTests(unittest.TestCase):
    def test_hand_ownership_reserve_and_competing_choices(self):
        for c in CASES:
            r = follow_on(c["input"])
            assert_subset(c["expected"], r, 0)
            self.assertEqual(r["budgetResidualMinor"], "0")
        options = follow_on(CASES[0]["input"])["comparisons"][0]["options"]
        self.assertEqual(
            options[0]["ownership"], {"numerator": "1", "denominator": "20"}
        )
        self.assertEqual(
            options[2]["ownership"], {"numerator": "1", "denominator": "10"}
        )

    def test_concentration_and_same_scenario_downside_pass(self):
        c = copy.deepcopy(CASES[0]["input"])
        c["maxPositionNavPpm"] = 100000
        self.assertEqual(follow_on(c)["selectedChoices"][0]["choice"], "none")
        c = copy.deepcopy(CASES[0]["input"])
        c["companies"][0]["exitEquityByScenarioMinor"] = ["1000"]
        self.assertEqual(follow_on(c)["selectedChoices"][0]["choice"], "none")

    def test_unsupported_preferences_and_weights_are_not_guessed(self):
        for mutate in (
            lambda c: c.update(roundPolicy="participating_preferred_unknown_terms"),
            lambda c: c["scenarios"][0].update(objectiveWeightPpm=1),
            lambda c: c.update(reservesMinor="1001"),
        ):
            c = copy.deepcopy(CASES[0]["input"])
            mutate(c)
            with self.assertRaises(NumericalError):
                follow_on(c)
