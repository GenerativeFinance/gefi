"""Futures and option calendar spreads with type-specific mechanics (GF-M63).

Futures use a supplied cost-of-carry relation F(T) = S exp((r + u - y) T);
option calendars use the existing European Black76 forward pricer with a
volatility per expiry. The two paths share validation of dates, units and
positions only. Prices must be actual tradable contract prices; adjusted
continuous series are rejected rather than mixed with contract prices.
"""
from copy import deepcopy
from fractions import Fraction
import math

from .quote_iv import black_forward_price
from .reference_common import NumericalError, blocked, day, decimal, fields, format_money, identity, integer, metadata, ratio

VERSION = "calendar-spread-1.0.1"
LIMITATIONS = [
    "carry and volatility inputs are supplied assumptions, not calibrated forecasts",
    "near/far price difference is reported as an observed spread, not a universal roll-yield estimate",
    "no delivery, margin, financing of variation margin or early exercise modelling",
    "scenario P&L is deterministic revaluation under supplied shocks, not a probability-weighted forecast",
]


def _number(value):
    value = Fraction(value)
    return {"exact": ratio(value), "value": float(value)}


def _leg(leg, kind, valuation):
    names = "contractId expiryDate deliveryStart deliveryEnd multiplier quantity price priceBasis sourceId"
    if kind == "option":
        names = "contractId expiryDate multiplier quantity price priceBasis sourceId optionType strike forward discountFactor volatility"
    fields(leg, names, "legs")
    identity(leg["contractId"], "legs.contractId"); identity(leg["sourceId"], "legs.sourceId")
    if leg["priceBasis"] != "tradable_contract_price":
        raise NumericalError("CONTINUOUS_SERIES_NOT_TRADABLE", "legs.priceBasis")
    expiry = day(leg["expiryDate"], "legs.expiryDate")
    if expiry <= valuation:
        raise NumericalError("EXPIRY_NOT_AFTER_VALUATION", "legs.expiryDate")
    multiplier = decimal(leg["multiplier"], "legs.multiplier")
    price = decimal(leg["price"], "legs.price")
    quantity = integer(leg["quantity"], -100_000, 100_000, "legs.quantity")
    if multiplier <= 0 or quantity == 0 or price < 0 or (kind == "futures" and price == 0):
        raise NumericalError("LEG_DOMAIN", "legs")
    parsed = {"input": leg, "expiry": expiry, "years": Fraction((expiry - valuation).days, 365), "multiplier": multiplier,
              "quantity": quantity, "price": price}
    if kind == "futures":
        start, end = day(leg["deliveryStart"], "legs.deliveryStart"), day(leg["deliveryEnd"], "legs.deliveryEnd")
        if not expiry <= start <= end:
            raise NumericalError("DELIVERY_WINDOW", "legs.deliveryStart/deliveryEnd")
        parsed.update(deliveryStart=start, deliveryEnd=end)
    else:
        if leg["optionType"] not in ("call", "put"):
            raise NumericalError("OPTION_TYPE", "legs.optionType")
        for key in ("strike", "forward", "discountFactor", "volatility"):
            parsed[key] = decimal(leg[key], "legs." + key)
        if not (parsed["strike"] > 0 and parsed["forward"] > 0 and 0 < parsed["discountFactor"] <= 1 and 0 < parsed["volatility"] <= 5):
            raise NumericalError("OPTION_DOMAIN", "legs")
    return parsed


def _forward(spot, carry, years):
    return float(spot) * math.exp(float(carry) * float(years))


def _option_value(leg, forward_shift=0.0, vol_shift=0.0, days=0):
    years = max(float(leg["years"]) - days / 365, 0.0)
    return black_forward_price(float(leg["forward"]) * (1 + forward_shift), float(leg["strike"]), float(leg["discountFactor"]),
                               years, max(float(leg["volatility"]) + vol_shift, 0.0), leg["input"]["optionType"])


