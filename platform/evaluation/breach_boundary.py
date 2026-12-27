"""The smallest revenue decline that breaches a reserve or covenant, to one part per million, at every horizon. Synthetic (#1544).

A larger decline never raises the cash or the collections of any month: billing, on-time receipts and late receipts all
fall with it. So for one late share there is one boundary, found by bisection and then checked on both sides. Across
several late shares there is a different boundary for each, and no single number is reported.
"""
from __future__ import annotations

from gefi_quant.cash import NumericalError, amount, integer
from scenario_set import PPM, _fields, _refuse, _text, cash_path, digest, validate

MAX_WORK = 200_000  # path months: late shares x horizons x periods


COVENANTS = {"minimum_cash": ("minimumCashMinor",), "minimum_coverage": ("debtObligationIds", "windowPeriods", "minimumRatioPpm"),
             "maximum_leverage": ("debtObligationIds", "windowPeriods", "debtMinor", "maximumRatioPpm")}


def _limits(spec, covenants):
    """Every limit as a minimum amount in a month. The reserve applies in every month, a covenant only when it is tested.

    A ratio is restated as the smallest trailing cash flow that meets it, so it is compared in whole minor units and never
    divided. Trailing cash flow is what was collected less every obligation that is not debt.
    """
    rows = [{"limit": "reserve", "index": index, "measure": "closing_cash", "minimum": int(spec["reserveMinor"])} for index in range(len(spec["periods"]))]
    if not isinstance(covenants, list) or len(covenants) > 20:
        _refuse("INVALID_COVENANTS", "covenants")
    for row in covenants:
        kind = row.get("kind") if isinstance(row, dict) else None
        if not isinstance(kind, str) or kind not in COVENANTS:
            _refuse("INVALID_COVENANTS", "covenant.kind")
        _fields(row, ("id", "kind", "testedPeriods") + COVENANTS[kind], "covenant")
        name, tested = _text(row["id"], "covenant.id", r"[A-Za-z0-9][A-Za-z0-9._:-]{0,127}"), row["testedPeriods"]
        if not isinstance(tested, list) or not tested or len(set(map(str, tested))) != len(tested) or any(p not in spec["periods"] for p in tested):
            _refuse("INCOMPATIBLE_PERIODS", f"{name}.testedPeriods")
        if kind == "minimum_cash":
            floor = amount(row["minimumCashMinor"], f"{name}.minimumCashMinor")
            rows += [{"limit": name, "index": spec["periods"].index(period), "measure": "closing_cash", "minimum": floor} for period in tested]
        else:
            rows += _ratio(spec, row, kind, name)
    names = [row["id"] for row in covenants]
    if len(set(names)) != len(names) or "reserve" in names:
        _refuse("INVALID_COVENANTS", "covenant.id")
    return sorted(rows, key=lambda row: (row["index"], row["limit"]))


