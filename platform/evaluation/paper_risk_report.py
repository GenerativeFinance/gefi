"""Concentration, drawdown, expected shortfall and stress for one paper portfolio, read against its mandate (#1545).

Measured history and modelled losses are kept apart. A figure that incomplete data cannot support is withheld, and its
limit is then "not evaluated", never "within". The one exception is a drawdown with missing days: it can only be larger.
"""
from fractions import Fraction

from gefi_quant.cash import NumericalError, amount, checked, day, format_money, integer, round_even
from gefi_quant.forecast_common import rows
from gefi_quant.reference_common import fields, identity, nonnegative

VERSION, PPM = "paper-risk-report-1.0.0", 1_000_000
LIMITS = ("maxIssuerPpm", "maxDrawdownPpm", "maxShortfallPpm", "maxStressLossPpm")


def _ppm(value):
    return round_even(value.numerator * PPM, value.denominator)


def _unavailable(reason, **detail):
    return {"status": "unavailable", "reason": reason, **detail}


def _check(measure, value, limit, complete=True):
    """Compared as exact fractions, so rounding cannot hide a breach. A figure equal to its limit is within it."""
    state = "not_evaluated" if value is None else "breach" if value > Fraction(limit, PPM) else "within" if complete else "not_evaluated"
    return {"measure": measure, "limitPpm": limit, "state": state, "observedPpm": None if value is None else _ppm(value)}


def _holdings(raw, as_of):
    values, issuers, unpriced = {}, {}, []
    for i, row in enumerate(rows(raw, "holdings", 1000, 1)):
        path = f"holdings.{i}"
        fields(row, "id issuer valueMinor markDate", path)
        key = identity(row["id"], f"{path}.id")
        if key in issuers:
            raise NumericalError("DUPLICATE_HOLDING", f"{path}.id")
        issuers[key] = identity(row["issuer"], f"{path}.issuer")
        if (row["valueMinor"] is None) != (row["markDate"] is None):
            raise NumericalError("MARK_INCOMPLETE", path)
        if row["valueMinor"] is None:
            unpriced.append({"id": key, "state": "missing", "markDate": None})
            continue
        marked = day(row["markDate"], f"{path}.markDate")
        if marked > as_of:
            raise NumericalError("MARK_AFTER_REPORT", f"{path}.markDate")
        values[key] = nonnegative(row["valueMinor"], f"{path}.valueMinor")
        if marked < as_of:
            unpriced.append({"id": key, "state": "stale", "markDate": row["markDate"]})
    return values, issuers, unpriced


def _history(raw, as_of):
    """Closing values for every declared date; null where none was recorded."""
    dates, values = [], []
    for i, row in enumerate(rows(raw, "history", 5000, 2)):
        path = f"history.{i}"
        fields(row, "date valueMinor", path)
        dates.append(day(row["date"], f"{path}.date"))
        if len(dates) > 1 and dates[-1] <= dates[-2]:
            raise NumericalError("DATE_ORDER", f"{path}.date")
        value = None if row["valueMinor"] is None else amount(row["valueMinor"], f"{path}.valueMinor")
        if value is not None and value <= 0:
            raise NumericalError("NON_POSITIVE_VALUE", f"{path}.valueMinor")
        values.append(value)
    if dates[-1] != as_of:
        raise NumericalError("WINDOW_END", "history")
    return dates, values


def _drawdown(values):
    peak, worst = None, Fraction(0)
    for value in values:
        if value is not None:
            peak = value if peak is None else max(peak, value)
            worst = max(worst, Fraction(peak - value, peak))
    return worst


def _shortfall(values, confidence):
    """Mean of the worst (1 - confidence) share of daily returns; the last one counts in part when the share is not whole."""
    losses = sorted((1 - Fraction(b, a) for a, b in zip(values, values[1:])), reverse=True)
    share = len(losses) * Fraction(PPM - confidence, PPM)
    if share < 1:
        return None, len(losses)
    whole = share.numerator // share.denominator
    total = sum(losses[:whole], Fraction(0)) + ((share - whole) * losses[whole] if whole < len(losses) else 0)
    return total / share, len(losses)


