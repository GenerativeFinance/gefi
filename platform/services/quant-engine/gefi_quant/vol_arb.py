"""Option quote residuals against a supplied calibrated Black76 surface (GF-M64).

Quote validation, put/call spread parity and implied-volatility inversion are
delegated to the existing `quote_iv` producer. This slice adds residuals versus
a caller-supplied per-expiry Black76 volatility, bid/ask-aware classification
after transaction and financing costs, analytic Greeks, static no-arbitrage
diagnostics and calibration/holdout separation. A residual is a disagreement
with a model, not evidence of mispricing. SABR/Heston are not implemented.
"""
from copy import deepcopy
import math

from .quote_iv import black_forward_price, quote_iv
from .reference_common import NumericalError, blocked, day, decimal, fields, identity, metadata

VERSION = "vol-arb-black76-residual-1.0.0"
EXCLUDED = ("excluded_invalid_quote", "inconsistent_tenor_market_context", "duplicate_contract_quote", "put_call_spread_parity_failed")
LIMITATIONS = [
    "surface is a supplied per-expiry Black76 volatility; its calibration provenance is caller declared",
    "residual classification is not proof of mispricing; stale quotes, spread width and contract features can explain it",
    "European exercise only; no dividends beyond the supplied forward, no early exercise, no borrow constraints",
    "hedge scenarios are deterministic revaluations, not a hedging-error distribution",
]


def _norm_cdf(x):
    return 0.5 * math.erfc(-x / math.sqrt(2))


def greeks(forward, strike, discount, years, vol, option_type):
    """Black76 Greeks per one underlying unit, with respect to the forward."""
    if years <= 0 or vol <= 0:
        raise NumericalError("GREEKS_DOMAIN", "years/volatility")
    s = vol * math.sqrt(years)
    d1 = math.log(forward / strike) / s + s / 2
    d2 = d1 - s
    pdf = math.exp(-d1 * d1 / 2) / math.sqrt(2 * math.pi)
    delta = discount * (_norm_cdf(d1) if option_type == "call" else _norm_cdf(d1) - 1)
    gamma = discount * pdf / (forward * s)
    vega = discount * forward * pdf * math.sqrt(years)
    # Theta in calendar time with the discount factor held fixed per unit time:
    # the decay of optionality only (discount drift excluded and documented).
    theta = -discount * forward * pdf * vol / (2 * math.sqrt(years))
    return {"deltaForward": delta, "gammaForward": gamma, "vegaPerUnitVol": vega, "thetaPerYearFixedDiscount": theta, "d1": d1, "d2": d2}


def _surface(rows):
    if not isinstance(rows, list) or not 1 <= len(rows) <= 32:
        raise NumericalError("SURFACE_LIMIT", "surface.expiries")
    out = {}
    for r in rows:
        fields(r, "expiryDate volatility", "surface.expiries")
        day(r["expiryDate"], "surface.expiryDate")
        vol = decimal(r["volatility"], "surface.volatility")
        if not 0 < vol <= 5 or r["expiryDate"] in out:
            raise NumericalError("SURFACE_DOMAIN", "surface.expiries")
        out[r["expiryDate"]] = float(vol)
    return out


def _rmse(values):
    return math.sqrt(sum(v * v for v in values) / len(values)) if values else None


