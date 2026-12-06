"""Deterministic evaluation infrastructure, independent of financial engines.

Only generic split/normalization/MSE and declared-cost bookkeeping are provided.
No catalogue model, genuine proof, trading strategy or privacy guarantee implied.
"""
from __future__ import annotations

from dataclasses import asdict, dataclass
from datetime import datetime, timedelta
from decimal import Decimal
import hashlib
import json
import math


def instant(value: str) -> datetime:
    if not isinstance(value, str) or not value.endswith("Z"):
        raise ValueError("UTC timestamp required")
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


@dataclass(frozen=True)
class Protocol:
    id: str
    version: str
    train_start: str
    train_end: str
    validation_end: str
    test_end: str
    embargo_seconds: int
    universe: tuple[str, ...]
    corporate_actions_policy: str
    cost_basis: str
    horizon: str
    metric_unit: str
    baseline_id: str
    seeds: tuple[int, ...]

    def validate(self):
        boundaries = [instant(v) for v in (self.train_start, self.train_end, self.validation_end, self.test_end)]
        if not all(a < b for a, b in zip(boundaries, boundaries[1:])):
            raise ValueError("unordered cutoffs")
        if type(self.embargo_seconds) is not int or self.embargo_seconds < 0:
            raise ValueError("invalid embargo")
        if not self.universe or len(set(self.universe)) != len(self.universe) or not self.seeds or len(set(self.seeds)) != len(self.seeds):
            raise ValueError("empty/duplicate universe or seeds")
        if not all((self.id, self.version, self.corporate_actions_policy, self.cost_basis, self.horizon, self.metric_unit, self.baseline_id)):
            raise ValueError("missing evaluation context")

    def digest(self):
        self.validate()
        return hashlib.sha256(b"gefi/evaluation/protocol/v1\0" + json.dumps(asdict(self), sort_keys=True, separators=(",", ":")).encode()).hexdigest()


@dataclass(frozen=True)
class Sample:
    id: str
    asset: str
    prediction_at: str
    feature_available_at: str
    label_end: str
    vintage_id: str
    features: tuple[float, ...]
    actual: float
    delisted_at: str | None = None


def split(samples: list[Sample], protocol: Protocol):
    protocol.validate()
    if len({s.id for s in samples}) != len(samples):
        raise ValueError("duplicate sample")
    boundaries = [instant(v) for v in (protocol.train_start, protocol.train_end, protocol.validation_end, protocol.test_end)]
    groups: dict[str, list[Sample]] = {"train": [], "validation": [], "test": []}
    excluded = []
    for sample in sorted(samples, key=lambda s: (instant(s.prediction_at), s.id)):
        at = instant(sample.prediction_at)
        if instant(sample.feature_available_at) > at:
            raise ValueError("future or revised feature leakage")
        if instant(sample.label_end) <= at or not sample.vintage_id or not sample.features or not all(type(x) in (int, float) and math.isfinite(x) for x in (*sample.features, sample.actual)):
            raise ValueError("invalid sample/vintage")
        if sample.asset not in protocol.universe:
            excluded.append({"id": sample.id, "reason": "outside declared historical universe"})
            continue
        if sample.delisted_at and at >= instant(sample.delisted_at):
            excluded.append({"id": sample.id, "reason": "after historical delisting"})
            continue
        for index, name in enumerate(groups):
            if boundaries[index] <= at < boundaries[index + 1]:
                embargo = protocol.embargo_seconds if name != "test" else 0
                if instant(sample.label_end) + timedelta(seconds=embargo) > boundaries[index + 1]:
                    raise ValueError("overlapping labels or missing embargo")
                groups[name].append(sample)
                break
        else:
            excluded.append({"id": sample.id, "reason": "outside declared cutoffs"})
    for left, right in (("train", "validation"), ("validation", "test")):
        if groups[left] and groups[right] and max(instant(s.label_end) for s in groups[left]) + timedelta(seconds=protocol.embargo_seconds) > min(instant(s.prediction_at) for s in groups[right]):
            raise ValueError("overlapping labels or missing embargo")
    return {"protocol_digest": protocol.digest(), "splits": {name: [s.id for s in rows] for name, rows in groups.items()}, "excluded": excluded}


def fit_normalizer(samples: list[Sample], split_manifest: dict, protocol: Protocol):
    if split(samples, protocol) != split_manifest:
        raise ValueError("forged or stale split manifest")
    ids = set(split_manifest["splits"]["train"])
    rows = [s for s in samples if s.id in ids]
    if not rows or len(rows) != len(ids):
        raise ValueError("training rows missing")
    dimensions = len(rows[0].features)
    if any(len(s.features) != dimensions for s in rows):
        raise ValueError("feature shape mismatch")
    means = [sum(s.features[i] for s in rows) / len(rows) for i in range(dimensions)]
    scales = [math.sqrt(sum((s.features[i] - means[i]) ** 2 for s in rows) / len(rows)) or 1.0 for i in range(dimensions)]
    return {"fit_ids": sorted(ids), "means": means, "scales": scales, "protocol_digest": split_manifest["protocol_digest"]}


