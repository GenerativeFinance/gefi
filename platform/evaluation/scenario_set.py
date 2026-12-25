"""One scenario set: assumptions, observed histories and simulations against the same obligations. Synthetic reference (#1544).

Every scenario moves the same two factors, revenue and the share of a month's receipts collected late. None may touch
the obligations, so two scenarios differ only in what is collected and when.
"""
from __future__ import annotations

from fractions import Fraction
import hashlib
import json
import re

from cash_stress_qualification import summarize_path_closings
from gefi_quant.cash import NumericalError, amount, checked, integer, round_even
from gefi_quant.monte_carlo import PCG32, _cholesky, _u64

VERSION, RNG, PPM = "scenario-set-1.0.0", "pcg32-xsh-rr-64-32-box-muller-v1", 1_000_000
FACTORS = {"revenue_change": (-PPM, 10 * PPM), "late_share": (0, PPM)}  # both in parts per million
SPEC = ("version", "id", "currency", "minorDigits", "periods", "openingCashMinor", "reserveMinor", "receiptsMinor", "obligations", "factorUnit", "scenarios")
COMMON = ("id", "kind", "probabilityPpm", "delayPeriods")
KINDS = {"management_assumption": ("rationale", "values"), "observed_history": ("sourceId", "sourceSha256", "observedPeriods", "values"),
         "simulated": ("rng", "seed", "paths", "meanPpm", "volatilityPpm", "correlationPpm", "dependenceAssumption")}


def _refuse(code, field):
    raise NumericalError(code, field)


def _fields(value, keys, field):
    if not isinstance(value, dict) or set(value) != set(keys):
        _refuse("INPUT_FIELDS", field)
    return value


def _text(value, field, pattern=r"\S(?:.{0,510}\S)?"):
    if not isinstance(value, str) or not re.fullmatch(pattern, value):
        _refuse("INVALID_TEXT", field)
    return value


def _months(values, field):
    if not isinstance(values, list) or not 1 <= len(values) <= 120:
        _refuse("INVALID_PERIODS", field)
    index = [int(v[:4]) * 12 + int(v[5:]) - 1 for v in values if isinstance(v, str) and re.fullmatch(r"[1-9][0-9]{3}-(0[1-9]|1[0-2])", v)]
    if len(index) != len(values) or any(b != a + 1 for a, b in zip(index, index[1:])):
        _refuse("INVALID_PERIODS", field)
    return index


def digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False).encode()).hexdigest()


def _money(value, field):
    result = amount(value, field)
    return result if result >= 0 else _refuse("NEGATIVE_AMOUNT", field)


def _factors(values, count, field):
    """A value for each factor in each period, or one per factor when `count` is None."""
    _fields(values, FACTORS, field)
    for key, (low, high) in FACTORS.items():
        row = [values[key]] if count is None else values[key]
        if not isinstance(row, list) or len(row) != (count or 1):
            _refuse("INCOMPATIBLE_PERIODS", f"{field}.{key}")
        for value in row:
            integer(value, low, high, f"{field}.{key}")
    return values


