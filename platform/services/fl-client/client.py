#!/usr/bin/env python3
"""Public synthetic client simulation; no privacy/proof/transport assurance."""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from pathlib import Path

import numpy as np

# Allow running without installing the coordinator package
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "fl-coordinator"))
from coordinator import (  # noqa: E402
    PrivacyParams, domain_hash, synthetic_financial_risk, train_logreg_step, validated_update,
)

PARTICIPANT_ID = re.compile(r"[A-Za-z0-9._:-]{1,128}")
MODEL_VERSION_HASH = re.compile(r"[0-9a-f]{64}")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--participant-id", required=True)
    parser.add_argument("--seed", type=int, default=0)
    parser.add_argument("--model-version-hash", default="0" * 64)
    parser.add_argument("--simulation", action="store_true", help="public synthetic data only")
    args = parser.parse_args()
    if not args.simulation:
        parser.error("participant-local protected adapter unavailable; use --simulation for public fixtures")
    # Participant-local input checks (#78): refuse before any data is generated or any commitment is printed.
    if PARTICIPANT_ID.fullmatch(args.participant_id) is None:
        parser.error("invalid_participant_id")
    if MODEL_VERSION_HASH.fullmatch(args.model_version_hash) is None:
        parser.error("invalid_model_version_hash")
    if not 0 <= args.seed <= 2**32 - 1:
        parser.error("invalid_simulation_seed")

    rng = np.random.default_rng(args.seed)
    privacy = PrivacyParams()
    x, y = synthetic_financial_risk(n=160, seed=args.seed)
    w = np.zeros(4)
    b = 0.0
    w, b = train_logreg_step(
        x, y, w, b, lr=0.2, clip_norm=privacy.clip_norm, noise_multiplier=privacy.noise_multiplier, rng=rng
    )
    try:
        delta = validated_update(np.concatenate([w, np.array([b])]), dimensions=5)
    except ValueError as error:
        parser.error(str(error))
    # Fixture fingerprint only. No update or seed is sent to a masking service.
    update_commitment = domain_hash("update", delta.tobytes() + args.participant_id.encode())
    dataset_commitment = domain_hash("dataset", x.tobytes() + y.tobytes())

    out = {
        "participant_id": args.participant_id,
        "model_version_hash": args.model_version_hash,
        "update_commitment": update_commitment,
        "dataset_snapshot_commitment": dataset_commitment,
        "clipped": True,
        "dp_applied": False,
        "simulation": True,
        "proof_verified": False,
        "differential_privacy": "unavailable",
        "synthetic_update_bytes": int(delta.size * 8),  # unmasked size metadata only
    }
    print(json.dumps(out, indent=2))


if __name__ == "__main__":
    main()
