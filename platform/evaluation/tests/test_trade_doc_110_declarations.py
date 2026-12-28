"""The GF-M13 1.1.0 rule declarations and the three evaluator declarations, held to their producers (#126)."""
from copy import deepcopy
from hashlib import sha256
from importlib import import_module
import json
from pathlib import Path
import subprocess
import sys
import unittest

from jsonschema import Draft202012Validator, FormatChecker

from gefi_quant.cash import NumericalError

PLATFORM = Path(__file__).resolve().parents[2]
QUANT = PLATFORM / "services/quant-engine"
VERSIONS = ("trade-doc-recon-1.1.0", "trade-doc-presentation-1.1.0", "trade-doc-bundle-1.1.0",
            "trade-doc-bundle-confidence-1.1.0", "trade-document-review-1.1.0", "trade-doc-extraction-evaluation-1.0.0",
            "trade-doc-field-type-evaluation-1.0.0", "trade-doc-page-integrity-evaluation-1.0.0")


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


def places(value, at=()):
    yield at
    children = value.items() if isinstance(value, dict) else enumerate(value) if isinstance(value, list) else ()
    for key, child in children:
        yield from places(child, (*at, key))


def put(value, at, new):
    value = deepcopy(value)
    target = value
    for key in at[:-1]:
        target = target[key]
    target[at[-1]] = new
    return value


class TradeDocument110Declarations(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.rows = {}
        for version in VERSIONS:
            declaration = read(f"{version}.json")
            module, entry = declaration["producer"]["entry"].rsplit(".", 1)
            cls.rows[version] = (declaration, read(f"{version}-example.json"), getattr(import_module(module), entry),
                                 *(Draft202012Validator(declaration[key], format_checker=FormatChecker())
                                   for key in ("inputSchema", "outputSchema")))

    def test_every_pin_and_the_import_closure_are_current(self):
        modules = sorted({d["producer"]["path"].removeprefix("services/quant-engine/") for d, *_ in self.rows.values()})
        report = json.loads(subprocess.run([sys.executable, str(PLATFORM / "ci/import_closure.py"), str(QUANT), *modules],
                                           check=True, capture_output=True, text=True).stdout)
        for version, (declaration, *_) in self.rows.items():
            producer = declaration["producer"]
            self.assertEqual(producer["version"], version)
            for pin in pins([producer, declaration["evidence"]]):
                with self.subTest(version, path=pin["path"]):
                    self.assertEqual(sha256((PLATFORM / pin["path"]).read_bytes()).hexdigest(), pin["sha256"])
            self.assertEqual({d["path"] for d in producer["dependencies"]},
                             {f"services/quant-engine/{p}" for p in report[producer["path"].removeprefix("services/quant-engine/")]})

    def test_the_examples_replay_and_conform(self):
        for version, (_, example, entry, inputs, outputs) in self.rows.items():
            with self.subTest(version):
                inputs.validate(example["input"])
                outputs.validate(example["output"])
                self.assertEqual(entry(deepcopy(example["input"])), example["output"])
                blocked = {**example["input"], "requestedAssurance": "proof_required"}
                inputs.validate(blocked)
                outputs.validate(entry(blocked))

    def test_every_accepted_change_conforms_and_none_crashes(self):
        # A missing value, a wrong type, an unknown name, an extreme date and a zero.
        values = (None, {}, "x", "9999-12-20", "0")
        for version, (_, example, entry, inputs, outputs) in self.rows.items():
            base = deepcopy(example["input"])
            if "cases" in base:
                base["cases"] = base["cases"][-1:]
            checked = 0
            for at in places(base):
                for bad in values if at else ():
                    value = put(base, at, bad)
                    try:
                        result = entry(value)
                    except NumericalError:
                        continue
                    checked += 1
                    error = next(outputs.iter_errors(result), None)
                    self.assertIsNone(error, (version, at, bad, error and error.message[:300]))
            self.assertGreater(checked, 20, version)

    def test_the_schemas_reject_malformed_names(self):
        for version, at in (("trade-doc-recon-1.1.0", ("ruleSet", "checks", 0, "type")),
                            ("trade-doc-presentation-1.1.0", ("documents", 1, "shipmentId")),
                            ("trade-doc-bundle-1.1.0", ("partyChecks", 0, "left", "documentId")),
                            ("trade-doc-bundle-confidence-1.1.0", ("documents", 0, "fields", 0, "field")),
                            # trade-document-review-1.0.0's schema accepts these two, and its producer crashes on them.
                            ("trade-document-review-1.1.0", ("normalization", "ruleSet", "checks", 0, "left", "field")),
                            ("trade-document-review-1.1.0", ("integrity", "partyChecks", 0, "right", "field")),
                            ("trade-doc-extraction-evaluation-1.0.0", ("cases", 1, "discrepancyLabels", 0)),
                            ("trade-doc-field-type-evaluation-1.0.0", ("cases", 1, "discrepancyLabels", 0, "ruleId")),
                            ("trade-doc-page-integrity-evaluation-1.0.0", ("cases", 1, "defectLabels", 0, "documentId"))):
            _, example, entry, inputs, _ = self.rows[version]
            for bad in ([], {}):
                value = put(example["input"], at, bad)
                self.assertFalse(inputs.is_valid(value), (version, at))
                with self.assertRaises(NumericalError):
                    entry(value)

    def test_an_extreme_shipment_date_is_admitted_by_the_rule_schemas(self):
        for version in ("trade-doc-presentation-1.1.0", "trade-document-review-1.1.0"):
            _, example, _, inputs, _ = self.rows[version]
            self.assertIn("9999", json.dumps(example["input"]["documents"]))
            inputs.validate(example["input"])

    def test_forged_outputs_fail_the_schema(self):
        for version, change in (
                ("trade-doc-presentation-1.1.0", lambda o: o.update(presentationStatus="no_discrepancy_detected")),
                ("trade-document-review-1.1.0", lambda o: o.update(exportApproval="approved")),
                ("trade-document-review-1.1.0", lambda o: o.update(componentVersions=["trade-doc-recon-1.0.0"])),
                ("trade-doc-extraction-evaluation-1.0.0", lambda o: o.update(thresholds="passed")),
                ("trade-doc-field-type-evaluation-1.0.0", lambda o: o["model"].update(accuracy="1")),
                ("trade-doc-page-integrity-evaluation-1.0.0", lambda o: o.update(modelVersion="trade-doc-bundle-1.0.0"))):
            forged = deepcopy(self.rows[version][1]["output"])
            change(forged)
            self.assertFalse(self.rows[version][4].is_valid(forged), version)


if __name__ == "__main__":
    unittest.main()
