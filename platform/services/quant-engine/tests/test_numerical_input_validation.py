import unittest
from numerical_validation_cases import validation_cases, action_validation_cases
from record_numerical_validation import observe


class NumericalInputValidationTests(unittest.TestCase):
    def test_nested_acquisition_debt_actions_fail_with_a_controlled_error(self):
        cases=action_validation_cases()
        self.assertEqual(len(cases),12)
        for case in cases:
            with self.subTest(case=case["id"]):
                observed=observe(case)
                self.assertTrue(observed["matched"],observed["observed"])

    def test_malformed_adapter_fields_are_controlled_errors_and_do_not_mutate_input(self):
        cases=validation_cases()
        self.assertEqual(len(cases),19)
        for case in cases:
            with self.subTest(case=case["id"]):
                observed=observe(case)
                self.assertTrue(observed["matched"],observed["observed"])


if __name__=="__main__":unittest.main()
