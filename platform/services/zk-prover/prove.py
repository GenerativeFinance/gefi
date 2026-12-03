"""Operator-local prover boundary: genuine bounded FZKML research or explicit simulation.

The client-update/aggregate helpers below emit only v1 deterministic_stub fixture
manifests for contract compatibility. Their CLI requires --simulation; neither
helper performs EZKL, ZK verification or production acceptance.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import re
import subprocess
import sys
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "services" / "contracts"))
from gefi_contracts import VERSION, validate  # noqa: E402

DEFAULT_CLIENT_OUT = ROOT / "circuits" / "client-update" / "artifacts"
DEFAULT_AGG_OUT = ROOT / "circuits" / "aggregate" / "artifacts"


def domain_hash(label: str, *parts: bytes) -> str:
    h = hashlib.sha256()
    h.update(b"gefi/v0/")
    h.update(label.encode())
    for p in parts:
        h.update(p)
    return h.hexdigest()


def _hash_input(value: str) -> None:
    if type(value) is not str or not re.fullmatch(r"[0-9a-f]{64}", value):
        raise ValueError("expected_64_lowercase_hex")


def prove_client_update(
    model_version_hash: str,
    update_commitment: str,
    clip_norm: float,
    out_dir: Path,
) -> dict:
    """Legacy explicit synthetic manifest helper, not a genuine prover."""
    _hash_input(model_version_hash)
    _hash_input(update_commitment)
    if (type(clip_norm) not in (int, float) or not 0 < clip_norm <= 1e9
            or not math.isfinite(clip_norm)):
        raise ValueError("invalid_simulation_clip_norm")
    public = domain_hash(
        "client-public",
        model_version_hash.encode(),
        update_commitment.encode(),
        f"{clip_norm:.6f}".encode(),
    )
    proof_path = out_dir / f"client-{public[:16]}.proof.json"
    artifact = validate("ProofManifest", {
        "schemaVersion": VERSION,
        "prover": "deterministic_stub",
        "kind": "client_update",
        "proofUri": f"r2://gefi-proofs/client/{public[:8]}/{proof_path.name}",
        "publicInputsHash": public,
        "modelVersionHash": model_version_hash,
        "commitment": update_commitment,
        "sequence": "0",
    })
    out_dir.mkdir(parents=True, exist_ok=True)
    proof_path.write_text(json.dumps(artifact, indent=2), encoding="utf-8")
    return artifact



def prove_aggregation(
    round_id: str,
    aggregate_commitment: str,
    cohort_size: int,
    out_dir: Path,
    model_version_hash: str,
) -> dict:
    """Legacy synthetic aggregation manifest; does not aggregate or prove."""
    _hash_input(model_version_hash)
    _hash_input(aggregate_commitment)
    if type(cohort_size) is not int or not 1 <= cohort_size <= 64:
        raise ValueError("invalid_simulation_cohort")
    if type(round_id) is not str or not re.fullmatch(r"[A-Za-z0-9_.:-]{1,128}", round_id):
        raise ValueError("invalid_simulation_round_id")
    public = domain_hash(
        "agg-public",
        round_id.encode(),
        aggregate_commitment.encode(),
        str(cohort_size).encode(),
    )
    proof_path = out_dir / f"agg-{public[:16]}.proof.json"
    artifact = validate("ProofManifest", {
        "schemaVersion": VERSION,
        "prover": "deterministic_stub",
        "kind": "aggregation",
        "proofUri": f"r2://gefi-proofs/agg/{public[:8]}/{proof_path.name}",
        "publicInputsHash": public,
        "modelVersionHash": model_version_hash,
        "commitment": aggregate_commitment,
        "sequence": "0",
    })
    out_dir.mkdir(parents=True, exist_ok=True)
    proof_path.write_text(json.dumps(artifact, indent=2), encoding="utf-8")
    return artifact



def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="cmd", required=True)

    c = sub.add_parser("client-update")
    c.add_argument("--simulation", action="store_true", help="public synthetic manifest only; no proof")
    c.add_argument("--model-hash", required=True)
    c.add_argument("--update-commitment", required=True)
    c.add_argument("--clip-norm", type=float, default=1.0)
    c.add_argument("--out", type=Path, default=DEFAULT_CLIENT_OUT)

    a = sub.add_parser("aggregate")
    a.add_argument("--simulation", action="store_true", help="public synthetic manifest only; no proof")
    a.add_argument("--model-hash", required=True)
    a.add_argument("--round-id", required=True)
    a.add_argument("--aggregate-commitment", required=True)
    a.add_argument("--cohort-size", type=int, required=True)
    a.add_argument("--out", type=Path, default=DEFAULT_AGG_OUT)

    sub.add_parser("capabilities", help="query the pinned research relation without native setup")
    f = sub.add_parser("fzknum-fixture", help="genuine fixed PUBLIC scalar research fixture; no production acceptance")
    f.add_argument("--out", type=Path, required=True)
    f.add_argument("--relation", default="fzknum-1.0.0")
    f.add_argument("--features", type=int, default=1)
    f.add_argument("--clients", type=int, default=3)
    f.add_argument("--scale", type=int, default=16)
    f.add_argument("--optimizer", default="one_sgd_step")
    f.add_argument("--steps", type=int, default=1)

    args = parser.parse_args()
    if args.cmd in ("capabilities", "fzknum-fixture"):
        here = Path(__file__).resolve().parent / "fzkml"
        sys.path.insert(0, str(here))
        from adapter import capability
        if args.cmd == "capabilities":
            print(json.dumps(capability(), indent=2))
            return
        config = {key: getattr(args, key) for key in ("relation", "features", "clients", "scale", "optimizer", "steps")}
        try:
            capability(config)  # before spawning expensive native work or writing artifacts
            if args.out.exists():
                raise ValueError("research_output_directory_must_be_new")
            subprocess.run([sys.executable, str(here / "run_fixture.py"), "--output", str(args.out.resolve())], check=True, timeout=310)
        except (ValueError, subprocess.CalledProcessError, subprocess.TimeoutExpired) as exc:
            parser.error(f"genuine_research_fixture_unavailable: {exc}")
        return
    if not args.simulation:
        parser.error("genuine_client_or_aggregation_proof_unavailable; use fzknum-fixture for the supported research relation, or --simulation for public fixture metadata")
    try:
        if args.cmd == "client-update":
            result = prove_client_update(args.model_hash, args.update_commitment, args.clip_norm, Path(args.out))
        else:
            result = prove_aggregation(args.round_id, args.aggregate_commitment, args.cohort_size, Path(args.out), args.model_hash)
    except ValueError as exc:
        parser.error(str(exc))
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
