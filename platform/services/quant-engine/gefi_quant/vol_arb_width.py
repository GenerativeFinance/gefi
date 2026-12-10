"""GF-M64 quote residuals with unit-labelled fit errors and a caller-declared spread-width rule (1.1.0).

A new producer beside `vol_arb` (vol-arb-black76-residual-1.0.0, unchanged and pinned by its declaration). The
1.0.0 producer computes every quote row; this version adds three things on top of its output:

- every fit error carries its unit: the price RMSE is in currency per one underlying unit and the volatility RMSE
  is in annualized volatility percentage points, reported per role (calibration, holdout);
- a volatility RMSE from the 1.0.0 vol-point residuals, with the number of priced quotes that had no implied
  volatility to compare;
- a width rule the caller must declare: relative spread = (ask - bid) / mid, computed exactly from the quoted
  decimals; a priced quote whose relative spread exceeds `maxRelativeSpread` (or whose mid is zero) keeps its
  1.0.0 numbers but is classified `excluded_spread_too_wide` and left out of both RMSEs. A spread equal to the
  limit is kept.

Research analysis only: a residual is a disagreement with a supplied surface, not evidence of mispricing.
"""
from copy import deepcopy
from fractions import Fraction
import math

from . import vol_arb as base
from .reference_common import NumericalError, blocked, decimal, fields, metadata

VERSION = "vol-arb-black76-residual-1.1.0"
PRICE_RMSE_UNIT = "currency_per_one_underlying_unit_unrounded"
VOL_RMSE_UNIT = "annualized_volatility_percentage_points"
WIDTH_BASIS = "relative_to_mid"
LIMITATIONS = [*base.LIMITATIONS,
               "the width limit is caller declared; no venue or market convention is verified",
               "the width rule only removes quotes from the fit errors; static arbitrage diagnostics are 1.0.0's, over every priced quote"]


def _width_rule(rule):
    fields(rule, "basis maxRelativeSpread", "widthRule")
    if rule["basis"] != WIDTH_BASIS:
        raise NumericalError("WIDTH_RULE", "widthRule.basis")
    limit = decimal(rule["maxRelativeSpread"], "widthRule.maxRelativeSpread")
    if not 0 < limit <= 2:
        raise NumericalError("WIDTH_RULE", "widthRule.maxRelativeSpread")
    return limit


def _rmse(values):
    return math.sqrt(sum(v * v for v in values) / len(values)) if values else None


def vol_arb_width(c):
    if not isinstance(c, dict):
        raise NumericalError("INPUT_FIELDS", "vol_arb")
    meta = metadata(c, "GF-M64", VERSION)
    if c.get("requestedAssurance") == "proof_required":
        return blocked(meta)
    if "widthRule" not in c:
        raise NumericalError("INPUT_FIELDS", "widthRule")
    limit = _width_rule(c["widthRule"])
    inner = {k: deepcopy(v) for k, v in c.items() if k != "widthRule"}
    out = base.vol_arb(inner)
    supplied = {q["id"]: q for q in c["quotes"] if isinstance(q, dict) and isinstance(q.get("id"), str)}

    rows, fit = [], {role: {"price": [], "vol": [], "missingVol": 0, "tooWide": 0} for role in ("calibration", "holdout")}
    for row in out["quotes"]:
        row = deepcopy(row)
        if "modelPrice" not in row:
            row.update(relativeSpread=None, widthStatus="not_priced")
            rows.append(row)
            continue
        q = supplied[row["id"]]
        bid, ask = decimal(q["bid"], "quote.bid"), decimal(q["ask"], "quote.ask")
        mid = (bid + ask) / 2
        relative = None if mid == 0 else Fraction(ask - bid) / mid
        acc = fit[row["role"]]
        if relative is None or relative > limit:
            row.update(relativeSpread=None if relative is None else float(relative),
                       widthStatus="mid_zero" if relative is None else "too_wide",
                       classificationBeforeWidthRule=row["classification"], classification="excluded_spread_too_wide")
            acc["tooWide"] += 1
            rows.append(row)
            continue
        row.update(relativeSpread=float(relative), widthStatus="within_limit")
        acc["price"].append(row["priceResidualMidMinusModel"])
        if row["volPointResidual"] is None:
            acc["missingVol"] += 1
        else:
            acc["vol"].append(row["volPointResidual"])
        rows.append(row)

    def summary(acc):
        return {"priceRmse": _rmse(acc["price"]), "priceRmseUnit": PRICE_RMSE_UNIT, "priceCount": len(acc["price"]),
                "volPointRmse": _rmse(acc["vol"]), "volPointRmseUnit": VOL_RMSE_UNIT, "volCount": len(acc["vol"]),
                "pricedWithoutImpliedVolatility": acc["missingVol"], "excludedSpreadTooWide": acc["tooWide"]}

    return {**out, **meta, "baseProducerVersion": base.VERSION, "baseConfigurationSha256": out["configurationSha256"],
            "widthRule": {"basis": WIDTH_BASIS, "maxRelativeSpread": float(limit), "limitInclusive": True,
                          "spreadDefinition": "(ask - bid) / ((bid + ask) / 2), exact from the quoted decimals"},
            "quotes": rows,
            "fit": {"calibration": summary(fit["calibration"]), "holdout": summary(fit["holdout"]),
                    "holdoutDefinition": out["fit"]["holdoutDefinition"],
                    "baseProducerFit": {**out["fit"], "rmseUnit": PRICE_RMSE_UNIT, "widthRuleApplied": False}},
            "limitations": LIMITATIONS, "input": deepcopy(c)}
