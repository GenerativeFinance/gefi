"""Independent input-validation stage, separate from service admission refusal."""
import copy
import json
from pathlib import Path
import unittest

from jsonschema import Draft202012Validator, FormatChecker, ValidationError
from gefi_quant.cash import NumericalError
from gefi_quant.renewable import renewable_v1_1

ROOT = Path(__file__).resolve().parents[2]


class RenewableRunBoundaryTests(unittest.TestCase):
    def test_supplied_curtailment_replays_original_complete_result(self):
        record = json.loads((ROOT / "apps/web/public/evidence/renewable/negative-price-250000.json").read_text())
        declaration = json.loads((ROOT / "services/quant-engine/declarations/renewable-1.1.0.json").read_text())
        validator = Draft202012Validator(declaration["inputSchema"], format_checker=FormatChecker())
        validator.validate(record["input"])
        before = copy.deepcopy(record["input"])
        actual = renewable_v1_1(record["input"])
        self.assertEqual(actual, record["output"])
        self.assertEqual(record["input"], before)
        self.assertEqual(actual["modelVersion"], "renewable-1.1.0")
        self.assertEqual(actual["generation"][0]["generationMwh"], {"numerator": "18", "denominator": "1"})
        self.assertEqual(actual["generation"][0]["electricitySettlementMinor"], "-90")

    def test_missing_financing_convention_is_not_defaulted_or_given_the_retained_result(self):
        record = json.loads((ROOT / "apps/web/public/evidence/renewable/negative-price-250000.json").read_text())
        declaration = json.loads((ROOT / "services/quant-engine/declarations/renewable-1.1.0.json").read_text())
        candidate = copy.deepcopy(record["input"])
        del candidate["project"]["facilities"][0]["dayCount"]
        validator = Draft202012Validator(declaration["inputSchema"], format_checker=FormatChecker())
        with self.assertRaises(ValidationError) as failure:
            validator.validate(candidate)
        self.assertEqual(list(failure.exception.absolute_path), ["project", "facilities", 0])
        self.assertEqual(failure.exception.validator, "required")
        self.assertIn("dayCount", failure.exception.message)
        with self.assertRaises(NumericalError) as failure:
            renewable_v1_1(candidate)
        self.assertEqual(failure.exception.code, "INPUT_FIELDS")
        self.assertEqual(record["input"]["project"]["facilities"][0]["dayCount"], "ACT/360")


if __name__ == "__main__":
    unittest.main()