def calendar_spread(c):
    if not isinstance(c, dict):
        raise NumericalError("INPUT_FIELDS", "calendar_spread")
    meta = metadata(c, "GF-M63", VERSION)
    if c.get("requestedAssurance") == "proof_required":
        return blocked(meta)
    fields(c, "currency minorDigits contractType underlyingId valuationDate rollDaysBeforeDelivery near far carry scenarios requestedAssurance", "calendar_spread")
    format_money("0", c["currency"], c["minorDigits"])
    identity(c["underlyingId"], "underlyingId")
    kind = c["contractType"]
    if kind not in ("futures", "option"):
        raise NumericalError("UNSUPPORTED_CONTRACT", "contractType")
    valuation = day(c["valuationDate"], "valuationDate")
    roll_days = integer(c["rollDaysBeforeDelivery"], 0, 366, "rollDaysBeforeDelivery")
    near, far = _leg(c["near"], kind, valuation), _leg(c["far"], kind, valuation)
    if not near["expiry"] < far["expiry"]:
        raise NumericalError("EXPIRY_ORDER", "near/far.expiryDate")
    if near["input"]["contractId"] == far["input"]["contractId"]:
        raise NumericalError("DUPLICATE_ID", "contractId")
    # A calendar spread offsets underlying units; a contract-size mismatch must
    # be balanced by quantities rather than silently netted per contract.
    net_units = near["quantity"] * near["multiplier"] + far["quantity"] * far["multiplier"]
    if net_units != 0:
        raise NumericalError("UNIT_MISMATCH", "quantity*multiplier")
    if kind == "futures" and not near["deliveryEnd"] < far["deliveryStart"]:
        raise NumericalError("DELIVERY_WINDOW_OVERLAP", "deliveryStart/deliveryEnd")
    if kind == "option":
        if near["input"]["optionType"] != far["input"]["optionType"] or near["strike"] != far["strike"]:
            raise NumericalError("CALENDAR_STRIKE_OR_TYPE_MISMATCH", "strike/optionType")
    units = abs(far["quantity"] * far["multiplier"])
    spread_per_unit = far["price"] - near["price"]
    position_value = sum(leg["quantity"] * leg["multiplier"] * leg["price"] for leg in (near, far))
    anchor = near["deliveryStart"] if kind == "futures" else near["expiry"]
    roll_date = anchor.fromordinal(anchor.toordinal() - roll_days)
    roll = {"rollDate": roll_date.isoformat(), "anchor": "near_delivery_start" if kind == "futures" else "near_expiry",
            "status": "roll_window_passed" if roll_date < valuation else "scheduled",
            "daysUntilRoll": (roll_date - valuation).days}
    result = {**meta, "artifactType": "calendar_spread", "artifactVersion": 1, "contractType": kind, "currency": c["currency"],
              "priceUnit": "currency_per_underlying_unit", "positionUnit": "currency_per_spread_position", "dayCount": "ACT/365F",
              "priceBasis": "tradable_contract_price_only", "computationStatus": "computed_provisional",
              "spreadPerUnit": _number(spread_per_unit), "spreadUnits": _number(units), "positionValue": _number(position_value),
              "contracts": {"near": near["quantity"], "far": far["quantity"]}, "rollSchedule": roll,
              "permittedUse": "research_analysis_only_no_execution", "limitations": LIMITATIONS, "input": deepcopy(c)}
    if not isinstance(c["scenarios"], list) or len(c["scenarios"]) > 32:
        raise NumericalError("SCENARIO_LIMIT", "scenarios")
    if kind == "futures":
        carry = c["carry"]
        fields(carry, "spotPrice financingRate storageCostRate convenienceYield seasonalAdjustments sourceId", "carry")
        identity(carry["sourceId"], "carry.sourceId")
        spot = decimal(carry["spotPrice"], "carry.spotPrice")
        rates = [decimal(carry[k], "carry." + k) for k in ("financingRate", "storageCostRate", "convenienceYield")]
        if spot <= 0 or any(abs(r) > 1 for r in rates):
            raise NumericalError("CARRY_DOMAIN", "carry")
        net_carry = rates[0] + rates[1] - rates[2]
        seasonal = carry["seasonalAdjustments"]
        fields(seasonal, "near far", "carry.seasonalAdjustments")
        season = {k: decimal(seasonal[k], "carry.seasonalAdjustments." + k) for k in ("near", "far")}
        fair = {k: _forward(spot, net_carry, leg["years"]) + float(season[k]) for k, leg in (("near", near), ("far", far))}
        tau = float(far["years"] - near["years"])
        implied = math.log(float(far["price"]) / float(near["price"])) / tau
        # dF/dS = F/S under the carry relation; spread delta in currency per unit spot.
        spot_delta = sum(leg["quantity"] * float(leg["multiplier"]) * _forward(spot, net_carry, leg["years"]) / float(spot) for leg in (near, far))
        carry_delta = sum(leg["quantity"] * float(leg["multiplier"]) * _forward(spot, net_carry, leg["years"]) * float(leg["years"]) for leg in (near, far))
        rows = []
        for s in c["scenarios"]:
            fields(s, "id nearPriceChange farPriceChange", "scenarios")
            identity(s["id"], "scenarios.id")
            changes = {"near": decimal(s["nearPriceChange"], "nearPriceChange"), "far": decimal(s["farPriceChange"], "farPriceChange")}
            pnl = sum(leg["quantity"] * leg["multiplier"] * changes[k] for k, leg in (("near", near), ("far", far)))
            rows.append({"id": s["id"], "pnl": _number(pnl), "spreadChangePerUnit": _number(changes["far"] - changes["near"])})
        result.update(pricingModel="cost_of_carry_continuous", carry={
            "netCarryRate": _number(net_carry), "fairNearPrice": fair["near"], "fairFarPrice": fair["far"],
            "fairSpreadPerUnit": fair["far"] - fair["near"], "observedMinusFairSpreadPerUnit": float(spread_per_unit) - (fair["far"] - fair["near"]),
            "impliedCarryRateBetweenExpiries": implied, "seasonalAdjustmentSpread": _number(season["far"] - season["near"])},
            sensitivities={"spotDeltaCurrencyPerSpotUnit": spot_delta, "carryRateDeltaCurrencyPerUnitRate": carry_delta}, scenarios=rows)
        return result
    if c["carry"] is not None:
        raise NumericalError("CARRY_NOT_APPLICABLE", "carry")
    values = {k: _option_value(leg) for k, leg in (("near", near), ("far", far))}
    model_value = sum(leg["quantity"] * float(leg["multiplier"]) * values[k] for k, leg in (("near", near), ("far", far)))

    def bumped(**kw):
        return sum(leg["quantity"] * float(leg["multiplier"]) * _option_value(leg, **kw) for leg in (near, far))
    h = 1e-4
    sens = {"deltaPerUnitRelativeForward": (bumped(forward_shift=h) - bumped(forward_shift=-h)) / (2 * h),
            "vegaPerVolPoint": (bumped(vol_shift=h) - bumped(vol_shift=-h)) / (2 * h) / 100,
            "thetaPerCalendarDay": bumped(days=1) - model_value,
            "method": "central_finite_difference_on_position_value"}
    rows = []
    for s in c["scenarios"]:
        fields(s, "id forwardShift volShift daysForward", "scenarios")
        identity(s["id"], "scenarios.id")
        shift, vol = float(decimal(s["forwardShift"], "forwardShift")), float(decimal(s["volShift"], "volShift"))
        days = integer(s["daysForward"], 0, 3660, "daysForward")
        if shift <= -1:
            raise NumericalError("SCENARIO_DOMAIN", "forwardShift")
        rows.append({"id": s["id"], "pnl": bumped(forward_shift=shift, vol_shift=vol, days=days) - model_value,
                     "nearExpired": days >= (near["expiry"] - valuation).days})
    result.update(pricingModel="black76_per_expiry_volatility", modelLegValuesPerUnit=values, modelPositionValue=model_value,
                  observedMinusModelPositionValue=float(position_value) - model_value, sensitivities=sens, scenarios=rows)
    return result
