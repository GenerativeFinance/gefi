"""Validate the exact GF-M91 producer declaration and existing synthetic case."""
import json
import unittest
from pathlib import Path

from jsonschema import Draft202012Validator

from gefi_quant.cash import NumericalError
from gefi_quant.underwriting_pricing import VERSION, underwriting_pricing
from underwriting_pricing_cases import config

DECLARATIONS = Path(__file__).resolve().parents[1] / "declarations"


class UnderwritingDeclarationTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.declaration = json.loads((DECLARATIONS / f"{VERSION}.json").read_bytes())
        cls.example = json.loads((DECLARATIONS / f"{VERSION}-example.json").read_bytes())
        for schema in ("inputSchema", "outputSchema"):
            Draft202012Validator.check_schema(cls.declaration[schema])
        cls.input_contract = Draft202012Validator(cls.declaration["inputSchema"], format_checker=Draft202012Validator.FORMAT_CHECKER)
        cls.output_contract = Draft202012Validator(cls.declaration["outputSchema"])

    def test_registered_synthetic_fixture_produces_exact_example(self):
        request = config()
        self.assertEqual(self.declaration["producer"]["version"], VERSION)
        self.assertEqual(request, self.example["input"])
        self.input_contract.validate(request)
        result = underwriting_pricing(request)
        self.output_contract.validate(result)
        self.assertEqual(result, self.example["output"])
        self.assertEqual(result["modelVersion"], VERSION)
        self.assertEqual(result["experimentStatus"], "not_run")
        self.assertEqual(result["rateStatus"], "technical_indication_not_approved_or_filed_rate")

    def test_preserves_unavailable_quote_and_proof_refusal(self):
        request = config()
        request["claims"] = []
        self.input_contract.validate(request)
        unavailable = underwriting_pricing(request)
        self.output_contract.validate(unavailable)
        self.assertEqual(unavailable["computationStatus"], "unavailable")
        self.assertEqual(unavailable["quote"], {"cellId": "A", "status": "unavailable_cell_rate", "premiumMinor": None})
        proof_required = dict(request, requestedAssurance="proof_required")
        self.input_contract.validate(proof_required)
        blocked = underwriting_pricing(proof_required)
        self.output_contract.validate(blocked)
        self.assertEqual(blocked["code"], "UNSUPPORTED_CAPABILITY")

    def test_rejects_coerced_cash_and_producer_rejects_forbidden_factor(self):
        request = config()
        request["coverage"]["limitMinor"] = 50000000
        self.assertFalse(self.input_contract.is_valid(request))
        request = config()
        request["ratingPolicy"]["ratingFactors"] = ["gender"]
        self.input_contract.validate(request)
        with self.assertRaisesRegex(NumericalError, "FORBIDDEN_RATING_FACTOR"):
            underwriting_pricing(request)
