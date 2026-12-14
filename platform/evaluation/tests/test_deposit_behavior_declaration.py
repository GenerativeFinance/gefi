from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import unittest

from jsonschema import Draft202012Validator, FormatChecker, ValidationError

from frozen_owner_study import replay
from gefi_quant.cash import NumericalError
from gefi_quant.deposit_behavior import VERSION, deposit_behavior
from gfm_experiments import run_experiment

PLATFORM = Path(__file__).resolve().parents[2]
DECLARATION = PLATFORM / "services/quant-engine/declarations/deposit-behavior-1.0.0.json"


class DepositBehaviorDeclarationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.contract = json.loads(DECLARATION.read_text())
        cls.inputs = Draft202012Validator(cls.contract["inputSchema"], format_checker=FormatChecker())
        cls.outputs = Draft202012Validator(cls.contract["outputSchema"], format_checker=FormatChecker())
        cls.evidence = cls.contract["evidence"]["primary"]
        cls.observations = replay(cls.evidence["profile"])

    def test_binds_exact_producer_and_registered_study(self):
        self.inputs.check_schema(self.inputs.schema)
        self.outputs.check_schema(self.outputs.schema)
        producer = self.contract["producer"]
        self.assertEqual(producer["version"], VERSION)
        self.assertEqual(producer["entry"], f"{deposit_behavior.__module__}.{deposit_behavior.__name__}")
        for item in (producer, *producer["dependencies"], self.evidence["protocol"],
                     self.evidence["inputs"], self.evidence["observations"]):
            with self.subTest(path=item["path"]):
                self.assertEqual(sha256((PLATFORM / item["path"]).read_bytes()).hexdigest(), item["sha256"])

        result = run_experiment("GF-M83")
        self.assertEqual(result["status"], self.evidence["experimentStatus"])
        self.assertEqual(result["protocolSha256"], self.evidence["protocol"]["sha256"])
        self.assertEqual(result["population"], {
            "study": self.evidence["profile"], "inputSha256": self.evidence["inputs"]["sha256"],
            "referenceCases": self.evidence["cases"], "modelExecutions": self.evidence["executions"],
        })

    def test_all_frozen_outcomes_conform_to_supported_domain(self):
        self.assertEqual(len(self.observations), self.evidence["cases"])
        for row in self.observations:
            with self.subTest(case=row["id"]):
                submitted, observed = row["input"], row["observed"]
                self.inputs.validate(submitted)
                if "errorCode" in observed:
                    with self.assertRaises(NumericalError) as rejected:
                        deposit_behavior(submitted)
                    self.assertEqual((rejected.exception.code, rejected.exception.field),
                                     (observed["errorCode"], observed["field"]))
                else:
                    self.outputs.validate(observed)

    def test_exact_large_aggregate_and_unknown_results_survive(self):
        submitted = deepcopy(self.observations[0]["input"])
        snapshot = {"date": submitted["informationCutoff"], "balanceMinor": "9223372036854775807",
                    "surgeMinor": "0"}
        submitted["rateObservations"] = []
        submitted["retentionHorizonsDays"] = [36500]
        submitted["accounts"] = [
            {"id": str(n), "segment": submitted["segments"][0], "openDate": snapshot["date"],
             "exit": None, "snapshots": [snapshot]}
            for n in (1, 2)
        ]
        self.inputs.validate(submitted)
        observed = deposit_behavior(submitted)
        self.outputs.validate(observed)
        segment = observed["segments"][0]
        self.assertEqual(segment["pricingBeta"]["status"], "unavailable")
        self.assertEqual(segment["retention"]["atHorizons"][0]["status"], "beyond_follow_up")
        self.assertEqual(segment["balances"]["allBalancesMinor"],
                         {"reference": "0", "cutoff": "18446744073709551614", "growth": None})
        self.assertEqual(observed["forecastAccuracy"], "not_evaluated_no_holdout")
        self.assertEqual(observed["experimentStatus"], "not_run")

        changed = deepcopy(observed)
        changed["segments"][0]["balances"]["allBalancesMinor"]["cutoff"] = 18446744073709551614
        with self.assertRaises(ValidationError):
            self.outputs.validate(changed)
        changed = {**observed, "forecastAccuracy": "passed"}
        with self.assertRaises(ValidationError):
            self.outputs.validate(changed)

    def test_rejects_proof_success_and_invalid_money_or_dates(self):
        submitted = deepcopy(self.observations[0]["input"])
        blocked = deposit_behavior({**submitted, "requestedAssurance": "proof_required"})
        self.outputs.validate(blocked)
        self.assertEqual(blocked["code"], "UNSUPPORTED_CAPABILITY")
        with self.assertRaises(ValidationError):
            self.outputs.validate({**blocked, "code": "VERIFIED"})
        with self.assertRaises(ValidationError):
            self.inputs.validate({**submitted, "informationCutoff": "2025-02-29"})
        submitted["accounts"][0]["snapshots"][0]["balanceMinor"] = 500
        with self.assertRaises(ValidationError):
            self.inputs.validate(submitted)
