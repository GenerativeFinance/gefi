"""GF-M04 yield-curve-forecast-1.0.0 declaration held to its producer (#117)."""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
import unittest

from jsonschema import Draft202012Validator, FormatChecker

from gefi_quant.yield_curve_forecast import curve_forecast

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


class YieldCurveForecastDeclaration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.declaration, cls.example = read("yield-curve-forecast-1.0.0.json"), read("yield-curve-forecast-1.0.0-example.json")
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
        self.assertEqual(curve_forecast(deepcopy(self.example["input"])), self.example["output"])

    def test_forged_outputs_fail_the_schema(self):
        for change in (lambda o: o.update(modelVersion="yield-curve-1.0.0"),
                       lambda o: o.update(comparisons="forward_implied_is_the_forecast"),
                       lambda o: o.update(experimentStatus="passed"),
                       lambda o: o["points"][0].update(intervalLowPercent=None),
                       lambda o: o["interval"].update(status="insufficient_matured_errors"),
                       lambda o: o["factors"]["level"].update(method="neural")):
            forged = deepcopy(self.example["output"])
            change(forged)
            self.assertFalse(self.outputs.is_valid(forged))

    def test_an_empty_band_and_a_blocked_result_conform(self):
        for change in ({"intervalLevel": "0.95"}, {"requestedAssurance": "proof_required"}):
            self.outputs.validate(curve_forecast({**deepcopy(self.example["input"]), **change}))

    def test_the_unchanged_curve_producer_is_pinned(self):
        old = read("yield-curve-1.0.0.json")["producer"]
        self.assertIn({"path": old["path"], "sha256": old["sha256"]}, self.declaration["producer"]["dependencies"])


if __name__ == "__main__":
    unittest.main()
