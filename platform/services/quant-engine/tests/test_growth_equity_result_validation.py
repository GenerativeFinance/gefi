from copy import deepcopy
import json
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "evaluation"))
from growth_equity_result_validation import FIXTURES, encode, evaluate
from gefi_quant.cash import NumericalError
from gefi_quant.growth_equity import growth_equity
from gefi_quant.growth_equity_result_validation import validate_growth_equity_result


class GrowthEquityResultValidationTests(unittest.TestCase):
    def test_frozen_references_round_trip_bridge_and_corruption_population(self):
        report = evaluate()
        self.assertEqual(report["summary"], {"referenceCases": 10, "bridgeTransactions": 3,
                         "refusedCorruptions": 28, "minorUnitTolerance": "0", "ratioTolerance": "0"})
        self.assertEqual(report["admissionStatus"], "not_admitted")

    def test_wide_minor_unit_strings_are_exact_and_numeric_coercion_is_refused(self):
        case = json.loads(FIXTURES.read_bytes())["cases"][-1]
        output = growth_equity(case["input"])
        before = deepcopy(output)
        checked = validate_growth_equity_result(case["input"], encode(output))
        self.assertEqual(output, before)
        self.assertEqual(checked["output"]["secondarySellerProceedsMinor"], "180143985094819860")
        output["secondarySellerProceedsMinor"] = int(output["secondarySellerProceedsMinor"])
        with self.assertRaises(NumericalError):
            validate_growth_equity_result(case["input"], encode(output))

    def test_expected_input_binding_prevents_valid_result_from_another_financing_mix(self):
        cases = json.loads(FIXTURES.read_bytes())["cases"]
        with self.assertRaises(NumericalError):
            validate_growth_equity_result(cases[0]["input"], encode(growth_equity(cases[1]["input"])))

    def test_wrong_dates_cannot_reuse_an_old_dated_return(self):
        case = json.loads(FIXTURES.read_bytes())["cases"][1]
        old = growth_equity(case["input"])
        config = {**case["input"], "exitDate": "2028-01-01"}
        with self.assertRaisesRegex(NumericalError, "accepted_producer_replay"):
            validate_growth_equity_result(config, encode(old))

    def test_noncanonical_amounts_unknown_fields_and_nonbyte_input(self):
        case = json.loads(FIXTURES.read_bytes())["cases"][0]
        good = growth_equity(case["input"])
        for bad in ({**good, "issuerGrossPrimaryMinor": "0200"}, {**good, "extra": True},
                    {**good, "investorAsConvertedOwnership": {"numerator": "1", "denominator": "0"}}):
            with self.subTest(bad=bad), self.assertRaises(NumericalError):
                validate_growth_equity_result(case["input"], encode(bad))
        with self.assertRaises(NumericalError):
            validate_growth_equity_result(case["input"], json.dumps(good))


if __name__ == "__main__":
    unittest.main()
