"""The intelligence Workers (#1605, #1607, #1618, #1619): their own tests, the vectors they share with Python, and the local run."""
import base64
import hashlib
import json
from pathlib import Path
import re
import subprocess
import unittest

from intelligence import ingest_auth

ROOT = Path(__file__).resolve().parents[3]
INTEL = ROOT / "infrastructure" / "cloudflare" / "intelligence"
WORKERS = INTEL / "workers"
MIGRATIONS = ROOT / "platform" / "ci" / "intelligence" / "store" / "migrations"


def load(name):
    return json.loads((WORKERS / "fixtures" / name).read_text(encoding="utf-8"))


class Workers(unittest.TestCase):
    def test_the_worker_tests_pass_and_none_is_skipped(self):
        # Node is a hard requirement here: a skipped run would read as a pass.
        run = subprocess.run(["node", "--test", "--test-reporter=tap", str(WORKERS / "workers.test.ts")], capture_output=True, text=True, timeout=120)
        self.assertEqual(run.returncode, 0, run.stdout[-4000:] + run.stderr[-2000:])
        counts = {name: int(value) for name, value in re.findall(r"^# (tests|pass|skipped|todo) (\d+)$", run.stdout, re.M)}
        self.assertEqual((counts["skipped"], counts["todo"], counts["pass"]), (0, 0, counts["tests"]))
        self.assertGreater(counts["tests"], 90)

    def test_python_gives_every_shared_envelope_the_same_result(self):
        vectors = load("ingest-vectors.v1.json")
        ring = ingest_auth.keyring(*(ingest_auth.Key(**{**key, "secret": base64.b64decode(key["secret"])}) for key in vectors["keys"]))
        verifier = ingest_auth.Verifier(vectors["audience"], ring, None)  # authenticate() never spends a nonce
        for case in vectors["cases"]:
            with self.subTest(case["name"]):
                try:
                    verifier.authenticate(case["envelope"].encode("utf-8"), vectors["payload"].encode("utf-8"), case["now"])
                    outcome = "accepted"
                except ingest_auth.IngestRefused as refused:
                    outcome = refused.reason
                self.assertEqual(outcome, case["expect"])

    def test_the_local_run_is_of_these_exact_files_and_passed(self):
        receipt = load("local-check-receipt.json")
        files = [p for p in WORKERS.iterdir() if p.suffix in {".ts", ".mjs"} and not p.name.endswith(".test.ts")]
        files += [INTEL / n for n in ("isolation.v1.json", "limits.v1.json", "shutdown-fixtures.v1.json", "intel_plan.py")] + list(MIGRATIONS.glob("*.sql"))
        self.assertEqual(receipt["inputs"], {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in files},
                         "a Worker changed: run workers/local_check.mjs and commit the new receipt")
        self.assertTrue(receipt["passed"] and all(receipt["checks"].values()))
        self.assertEqual(len(receipt["checks"]), 10)
        self.assertIn("nothing was provisioned or deployed", receipt["scope"])


if __name__ == "__main__":
    unittest.main()
