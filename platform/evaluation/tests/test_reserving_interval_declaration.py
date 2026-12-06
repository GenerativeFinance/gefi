"""Validate the GF-M92 interval entry point and its preserved source identities."""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import unittest

from jsonschema import Draft202012Validator

from frozen_owner_study import OWNER_TESTS
from gefi_quant.reserving_intervals import VERSION, reserve_interval

PLATFORM = Path(__file__).resolve().parents[2]
DECLARATIONS = OWNER_TESTS.parent / "declarations"


class ReservingIntervalDeclarationTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.declaration = json.loads((DECLARATIONS / f"{VERSION}.json").read_bytes())
        cls.example = json.loads((DECLARATIONS / f"{VERSION}-example.json").read_bytes())
        cls.inputs, cls.outputs = (
            Draft202012Validator(cls.declaration[key], format_checker=Draft202012Validator.FORMAT_CHECKER)
            for key in ("inputSchema", "outputSchema")
        )
        for validator in (cls.inputs, cls.outputs):
            validator.check_schema(validator.schema)

    def test_source_and_attempt_identities(self):
        producer = self.declaration["producer"]
        evidence = self.declaration["evidence"]
        for item in (producer, *producer["dependencies"], *evidence.values()):
            with self.subTest(path=item["path"]):
                self.assertEqual(sha256((PLATFORM / item["path"]).read_bytes()).hexdigest(), item["sha256"])
        report = json.loads((PLATFORM / evidence["intervalFinalReport"]["path"]).read_bytes())
        self.assertEqual(report["status"], evidence["intervalFinalReport"]["status"])
        self.assertEqual(report["status"], "failed")
        self.assertEqual(producer["entry"], f"{reserve_interval.__module__}.{reserve_interval.__name__}")

    def test_worked_signed_bounds(self):
        request = self.example["input"]
        self.inputs.validate(request)
        result = reserve_interval(request)
        self.outputs.validate(result)
        self.assertEqual(result, self.example["output"])
        self.assertEqual((result["lowerMinor"], result["upperMinor"], result["widthMinor"]), ("-15", "7", "22"))

    def test_missing_calibration_and_proof_refusal(self):
        request = deepcopy(self.example["input"])
        request["calibration"].pop()
        self.inputs.validate(request)
        missing = reserve_interval(request)
        self.outputs.validate(missing)
        self.assertEqual((missing["computationStatus"], missing["widthMinor"]), ("unavailable", None))
        refusal = reserve_interval(dict(request, requestedAssurance="proof_required"))
        self.outputs.validate(refusal)
        self.assertEqual(refusal["code"], "UNSUPPORTED_CAPABILITY")
