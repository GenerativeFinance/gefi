"""Pricing, calibration and point-in-time methods for the INT-10.02 specialist (#1652).

Every method takes `(arguments, evidence)` and returns a receipt-ready result, or raises `Refusal`. Conventions:

* European options on a forward F, strike K, discount factor D, years T and annualised volatility. Black (1976).
* Prices are computed with 60 significant digits and rounded to 12 decimals of a minor unit, half to even. If that
  would cross a no-arbitrage bound, the price is that exact bound instead.
* A quote is calibrated over its whole tick, premium +/- half a tick. If that interval reaches a no-arbitrage
  bound, the quote does not identify a volatility and none is returned.
* A record is visible only when it was both published and available at or before the cutoff. A well-formed record
  that is not yet visible never changes the answer, and the result does not mention that one exists.
"""
from datetime import timedelta
from decimal import ROUND_HALF_EVEN, Decimal, localcontext
from fractions import Fraction

from ..local_runtime.common import Refusal
from .inputs import currency, exact, fields, instant, name, ratio, rows

PI = Decimal("3.14159265358979323846264338327950288419716939937510582097494459230781640628620899862803482534211706798")
PRECISION = 60
QUANTUM = Decimal("1e-12")
MAX_VOLATILITY = 10
MAX_YEARS = 100


def _decimal(value):
    return Decimal(value.numerator) / Decimal(value.denominator)


def _normal_cdf(x):
    """N(x) = 1/2 + phi(x) * (x + x^3/3 + x^5/15 + ...). All terms share one sign, so nothing cancels."""
    if abs(x) > 30:  # the tail is below 1e-190
        return Decimal(int(x > 0))
    term = total = x
    odd = 1
    while term and abs(term) > abs(total) * Decimal("1e-65"):
        odd += 2
        term = term * x * x / odd
        total += term
    return Decimal("0.5") + total * (-x * x / 2).exp() / (2 * PI).sqrt()


def _price(forward, strike, discount, years, volatility, kind):
    """Unrounded Decimal price. The caller sets the working precision."""
    f, k, d = _decimal(forward), _decimal(strike), _decimal(discount)
    sign = 1 if kind == "call" else -1
    deviation = volatility * _decimal(years).sqrt()
    if deviation == 0:
        return d * max(sign * (f - k), Decimal(0))
    d1 = (f / k).ln() / deviation + deviation / 2
    return d * sign * (f * _normal_cdf(sign * d1) - k * _normal_cdf(sign * (d1 - deviation)))


def _contract(kind, forward, strike, discount, years):
    if kind not in ("call", "put"):
        raise Refusal("option_kind_invalid")
    forward, strike, discount, years = map(exact, (forward, strike, discount, years))
    if min(forward, strike, discount) <= 0 or not 0 <= years <= MAX_YEARS:
        raise Refusal("option_inputs_outside_profile")
    call = kind == "call"
    lower = discount * max(Fraction(), forward - strike if call else strike - forward)
    upper = discount * (forward if call else strike)
    return forward, strike, discount, years, lower, upper


def option_price(args, _evidence=None):
    unit, kind, *contract, volatility = fields(
        args, "currency", "option_kind", "forward_minor", "strike_minor", "discount", "years", "volatility")
    unit = currency(unit)
    forward, strike, discount, years, lower, upper = _contract(kind, *contract)
    volatility = exact(volatility)
    if not 0 <= volatility <= MAX_VOLATILITY:
        raise Refusal("volatility_outside_profile")
    with localcontext() as context:
        context.prec = PRECISION
        price = _price(forward, strike, discount, years, _decimal(volatility), kind)
        price = min(max(Fraction(price.quantize(QUANTUM, ROUND_HALF_EVEN)), lower), upper)
    return {"currency": unit, "unit": "minor", "method": "black-76", "price": ratio(price), "rounded_to": "1e-12",
            "lower_bound": ratio(lower), "upper_bound": ratio(upper)}


def _implied(target, contract, kind):
    """Bisect to an interval no wider than 1e-12, or None when even the largest volatility prices below target."""
    target, low, high = _decimal(target), Decimal(0), Decimal(MAX_VOLATILITY)
    if _price(*contract, high, kind) < target:
        return None
    while high - low > Decimal("1e-12"):
        middle = (low + high) / 2
        if _price(*contract, middle, kind) < target:
            low = middle
        else:
            high = middle
    return low, high