def compare_mse(protocol: Protocol, actual: list[float], predictions: list[float], baseline: list[float], population_ids: list[str], *, proof_status="not_run", split_manifest=None, samples=None):
    """Bind scores to the test split reproduced from admitted source samples."""
    protocol.validate()
    if not actual or len(actual) != len(predictions) or len(actual) != len(baseline) or len(actual) != len(population_ids) or len(set(population_ids)) != len(population_ids):
        raise ValueError("unaligned evaluation population")
    if (split_manifest is None) != (samples is None):
        raise ValueError("population binding requires a split manifest and source samples")
    if split_manifest is not None:
        if split_manifest.get("protocol_digest") != protocol.digest():
            raise ValueError("split manifest belongs to another protocol")
        if split(samples, protocol) != split_manifest:
            raise ValueError("forged or stale split manifest")
        if sorted(population_ids) != sorted(split_manifest["splits"]["test"]):
            raise ValueError("evaluation population differs from the declared holdout")
        labels = {sample.id: sample.actual for sample in samples}
        if any(value != labels[identifier] for identifier, value in zip(population_ids, actual)):
            raise ValueError("evaluation labels differ from the declared holdout")
    if not all(math.isfinite(v) for v in actual + predictions + baseline):
        raise ValueError("nonfinite observations")
    errors = [(a - p) ** 2 for a, p in zip(actual, predictions)]
    reference = [(a - p) ** 2 for a, p in zip(actual, baseline)]
    mse, baseline_mse = sum(errors) / len(errors), sum(reference) / len(reference)
    status = "inconclusive" if len(actual) < 2 else "passed" if mse <= baseline_mse else "failed"
    return {"status": status, "protocol_digest": protocol.digest(), "metrics": {"mse": mse, "baseline_mse": baseline_mse},
            "unit": protocol.metric_unit + "^2", "horizon": protocol.horizon, "denominator": len(actual),
            "population_ids": population_ids,
            "population_binding": "test_split" if split_manifest is not None else "caller_declared_unverified", "cost_basis": protocol.cost_basis, "proof_status": proof_status,
            "baseline_id": protocol.baseline_id,
            "uncertainty": None, "limitations": ["Generic synthetic MSE only; no calibration/tail/regime or financial strategy acceptance.", "A proof status never overrides the evaluation outcome."]}


def reconcile_costs(gross: str, declared_costs: dict[str, str], reported_net: str):
    required = {"fees", "spread_slippage", "funding_borrow", "latency"}
    if set(declared_costs) != required:
        raise ValueError("all cost components must be explicit, including zero")
    values = {key: Decimal(value) for key, value in declared_costs.items()}
    if not Decimal(gross).is_finite() or not Decimal(reported_net).is_finite() or any(not v.is_finite() or v < 0 for v in values.values()):
        raise ValueError("invalid declared costs")
    net = Decimal(gross) - sum(values.values())
    if net != Decimal(reported_net):
        raise ValueError("cost reconciliation mismatch")
    return {"gross": gross, "costs": declared_costs, "net": str(net), "limitation": "Declared same-unit bookkeeping, not a financial execution or slippage model."}


class ProtocolLedger:
    """Reference ledger; production store must make version/holdout checks atomic.

    A protocol version evaluates its holdout once. Several attempts on one version
    are allowed only when every attempt id was declared when the version was
    registered; anything else needs a new version with a recorded change reason.
    Earlier uses of overlapping holdout windows by ancestor versions are reported.
    """
    def __init__(self):
        self.versions = {}
        self.holdout_uses = {}

    def register(self, protocol: Protocol, *, parent_version=None, change_reason=None, attempts=()):
        key = (protocol.id, protocol.version)
        if key in self.versions:
            raise ValueError("protocol version immutable")
        if parent_version and ((protocol.id, parent_version) not in self.versions or not change_reason):
            raise ValueError("protocol change requires parent and reason")
        if any(k[0] == protocol.id for k in self.versions) and not parent_version:
            raise ValueError("protocol change requires parent and reason")
        if isinstance(attempts, str):
            raise ValueError("declared attempts must be distinct non-empty ids")
        attempts = tuple(attempts)
        if not all(isinstance(a, str) and a.strip() for a in attempts) or len(set(attempts)) != len(attempts):
            raise ValueError("declared attempts must be distinct non-empty ids")
        self.versions[key] = {"digest": protocol.digest(), "parent_version": parent_version, "change_reason": change_reason,
                              "attempts": attempts, "holdout_window": (instant(protocol.validation_end), instant(protocol.test_end))}

    def use_holdout(self, protocol: Protocol, attempt_id: str, *, purpose="evaluation"):
        key = (protocol.id, protocol.version)
        if key not in self.versions or self.versions[key]["digest"] != protocol.digest():
            raise ValueError("stale protocol identity")
        if purpose != "evaluation":
            raise ValueError("holdout tuning requires a new reviewed protocol")
        if not isinstance(attempt_id, str) or not attempt_id.strip():
            raise ValueError("holdout attempt id must be non-empty")
        record = self.versions[key]
        uses = self.holdout_uses.setdefault(key, [])
        if attempt_id in uses:
            raise ValueError("attempt already evaluated holdout")
        if record["attempts"] and attempt_id not in record["attempts"]:
            raise ValueError("holdout attempt was not declared when this protocol version was registered")
        if not record["attempts"] and uses:
            raise ValueError("holdout already evaluated by this protocol version; register a new version with a change reason")
        uses.append(attempt_id)
        earlier, parent = [], record["parent_version"]
        start, end = record["holdout_window"]
        while parent:
            ancestor = self.versions[(protocol.id, parent)]
            ancestor_start, ancestor_end = ancestor["holdout_window"]
            if start < ancestor_end and ancestor_start < end:
                earlier += [{"version": parent, "attempt_id": a} for a in self.holdout_uses.get((protocol.id, parent), [])]
            parent = ancestor["parent_version"]
        return {"protocol_id": protocol.id, "version": protocol.version, "attempt_id": attempt_id,
                "holdout_previously_used_by": earlier, "change_reason": record["change_reason"]}