def validate(spec):
    _fields(spec, SPEC, "spec")
    if spec["version"] != VERSION:
        _refuse("UNSUPPORTED_VERSION", "version")
    _text(spec["id"], "id", r"[A-Za-z0-9][A-Za-z0-9._:-]{0,127}")
    _text(spec["currency"], "currency", "[A-Z]{3}")
    integer(spec["minorDigits"], 0, 6, "minorDigits")
    if spec["factorUnit"] != "ppm":
        _refuse("INVALID_UNIT", "factorUnit")
    months = _months(spec["periods"], "periods")
    amount(spec["openingCashMinor"], "openingCashMinor"), _money(spec["reserveMinor"], "reserveMinor")
    if not isinstance(spec["receiptsMinor"], list) or len(spec["receiptsMinor"]) != len(months):
        _refuse("INCOMPATIBLE_PERIODS", "receiptsMinor")
    for value in spec["receiptsMinor"]:
        _money(value, "receiptsMinor")
    if not isinstance(spec["obligations"], list) or not 1 <= len(spec["obligations"]) <= 1000:
        _refuse("INVALID_OBLIGATIONS", "obligations")
    for row in spec["obligations"]:
        _fields(row, ("id", "period", "amountMinor"), "obligation")
        _text(row["id"], "obligation.id"), _money(row["amountMinor"], "obligation.amountMinor")
        if row["period"] not in spec["periods"]:
            _refuse("INCOMPATIBLE_PERIODS", "obligation.period")
    if len({row["id"] for row in spec["obligations"]}) != len(spec["obligations"]):
        _refuse("INVALID_OBLIGATIONS", "obligation.id")
    if not isinstance(spec["scenarios"], list) or not 1 <= len(spec["scenarios"]) <= 32:
        _refuse("INVALID_SCENARIOS", "scenarios")
    for row in spec["scenarios"]:
        if not isinstance(row, dict) or row.get("kind") not in KINDS:
            _refuse("INVALID_KIND", "scenario.kind")
        _fields(row, COMMON + KINDS[row["kind"]], "scenario")
        name = _text(row["id"], "scenario.id", r"[A-Za-z0-9][A-Za-z0-9._:-]{0,127}")
        integer(row["delayPeriods"], 1, 12, f"{name}.delayPeriods")
        if row["probabilityPpm"] is not None:
            integer(row["probabilityPpm"], 0, PPM, f"{name}.probabilityPpm")
        if row["kind"] == "simulated":
            if row["rng"] != RNG:
                _refuse("UNSUPPORTED_RNG", name)
            _u64(row["seed"], f"{name}.seed")
            integer(row["paths"], 1, 5000, f"{name}.paths")
            _text(row["dependenceAssumption"], f"{name}.dependenceAssumption")
            _factors(row["meanPpm"], None, f"{name}.meanPpm")
            for key in _fields(row["volatilityPpm"], FACTORS, f"{name}.volatilityPpm"):
                integer(row["volatilityPpm"][key], 0, PPM, f"{name}.volatilityPpm")
            _correlation(row["correlationPpm"], name)
            continue
        _factors(row["values"], len(months), f"{name}.values")
        if row["kind"] == "management_assumption":
            _text(row["rationale"], f"{name}.rationale")
        else:
            _text(row["sourceId"], f"{name}.sourceId"), _text(row["sourceSha256"], f"{name}.sourceSha256", "[0-9a-f]{64}")
            observed = _months(row["observedPeriods"], f"{name}.observedPeriods")
            if len(observed) != len(months):
                _refuse("INCOMPATIBLE_PERIODS", f"{name}.observedPeriods")
            if observed[-1] >= months[0]:
                _refuse("HISTORY_NOT_PAST", f"{name}.observedPeriods")
    if len({row["id"] for row in spec["scenarios"]}) != len(spec["scenarios"]):
        _refuse("INVALID_SCENARIOS", "scenario.id")
    return months


def _correlation(matrix, name):
    """Whole ppm in the order of FACTORS. The shared factorization refuses a wrong shape, asymmetry or an impossible matrix."""
    if not isinstance(matrix, list) or any(not isinstance(row, list) or any(type(v) is not int for v in row) for row in matrix):
        _refuse("INVALID_CORRELATION", name)
    return _cholesky([[v / PPM for v in row] for row in matrix], len(FACTORS))


def cash_path(spec, values, delay):
    """Cash by period. What was billed is either collected or still owed at the end; the obligations never move."""
    count, due = len(spec["periods"]), {}
    for row in spec["obligations"]:
        due[row["period"]] = due.get(row["period"], 0) + int(row["amountMinor"])
    collected, billed, owed = [0] * count, 0, 0
    for index, base in enumerate(spec["receiptsMinor"]):
        total = round_even(int(base) * (PPM + values["revenue_change"][index]), PPM)
        late = round_even(total * values["late_share"][index], PPM)
        billed += total
        collected[index] += total - late
        if index + delay < count:
            collected[index + delay] += late
        else:
            owed += late
    balance, rows, opening = int(spec["openingCashMinor"]), [], int(spec["openingCashMinor"])
    for period, cash in zip(spec["periods"], collected):
        balance = checked(balance + cash - due.get(period, 0), "closingMinor")
        rows.append({"period": period, "collectedMinor": str(cash), "obligationsMinor": str(due.get(period, 0)), "closingMinor": str(balance)})
    if balance != opening + billed - owed - sum(due.values()):
        _refuse("PATH_NOT_RECONCILED", "closingMinor")
    breach = next((row["period"] for row in rows if int(row["closingMinor"]) < int(spec["reserveMinor"])), None)
    return {"periods": rows, "billedMinor": str(billed), "owedAtEndMinor": str(owed), "closingMinor": str(balance), "firstReserveBreach": breach}