def calibrate_volatility(args, _evidence=None):
    unit, kind, *contract, premium, tick = fields(
        args, "currency", "option_kind", "forward_minor", "strike_minor", "discount", "years", "premium_minor", "tick_minor")
    currency(unit)
    *contract, lower, upper = _contract(kind, *contract)
    premium, tick = exact(premium), exact(tick)
    if contract[3] == 0:
        raise Refusal("expired_option_has_no_volatility")
    if premium < 0 or tick <= 0:
        raise Refusal("quote_outside_profile")
    result = {"method": "black-76", "volatility_minimum": None, "volatility_maximum": None,
              "lower_bound": ratio(lower), "upper_bound": ratio(upper)}
    if not lower <= premium <= upper:
        return {"state": "outside_bounds", **result}
    if premium - tick / 2 <= lower or premium + tick / 2 >= upper:
        return {"state": "not_identified", **result}
    with localcontext() as context:
        context.prec = PRECISION
        low, high = (_implied(premium + side * tick / 2, contract, kind) for side in (-1, 1))
    if low is None or high is None:
        return {"state": "above_search_limit", **result}
    return {"state": "identified", **result, "volatility_minimum": ratio(Fraction(low[0])),
            "volatility_maximum": ratio(Fraction(high[1]))}


def vintage_panel(args, _evidence=None):
    """Route each required series to the newest period visible at the cutoff, in its newest visible revision."""
    cutoff, required, max_age, records = fields(args, "cutoff", "required_series", "max_age_days", "records")
    cutoff = instant(cutoff)
    required = [name(item, "series") for item in rows(required, 32)]
    if len(set(required)) != len(required):
        raise Refusal("required_series_duplicate")
    if type(max_age) is not int or not 0 <= max_age <= 3660:
        raise Refusal("max_age_days_invalid")
    visible = {}
    for record in rows(records, 512):
        series, period_end, revision, published, available, value = fields(
            record, "series", "period_end", "revision", "published_at", "available_at", "value")
        name(series, "series"), name(revision, "revision")
        period, published, available, value = instant(period_end), instant(published), instant(available), exact(value)
        if not period <= published <= available:
            raise Refusal("vintage_clock_invalid")
        if available <= cutoff:
            visible.setdefault(series, []).append(((period, published, available), period_end, revision, value))
    selected = []
    for series in required:
        row = {"series": series, "state": "unavailable", "period_end": None, "revision": None, "value": None}
        if candidates := visible.get(series):
            newest = max(item[0] for item in candidates)
            winners = [item for item in candidates if item[0] == newest]
            if len(winners) != 1:
                raise Refusal("vintage_ambiguous")
            _, period_end, revision, value = winners[0]
            if cutoff - newest[0] > timedelta(days=max_age):
                row.update(state="stale", period_end=period_end, revision=revision)
            else:
                row.update(state="available", period_end=period_end, revision=revision, value=ratio(value))
        selected.append(row)
    return {"state": "complete" if all(row["state"] == "available" for row in selected) else "incomplete",
            "series": selected}


def split_leakage(args, _evidence=None):
    """List every way a walk-forward plan lets a decision see information it could not have had."""
    (splits,) = fields(args, "splits")
    findings, previous = [], None
    for index, split in enumerate(rows(splits, 256)):
        decision, training, start, end = fields(split, "decision_at", "training", "outcome_start", "outcome_end")
        decision, start, end = instant(decision), instant(start), instant(end)

        def found(reason, row=None):
            findings.append({"split": index, "training_row": row, "reason": reason})

        if previous is not None and decision <= previous:
            found("decision_not_after_previous")
        previous = decision
        if start <= decision:
            found("outcome_starts_before_decision_is_past")
        if end < start:
            found("outcome_window_inverted")
        for number, example in enumerate(rows(training, 512, "training_population_invalid")):
            as_of, label = map(instant, fields(example, "features_as_of", "label_available_at"))
            if label <= as_of:
                raise Refusal("training_label_clock_invalid")
            if as_of > decision:
                found("training_features_after_decision", number)
            if label > decision:
                found("training_label_after_decision", number)
    return {"state": "leakage" if findings else "clean", "splits": len(splits), "findings": findings}


METHODS = {"option-price": option_price, "calibrate-volatility": calibrate_volatility,
           "vintage-panel": vintage_panel, "split-leakage": split_leakage}
ESCALATION = "quant-method-review"
