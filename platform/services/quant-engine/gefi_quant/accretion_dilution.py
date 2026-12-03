"""GF-M22 exact per-share comparison using the merger bridge."""

from fractions import Fraction
from .cash import amount
from .debt import _fields
from .discounting import ratio
from .merger import merger


def _fraction(x):
    return Fraction(int(x["numerator"]), int(x["denominator"]))


def accretion_dilution(config):
    _fields(config, {"transaction"}, "accretionDilution")
    tx = config["transaction"]
    result = merger(tx)
    meta = {
        "model": "GF-M22",
        "modelVersion": "accretion-dilution-1.0.0",
        "experimentStatus": "not_run",
        "assurance": "unsupported_complete_workload",
        "currency": tx["currency"],
        "minorDigits": tx["minorDigits"],
        "merger": result,
    }
    if result["computationStatus"] != "computed_provisional":
        return {**meta, "computationStatus": result["computationStatus"], "eps": None}
    standalone = Fraction(
        amount(tx["buyer"]["fullPeriodNetIncomeMinor"]), amount(tx["buyer"]["units"])
    )
    shares = _fraction(result["weightedAverageUnitsExact"])
    income = _fraction(result["proFormaNetIncomeExactMinor"])
    proforma = income / shares
    change = proforma - standalone
    owned = _fraction(result["ownedPeriodFraction"])
    supplied = amount(tx["fullPeriodAfterTaxSynergyMinor"])
    breakeven = supplied + (standalone * shares - income) / owned
    residual = (income + (breakeven - supplied) * owned) / shares - standalone
    return {
        **meta,
        "computationStatus": "computed_provisional",
        "eps": {
            "unit": "currency_minor_per_weighted_share",
            "standalone": ratio(standalone),
            "proForma": ratio(proforma),
            "absoluteChange": ratio(change),
            "relativeChange": ratio(change / standalone) if standalone > 0 else None,
            "relativeChangeStatus": (
                "defined"
                if standalone > 0
                else (
                    "undefined_zero_baseline"
                    if standalone == 0
                    else "undefined_negative_baseline"
                )
            ),
        },
        "breakEvenFullPeriodAfterTaxSynergyMinor": ratio(breakeven),
        "breakEvenEpsResidual": ratio(residual),
        "interpretation": "arithmetic_eps_comparison_not_economic_value",
    }
