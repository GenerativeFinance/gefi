"""Bounded operator-local diagnostic. Artifacts use existing canonical statement bytes."""
import argparse
import copy
from dataclasses import replace
import hashlib
import json
from pathlib import Path
import platform
import resource
import subprocess
import sys
import time

from adapter import Adapter, PIN, PLATFORM, checked_statement, reference_output
from gefi_contracts import VERSION, canonical_statement_digest, validate


def digest(data):
    return hashlib.sha256(data).hexdigest()


def worker(output):
    # Finite CPU ceiling, with a separate wall-clock deadline in the parent.
    resource.setrlimit(resource.RLIMIT_CPU, (290, 300))
    started = time.perf_counter()
    expected = json.loads((PLATFORM / "contracts/v1/golden.json").read_text())["statements"][0]["statement"]
    encoded, statement_hash = checked_statement(expected)
    config = {"relation": "fzknum-1.0.0", "features": 1, "clients": 3,
              "scale": 16, "optimizer": "one_sgd_step", "steps": 1}
    adapter = Adapter(config)
    proof = adapter.prove(expected)
    after_prove = time.perf_counter()
    if not adapter.verify(expected, proof):
        raise RuntimeError("genuine proof rejected")
    after_verify = time.perf_counter()
    outcomes = {"genuine_positive": True}
    for name, data in [("flipped_proof", bytes([proof.result.proof[0] ^ 1]) + proof.result.proof[1:]),
                       ("forged_zero_proof", bytes(128)), ("malformed_points", b"\xff" * 128),
                       ("truncated_proof", proof.result.proof[:-1]),
                       ("oversized_proof", proof.result.proof + b"\0")]:
        outcomes[name] = not adapter.verify(expected, replace(proof, result=replace(proof.result, proof=data)))
    outcomes["wrong_output"] = not adapter.verify(expected, replace(proof, result=replace(proof.result, output=10)))
    outcomes["wrong_key_policy"] = not adapter.verify(expected, replace(proof, key_id="0" * 64))
    outcomes["wrong_parameters_policy"] = not adapter.verify(expected, replace(proof, parameters_id="0" * 64))
    changed = copy.deepcopy(expected); changed["clients"][0]["count"] = 2
    changed["output"] = str(reference_output(changed))
    outcomes["wrong_statement_with_recomputed_hash"] = not adapter.verify(changed, replace(proof, statement_hash=canonical_statement_digest(changed)))
    if not all(outcomes.values()):
        raise RuntimeError("required genuine-proof negative case failed")
    # Cryptographic re-verification is repeatable. Never pretend it is durable replay protection.
    replay = adapter.verify(expected, proof)
    output.mkdir(parents=True, exist_ok=False, mode=0o700)
    (output / "proof.bin").write_bytes(proof.result.proof)
    (output / "statement.bin").write_bytes(encoded)
    (output / "statement.json").write_text(json.dumps(expected, indent=2) + "\n")
    revision = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=PLATFORM, text=True).strip()
    evidence = validate("Evidence", {"schemaVersion": VERSION, "runId": "s04-fzknum-public-fixture",
        "sourceRevision": revision, "status": "passed",
        "reason": "Real pinned BN254 Groth16 public synthetic arithmetic fixture and tampering checks. Local research setup only; no private-training, durable replay or full-workload claim. The separate verifier-v2 service supplies broker-authorized context and numeric_statement_only/applicationBinding:not_proven receipts."})
    (output / "evidence.json").write_text(json.dumps(evidence, indent=2) + "\n")
    rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    measurement = {"upstreamRevision": PIN["revision"], "gefiRevision": revision,
        "dirty": bool(subprocess.check_output(["git", "status", "--porcelain"], cwd=PLATFORM)),
        "platform": platform.platform(), "machine": platform.machine(), "python": sys.version,
        "relation": "fzknum-1.0.0", "output": "9", "keyId": proof.key_id,
        "parametersId": proof.parameters_id, "keyPersistence": "not exported by upstream binding",
        "statementHash": statement_hash, "proofSha256": digest(proof.result.proof),
        "statementBytesSha256": digest(encoded), "proofBytes": len(proof.result.proof),
        "statementBytes": len(encoded), "verifyingKeyBytes": None, "provingParametersBytes": None,
        "keySizeReason": "upstream session exposes digests but no key serialization; size not measured",
        "setupAndProveSeconds": after_prove - started,
        "nativeWitnessSeconds": proof.result.witness_seconds, "nativeProvingSeconds": proof.result.proving_seconds,
        "verifySeconds": after_verify - after_prove,
        "peakResidentBytes": rss if sys.platform == "darwin" else rss * 1024,
        "repetitions": 1, "networkBytes": None, "networkReason": "local native FFI; no network pilot",
        "outcomes": outcomes, "reverificationOfSameProof": replay,
        "replayAcceptance": "not implemented; Session 01 owns durable acceptance",
        "limits": {"cpuSecondsHard": 300, "parentWallSeconds": 300, "proofBytes": 128, "statementBytes": 92}}
    (output / "measurements.json").write_text(json.dumps(measurement, indent=2) + "\n")
    print(json.dumps({"output": "9", "proofSha256": measurement["proofSha256"], "outcomes": outcomes}))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--worker", action="store_true", help=argparse.SUPPRESS)
    args = parser.parse_args()
    if args.worker:
        worker(args.output.resolve())
    else:
        subprocess.run([sys.executable, str(Path(__file__).resolve()), "--output", str(args.output.resolve()), "--worker"],
                       check=True, timeout=300)


if __name__ == "__main__":
    main()
