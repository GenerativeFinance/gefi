"""Contractual tariff escalation and real/nominal conversion for GF-M43.

Builds the nominal per-period tariff and cap path that `infrastructure`
already accepts (its pricing basis stays a supplied nominal path). Contractual
indexation is computed separately from discretionary price assumptions:

    g_t = clamp(passThrough * (I[t-lag] / I[t-lag-1] - 1), floor, cap)
    factor_0 = 1, factor_t = factor_{t-1} * (1 + g_t)
    contractual_t = halfEven(base * factor_t)

The cumulative factor is exact and rounding is applied once per period to the
base, so rounding never compounds. Real values deflate the applied nominal
tariff by a supplied deflator path to the base period; they are unposted ratios.
"""
from copy import deepcopy
from fractions import Fraction

from .cash import NumericalError, amount, round_even
from .reference_common import blocked, decimal, fields, format_money, identity, integer, metadata, ratio

VERSION = "tariff-escalation-1.0.0"
LIMITATIONS = [
    "index values and their publication timing are caller supplied; no index is forecast or verified",
    "escalation formula is the declared linear pass-through with per-period floor/cap; other contract wordings need review",
    "discretionary adjustments are assumptions, never contractual entitlements",
]


def _path(rows, field):
    if not isinstance(rows, list) or not 1 <= len(rows) <= 256:
        raise NumericalError("INDEX_LIMIT", field)
    out = {}
    for r in rows:
        fields(r, "offset value sourceId", field)
        identity(r["sourceId"], field + ".sourceId")
        k = integer(r["offset"], -120, 240, field + ".offset")
        v = decimal(r["value"], field + ".value")
        if v <= 0 or k in out:
            raise NumericalError("INDEX_DOMAIN", field)
        out[k] = v
    return out