def risk_report(request):
    fields(request, "id currency minorDigits asOf cashMinor holdings history confidencePpm stress mandate", "request")
    identity(request["id"], "id")
    format_money("0", request["currency"], request["minorDigits"])
    as_of, cash = day(request["asOf"], "asOf"), nonnegative(request["cashMinor"], "cashMinor")
    confidence = integer(request["confidencePpm"], 500_000, 999_999, "confidencePpm")
    mandate = request["mandate"]
    fields(mandate, "id version limits", "mandate")
    fields(mandate["limits"], " ".join(LIMITS), "mandate.limits")
    limits = {key: integer(mandate["limits"][key], 0, PPM, f"mandate.limits.{key}") for key in LIMITS}
    values, issuers, unpriced = _holdings(request["holdings"], as_of)
    dates, history = _history(request["history"], as_of)
    observed = sum(value is not None for value in history)
    window = {"start": dates[0].isoformat(), "end": dates[-1].isoformat(), "expectedDays": len(dates), "observedDays": observed}
    total, checks = None if unpriced else checked(cash + sum(values.values()), "netAssetValueMinor"), []

    if total is None:
        concentration, largest = _unavailable("HOLDING_NOT_PRICED"), None
    elif total == 0:
        concentration, largest = _unavailable("NO_VALUE"), None
    else:
        by_issuer = {}
        for key, value in values.items():
            by_issuer[issuers[key]] = by_issuer.get(issuers[key], 0) + value
        name = min(by_issuer, key=lambda issuer: (-by_issuer[issuer], issuer))
        largest = Fraction(by_issuer[name], total)
        concentration = {"status": "computed", "basis": "measured", "largestIssuer": name, "sharePpm": _ppm(largest),
                         "issuers": {issuer: str(value) for issuer, value in sorted(by_issuer.items())}}
    checks.append(_check("issuer_concentration", largest, limits["maxIssuerPpm"]))

    complete = observed == len(history)
    if observed < 2:
        drawdown, worst = _unavailable("HISTORY_MISSING"), None
    else:
        worst = _drawdown(history)
        drawdown = {"status": "computed" if complete else "at_least", "basis": "measured", "lossPpm": _ppm(worst)}
    checks.append(_check("drawdown", worst, limits["maxDrawdownPpm"], complete))

    if complete:
        tail, count = _shortfall(history, confidence)
        shortfall = _unavailable("TAIL_SMALLER_THAN_ONE_DAY", returns=count) if tail is None else {
            "status": "computed", "basis": "measured", "method": "historical_mean_of_tail", "horizon": "one_declared_date", "lossPpm": _ppm(tail), "returns": count}
    else:
        tail, shortfall = None, _unavailable("HISTORY_MISSING")
    checks.append(_check("expected_shortfall", tail, limits["maxShortfallPpm"]))

    stress, seen = [], set()
    for i, row in enumerate(rows(request["stress"], "stress", 32, 1)):
        path = f"stress.{i}"
        fields(row, "id modelVersion changePpm", path)
        name = identity(row["id"], f"{path}.id")
        if name in seen or not isinstance(row["changePpm"], dict) or set(row["changePpm"]) - set(issuers):
            raise NumericalError("STRESS_INPUT", path)
        seen.add(name)
        moves = {key: integer(value, -PPM, 10 * PPM, f"{path}.changePpm") for key, value in row["changePpm"].items()}
        base = {"id": name, "modelVersion": identity(row["modelVersion"], f"{path}.modelVersion"), "basis": "modelled", "notCovered": sorted(set(issuers) - set(moves))}
        if total is None or total == 0 or base["notCovered"]:
            loss = None
            stress.append(base | _unavailable("HOLDING_NOT_COVERED" if base["notCovered"] else concentration["reason"]))
        else:
            change = sum(Fraction(values[key] * move, PPM) for key, move in moves.items())
            loss = -change / total
            stress.append(base | {"status": "computed", "changeMinor": str(checked(round_even(change.numerator, change.denominator))), "lossPpm": _ppm(loss)})
        checks.append(_check(f"stress:{name}", loss, limits["maxStressLossPpm"]))

    states = {check["state"] for check in checks}
    return {"version": VERSION, "id": request["id"], "currency": request["currency"], "minorDigits": request["minorDigits"], "asOf": request["asOf"], "window": window, "confidencePpm": confidence,
            "netAssetValueMinor": None if total is None else str(total), "notCurrentlyPriced": unpriced, "concentration": concentration, "drawdown": drawdown, "expectedShortfall": shortfall,
            "stress": stress, "mandate": {"id": identity(mandate["id"], "mandate.id"), "version": identity(mandate["version"], "mandate.version"), "checks": checks,
                                         "state": "breach" if "breach" in states else "not_fully_evaluated" if "not_evaluated" in states else "within"},
            "scope": "paper_portfolio_no_orders"}
