"""GF-M44: where the energy went, period by period, in exact MWh.

renewable-1.1.0 nets outage, capacity factor, degradation and curtailment into one generation figure. This producer
calls it unchanged and shows what each of the four took from the physical envelope (capacity times hours in
operation). The losses are taken in one declared order: outage, resource, degradation, curtailment. Each loss applies
to the energy that the earlier ones left. Another order gives a different split and the same total loss.

The curtailed energy is also shown at the blended price of its period. That is a gross value at a supplied price. It
is not lost revenue owed to anyone, and it is not a compensation amount.
"""

from fractions import Fraction

from .cash import NumericalError
from .discounting import ratio
from .renewable import renewable_v1_1

VERSION = "renewable-energy-ledger-1.0.0"
ORDER = ("outage", "resource", "degradation", "curtailment")
PPM = 1_000_000


def _exact(value):
    return Fraction(int(value["numerator"]), int(value["denominator"]))


def _losses(capacity_mw, row, interval):
    """The four losses in the declared order. Each is worked out from its own rate, not as a difference."""
    available = capacity_mw * (row["activeHours"] - row["outageHours"])
    resource = Fraction(interval["capacityFactorPpm"], PPM)
    retained = _exact(row["retainedCapacityFraction"])
    curtailed = Fraction(interval["curtailmentPpm"], PPM)
    return {
        "outage": capacity_mw * row["outageHours"],
        "resource": available * (1 - resource),
        "degradation": available * resource * (1 - retained),
        "curtailment": available * resource * retained * curtailed,
    }


def _entry(envelope, losses, delivered, value):
    if envelope != sum(losses.values()) + delivered:
        raise NumericalError("ENERGY_LEDGER_IDENTITY", "generation")
    return {
        "physicalEnvelopeMwh": ratio(envelope),
        **{f"{name}LossMwh": ratio(losses[name]) for name in ORDER},
        "deliveredMwh": ratio(delivered),
        "curtailedEnergyGrossValueExactMinor": ratio(value),
    }


def renewable_energy_ledger(c):
    result = renewable_v1_1(c)  # every 1.1.0 refusal keeps its precedence
    capacity_mw = Fraction(c["capacityMilliMw"], 1000)
    periods = []
    envelopes = deliveries = values = Fraction(0)
    totals = dict.fromkeys(ORDER, Fraction(0))
    for row, interval in zip(result["generation"], c["intervals"], strict=True):
        losses = _losses(capacity_mw, row, interval)
        envelope, delivered = _exact(row["physicalEnvelopeMwh"]), _exact(row["generationMwh"])
        value = losses["curtailment"] * _exact(row["blendedPriceMinorPerMwh"])
        periods.append({
            "startDate": row["startDate"],
            "endExclusive": row["endExclusive"],
            "phase": "operation" if row["activeHours"] else "construction",
            "activeHours": row["activeHours"],
            "blendedPriceMinorPerMwh": row["blendedPriceMinorPerMwh"],
            **_entry(envelope, losses, delivered, value),
        })
        envelopes, deliveries, values = envelopes + envelope, deliveries + delivered, values + value
        totals = {name: totals[name] + losses[name] for name in ORDER}
    return {
        "model": "GF-M44",
        "modelVersion": VERSION,
        "experimentStatus": "not_run",
        "assurance": "unsupported_complete_workload",
        "currency": result["currency"],
        "minorDigits": result["minorDigits"],
        "computationStatus": result["computationStatus"],
        "energyUnit": "MWh",
        "attributionOrder": list(ORDER),
        "attributionPolicy": "each_loss_applies_to_energy_left_by_earlier_losses_split_depends_on_order_total_does_not",
        "curtailedEnergyValueBasis": "gross_value_at_supplied_blended_price_not_lost_revenue_owed_or_compensation",
        "periods": periods,
        "total": _entry(envelopes, totals, deliveries, values),
        "renewable": result,
    }
