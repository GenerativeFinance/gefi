"""European Black76 forward quotes and bounded annualized-volatility inversion."""
from copy import deepcopy
from fractions import Fraction
from hashlib import sha256
import json
import math

from .reference_common import NumericalError, blocked, day, decimal, fields, format_money, identity, integer, metadata, ratio

VERSION = "quote-iv-black76-1.0.0"


def artifact_digest(value):
    return sha256(json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()).hexdigest()


def _price_vega(forward, strike, discount, years, volatility, option_type):
    numbers = (forward, strike, discount, years, volatility)
    if any(type(x) not in (int, float) or not math.isfinite(x) for x in numbers) or option_type not in ("call", "put"):
        raise NumericalError("PRICING_DOMAIN", "black76")
    if not (0 < forward <= 1_000_000 and 0 < strike <= 1_000_000 and 0 < discount <= 10 and 0 <= years <= 50 and 0 <= volatility <= 5):
        raise NumericalError("PRICING_DOMAIN", "black76")
    intrinsic = discount * max((forward - strike) if option_type == "call" else (strike - forward), 0.0)
    if years == 0:
        return intrinsic, 0.0
    root_time = math.sqrt(years)
    if volatility == 0:
        vega = discount * forward * root_time / math.sqrt(2 * math.pi) if forward == strike else 0.0
        return intrinsic, vega
    stddev = volatility * root_time
    relative = (forward - strike) / strike
    log_ratio = math.log1p(relative) if relative > -0.5 else math.log(forward / strike)
    d1 = log_ratio / stddev + stddev / 2
    d2 = d1 - stddev
    normal = lambda x: 0.5 * math.erfc(-x / math.sqrt(2))
    # Price the OTM leg and use parity for the ITM leg; no subtraction of a
    # large intrinsic value from the supplied price is used in this formula.
    if forward <= strike:
        time_value = discount * (forward * normal(d1) - strike * normal(d2))
    else:
        time_value = discount * (strike * normal(-d2) - forward * normal(-d1))
    roundoff_limit = 8 * math.ulp(discount * max(forward, strike))
    if time_value < -roundoff_limit:
        raise NumericalError("NEGATIVE_COMPUTED_TIME_VALUE", "black76")
    time_value = max(0.0, time_value)
    price = intrinsic + time_value
    vega = discount * forward * math.exp(-0.5 * d1 * d1) * root_time / math.sqrt(2 * math.pi)
    return price, vega


def black_forward_price(forward, strike, discount, years, volatility, option_type):
    """Price per one underlying unit; volatility is annualized, not stddev."""
    return _price_vega(forward, strike, discount, years, volatility, option_type)[0]


def _settings(c):
    fields(c, "maxVolatility priceTolerance volatilityTolerance minimumVega maxIterations parityTolerance", "solver")
    values = {key: float(decimal(c[key], "solver." + key)) for key in c if key != "maxIterations"}
    if not 0 < values["maxVolatility"] <= 5 or not 0 <= values["minimumVega"] <= 1_000_000:
        raise NumericalError("SOLVER_DOMAIN", "solver")
    if any(not 1e-12 <= values[key] <= 1e-4 for key in ("priceTolerance", "volatilityTolerance", "parityTolerance")):
        raise NumericalError("SOLVER_TOLERANCE", "solver")
    values["maxIterations"] = integer(c["maxIterations"], 1, 128, "maxIterations")
    return values


def _quote(q, valuation):
    fields(q, "id sourceId contractType expiryDate yearFraction strike optionType forward discountFactor bid ask", "quote")
    identity(q["id"]); identity(q["sourceId"], "sourceId")
    if q["contractType"] != "european_forward_option":
        raise NumericalError("UNSUPPORTED_CONTRACT", "contractType")
    if q["optionType"] not in ("call", "put"):
        raise NumericalError("OPTION_TYPE", "optionType")
    expiry = day(q["expiryDate"], "expiryDate")
    if expiry < valuation:
        raise NumericalError("EXPIRY_BEFORE_VALUATION", "expiryDate")
    years = Fraction((expiry - valuation).days, 365)
    supplied_years = decimal(q["yearFraction"], "yearFraction")
    if not 0 <= years <= 50 or not 0 <= supplied_years <= 50 or abs(supplied_years - years) > Fraction(1, 10**12):
        raise NumericalError("DAY_COUNT_MISMATCH", "yearFraction")
    f, k, d, bid, ask = [decimal(q[key], key) for key in ("forward", "strike", "discountFactor", "bid", "ask")]
    if not f > 0 or not k > 0 or not 0 < d <= 10 or bid < 0 or ask < 0:
        raise NumericalError("QUOTE_DOMAIN", "forward/strike/discountFactor/bid/ask")
    if bid > ask:
        raise NumericalError("CROSSED_QUOTE", "bid/ask")
    lower = d * max(f-k if q["optionType"] == "call" else k-f, 0)
    upper = d * (f if q["optionType"] == "call" else k)
    mid = (bid + ask) / 2
    # Executable spread bounds differ from point-price bounds: a bid below
    # intrinsic or an ask above the upper point bound is not itself arbitrage.
    if ask < lower:
        raise NumericalError("ASK_BELOW_INTRINSIC_BOUND", "ask")
    if bid > upper:
        raise NumericalError("BID_ABOVE_UPPER_BOUND", "bid")
    if not lower <= mid <= upper:
        raise NumericalError("MID_OUTSIDE_PRICE_BOUNDS", "bid/ask")
    return {"input": deepcopy(q), "f": float(f), "k": float(k), "d": float(d), "t": float(years),
            "f_exact": f, "k_exact": k, "d_exact": d, "t_exact": years,
            "bid_exact": bid, "ask_exact": ask, "mid_exact": mid, "lower_exact": lower, "upper_exact": upper}


