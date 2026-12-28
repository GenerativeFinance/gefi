"""GF-M11 claim review 1.1.0 declaration held to its producer and the unchanged 1.0.0 contract (#124)."""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
import unittest

from jsonschema import Draft202012Validator, FormatChecker

from gefi_quant.tm_counterparty_review import explain_alert_with_counterparty_review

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


class CounterpartyReviewDeclaration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.declaration, cls.example = read("tm-explainer-claim-review-1.1.0.json"), read("tm-explainer-claim-review-1.1.0-example.json")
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
        self.assertEqual(explain_alert_with_counterparty_review(deepcopy(self.example["input"])), self.example["output"])

    def test_forged_outputs_fail_the_schema(self):
        for change in (lambda o: o.update(modelVersion="tm-explainer-claim-review-1.0.0"),
                       lambda o: o.update(experimentStatus="passed"),
                       lambda o: o.update(submissionAction="filed"),
                       lambda o: o["draftCheck"]["sentences"][1]["findings"][0].update(kind="unknown")):
            forged = deepcopy(self.example["output"])
            change(forged)
            self.assertFalse(self.outputs.is_valid(forged))

    def test_only_the_two_findings_and_the_version_differ_from_1_0_0(self):
        parent = read("tm-explainer-claim-review-1.0.0.json")
        self.assertEqual(self.declaration["inputSchema"], parent["inputSchema"])
        added = ', "counterparty_mismatch", "counterparty_claim_requires_review"'
        restored = json.dumps(self.declaration["outputSchema"]).replace(added, "").replace(
            "tm-explainer-claim-review-1.1.0", "tm-explainer-claim-review-1.0.0")
        self.assertEqual(json.loads(restored), parent["outputSchema"])

    def test_the_example_shows_each_outcome(self):
        sentences = self.example["output"]["draftCheck"]["sentences"]
        self.assertEqual([[f["kind"] for f in s["findings"]] for s in sentences],
                         [[], ["counterparty_mismatch"], ["counterparty_mismatch"],
                          ["counterparty_claim_requires_review"], ["counterparty_claim_requires_review"]])


if __name__ == "__main__":
    unittest.main()
