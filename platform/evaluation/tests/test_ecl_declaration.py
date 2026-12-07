from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import unittest

from jsonschema import Draft202012Validator, FormatChecker, ValidationError

from frozen_owner_study import replay
from gefi_quant.cash import NumericalError
from gefi_quant.ecl import VERSION, ecl
from gfm_experiments import run_experiment

PLATFORM = Path(__file__).resolve().parents[2]
DECLARATION = PLATFORM / "services/quant-engine/declarations/ecl-1.0.0.json"


class EclDeclarationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.contract = json.loads(DECLARATION.read_text())
        cls.inputs = Draft202012Validator(cls.contract["inputSchema"], format_checker=FormatChecker())
        cls.outputs = Draft202012Validator(cls.contract["outputSchema"], format_checker=FormatChecker())
        cls.study = cls.contract["evidence"]["primary"]
        cls.rows = replay(cls.study["profile"])

    def test_pins_original_producer_and_registered_population(self):
        self.inputs.check_schema(self.inputs.schema)
        self.outputs.check_schema(self.outputs.schema)
        producer = self.contract["producer"]
        self.assertEqual(producer["version"], VERSION)
        self.assertEqual(producer["entry"], f"{ecl.__module__}.{ecl.__name__}")
        for item in (producer, *producer["dependencies"], self.study["protocol"],
                     self.study["inputs"], self.study["observations"]):
            with self.subTest(path=item["path"]):
                self.assertEqual(sha256((PLATFORM / item["path"]).read_bytes()).hexdigest(), item["sha256"])
        report = run_experiment("GF-M81")
        self.assertEqual(report["status"], self.study["experimentStatus"])
        self.assertEqual(report["protocolSha256"], self.study["protocol"]["sha256"])
        self.assertEqual(report["population"], {
            "study": self.study["profile"], "inputSha256": self.study["inputs"]["sha256"],
            "referenceCases": self.study["cases"], "modelExecutions": self.study["executions"],
        })

    def test_frozen_outputs_replay_with_their_original_framework(self):
        self.assertEqual(len(self.rows), self.study["cases"])
        for row in self.rows:
            with self.subTest(case=row["id"]):
                submitted, observed = row["input"], row["observed"]
                if "errorCode" in observed:
                    with self.assertRaises(NumericalError) as rejected:
                        ecl(submitted)
                    self.assertEqual((rejected.exception.code, rejected.exception.field),
                                     (observed["errorCode"], observed["field"]))
                else:
                    self.inputs.validate(submitted)
                    self.outputs.validate(observed)

    def test_crossed_framework_policies_and_fabricated_stage_are_rejected(self):
        good = {
            row["input"]["framework"]: row["input"] for row in self.rows
            if row["observed"].get("computationStatus") == "computed"
        }
        for framework, other in (("cecl", "ifrs9"), ("ifrs9", "cecl")):
            with self.subTest(framework=framework):
                submitted = {**good[framework], "policy": good[other]["policy"]}
                with self.assertRaises(ValidationError):
                    self.inputs.validate(submitted)
                with self.assertRaisesRegex(NumericalError, "INPUT_FIELDS"):
                    ecl(submitted)

        cecl = ecl(good["cecl"])
        self.assertIsNone(cecl["stageAllowancesMinor"])
        self.assertIsNone(cecl["exposures"][0]["stage"])
        cecl["exposures"][0]["stage"] = 1
        with self.assertRaises(ValidationError):
            self.outputs.validate(cecl)

    def test_large_posted_amount_and_proof_boundary(self):
        submitted = deepcopy(next(row["input"] for row in self.rows
                                  if row["input"]["framework"] == "cecl"
                                  and row["observed"].get("computationStatus") == "computed"))
        exposure = {
            "id": "large", "eadMinor": ["9007199254740993"], "eirPpm": 0,
            "marginalPd": {"base": ["1"]}, "lgd": {"base": ["1"]},
        }
        submitted.update(exposures=[exposure], scenarios=[{"id": "base", "weight": "1"}],
                         priorAllowances=[])
        self.inputs.validate(submitted)
        observed = ecl(submitted)
        self.outputs.validate(observed)
        self.assertEqual(observed["allowanceMinor"], "9007199254740993")
        self.assertEqual(observed["bridge"]["residualMinor"], "0")
        self.assertEqual(observed["postingRoundingResidual"], {"numerator": "0", "denominator": "1"})

        blocked = ecl({**submitted, "requestedAssurance": "proof_required"})
        self.outputs.validate(blocked)
        self.assertEqual(blocked["code"], "UNSUPPORTED_CAPABILITY")
        with self.assertRaises(ValidationError):
            self.outputs.validate({**blocked, "allowanceMinor": "0"})
