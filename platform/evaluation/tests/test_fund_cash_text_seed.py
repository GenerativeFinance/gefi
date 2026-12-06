"""Check the lossless GF-M39 seed boundary against the original generator."""

from hashlib import sha256
import json
from pathlib import Path
import unittest

from jsonschema import Draft202012Validator, ValidationError

from frozen_owner_study import replay
from gefi_quant.cash import NumericalError
from gefi_quant.fund_cash_dispersion import fund_cash_dispersion
from gefi_quant.fund_cash_dispersion_text_seed import VERSION, fund_cash_dispersion_text_seed

ENGINE = Path(__file__).resolve().parents[2] / "services/quant-engine"
DECLARATION = json.loads((ENGINE / "declarations" / f"{VERSION}.json").read_text())


class FundCashTextSeedTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.inputs = Draft202012Validator(DECLARATION["inputSchema"])
        cls.outputs = Draft202012Validator(DECLARATION["outputSchema"])
        cls.inputs.check_schema(cls.inputs.schema)
        cls.outputs.check_schema(cls.outputs.schema)
        cls.rows = replay(DECLARATION["referenceStudy"]["id"])
        cls.base = cls.rows[0]["input"]

    def compare_with_legacy(self, supplied, seed):
        request = {**supplied, "timing": {**supplied["timing"], "seed": str(seed)}}
        self.inputs.validate(request)
        actual = fund_cash_dispersion_text_seed(request)
        self.outputs.validate(actual)
        legacy = fund_cash_dispersion({**supplied, "timing": {**supplied["timing"], "seed": seed}})
        wire_sha = sha256(json.dumps(request, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
        self.assertNotEqual(wire_sha, legacy["configurationSha256"])
        self.assertEqual(actual, {**legacy, "modelVersion": VERSION, "configurationSha256": wire_sha,
                                  "generator": {**legacy["generator"], "seed": str(seed)}})
        return wire_sha

    def test_exact_boundaries_keep_the_original_generator_behavior(self):
        seeds = [0, 2**53 - 1, 2**53, 2**53 + 1, 2**63 - 1]
        self.assertEqual(len({self.compare_with_legacy(self.base, seed) for seed in seeds}), len(seeds))

    def test_archived_evidence_is_unchanged_and_remains_attributed_to_v1(self):
        study = DECLARATION["referenceStudy"]
        for record in (*DECLARATION["implementation"], DECLARATION["previousDeclaration"],
                       study["inputs"], study["observations"]):
            with self.subTest(path=record["path"]):
                self.assertEqual(sha256((ENGINE / record["path"]).read_bytes()).hexdigest(), record["sha256"])
        self.assertEqual(len(self.rows), 8)
        for row in self.rows:
            if "errorCode" not in row["observed"]:
                self.assertEqual(row["observed"]["modelVersion"], study["producerVersion"])
                self.compare_with_legacy(row["input"], row["input"]["timing"]["seed"])

    def test_invalid_seed_forms_and_unsupported_proof_are_explicit(self):
        for seed in (2**53 + 1, "", "01", "-1", "1e3", "1\n", " 1", "9223372036854775808"):
            with self.subTest(seed=seed):
                request = {**self.base, "timing": {**self.base["timing"], "seed": seed}}
                with self.assertRaises(NumericalError) as error:
                    fund_cash_dispersion_text_seed(request)
                self.assertEqual(error.exception.field, "timing.seed")
        proof = {**self.base, "timing": {**self.base["timing"], "seed": "9223372036854775807"},
                 "requestedAssurance": "proof_required"}
        blocked = fund_cash_dispersion_text_seed(proof)
        self.outputs.validate(blocked)
        self.assertEqual((blocked["computationStatus"], blocked["code"]), ("blocked", "UNSUPPORTED_CAPABILITY"))
        self.assertNotIn("generator", blocked)
        numeric = {**self.base, "timing": {**self.base["timing"], "seed": 1}}
        with self.assertRaises(ValidationError):
            self.inputs.validate(numeric)