def tariff_escalation(c):
    if not isinstance(c, dict):
        raise NumericalError("INPUT_FIELDS", "tariff_escalation")
    meta = metadata(c, "GF-M43", VERSION)
    if c.get("requestedAssurance") == "proof_required":
        return blocked(meta)
    fields(c, "currency minorDigits periodCount baseTariffMinorPerUnit baseCapMinorPerUnit capEscalation escalation index deflator discretionary requestedAssurance", "tariff_escalation")
    format_money("0", c["currency"], c["minorDigits"])
    n = integer(c["periodCount"], 1, 120, "periodCount")
    base = amount(c["baseTariffMinorPerUnit"], "baseTariffMinorPerUnit")
    cap0 = None if c["baseCapMinorPerUnit"] is None else amount(c["baseCapMinorPerUnit"], "baseCapMinorPerUnit")
    if base < 0 or (cap0 is not None and cap0 < 0):
        raise NumericalError("NEGATIVE_DOMAIN", "baseTariff/baseCap")
    if c["capEscalation"] not in ("same_as_tariff", "fixed_nominal") or (cap0 is None and c["capEscalation"] != "fixed_nominal"):
        raise NumericalError("CAP_ESCALATION", "capEscalation")
    e = c["escalation"]
    kind = e.get("type") if isinstance(e, dict) else None
    index = None
    if kind == "indexed":
        fields(e, "type lagPeriods passThroughPpm periodFloorPpm periodCapPpm indexId", "escalation")
        identity(e["indexId"], "escalation.indexId")
        lag = integer(e["lagPeriods"], 0, 24, "lagPeriods")
        through = Fraction(integer(e["passThroughPpm"], 0, 2_000_000, "passThroughPpm"), 1_000_000)
        floor = Fraction(integer(e["periodFloorPpm"], -1_000_000, 1_000_000, "periodFloorPpm"), 1_000_000)
        ceiling = Fraction(integer(e["periodCapPpm"], -1_000_000, 1_000_000, "periodCapPpm"), 1_000_000)
        if floor > ceiling or floor <= -1:
            raise NumericalError("ESCALATION_BOUNDS", "escalation")
        index = _path(c["index"], "index")
    elif kind == "fixed_rate":
        fields(e, "type ratePpmPerPeriod", "escalation")
        rate = Fraction(integer(e["ratePpmPerPeriod"], -999_999, 1_000_000, "ratePpmPerPeriod"), 1_000_000)
        if c["index"] is not None:
            raise NumericalError("INDEX_NOT_APPLICABLE", "index")
    elif kind == "none":
        fields(e, "type", "escalation")
        if c["index"] is not None:
            raise NumericalError("INDEX_NOT_APPLICABLE", "index")
    else:
        raise NumericalError("ESCALATION_TYPE", "escalation.type")
    deflator = None if c["deflator"] is None else _path(c["deflator"], "deflator")
    if deflator is not None and any(t not in deflator for t in range(n)):
        raise NumericalError("DEFLATOR_UNAVAILABLE", "deflator")
    if not isinstance(c["discretionary"], list) or len(c["discretionary"]) > n:
        raise NumericalError("DISCRETIONARY_LIMIT", "discretionary")
    discretionary = {}
    for d in c["discretionary"]:
        fields(d, "periodIndex adjustmentPpm sourceId", "discretionary")
        identity(d["sourceId"], "discretionary.sourceId")
        t = integer(d["periodIndex"], 0, n - 1, "discretionary.periodIndex")
        if t in discretionary:
            raise NumericalError("DUPLICATE_PERIOD", "discretionary.periodIndex")
        discretionary[t] = (Fraction(integer(d["adjustmentPpm"], -1_000_000, 10_000_000, "adjustmentPpm"), 1_000_000), d["sourceId"])

    rows, factor, drivers = [], Fraction(1), []
    for t in range(n):
        growth, raw, bounded = Fraction(0), None, False
        if t > 0:
            if kind == "indexed":
                a, b = t - lag, t - lag - 1
                if a not in index or b not in index:
                    raise NumericalError("INDEX_UNAVAILABLE", f"index.offset {b}..{a}")
                raw = through * (index[a] / index[b] - 1)
                growth = min(max(raw, floor), ceiling)
                bounded = growth != raw
            elif kind == "fixed_rate":
                growth = rate
            factor *= 1 + growth
        contractual = round_even(base * factor.numerator, factor.denominator)
        cap = None if cap0 is None else cap0 if c["capEscalation"] == "fixed_nominal" else round_even(cap0 * factor.numerator, factor.denominator)
        adjustment, source = discretionary.get(t, (Fraction(0), None))
        assumed_factor = factor * (1 + adjustment)
        assumed = round_even(base * assumed_factor.numerator, assumed_factor.denominator)
        applied = min(assumed, cap) if cap is not None else assumed
        row = {"periodIndex": t, "periodGrowth": ratio(growth), "rawIndexedGrowth": ratio(raw) if raw is not None else None,
               "growthBounded": bounded, "cumulativeContractualFactor": ratio(factor),
               "contractualTariffMinorPerUnit": str(contractual), "discretionaryAdjustment": ratio(adjustment), "discretionarySourceId": source,
               "assumedTariffMinorPerUnit": str(assumed), "capMinorPerUnit": None if cap is None else str(cap),
               "appliedTariffMinorPerUnit": str(applied), "capBinding": cap is not None and assumed > cap}
        if deflator is not None:
            real = Fraction(applied) * deflator[0] / deflator[t]
            row["realAppliedTariffBasePeriodMinorPerUnit"] = {**ratio(real), "value": float(real)}
        rows.append(row)
        # The fields infrastructure() reads; it applies min(tariff, cap) itself.
        drivers.append({"tariffMinorPerUnit": str(assumed), "tariffCapMinorPerUnit": None if cap is None else str(cap)})
    return {**meta, "artifactType": "tariff_escalation_path", "artifactVersion": 1, "currency": c["currency"],
            "moneyUnit": "integer_minor_units_per_quantity_unit", "nominalBasis": "nominal_period_money",
            "realBasis": "period_0_money_via_supplied_deflator" if deflator is not None else None,
            "roundingPolicy": "half_even_once_per_period_on_base_times_exact_cumulative_factor",
            "escalationType": kind, "computationStatus": "computed_provisional", "periods": rows,
            "infrastructureDriverTariffs": drivers, "permittedUse": "research_analysis_only", "limitations": LIMITATIONS, "input": deepcopy(c)}
