"""Send the fixture failure classes to the real Rust aggregation boundary (#1645).

    cargo build --locked --release --manifest-path platform/services/secure-aggregation/Cargo.toml
    python3 platform/ci/financial-oracle/federation/rust_boundary.py --binary <target>/release/gefi-secagg --out <file.json>

Opt-in and local: it starts the binary on 127.0.0.1 only, sends synthetic
requests, stops it and writes an evidence record. It is not part of the unit
suite, because the hosted Python lane does not build Rust. It checks failure
behaviour only: `/v1/secagg/aggregate` has no authorized numerical backend, so
even a well-formed request must return 503 with ok:false and cohort 0. Exit code
is non-zero when any observation differs from the table below.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
SOURCE = ROOT / "platform/services/secure-aggregation/src/main.rs"
MODEL = hashlib.sha256(b"gefi.oracle.synthetic-model.v1").hexdigest()


def body(**overrides) -> dict:
    request = {"round_id": "synthetic-round-0002", "model_version_hash": MODEL,
               "masked_updates_hex": ["0a0b", "0c0d", "0e0f"], "min_cohort_size": 3}
    request.update(overrides)
    return request


# (case, path, payload, expected HTTP status, expected error code)
CASES = (
    ("non-hex-share", "/v1/secagg/aggregate", body(masked_updates_hex=["0a0b", "zz0d", "0e0f"]), 422, "invalid_update_encoding"),
    ("odd-length-share", "/v1/secagg/aggregate", body(masked_updates_hex=["0a0b", "0c0", "0e0f"]), 422, "invalid_update_size"),
    ("empty-share", "/v1/secagg/aggregate", body(masked_updates_hex=["0a0b", "", "0e0f"]), 422, "invalid_update_size"),
    ("dimension-mismatch", "/v1/secagg/aggregate", body(masked_updates_hex=["0a0b", "0c0d0e", "0e0f"]), 422, "dimension_mismatch"),
    ("oversized-share", "/v1/secagg/aggregate", body(masked_updates_hex=["00" * 4097] * 3), 422, "invalid_update_size"),
    ("participant-dropout-below-cohort", "/v1/secagg/aggregate", body(masked_updates_hex=["0a0b", "0c0d"]), 422, "cohort_too_small"),
    ("zero-cohort", "/v1/secagg/aggregate", body(min_cohort_size=0), 422, "invalid_cohort_bounds"),
    ("bad-round-id", "/v1/secagg/aggregate", body(round_id="round 2; drop"), 422, "invalid_round_id"),
    ("uppercase-model-hash", "/v1/secagg/aggregate", body(model_version_hash=MODEL.upper()), 422, "invalid_model_version_hash"),
    ("unknown-field-proof-claim", "/v1/secagg/aggregate", body(proof_verified=True), 422, "invalid_payload"),
    # Replay at this boundary: identical entries have no participant identity to bind, so they are
    # never distinguished as a replay; they are also never accepted (503, cohort 0).
    ("duplicate-entries", "/v1/secagg/aggregate", body(masked_updates_hex=["0a0b", "0a0b", "0a0b"]), 503, "authorized_numerical_aggregation_unavailable"),
    ("well-formed-still-unavailable", "/v1/secagg/aggregate", body(), 503, "authorized_numerical_aggregation_unavailable"),
    ("central-masking-refused", "/v1/secagg/mask", {"update": [1, 2], "seed": "00"}, 410, "participant_local_masking_required"),
)


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def post(url: str, payload: dict) -> tuple[int, dict]:
    request = urllib.request.Request(url, data=json.dumps(payload).encode(), headers={"content-type": "application/json"})
    try:
        with urllib.request.urlopen(request, timeout=10) as response:
            return response.status, json.loads(response.read())
    except urllib.error.HTTPError as error:
        return error.code, json.loads(error.read())


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--binary", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args(argv)
    port = free_port()
    process = subprocess.Popen([str(args.binary)], env={"SECAGG_BIND": f"127.0.0.1:{port}"},
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    observations, mismatches = [], 0
    try:
        base = f"http://127.0.0.1:{port}"
        for _ in range(100):
            try:
                urllib.request.urlopen(base + "/health", timeout=1).read()
                break
            except OSError:
                time.sleep(0.05)
        else:
            raise SystemExit("binary did not become reachable on loopback")
        for name, path, payload, status, code in CASES:
            observed_status, observed = post(base + path, payload)
            match = (observed_status == status and observed.get("error") == code and observed.get("ok") is False
                     and observed.get("cohort_size") == 0 and observed.get("aggregate_commitment") is None)
            mismatches += not match
            observations.append({"case": name, "expected": {"status": status, "error": code},
                                 "observed": {"status": observed_status, "body": observed}, "match": match})
    finally:
        process.terminate()
        process.wait(timeout=10)
    revision = subprocess.run(["git", "rev-parse", "HEAD"], cwd=ROOT, capture_output=True, text=True).stdout.strip()
    record = {"contract": "gefi.oracle.secagg-boundary-observation.v1", "revision": revision,
              "source": {"path": "platform/services/secure-aggregation/src/main.rs", "sha256": sha256(SOURCE)},
              "binary_sha256": sha256(args.binary), "bind": "127.0.0.1 (ephemeral port)", "data_scope": "public_synthetic",
              "cases": observations, "mismatches": mismatches,
              "meaning": "failure-envelope behaviour only; no numerical aggregation, proof or privacy property is exercised"}
    args.out.write_text(json.dumps(record, indent=1, sort_keys=True) + "\n")
    print(f"{len(CASES) - mismatches}/{len(CASES)} cases matched; evidence written to {args.out}")
    return 1 if mismatches else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
