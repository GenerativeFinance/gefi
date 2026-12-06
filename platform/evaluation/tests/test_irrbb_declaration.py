"""Validate the GF-M82 producer declaration against both retained populations."""

from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import unittest

from jsonschema import Draft202012Validator, ValidationError

from gfm_experiments import run_experiment
from irrbb_nmd_admission import run_irrbb_nmd_reference
from reference_study import replay
from gefi_quant.cash import NumericalError
from gefi_quant.irrbb import VERSION, irrbb

PLATFORM = Path(__file__).resolve().parents[2]
DECLARATION = PLATFORM / "services/quant-engine/declarations/irrbb-1.0.0.json"


class IrrbbDeclarationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.declaration = json.loads(DECLARATION.read_text())
        cls.inputs = Draft202012Validator(cls.declaration["inputSchema"])
        cls.outputs = Draft202012Validator(cls.declaration["outputSchema"])

    def test_binds_exact_producer_protocol_and_separate_reference_evidence(self):
        self.inputs.check_schema(self.inputs.schema)
        self.outputs.check_schema(self.outputs.schema)
        producer = self.declaration["producer"]
        self.assertEqual(producer["version"], VERSION)
        self.assertEqual(producer["entry"], f"{irrbb.__module__}.{irrbb.__name__}")
        primary, supplement = (self.declaration["evidence"][key] for key in ("primary", "supplemental"))
        for item in (
            producer, *producer["dependencies"], primary["protocol"],
            primary["inputs"], primary["observations"], supplement["inputs"],
            supplement["observations"], supplement["differences"],
        ):
            with self.subTest(path=item["path"]):
                self.assertEqual(sha256((PLATFORM / item["path"]).read_bytes()).hexdigest(), item["sha256"])

        experiment = run_experiment("GF-M82")
        self.assertEqual(experiment["status"], primary["experimentStatus"])
        self.assertEqual(experiment["protocolSha256"], primary["protocol"]["sha256"])
        self.assertEqual(experiment["population"], {
            "study": primary["profile"], "inputSha256": primary["inputs"]["sha256"],
            "referenceCases": primary["cases"], "modelExecutions": primary["executions"],
        })
        report = run_irrbb_nmd_reference()
        self.assertEqual(report["profile"], supplement["profile"])
        self.assertNotEqual(report["profile"], experiment["population"]["study"])
        self.assertEqual(report["archived_differences_sha256"], supplement["differences"]["sha256"])
        self.assertEqual((report["status"], report["experiment_status"]),
                         (supplement["referenceStatus"], supplement["experimentStatus"]))
        self.assertEqual(len(report["observations"]), supplement["cases"])
        for name, key in (
            ("exact-numeric-comparisons", "numericComparisons"),
            ("exact-structural-comparisons", "structuralComparisons"),
        ):
            metric = report["metrics"][name]
            self.assertEqual((metric["matched"], metric["denominator"]), (supplement[key], supplement[key]))

    def test_frozen_cases_obey_the_supported_domain_and_controlled_rejections(self):
        for study in self.declaration["evidence"].values():
            rows = replay(study["profile"])
            self.assertEqual(len(rows), study["cases"])
            for row in rows:
                with self.subTest(profile=study["profile"], case=row["id"]):
                    supplied, observed = row["input"], row["observed"]
                    if "errorCode" in observed:
                        with self.assertRaises(NumericalError) as rejected:
                            irrbb(supplied)
                        self.assertEqual((rejected.exception.code, rejected.exception.field),
                                         (observed["errorCode"], observed["field"]))
                    else:
                        self.inputs.validate(supplied)
                        self.outputs.validate(observed)

    def test_exact_money_and_unavailable_status_survive_the_model_boundary(self):
        sample = replay(self.declaration["evidence"]["primary"]["profile"])[0]["input"]
        usd = irrbb(sample)
        supplied = {**sample, "currency": "JPY", "minorDigits": 0}
        self.inputs.validate(supplied)
        jpy = irrbb(supplied)
        self.outputs.validate(jpy)
        self.assertEqual((jpy["currency"], jpy["minorDigits"]), ("JPY", 0))
        self.assertEqual(jpy["results"], usd["results"])
        self.assertEqual(jpy["supervisoryOutlierTest"], "not_evaluated")
        self.assertEqual(jpy["sourceIdentityStatus"], "caller_declared_not_registry_verified")

        invalid = deepcopy(supplied)
        invalid["instruments"][0]["notionalMinor"] = 100
        with self.assertRaises(ValidationError):
            self.inputs.validate(invalid)
        with self.assertRaises(ValidationError):
            self.outputs.validate({**jpy, "supervisoryOutlierTest": "passed"})

        blocked = irrbb({**supplied, "requestedAssurance": "proof_required"})
        self.outputs.validate(blocked)
        self.assertEqual((blocked["computationStatus"], blocked["code"]), ("blocked", "UNSUPPORTED_CAPABILITY"))
        self.assertNotIn("results", blocked)
