"""Exact weighted discrete loss tails for INT-08.05 reference fixtures."""

from dataclasses import dataclass
from fractions import Fraction
from typing import Iterable

VERSION = "int08-weighted-loss-tail-1.0.0"


@dataclass(frozen=True)
class WeightedLossTail:
    confidence: Fraction
    value_at_risk: Fraction
    expected_shortfall: Fraction
    probability_strictly_above_var: Fraction
    probability_at_var_used: Fraction


def weighted_loss_tail(
    scenarios: Iterable[tuple[Fraction, Fraction]], confidence: Fraction
) -> WeightedLossTail:
    """Compute left-quantile VaR and fractional-mass ES in the supplied loss unit."""
    if not isinstance(confidence, Fraction) or not 0 < confidence < 1:
        raise ValueError("confidence must be an exact rational strictly between zero and one")
    mass_by_loss: dict[Fraction, Fraction] = {}
    for loss, probability in scenarios:
        if not isinstance(loss, Fraction) or not isinstance(probability, Fraction) or probability < 0:
            raise ValueError("loss and nonnegative probability must be exact rationals")
        if probability:
            mass_by_loss[loss] = mass_by_loss.get(loss, Fraction()) + probability
    if sum(mass_by_loss.values()) != 1:
        raise ValueError("scenario probabilities must sum exactly to one")

    ordered = sorted(mass_by_loss.items())
    cumulative = Fraction()
    for index, (var, probability) in enumerate(ordered):
        cumulative += probability
        if cumulative >= confidence:
            break

    tail = ordered[index + 1:]
    cutoff_mass = cumulative - confidence
    strict_mass = 1 - cumulative
    expected_shortfall = (var * cutoff_mass + sum(loss * p for loss, p in tail)) / (1 - confidence)
    return WeightedLossTail(confidence, var, expected_shortfall, strict_mass, cutoff_mass)
