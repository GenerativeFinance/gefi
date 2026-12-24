"""GF-M14 payment-tier-route-eval-1.0.0 declaration held to its producer (#127)."""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
import unittest

from jsonschema import Draft202012Validator, FormatChecker

from gefi_quant.cash import NumericalError
from gefi_quant.payment_tier_eval import evaluate_tier_routes

PLATFORM = Path(__file__).resolve().parents[2]
QUANT = PLATFORM / "services/quant-engine"


def read(name):
    return json.loads((QUANT / "declarations" / name).read_text())


def pins(value):
    """Every {path, sha256} object anywhere in the producer and evidence blocks."""
    if isinstance(value, dict):
        if {"path", "sha256"} <= set(value):
            yield value
        value = list(value.values())
    if isinstance(value, list):
        for item in value:
            yield from pins(item)


class PaymentTierEvaluationDeclaration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.declaration, cls.example = read("payment-tier-route-eval-1.0.0.json"), read("payment-tier-route-eval-1.0.0-example.json")
        cls.inputs, cls.outputs = (Draft202012Validator(cls.declaration[key], format_checker=FormatChecker())
                                   for key in ("inputSchema", "outputSchema"))

    def test_every_pin_and_the_import_closure_are_current(self):
        producer = self.declaration["producer"]
        for pin in pins([producer, self.declaration["evidence"]]):
            with self.subTest(path=pin["path"]):
                self.assertEqual(sha256((PLATFORM / pin["path"]).read_bytes()).hexdigest(), pin["sha256"])
        relative = producer["path"].removeprefix("services/quant-engine/")
        report = subprocess.run([sys.executable, str(PLATFORM / "ci/import_closure.py"), str(QUANT), relative],
                                check=True, capture_output=True, text=True).stdout
        self.assertEqual({d["path"] for d in producer["dependencies"]},
                         {f"services/quant-engine/{p}" for p in json.loads(report)[relative]})

    def test_the_example_replays_and_conforms(self):
        self.inputs.validate(self.example["input"])
        self.outputs.validate(self.example["output"])
        self.assertEqual(evaluate_tier_routes(deepcopy(self.example["input"])), self.example["output"])

    def test_forged_outputs_fail_the_schema(self):
        for change in (lambda o: o.update(experimentStatus="passed"),
                       lambda o: o.update(paymentInitiation="initiated"),
                       lambda o: o["cases"][0].pop("search"),
                       lambda o: o["byDestinationCurrency"]["JPY"].pop("truncated")):
            forged = deepcopy(self.example["output"])
            change(forged)
            self.assertFalse(self.outputs.is_valid(forged))

    def test_a_schema_valid_late_request_is_a_typed_refusal(self):
        late = deepcopy(self.example["input"])
        late["cases"][0]["router"]["payment"].update(requestTime="9999-12-31T23:59:59Z", deadline=None)
        self.inputs.validate(late)
        with self.assertRaises(NumericalError) as caught:
            evaluate_tier_routes(late)
        self.assertEqual(caught.exception.code, "DATE_RANGE")
        self.assertIn("DATE_RANGE", self.declaration["refusals"]["typed"])

    def test_the_example_keeps_complete_and_truncated_cases_apart(self):
        group = self.example["output"]["byDestinationCurrency"]["JPY"]
        self.assertEqual((group["complete"]["cases"], group["truncated"]["cases"]), (1, 1))
        self.assertEqual(group["truncated"]["directRouteMissedBySearch"], 1)


if __name__ == "__main__":
    unittest.main()
