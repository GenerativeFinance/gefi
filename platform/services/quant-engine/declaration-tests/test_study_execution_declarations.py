"""Model-local acceptance for the GF-M49-FA and GF-M50-SC worked cases."""

import hashlib
import json
from pathlib import Path
import unittest

from jsonschema import Draft202012Validator, FormatChecker, ValidationError

from gefi_quant.cash import NumericalError
from gefi_quant.securitization import stress_securitization
from gefi_quant.working_capital import schedule_collections

ENGINE = Path(__file__).resolve().parents[1]
PLATFORM = ENGINE.parents[1]
CASES = (
    ("gfm49-fa-schedule-worked.json", schedule_collections, "failed"),
    ("gfm50-sc-stress-worked.json", stress_securitization, "passed"),
)


def load_case(name):
    example = json.loads((PLATFORM / "docs/financial/examples" / name).read_text())
    declaration = json.loads((ENGINE / "declarations" / example["declaration"]).read_text())
    return example, declaration


def validate(schema, value):
    Draft202012Validator.check_schema(schema)
    Draft202012Validator(schema, format_checker=FormatChecker()).validate(value)


class SupplementalStudyExecutionTests(unittest.TestCase):
    def test_published_identities_and_attempt_bytes(self):
        for name, producer, status in CASES:
            with self.subTest(case=name):
                _, declaration = load_case(name)
                engine = declaration["producer"]
                evidence = declaration["evidence"]
                self.assertEqual(engine["entry"], f"{producer.__module__}.{producer.__name__}")
                for path, digest in ((engine["path"], engine["sha256"]),
                                     (evidence["protocol"], evidence["protocolSha256"]),
                                     (evidence["finalAttempt"], evidence["finalAttemptSha256"])):
                    self.assertEqual(hashlib.sha256((PLATFORM / path).read_bytes()).hexdigest(), digest)
                attempt = json.loads((PLATFORM / evidence["finalAttempt"]).read_text())
                self.assertEqual(attempt["decision"]["status"], status)
                self.assertEqual(evidence["status"], status)

    def test_worked_inputs_and_exact_outputs(self):
        for name, producer, _ in CASES:
            with self.subTest(case=name):
                example, declaration = load_case(name)
                validate(declaration["inputSchema"], example["input"])
                calculated = producer(example["input"])
                validate(declaration["outputSchema"], calculated)
                self.assertEqual(calculated, example["output"])

    def test_currency_mismatch_and_noncanonical_amount_are_refused(self):
        example, declaration = load_case(CASES[0][0])
        config = example["input"]
        config["invoices"][0]["unpaidMinor"] = "0100"
        with self.assertRaises(ValidationError):
            validate(declaration["inputSchema"], config)
        config["invoices"][0].update({"unpaidMinor": "100", "currency": "JPY"})
        with self.assertRaisesRegex(NumericalError, "CURRENCY_MISMATCH"):
            schedule_collections(config)

    def test_only_scheduled_rows_have_collection_dates(self):
        example, declaration = load_case(CASES[0][0])
        result = example["output"]
        result["rows"][0]["collectionDate"] = None
        with self.assertRaises(ValidationError):
            validate(declaration["outputSchema"], result)
        result["rows"][0]["collectionDate"] = "2026-01-16"
        result["rows"][1]["collectionDate"] = "2026-01-04"
        with self.assertRaises(ValidationError):
            validate(declaration["outputSchema"], result)

    def test_securitization_proof_request_is_blocked_without_scenario_values(self):
        example, declaration = load_case(CASES[1][0])
        config = {**example["input"], "requestedAssurance": "proof_required"}
        validate(declaration["inputSchema"], config)
        result = stress_securitization(config)
        validate(declaration["outputSchema"], result)
        self.assertEqual(result["computationStatus"], "blocked")
        self.assertEqual(result["code"], "UNSUPPORTED_CAPABILITY")
        self.assertNotIn("scenarios", result)
