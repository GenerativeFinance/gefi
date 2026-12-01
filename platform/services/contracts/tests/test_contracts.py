import json
import importlib.util
import tempfile
from pathlib import Path
import unittest
from jsonschema.exceptions import ValidationError
from gefi_contracts import CONTRACT_DIR, validate, canonical_statement_bytes, canonical_statement_digest, round_even_i64, quantize_fzknum


class Contracts(unittest.TestCase):
    def test_shared_fixtures(self):
        fixtures = json.loads((CONTRACT_DIR / "fixtures.json").read_text())
        for f in fixtures:
            with self.subTest(f["name"]):
                if f["valid"]:
                    value = validate(f["schema"], f["value"])
                    self.assertEqual(validate(f["schema"], json.loads(json.dumps(value))), value)
                else:
                    with self.assertRaises(ValidationError):
                        validate(f["schema"], f["value"])
        print("python: %d shared fixtures passed" % len(fixtures))

    def test_golden(self):
        golden = json.loads((CONTRACT_DIR / "golden.json").read_text())
        for v in golden["statements"]:
            self.assertEqual(canonical_statement_bytes(v["statement"]).hex(), v["bytesHex"])
            self.assertEqual(canonical_statement_digest(v["statement"]), v["sha256"])
            print("python canonical sha256=" + v["sha256"])
        for v in golden["rounding"]:
            self.assertEqual(round_even_i64(v["numerator"], v["denominator"]), v["result"])
        for v in golden["roundingRejected"]:
            with self.assertRaises(Exception):
                round_even_i64(v["numerator"], v["denominator"])

        for v in golden["quantization"]:
            self.assertEqual(quantize_fzknum(v["numerator"], v["denominator"]), v["result"])
        for v in golden["quantizationRejected"]:
            with self.assertRaises((ValueError, ValidationError)):
                quantize_fzknum(v["numerator"], v["denominator"])

    def test_prover_emits_contract_manifest(self):
        spec = importlib.util.spec_from_file_location("prover", CONTRACT_DIR.parents[1] / "services" / "zk-prover" / "prove.py")
        prover = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(prover)
        with tempfile.TemporaryDirectory() as out:
            for artifact in [prover.prove_client_update("a" * 64, "b" * 64, 1.0, Path(out)), prover.prove_aggregation("round-1", "b" * 64, 3, Path(out), "a" * 64)]:
                validate("ProofManifest", artifact)
                self.assertEqual(artifact["prover"], "deterministic_stub")
                local = Path(out) / artifact["proofUri"].split("/")[-1]
                self.assertEqual(json.loads(local.read_text()), artifact)


if __name__ == "__main__":
    unittest.main()