def vol_arb(c):
    if not isinstance(c, dict):
        raise NumericalError("INPUT_FIELDS", "vol_arb")
    meta = metadata(c, "GF-M64", VERSION)
    if c.get("requestedAssurance") == "proof_required":
        return blocked(meta)
    fields(c, "currency minorDigits underlyingId valuationDate pricingConvention volatilityUnit dayCount solver quotes surface costs hedgeScenarios requestedAssurance", "vol_arb")
    s = c["surface"]
    fields(s, "model calibrationId sourceId calibrationQuoteIds fittingObjective expiries", "surface")
    if s["model"] != "black76_per_expiry_volatility":
        raise NumericalError("UNSUPPORTED_SURFACE_MODEL", "surface.model")
    identity(s["calibrationId"], "surface.calibrationId"); identity(s["sourceId"], "surface.sourceId")
    if s["fittingObjective"] not in ("vega_weighted_price_least_squares", "implied_volatility_least_squares", "supplied_external"):
        raise NumericalError("FITTING_OBJECTIVE", "surface.fittingObjective")
    surface = _surface(s["expiries"])
    if not isinstance(s["calibrationQuoteIds"], list) or len(set(s["calibrationQuoteIds"])) != len(s["calibrationQuoteIds"]):
        raise NumericalError("CALIBRATION_IDS", "surface.calibrationQuoteIds")
    calibration_ids = set(s["calibrationQuoteIds"])
    costs = c["costs"]
    fields(costs, "transactionCostPerUnit financingRateAnnual", "costs")
    cost_unit, financing = decimal(costs["transactionCostPerUnit"], "transactionCostPerUnit"), decimal(costs["financingRateAnnual"], "financingRateAnnual")
    if cost_unit < 0 or not 0 <= financing <= 1:
        raise NumericalError("COST_DOMAIN", "costs")
    if not isinstance(c["quotes"], list):
        raise NumericalError("QUOTE_LIMIT", "quotes")
    roles = {}
    for q in c["quotes"]:
        if isinstance(q, dict) and isinstance(q.get("id"), str):
            roles[q["id"]] = "calibration" if q["id"] in calibration_ids else "holdout"
    unknown = calibration_ids - set(roles)
    if unknown:
        raise NumericalError("CALIBRATION_ID_NOT_QUOTED", "surface.calibrationQuoteIds")
    validated = quote_iv({k: deepcopy(c[k]) for k in ("currency", "minorDigits", "underlyingId", "valuationDate", "pricingConvention",
                                                      "volatilityUnit", "dayCount", "solver", "quotes", "requestedAssurance")})
    if not isinstance(c["hedgeScenarios"], list) or len(c["hedgeScenarios"]) > 16:
        raise NumericalError("SCENARIO_LIMIT", "hedgeScenarios")
    scenarios = []
    for h in c["hedgeScenarios"]:
        fields(h, "id forwardShift volShift", "hedgeScenarios")
        identity(h["id"], "hedgeScenarios.id")
        shift, vol = float(decimal(h["forwardShift"], "forwardShift")), float(decimal(h["volShift"], "volShift"))
        if shift <= -1:
            raise NumericalError("SCENARIO_DOMAIN", "forwardShift")
        scenarios.append((h["id"], shift, vol))

    rows, residuals = [], {"calibration": [], "holdout": []}
    by_expiry = {}
    for q in validated["quotes"]:
        role = roles.get(q["id"], "holdout")
        base = {"id": q["id"], "role": role, "quoteStatus": q["status"]}
        if q["status"] in EXCLUDED:
            rows.append({**base, "classification": "excluded", "code": q.get("code", q["status"])})
            continue
        vol = surface.get(q["expiryDate"])
        if vol is None:
            rows.append({**base, "classification": "no_surface_for_expiry"})
            continue
        t, f, k, d, kind = q["yearFraction"], q["forward"], q["strike"], q["discountFactor"], q["optionType"]
        if t == 0:
            rows.append({**base, "classification": "expired_excluded"})
            continue
        model = black_forward_price(f, k, d, t, vol, kind)
        g = greeks(f, k, d, t, vol, kind)
        financing_cost = model * float(financing) * t
        total_cost = float(cost_unit) + financing_cost
        if model < q["bid"]:
            edge, cls = q["bid"] - model, "quote_rich_model_below_bid"
        elif model > q["ask"]:
            edge, cls = model - q["ask"], "quote_cheap_model_above_ask"
        else:
            edge, cls = 0.0, "model_inside_bid_ask"
        net = edge - total_cost if edge > 0 else 0.0
        if edge > 0 and net <= 0:
            cls += "_not_surviving_costs"
        iv = q.get("impliedVolatility")
        row = {**base, "classification": cls, "modelVolatility": vol, "modelPrice": model, "mid": q["mid"],
               "priceResidualMidMinusModel": q["mid"] - model,
               "volPointResidual": (iv - vol) * 100 if iv is not None else None, "impliedVolatility": iv,
               "grossEdgePerUnit": edge, "transactionCostPerUnit": float(cost_unit), "financingCostPerUnit": financing_cost,
               "netEdgePerUnit": net, "greeks": g, "hedgeScenarios": []}
        # Delta-hedged revaluation with a forward hedge; the forward hedge pays
        # discount * change in forward per unit (same discount factor).
        for key, shift, dv in scenarios:
            new = black_forward_price(f * (1 + shift), k, d, t, max(vol + dv, 0.0), kind)
            option_pnl = new - model
            hedge_pnl = -g["deltaForward"] * f * shift
            row["hedgeScenarios"].append({"id": key, "optionPnL": option_pnl, "hedgePnL": hedge_pnl, "hedgedPnL": option_pnl + hedge_pnl})
        rows.append(row)
        residuals[role].append(q["mid"] - model)
        by_expiry.setdefault((q["expiryDate"], kind), []).append((k, q["mid"], q["id"]))

    diagnostics = []
    for (expiry, kind), values in sorted(by_expiry.items()):
        values.sort()
        for (k1, p1, i1), (k2, p2, i2) in zip(values, values[1:]):
            bad = p2 > p1 if kind == "call" else p2 < p1
            if bad:
                diagnostics.append({"type": "strike_monotonicity", "expiryDate": expiry, "optionType": kind, "quoteIds": [i1, i2]})
        for (k1, p1, i1), (k2, p2, i2), (k3, p3, i3) in zip(values, values[1:], values[2:]):
            w = (k3 - k2) / (k3 - k1)
            if p2 > w * p1 + (1 - w) * p3 + 1e-12:
                diagnostics.append({"type": "butterfly_convexity", "expiryDate": expiry, "optionType": kind, "quoteIds": [i1, i2, i3]})
    valuation = day(c["valuationDate"], "valuationDate")
    ordered = sorted(surface.items())
    variances = [(e, v * v * (day(e, "surface") - valuation).days / 365) for e, v in ordered]
    for (e1, w1), (e2, w2) in zip(variances, variances[1:]):
        if w2 < w1:
            diagnostics.append({"type": "calendar_total_variance_decreasing", "expiries": [e1, e2]})
    return {**meta, "artifactType": "option_vol_arb_residuals", "artifactVersion": 1, "currency": c["currency"],
            "priceUnit": "currency_per_one_underlying_unit_unrounded", "volatilityUnit": "annualized_decimal",
            "volPointUnit": "annualized_volatility_percentage_points", "surface": {"model": s["model"], "calibrationId": s["calibrationId"],
            "fittingObjective": s["fittingObjective"], "calibrationQuoteCount": len(calibration_ids)},
            "quoteValidationArtifactSha256": validated["artifactSha256"], "computationStatus": "computed_provisional",
            "quotes": rows, "fit": {"calibrationRmse": _rmse(residuals["calibration"]), "holdoutRmse": _rmse(residuals["holdout"]),
                                    "calibrationCount": len(residuals["calibration"]), "holdoutCount": len(residuals["holdout"]),
                                    "holdoutDefinition": "quotes_not_listed_in_surface.calibrationQuoteIds"},
            "arbitrageDiagnostics": diagnostics, "permittedUse": "research_analysis_only_no_execution", "limitations": LIMITATIONS,
            "input": deepcopy(c)}
