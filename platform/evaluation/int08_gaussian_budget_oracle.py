"""Reference accounting for declared public synthetic Gaussian releases."""

from dataclasses import dataclass
from decimal import Context, Decimal, ROUND_CEILING, localcontext
from fractions import Fraction
from typing import Literal

VERSION = "int08-gaussian-sequential-budget-1.0.0"
Adjacency = Literal["add_remove_one_participant", "replace_one_participant"]


@dataclass(frozen=True)
class GaussianRelease:
    release_id: str
    sensitivity: Fraction
    noise_stddev: Fraction


@dataclass(frozen=True)
class OrderBound:
    order: int
    rdp: Fraction
    epsilon_upper: Decimal


@dataclass(frozen=True)
class GaussianBudget:
    adjacency: Adjacency
    release_ids: tuple[str, ...]
    delta: Fraction
    rho: Fraction
    bounds: tuple[OrderBound, ...]
    selected: OrderBound
    epsilon_budget: Fraction
    assessment: Literal["within_bound", "bound_exceeds_budget"]


def gaussian_budget(
    releases: tuple[GaussianRelease, ...],
    *,
    adjacency: Adjacency,
    orders: tuple[int, ...],
    delta: Fraction,
    epsilon_budget: Fraction,
) -> GaussianBudget:
    """Compose publicly declared Gaussian RDP terms and compare an upper bound."""
    if adjacency not in ("add_remove_one_participant", "replace_one_participant"):
        raise ValueError("declare participant adjacency")
    if not isinstance(delta, Fraction) or not 0 < delta < 1:
        raise ValueError("delta must be an exact rational strictly between zero and one")
    if not isinstance(epsilon_budget, Fraction) or epsilon_budget < 0:
        raise ValueError("epsilon budget must be a nonnegative exact rational")
    if (not orders or any(type(order) is not int or order <= 1 for order in orders)
            or tuple(sorted(set(orders))) != orders):
        raise ValueError("orders must be unique increasing integers greater than one")

    seen: set[str] = set()
    rho = Fraction()
    for release in releases:
        if (not isinstance(release.release_id, str) or not release.release_id
                or release.release_id in seen):
            raise ValueError("each release requires a distinct nonempty identifier")
        if (not isinstance(release.sensitivity, Fraction) or release.sensitivity < 0
                or not isinstance(release.noise_stddev, Fraction) or release.noise_stddev <= 0):
            raise ValueError("sensitivity and positive noise scale must be exact rationals")
        seen.add(release.release_id)
        rho += (release.sensitivity / release.noise_stddev) ** 2 / 2

    if rho:
        with localcontext(Context(prec=50, rounding=ROUND_CEILING)) as ctx:
            inverse_delta = Decimal(delta.denominator) / Decimal(delta.numerator)
            # Decimal.ln is correctly rounded to nearest. Advance upward before
            # any remaining operations, which all use ceiling rounding.
            log_upper = inverse_delta.ln().next_plus()
            bounds = tuple(
                OrderBound(order, order * rho,
                           Decimal((order * rho).numerator) / Decimal((order * rho).denominator)
                           + log_upper / Decimal(order - 1))
                for order in orders
            )
    else:
        bounds = tuple(OrderBound(order, Fraction(0), Decimal(0)) for order in orders)
    selected = min(bounds, key=lambda bound: (bound.epsilon_upper, bound.order))
    assessment = "within_bound" if Fraction(selected.epsilon_upper) <= epsilon_budget else "bound_exceeds_budget"
    return GaussianBudget(
        adjacency, tuple(r.release_id for r in releases), delta, rho, bounds, selected,
        epsilon_budget, assessment,
    )
