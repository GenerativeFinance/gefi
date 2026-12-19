"""Public synthetic, single-process FL simulation.

No privacy guarantee, participant isolation or genuine proof is supplied here.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
from dataclasses import asdict, dataclass
from typing import Dict, List, Tuple

import numpy as np

PROTOCOL_VERSION = "gefi-fl-v0.1"


def simulation_mechanism() -> Dict:
    """Describe the executed public fixture; this does not authorize release."""
    return {
        "profile": "public-seeded-participant-gradient-simulation-v1",
        "data_scope": "public_synthetic",
        "participant_gradient": "mean_of_example_gradients_with_joint_weight_bias_l2_clip",
        "clipping_norm_offset": 1e-12,
        "perturbation": "participant_local_seeded_numpy_normal_after_clipping",
        "randomness": "single_shared_public_seeded_generator_masks_then_participant_noise",
        "aggregation": "equal_client_mean_of_model_deltas",
        "sample_weighted": False,
        "masking": "single_process_centered_masks_cancel_in_mean",
        "accountant_profile_executed": False,
        "epsilon_spent": None,
        "production_release": "blocked_sampler_unavailable",
    }


@dataclass
class PrivacyParams:
    clip_norm: float = 1.0
    noise_multiplier: float = 1.1
    sampling_rate: float = 1.0
    round_number: int = 0
    delta: float = 1e-5
    epsilon_spent: float | None = None
    epsilon_total: float = 4.0
    accountant_version: str | None = None


def domain_hash(label: str, payload: bytes) -> str:
    h = hashlib.sha256()
    h.update(b"gefi/v0/" + label.encode())
    h.update(payload)
    return h.hexdigest()


def synthetic_financial_risk(n: int = 200, seed: int = 0) -> Tuple[np.ndarray, np.ndarray]:
    rng = np.random.default_rng(seed)
    # Features: leverage, income_stability, delinquency_rate, utilization
    x = rng.normal(size=(n, 4))
    logits = 0.8 * x[:, 0] - 0.6 * x[:, 1] + 0.5 * x[:, 2] + 0.3 * x[:, 3]
    y = (logits + rng.normal(scale=0.5, size=n) > 0).astype(np.float64)
    return x, y


def train_logreg_step(
    x: np.ndarray,
    y: np.ndarray,
    weights: np.ndarray,
    bias: float,
    lr: float,
    clip_norm: float,
    noise_multiplier: float,
    rng: np.random.Generator,
) -> Tuple[np.ndarray, float]:
    """Seeded numerical clip/noise simulation; not a validated DP mechanism."""
    pred = 1.0 / (1.0 + np.exp(-(x @ weights + bias)))
    err = pred - y
    grad_w = (x.T @ err) / len(y)
    grad_b = float(np.mean(err))

    # Clip
    grad_vec = np.concatenate([grad_w, np.array([grad_b])])
    norm = np.linalg.norm(grad_vec) + 1e-12
    if norm > clip_norm:
        grad_vec = grad_vec * (clip_norm / norm)

    # Seeded public-fixture perturbation after clipping
    noise = rng.normal(scale=noise_multiplier * clip_norm, size=grad_vec.shape)
    grad_vec = grad_vec + noise

    grad_w = grad_vec[:-1]
    grad_b = float(grad_vec[-1])
    weights = weights - lr * grad_w
    bias = bias - lr * grad_b
    return weights, bias


# Participant-local input bounds (#78). An update outside them is refused before it can count toward a cohort.
MAX_COHORT = 64
MAX_UPDATE_DIMENSIONS = 4096


def validated_update(update: np.ndarray, *, dimensions: int | None = None) -> np.ndarray:
    """Refuse a malformed local update; never coerce, truncate or drop it (#78).

    Only a one-dimensional real numeric vector of a supported, consistent size with finite values is accepted.
    Passing this check admits nothing: it is not authorization, masking, proof or privacy.
    """
    if not isinstance(update, np.ndarray) or update.ndim != 1:
        raise ValueError("invalid_update_shape")
    if update.dtype.kind not in "fiu":
        raise ValueError("invalid_update_dtype")
    if not 1 <= update.size <= MAX_UPDATE_DIMENSIONS:
        raise ValueError("invalid_update_dimensions")
    if dimensions is not None and update.size != dimensions:
        raise ValueError("dimension_mismatch")
    values = update.astype(np.float64)
    if not np.all(np.isfinite(values)):
        raise ValueError("non_finite_update")
    return values


def _finite_scalar(value: object) -> float:
    if isinstance(value, (bool, np.bool_)) or not isinstance(value, (int, float, np.integer, np.floating)):
        raise ValueError("invalid_update_dtype")
    number = float(value)
    if not np.isfinite(number):
        raise ValueError("non_finite_update")
    return number


def fedavg(weight_list: List[np.ndarray], bias_list: List[float]) -> Tuple[np.ndarray, float]:
    """Equal-client mean of public simulation updates; every slot is validated before any is aggregated."""
    if (not isinstance(weight_list, (list, tuple)) or not isinstance(bias_list, (list, tuple))
            or len(weight_list) != len(bias_list) or not 1 <= len(weight_list) <= MAX_COHORT):
        raise ValueError("invalid_cohort_bounds")
    weights = [validated_update(w) for w in weight_list]
    if any(w.size != weights[0].size for w in weights):
        raise ValueError("dimension_mismatch")
    biases = [_finite_scalar(b) for b in bias_list]
    with np.errstate(over="ignore", invalid="ignore"):
        w = np.mean(np.stack(weights, axis=0), axis=0)
        b = float(np.mean(biases))
    # Finite inputs can still leave the representable range when combined.
    if not np.all(np.isfinite(w)) or not np.isfinite(b):
        raise ValueError("non_finite_aggregate")
    return w, b


def run_round(num_clients: int = 3, min_cohort: int = 3, seed: int = 42, *, simulation: bool = False) -> Dict:
    if simulation is not True:
        raise RuntimeError("participant_local_federation_unavailable; explicit public simulation required")
    if type(num_clients) is not int or type(min_cohort) is not int or not 1 <= min_cohort <= num_clients <= 64:
        raise ValueError("invalid_cohort_bounds")
    if type(seed) is not int or not 0 <= seed <= 2**32 - 1:
        raise ValueError("invalid_simulation_seed")

    rng = np.random.default_rng(seed)
    global_w = np.zeros(4)
    global_b = 0.0
    privacy = PrivacyParams()

    local_w: List[np.ndarray] = []
    local_b: List[float] = []
    commitments: List[str] = []
    masked_updates: List[np.ndarray] = []

    # Pairwise-style demo masks: sum of masks cancels (prototype, not WAN SecAgg)
    masks = [rng.normal(size=5) for _ in range(num_clients)]
    mask_sum = np.sum(np.stack(masks), axis=0)

    for i in range(num_clients):
        x, y = synthetic_financial_risk(n=180, seed=seed + i)
        w, b = train_logreg_step(
            x,
            y,
            global_w.copy(),
            global_b,
            lr=0.2,
            clip_norm=privacy.clip_norm,
            noise_multiplier=privacy.noise_multiplier,
            rng=rng,
        )
        delta = validated_update(np.concatenate([w - global_w, np.array([b - global_b])]), dimensions=global_w.size + 1)
        # All synthetic updates and masks are in this process; no privacy boundary.
        masked = delta + masks[i] - (mask_sum / num_clients)
        masked_updates.append(masked)
        commit = domain_hash("update", masked.tobytes() + f"client-{i}".encode())
        commitments.append(commit)
        local_w.append(w)
        local_b.append(b)

    # Aggregate masked updates (masks cancel in this toy construction)
    agg = np.mean(np.stack(masked_updates), axis=0)
    new_w = global_w + agg[:-1]
    new_b = global_b + float(agg[-1])

    # Evaluate on held-out synthetic
    x_te, y_te = synthetic_financial_risk(n=400, seed=999)
    pred = 1.0 / (1.0 + np.exp(-(x_te @ new_w + new_b)))
    acc = float(np.mean((pred > 0.5) == y_te))

    model_hash = domain_hash("model", new_w.tobytes() + np.array([new_b]).tobytes())
    aggregate_commitment = domain_hash("aggregate", b"".join(bytes.fromhex(c) for c in commitments))

    privacy.epsilon_spent = None
    privacy.round_number = 0

    result = {
        "protocol_version": PROTOCOL_VERSION,
        "num_clients": num_clients,
        "min_cohort": min_cohort,
        "accuracy": acc,
        "model_version_hash": model_hash,
        "update_commitments": commitments,
        "aggregate_commitment": aggregate_commitment,
        "privacy": asdict(privacy),
        "mechanism": simulation_mechanism(),
        "simulation": True,
        "proof_verified": False,
        "private_aggregation": False,
        "differential_privacy": "unavailable",
        "note": "All clients, raw synthetic updates and seeds share one process; hashes are fixture fingerprints.",
    }
    return result


def main() -> None:
    parser = argparse.ArgumentParser(description="GeFi FL coordinator vertical slice")
    parser.add_argument("--clients", type=int, default=3)
    parser.add_argument("--out", type=str, default="")
    parser.add_argument("--simulation", action="store_true", help="public synthetic data only; no privacy assurance")
    args = parser.parse_args()
    if not args.simulation:
        parser.error("participant-local federation unavailable; use --simulation for public fixtures")
    result = run_round(num_clients=args.clients, simulation=True)
    text = json.dumps(result, indent=2)
    print(text)
    if args.out:
        with open(args.out, "w", encoding="utf-8") as f:
            f.write(text)


if __name__ == "__main__":
    main()