def _invert(q, solver):
    price = lambda vol: _price_vega(q["f"], q["k"], q["d"], q["t"], vol, q["input"]["optionType"])
    target = float(q["mid_exact"])
    lower, upper = 0.0, solver["maxVolatility"]
    low_price, high_price = price(lower)[0], price(upper)[0]
    candidate, iterations, converged = None, 0, False
    if q["t"] == 0:
        status = "expired_no_identifiable_volatility" if abs(target-low_price) <= solver["priceTolerance"] else "expired_price_mismatch"
    elif q["mid_exact"] == q["upper_exact"]:
        status = "no_finite_implied_volatility"
    elif float(q["upper_exact"]) - target <= solver["priceTolerance"]:
        status = "upper_boundary_unidentifiable"
    elif q["mid_exact"] == q["lower_exact"]:
        candidate, converged, status = 0.0, True, "zero_volatility_boundary"
        upper = 0.0
    elif target > high_price:
        status = "outside_solver_volatility_bracket"
    else:
        status = "iteration_limit"
        for iterations in range(1, solver["maxIterations"] + 1):
            candidate = (lower + upper) / 2
            value = price(candidate)[0]
            if abs(value-target) <= solver["priceTolerance"] and upper-lower <= solver["volatilityTolerance"]:
                converged, status = True, "converged"
                break
            if value < target:
                lower = candidate
            else:
                upper = candidate
    observed, vega = price(candidate) if candidate is not None else (None, None)
    ill = vega is not None and vega <= solver["minimumVega"]
    if converged and ill and status != "zero_volatility_boundary":
        status = "ill_conditioned"
    accepted = converged and not ill
    return {"status": status, "acceptedForCalibration": accepted, "impliedVolatility": candidate if accepted else None,
            "candidateImpliedVolatility": candidate, "reconstructedPrice": observed,
            "priceResidual": observed-target if observed is not None else None,
            "vegaPerAnnualizedVolatility": vega, "illConditioned": ill,
            "linearizedHalfSpreadVolatility": float(q["ask_exact"]-q["bid_exact"])/(2*vega) if vega and not ill else None,
            "solver": {"method": "bounded_bisection", "iterations": iterations, "converged": converged,
                       "volatilityBracket": [lower, upper], "initialPriceBracket": [low_price, high_price],
                       "priceTolerance": solver["priceTolerance"], "volatilityTolerance": solver["volatilityTolerance"],
                       "maxIterations": solver["maxIterations"], "minimumVega": solver["minimumVega"]}}