def _simulate(spec, row):
    lower, rng, keys, limited = _correlation(row["correlationPpm"], row["id"]), PCG32(int(row["seed"]), 0), list(FACTORS), 0
    for _ in range(row["paths"]):
        values = {key: [] for key in keys}
        for _ in spec["periods"]:
            normals = [rng.normal() for _ in keys]
            for i, key in enumerate(keys):
                raw = round(row["meanPpm"][key] + row["volatilityPpm"][key] * sum(lower[i][k] * normals[k] for k in range(i + 1)))
                value = min(max(raw, FACTORS[key][0]), FACTORS[key][1])
                limited += value != raw
                values[key].append(value)
        yield values, limited


def run(spec, excluded=None):
    """`excluded` names simulated paths that did not finish: scenario id to {path number from 1: reason}."""
    validate(spec)
    excluded, scenarios, means = excluded or {}, [], {}
    if not isinstance(excluded, dict) or set(excluded) - {row["id"] for row in spec["scenarios"] if row["kind"] == "simulated"}:
        _refuse("EXCLUSION_WITHOUT_PATHS", "excluded")
    for row in spec["scenarios"]:
        base = {"id": row["id"], "kind": row["kind"], "probabilityPpm": row["probabilityPpm"]}
        if row["kind"] != "simulated":
            path = cash_path(spec, row["values"], row["delayPeriods"])
            means[row["id"]] = Fraction(int(path["closingMinor"]))
            scenarios.append(base | {"path": path})
            continue
        closings, breaches, limited, missing = {}, 0, 0, excluded.get(row["id"], {})
        for number, (values, limited) in enumerate(_simulate(spec, row), 1):
            if number in missing:
                continue
            path = cash_path(spec, values, row["delayPeriods"])
            closings[number] = path["closingMinor"]
            breaches += path["firstReserveBreach"] is not None
        summary = summarize_path_closings(row["paths"], closings, missing)
        if not missing:
            means[row["id"]] = Fraction(sum(map(int, closings.values())), len(closings))
        scenarios.append(base | {"paths": row["paths"], "completed": summary["completedCount"], "excluded": {str(k): v for k, v in summary["excluded"].items()},
                                 "closingsMinor": {str(k): v for k, v in closings.items()}, "pathsBelowReserve": breaches if not missing else None, "drawsHeldAtLimit": limited,
                                 "sampleTail": summary["sampleTail"], "dependenceAssumption": row["dependenceAssumption"],
                                 "note": "Sampled paths under the stated assumptions: not a worst case, and not the probability of a real outcome."})
    weights = [row["probabilityPpm"] for row in spec["scenarios"]]
    if None in weights:
        expected = {"status": "withheld", "reason": "probability_missing"}
    elif sum(weights) != PPM:
        expected = {"status": "withheld", "reason": "probabilities_do_not_total_one", "totalPpm": sum(weights)}
    elif len(means) != len(weights):
        expected = {"status": "withheld", "reason": "simulation_incomplete"}
    else:
        value = sum(weight * means[row["id"]] for weight, row in zip(weights, spec["scenarios"])) / PPM
        expected = {"status": "computed", "closingMinor": str(round_even(value.numerator, value.denominator))}
    result = {"specSha256": digest(spec), "obligationsSha256": digest(spec["obligations"]), "currency": spec["currency"], "minorDigits": spec["minorDigits"], "scenarios": scenarios, "weightedClosing": expected}
    return result | {"resultSha256": digest(result)}


def seal(spec, excluded=None):
    """The record to keep: the whole specification with its result, so a later run needs nothing else."""
    content = {"spec": spec, "result": run(spec, excluded)}
    return content | {"sealSha256": digest(content)}


def replay(record, tolerance_minor=0):
    """Rerun a sealed record. Deterministic paths must match exactly; simulated closings may differ by the declared tolerance."""
    _fields(record, ("spec", "result", "sealSha256"), "record")
    integer(tolerance_minor, 0, 1_000_000, "toleranceMinor")
    if digest({"spec": record["spec"], "result": record["result"]}) != record["sealSha256"]:
        _refuse("RECORD_ALTERED", "sealSha256")
    missing = {row["id"]: {int(k): v for k, v in row["excluded"].items()} for row in record["result"]["scenarios"] if row.get("excluded")}
    again, largest = run(record["spec"], missing), 0
    for old, new in zip(record["result"]["scenarios"], again["scenarios"], strict=True):
        if old["kind"] != "simulated":
            if old != new:
                return {"status": "not_reproduced", "scenario": old["id"], "largestDifferenceMinor": None}
            continue
        largest = max([largest, *(abs(int(value) - int(new["closingsMinor"][path])) for path, value in old["closingsMinor"].items())])
    return {"status": "reproduced" if largest <= tolerance_minor else "not_reproduced", "scenario": None, "largestDifferenceMinor": str(largest)}
