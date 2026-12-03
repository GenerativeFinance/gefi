import copy
from dataclasses import replace
import json
from pathlib import Path
import sys
import unittest
from jsonschema import ValidationError

sys.path.insert(0, str(Path(__file__).resolve().parent))
from adapter import Adapter, CAPABILITY, CapabilityUnavailable, PLATFORM, capability, checked_statement, reference_output
from gefi_contracts import canonical_statement_digest

CONFIG = {"relation": "fzknum-1.0.0", "features": 1, "clients": 3,
          "scale": 16, "optimizer": "one_sgd_step", "steps": 1}
GOLDEN = json.loads((PLATFORM / "contracts/v1/golden.json").read_text())["statements"][0]


class CapabilityTests(unittest.TestCase):
    def test_query_does_not_create_backend(self):
        self.assertEqual(capability()["encoding"]["statementBytes"], 92)
        self.assertIsNone(Adapter(CONFIG)._session)
        result = capability(); result["relation"] = "other"
        self.assertEqual(CAPABILITY["relation"], "fzknum-1.0.0")

    def test_unsupported_configuration_rejected_before_setup(self):
        for field, value in [("features", 2), ("features", True), ("clients", 3.0),
                             ("clients", 4), ("scale", 32), ("optimizer", "adam"),
                             ("relation", "full_financial_model"), ("steps", 2)]:
            with self.subTest(field=field, value=value), self.assertRaises(CapabilityUnavailable):
                Adapter({**CONFIG, field: value})
        with self.assertRaises(CapabilityUnavailable):
            Adapter({**CONFIG, "untrustedKey": "caller-key"})

    def test_golden_canonical_bytes_and_independent_math(self):
        data, digest = checked_statement(GOLDEN["statement"])
        self.assertEqual(data.hex(), GOLDEN["bytesHex"])
        self.assertEqual(digest, GOLDEN["sha256"])
        self.assertEqual(reference_output(GOLDEN["statement"]), 9)

    def test_bad_statement_rejected_before_key_allocation(self):
        for field, value in [("output", "10"), ("weight", "33"), ("weight", "01"),
                             ("weight", float("nan")), ("relation", "other")]:
            adapter = Adapter(CONFIG)
            with self.subTest(field=field, value=value), self.assertRaises((ValueError, ValidationError)):
                adapter.prove({**GOLDEN["statement"], field: value})
            self.assertIsNone(adapter._session)
        adapter = Adapter(CONFIG)
        with self.assertRaises((ValueError, ValidationError)):
            adapter.prove({**GOLDEN["statement"], "clients": [GOLDEN["statement"]["clients"][0]] * 10000})
        self.assertIsNone(adapter._session)


class RequiredNativeProofTests(unittest.TestCase):
    """Required real backend: missing wheel is a failure, never a skip/mock pass."""
    @classmethod
    def setUpClass(cls):
        cls.adapter = Adapter(CONFIG)
        cls.statement = copy.deepcopy(GOLDEN["statement"])
        cls.artifact = cls.adapter.prove(cls.statement)

    def test_real_positive_proof(self):
        self.assertEqual(len(self.artifact.result.proof), 128)
        self.assertTrue(self.adapter.verify(self.statement, self.artifact))

    def test_altered_proof_bytes_rejected(self):
        for data in [b"", b"\0" * 128, b"\xff" * 128,
                     bytes([self.artifact.result.proof[0] ^ 1]) + self.artifact.result.proof[1:],
                     self.artifact.result.proof + b"\0", b"x" * 10000]:
            with self.subTest(size=len(data)):
                altered = replace(self.artifact, result=replace(self.artifact.result, proof=data))
                self.assertFalse(self.adapter.verify(self.statement, altered))

    def test_wrong_output_rejected(self):
        altered = replace(self.artifact, result=replace(self.artifact.result, output=10))
        self.assertFalse(self.adapter.verify(self.statement, altered))

    def test_statement_substitution_rejected_even_with_recomputed_hash(self):
        changed = copy.deepcopy(self.statement)
        changed["clients"][0]["count"] = 2
        changed["output"] = str(reference_output(changed))
        altered = replace(self.artifact, statement_hash=canonical_statement_digest(changed))
        self.assertFalse(self.adapter.verify(changed, altered))

    def test_wrong_key_and_parameters_rejected(self):
        self.assertFalse(self.adapter.verify(self.statement, replace(self.artifact, key_id="0" * 64)))
        self.assertFalse(self.adapter.verify(self.statement, replace(self.artifact, parameters_id="0" * 64)))
        foreign = Adapter(CONFIG)
        foreign.prove(self.statement)
        # Even spoofing our artifact's metadata to another approved local
        # session cannot make proof bytes valid under that session's key.
        altered = replace(self.artifact, key_id=foreign._session.key_id,
                          parameters_id=foreign._session.parameters_id,
                          result=replace(self.artifact.result, key_id=foreign._session.key_id))
        self.assertFalse(foreign.verify(self.statement, altered))

    def test_no_key_after_restart_is_unavailable(self):
        with self.assertRaises(CapabilityUnavailable):
            Adapter(CONFIG).verify(self.statement, self.artifact)

    def test_cryptographic_verification_is_not_replay_acceptance(self):
        # Deliberate limit: repeat cryptographic verification succeeds.
        # Session 01 must enforce durable context/replay admission separately.
        self.assertTrue(self.adapter.verify(self.statement, self.artifact))
        self.assertTrue(self.adapter.verify(self.statement, self.artifact))


if __name__ == "__main__":
    unittest.main()