def quote_iv(c):
    if not isinstance(c, dict):
        raise NumericalError("INPUT_FIELDS", "quote_iv")
    meta = metadata(c, "GF-M89", VERSION)
    if c.get("requestedAssurance") == "proof_required":
        return blocked(meta)
    fields(c, "currency minorDigits underlyingId valuationDate pricingConvention volatilityUnit dayCount solver quotes requestedAssurance", "quote_iv")
    format_money("0", c["currency"], c["minorDigits"])
    identity(c["underlyingId"], "underlyingId")
    valuation = day(c["valuationDate"], "valuationDate")
    if c["pricingConvention"] != "european_black76_forward" or c["volatilityUnit"] != "annualized_decimal" or c["dayCount"] != "ACT/365F":
        raise NumericalError("UNSUPPORTED_PRICING_CONVENTION", "pricingConvention/volatilityUnit/dayCount")
    solver = _settings(c["solver"])
    if not isinstance(c["quotes"], list) or not 1 <= len(c["quotes"]) <= 64:
        raise NumericalError("QUOTE_LIMIT", "quotes")
    rows, parsed, seen = [], {}, set()
    for index, supplied in enumerate(c["quotes"]):
        key = supplied.get("id") if isinstance(supplied, dict) else None
        if isinstance(key, str) and key in seen:
            raise NumericalError("DUPLICATE_QUOTE_ID", "quotes.id")
        if isinstance(key, str):
            seen.add(key)
        try:
            q = _quote(supplied, valuation)
            parsed[index] = q
            rows.append({"id": key, "sourceId": supplied["sourceId"], "expiryDate": supplied["expiryDate"],
                         "optionType": supplied["optionType"], "yearFraction": q["t"], "yearFractionExact": ratio(q["t_exact"]),
                         "forward": q["f"], "strike": q["k"], "discountFactor": q["d"],
                         "bid": float(q["bid_exact"]), "ask": float(q["ask_exact"]), "mid": float(q["mid_exact"]),
                         "lowerPriceBound": float(q["lower_exact"]), "upperPriceBound": float(q["upper_exact"]),
                         "status": "validated_pending_parity", "acceptedForCalibration": False})
        except NumericalError as error:
            rows.append({"id": key if isinstance(key, str) else None, "status": "excluded_invalid_quote", "code": error.code, "field": error.field, "acceptedForCalibration": False})
    tenor_contexts, contracts = {}, {}
    for index, q in parsed.items():
        expiry = q["input"]["expiryDate"]
        tenor_contexts.setdefault(expiry, {}).setdefault((q["f_exact"], q["d_exact"], q["t_exact"]), []).append(index)
        contract = (expiry, q["k_exact"], q["input"]["optionType"])
        contracts.setdefault(contract, []).append(index)
    for contexts in tenor_contexts.values():
        if len(contexts) > 1:
            for indexes in contexts.values():
                for index in indexes:
                    rows[index].update(status="inconsistent_tenor_market_context", acceptedForCalibration=False)
    for indexes in contracts.values():
        if len(indexes) > 1:
            for index in indexes:
                rows[index].update(status="duplicate_contract_quote", acceptedForCalibration=False)
    parity = []
    for (expiry, strike, kind), indexes in contracts.items():
        if kind != "call" or len(indexes) != 1:
            continue
        others = contracts.get((expiry, strike, "put"), [])
        if len(others) != 1:
            continue
        i, j = indexes[0], others[0]
        if rows[i]["status"] != "validated_pending_parity" or rows[j]["status"] != "validated_pending_parity":
            continue
        call, put = parsed[i], parsed[j]
        required = call["d_exact"] * (call["f_exact"] - call["k_exact"])
        left, right = call["bid_exact"] - put["ask_exact"], call["ask_exact"] - put["bid_exact"]
        tolerance = decimal(c["solver"]["parityTolerance"], "parityTolerance")
        matched = left-tolerance <= required <= right+tolerance
        parity.append({"callId": rows[i]["id"], "putId": rows[j]["id"], "requiredForwardParity": float(required),
                       "spreadDifferenceBounds": [float(left), float(right)], "midpointResidual": float(call["mid_exact"]-put["mid_exact"]-required),
                       "matched": matched, "tolerance": float(tolerance)})
        if not matched:
            for index in (i, j):
                rows[index].update(status="put_call_spread_parity_failed", acceptedForCalibration=False)
    for index, q in parsed.items():
        if rows[index]["status"] == "validated_pending_parity":
            rows[index].update(_invert(q, solver))
    accepted = sum(row["acceptedForCalibration"] for row in rows)
    result = {**meta, "artifactType": "validated_european_forward_quote_iv", "artifactVersion": 1,
              "currency": c["currency"], "minorDigits": c["minorDigits"], "underlyingId": c["underlyingId"], "valuationDate": c["valuationDate"],
              "pricingConvention": c["pricingConvention"], "dayCount": c["dayCount"], "volatilityUnit": c["volatilityUnit"],
              "priceUnit": "currency_per_one_underlying_unit_unrounded", "minorDigitsPolicy": "display_context_only_not_posted_cash",
              "numericBackend": "CPython_math_binary64", "roundoffPolicy": "negative_OTM_time_value_floored_only_within_8_ulp_of_price_scale",
              "computationStatus": "computed_provisional" if accepted == len(rows) else "computed_with_exclusions" if accepted else "unavailable_no_identifiable_quotes",
              "acceptedCount": accepted, "excludedCount": len(rows)-accepted, "quotes": rows, "parityChecks": parity,
              "input": deepcopy(c), "linearizedUncertaintyStatus": "local_spread_over_vega_not_statistical_confidence"}
    result["artifactSha256"] = artifact_digest(result)
    return result