def _ratio(spec, row, kind, name):
    debt, window = row["debtObligationIds"], integer(row["windowPeriods"], 1, len(spec["periods"]), f"{name}.windowPeriods")
    known = {item["id"] for item in spec["obligations"]}
    if not isinstance(debt, list) or not debt or any(not isinstance(key, str) or key not in known for key in debt) or len(set(debt)) != len(debt):
        _refuse("UNKNOWN_OBLIGATION", f"{name}.debtObligationIds")
    balances = row.get("debtMinor")
    if kind == "maximum_leverage" and (not isinstance(balances, dict) or set(balances) != set(row["testedPeriods"])):
        _refuse("INCOMPATIBLE_PERIODS", f"{name}.debtMinor")
    limits = []
    for period in row["testedPeriods"]:
        index = spec["periods"].index(period)
        if index + 1 < window:
            _refuse("WINDOW_BEFORE_FIRST_PERIOD", f"{name}.{period}")
        months = spec["periods"][index + 1 - window:index + 1]
        due = [item for item in spec["obligations"] if item["period"] in months]
        other = sum(int(item["amountMinor"]) for item in due if item["id"] not in debt)
        if kind == "minimum_coverage":
            fixed, limit = sum(int(item["amountMinor"]) for item in due if item["id"] in debt), integer(row["minimumRatioPpm"], 1, 100 * PPM, f"{name}.minimumRatioPpm")
            minimum = -(-fixed * limit // PPM)
        else:
            fixed, limit = amount(balances[period], f"{name}.debtMinor"), integer(row["maximumRatioPpm"], 1, 100 * PPM, f"{name}.maximumRatioPpm")
            minimum = -(-fixed * PPM // limit)
        if fixed <= 0:
            _refuse("RATIO_WITHOUT_DEBT", f"{name}.{period}")
        limits.append({"limit": name, "index": index, "measure": "trailing_cash_flow", "minimum": minimum, "window": window, "other": other,
                       "ratio": {"kind": kind, "limitPpm": limit, "debtMinor": str(fixed)}})
    return limits


def _breaches(spec, base, share, decline, limits):
    """Every breached limit at this decline, earliest month first."""
    values = {"revenue_change": [max(change - decline, -PPM) for change in base["values"]["revenue_change"]],
              "late_share": base["values"]["late_share"] if share is None else [share] * len(spec["periods"])}
    rows, found = cash_path(spec, values, base["delayPeriods"])["periods"], []
    for row in limits:
        index = row["index"]
        if row["measure"] == "closing_cash":
            seen = int(rows[index]["closingMinor"])
        else:
            seen = sum(int(item["collectedMinor"]) for item in rows[index + 1 - row["window"]:index + 1]) - row["other"]
        if seen < row["minimum"]:
            found.append({"limit": row["limit"], "period": spec["periods"][index], "measure": row["measure"], "observedMinor": str(seen), "minimumMinor": str(row["minimum"]),
                          "shortfallMinor": str(row["minimum"] - seen)} | ({"windowPeriods": row["window"], "ratio": row["ratio"]} if "ratio" in row else {}))
    return found


def _boundary(spec, base, share, limits, largest):
    first = lambda decline: next(iter(_breaches(spec, base, share, decline, limits)), None)
    if first(0):
        return {"status": "breached_without_shock", "smallestDeclinePpm": None, "largestSafeDeclinePpm": None, "breach": first(0)}
    if not first(largest):
        return {"status": "no_breach_in_declared_range", "smallestDeclinePpm": None, "largestSafeDeclinePpm": largest, "breach": None}
    safe, broken = 0, largest
    while broken - safe > 1:
        middle = (safe + broken) // 2
        safe, broken = (safe, middle) if first(middle) else (middle, broken)
    if first(safe) or not first(broken):
        _refuse("BOUNDARY_NOT_CONFIRMED", "decline")
    return {"status": "boundary_found", "smallestDeclinePpm": broken, "largestSafeDeclinePpm": safe, "breach": first(broken)}


def find(spec, reference_id, covenants, max_decline_ppm, late_shares_ppm=None):
    """Boundaries for one deterministic reference scenario, at each horizon from one month to all of them.

    `late_shares_ppm` replaces the reference's late share with each declared value in turn; without it the reference's own is used.
    """
    validate(spec)
    base = next((row for row in spec["scenarios"] if row["id"] == reference_id), None)
    if base is None or base["kind"] == "simulated":
        _refuse("REFERENCE_NOT_DETERMINISTIC", "referenceId")
    integer(max_decline_ppm, 1, PPM, "maxDeclinePpm")
    limits, shares = _limits(spec, covenants), [None] if late_shares_ppm is None else late_shares_ppm
    if late_shares_ppm is not None:
        if not isinstance(shares, list) or not shares:
            _refuse("INVALID_LATE_SHARES", "lateSharesPpm")
        for value in shares:
            integer(value, 0, PPM, "lateSharesPpm")
        if any(b <= a for a, b in zip(shares, shares[1:])):
            _refuse("INVALID_LATE_SHARES", "lateSharesPpm")
    count = len(spec["periods"])
    if len(shares) * count * count > MAX_WORK:
        _refuse("WORK_LIMIT", "lateSharesPpm")
    cases = []
    for share in shares:
        horizons = [{"horizonPeriods": length, "through": spec["periods"][length - 1]}
                    | _boundary(spec, base, share, [row for row in limits if row["index"] < length], max_decline_ppm) for length in range(1, count + 1)]
        cases.append({"lateSharePpm": share, "lateShareSource": "reference" if share is None else "declared", "horizons": horizons})
    full = [case["horizons"][-1] for case in cases]
    if len(cases) == 1:
        threshold = {"status": "unique" if full[0]["status"] == "boundary_found" else full[0]["status"], "declinePpm": full[0]["smallestDeclinePpm"]}
    else:
        found = [row["smallestDeclinePpm"] for row in full if row["status"] == "boundary_found"]
        threshold = {"status": "not_unique", "declinePpm": None, "reason": "the boundary depends on the late share, so each combination is listed",
                     "lowestFoundPpm": min(found, default=None), "highestFoundPpm": max(found, default=None), "combinationsWithoutBoundary": len(full) - len(found)}
    result = {"specSha256": digest(spec), "referenceId": reference_id, "currency": spec["currency"], "minorDigits": spec["minorDigits"], "covenants": covenants,
              "maxDeclinePpm": max_decline_ppm, "delayPeriods": base["delayPeriods"], "threshold": threshold, "cases": cases,
              "note": "The decline applies to every month, subtracted from the reference revenue change. It carries no probability."}
    return result | {"resultSha256": digest(result)}
