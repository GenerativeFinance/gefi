"""The smallest revenue decline that breaches a reserve or covenant, to one part per million, at every horizon. Synthetic (#1544).

A larger decline never raises the cash of any month: billing, on-time receipts and late receipts all fall with it. So for
one late share there is one boundary, found by bisection and then checked on both sides. Across several late shares there
is a different boundary for each, and no single number is reported.
"""
from __future__ import annotations

from gefi_quant.cash import NumericalError, amount, integer
from scenario_set import PPM, _fields, _refuse, _text, cash_path, digest, validate

MAX_WORK = 200_000  # path months: late shares x horizons x periods


def _limits(spec, covenants):
    """Minimum closing cash by limit and month. The reserve applies in every month, a covenant only when it is tested."""
    rows = [("reserve", index, int(spec["reserveMinor"])) for index in range(len(spec["periods"]))]
    if not isinstance(covenants, list) or len(covenants) > 20:
        _refuse("INVALID_COVENANTS", "covenants")
    for row in covenants:
        _fields(row, ("id", "minimumCashMinor", "testedPeriods"), "covenant")
        name, tested = _text(row["id"], "covenant.id", r"[A-Za-z0-9][A-Za-z0-9._:-]{0,127}"), row["testedPeriods"]
        if not isinstance(tested, list) or not tested or len(set(map(str, tested))) != len(tested) or any(p not in spec["periods"] for p in tested):
            _refuse("INCOMPATIBLE_PERIODS", f"{name}.testedPeriods")
        floor = amount(row["minimumCashMinor"], f"{name}.minimumCashMinor")
        rows += [(name, spec["periods"].index(period), floor) for period in tested]
    names = [row["id"] for row in covenants]
    if len(set(names)) != len(names) or "reserve" in names:
        _refuse("INVALID_COVENANTS", "covenant.id")
    return sorted(rows, key=lambda row: (row[1], row[0]))


def _breaches(spec, base, share, decline, limits):
    """Every breached limit at this decline, earliest month first."""
    values = {"revenue_change": [max(change - decline, -PPM) for change in base["values"]["revenue_change"]],
              "late_share": base["values"]["late_share"] if share is None else [share] * len(spec["periods"])}
    rows = cash_path(spec, values, base["delayPeriods"])["periods"]
    return [{"limit": name, "period": spec["periods"][index], "closingMinor": rows[index]["closingMinor"], "minimumMinor": str(floor),
             "shortfallMinor": str(floor - int(rows[index]["closingMinor"]))}
            for name, index, floor in limits if int(rows[index]["closingMinor"]) < floor]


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
                    | _boundary(spec, base, share, [row for row in limits if row[1] < length], max_decline_ppm) for length in range(1, count + 1)]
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
