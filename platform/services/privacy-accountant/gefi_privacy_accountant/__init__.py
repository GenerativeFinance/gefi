"""Bounded Gaussian *accounting*, conditional on an independently enforced mechanism.

No sampling, training, persistence, admission, or privacy guarantee is implemented
by this module. Never use an accounting result as proof that noise was applied.
"""
from dataclasses import dataclass
import importlib.metadata
import math
import re
from typing import Literal

PROFILE = "gefi.central-gaussian.zero-out.v1"
ACCOUNTANT = "dp-accounting/0.6.0:RdpAccountant"
ORDERS = (1.25, 1.5, 1.75, 2.0, 3.0, 4.0, 8.0, 16.0, 32.0, 64.0, 128.0, 256.0, 512.0)
MAX_EXPOSURES = 10_000
MAX_DIMENSIONS = 4096
MAX_COHORT = 10_000


class AccountingError(ValueError):
    """Invalid or unsupported accounting input; no epsilon result exists."""


class CapabilityUnavailable(RuntimeError):
    """The requested implemented capability is unavailable; never substitute a stub."""


def _number(name, value, low, high):
    if type(value) not in (int, float):
        raise AccountingError(f"{name}: expected finite number, not a boolean/coerced value")
    try:
        x = float(value)
    except OverflowError as exc:
        raise AccountingError(f"{name}: out of range") from exc
    if not math.isfinite(x) or not low <= x <= high:
        raise AccountingError(f"{name}: outside supported range [{low}, {high}]")
    return x


def _integer(name, value, low, high):
    if type(value) is not int or not low <= value <= high:
        raise AccountingError(f"{name}: expected integer in [{low}, {high}]")


def _identifier(name, value):
    if not isinstance(value, str) or re.fullmatch(r"[A-Za-z0-9_-]{1,128}", value) is None:
        raise AccountingError(f"{name}: invalid identifier")


@dataclass(frozen=True)
class GaussianPolicy:
    """Fixed public roster; neighboring inputs zero one participant's clipped vector.

    Sum sensitivity C; noise standard deviation sigma*C. A public mean divides
    both by roster_size. No amplification is claimed: sampling_rate is exactly 1.
    """
    clip_norm: float
    noise_multiplier: float
    dimensions: int
    roster_size: int
    query: Literal["sum", "mean"] = "mean"
    profile: str = PROFILE
    adjacency: str = "zero_out_one_participant_slot"
    sampling_rate: float = 1.0

    def __post_init__(self):
        if self.profile != PROFILE:
            raise AccountingError("unsupported mechanism profile")
        if self.adjacency != "zero_out_one_participant_slot":
            raise AccountingError("unsupported adjacency: arbitrary replacement is not zero-out")
        if self.query not in ("sum", "mean"):
            raise AccountingError("unsupported query")
        _number("sampling_rate", self.sampling_rate, 1.0, 1.0)
        _number("clip_norm", self.clip_norm, 1e-9, 1e9)
        _number("noise_multiplier", self.noise_multiplier, 0.01, 1000.0)
        _integer("dimensions", self.dimensions, 1, MAX_DIMENSIONS)
        _integer("roster_size", self.roster_size, 1, MAX_COHORT)

    @property
    def sensitivity(self):
        return self.clip_norm / (self.roster_size if self.query == "mean" else 1)

    @property
    def noise_standard_deviation(self):
        return self.noise_multiplier * self.sensitivity


@dataclass(frozen=True)
class Exposure:
    """One actual release supplied by a trusted ledger, not a participant flag.

    exposure_id is immutable and globally unique inside the protected scope.
    artifact_digest binds repeat delivery to the exact same released artifact.
    A newly randomized retry must receive a new exposure_id and be composed.
    """
    exposure_id: str
    protected_scope_id: str
    model_id: str
    artifact_digest: str
    policy: GaussianPolicy

    def __post_init__(self):
        for name in ("exposure_id", "protected_scope_id", "model_id"):
            _identifier(name, getattr(self, name))
        if not isinstance(self.artifact_digest, str) or re.fullmatch(r"[0-9a-f]{64}", self.artifact_digest) is None:
            raise AccountingError("invalid artifact digest")
        if type(self.policy) is not GaussianPolicy:
            raise AccountingError("expected a validated GaussianPolicy")


@dataclass(frozen=True)
class AccountingResult:
    protected_scope_id: str
    epsilon: float
    delta: float
    orders: tuple[float, ...]
    rdp: tuple[float, ...]
    optimal_order: float
    exposure_count: int
    duplicate_deliveries: int
    accountant: str = ACCOUNTANT
    assurance: str = "conditional_accounting_only"


def _backend():
    try:
        version = importlib.metadata.version("dp-accounting")
    except importlib.metadata.PackageNotFoundError as exc:
        raise CapabilityUnavailable("accountant backend unavailable") from exc
    if version != "0.6.0":
        raise CapabilityUnavailable(f"unsupported accountant version: {version}")
    try:
        from dp_accounting import GaussianDpEvent, NeighboringRelation, rdp
    except ImportError as exc:
        raise CapabilityUnavailable("accountant dependency unavailable") from exc
    return GaussianDpEvent, NeighboringRelation, rdp


def account(protected_scope_id: str, exposures: list[Exposure] | tuple[Exposure, ...], delta: float) -> AccountingResult:
    """Recompute one protected scope's complete composed disclosure history.

    Fails on mixed scopes instead of silently filtering by model or tenant.
    The caller must supply all prior exposures, including other models and
    aborted-after-disclosure runs. This pure function cannot enforce that fact.
    """
    _identifier("protected_scope_id", protected_scope_id)
    target_delta = _number("delta", delta, 1e-12, 0.01)
    if type(exposures) not in (list, tuple) or len(exposures) > MAX_EXPOSURES:
        raise AccountingError("unsupported or oversized exposure history")
    unique = {}
    for item in exposures:
        if type(item) is not Exposure or item.protected_scope_id != protected_scope_id:
            raise AccountingError("unvalidated exposure or mixed protected scopes")
        previous = unique.get(item.exposure_id)
        if previous is not None and previous != item:
            raise AccountingError("exposure identity reused with changed artifact, model or policy")
        unique[item.exposure_id] = item
    GaussianDpEvent, NeighboringRelation, rdp = _backend()
    accountant = rdp.RdpAccountant(orders=ORDERS, neighboring_relation=NeighboringRelation.REPLACE_SPECIAL)
    # Stable iteration order also makes rehydration reproducible across restarts.
    for key in sorted(unique):
        accountant.compose(GaussianDpEvent(unique[key].policy.noise_multiplier))
    epsilon, optimal = accountant.get_epsilon_and_optimal_order(target_delta)
    curve = tuple(float(x) for x in accountant.rdp)
    if not math.isfinite(epsilon) or epsilon < 0 or any(not math.isfinite(x) or x < 0 for x in curve):
        raise CapabilityUnavailable("accountant returned an invalid bound")
    return AccountingResult(protected_scope_id, float(epsilon), target_delta, ORDERS, curve, float(optimal), len(unique), len(exposures) - len(unique))


def require_production_release() -> None:
    """Conditional accounting cannot authorize a private release, regardless of ledger availability."""
    raise CapabilityUnavailable("production sampler and protected participant boundary are unavailable; conditional accounting cannot authorize release")
