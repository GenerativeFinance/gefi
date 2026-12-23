"""One evaluation request and result for the four model classes (#1548). Synthetic reference, standard library only.

`dispatch` refuses a request before any compute runs, keeps every attempt of a study, and checks the inputs again
before it returns a result. The class functions score delivered rows with `backtest.py`. A result never promotes a model.
"""
from __future__ import annotations

from datetime import date
from fractions import Fraction as F
import math
import re

from backtest import _digest, block_bootstrap, compare_forecasts, execute_trades, rolling_origin
from harness import Sample

VERSION = "gefi.evaluation-study.v1"
MODEL_CLASSES = ("financial_reconciliation", "predictive_evaluation", "generative_diagnostics", "strategy_backtesting")
REQUEST = ("version", "modelClass", "model", "snapshots", "purpose", "protocol", "baseline", "environmentSha256", "seeds", "plannedUnits", "budgetUnits",
           "unit", "horizon", "targetVintage", "executionMode")


class Refused(ValueError):
    def __init__(self, code, detail=""):
        self.code = code
        super().__init__(f"{code}: {detail}" if detail else code)


def _pin(value, keys):
    return isinstance(value, dict) and set(value) == set(keys) and all(isinstance(v, str) and v for v in value.values()) and bool(re.fullmatch("[0-9a-f]{64}", value["sha256"]))


def _whole(value, low=0):
    return type(value) is int and value >= low


def _number(value, field):
    if not isinstance(value, str) or not re.fullmatch(r"-?(0|[1-9][0-9]*)(\.[0-9]+)?", value):
        raise Refused("NUMBER_INVALID", field)
    return F(value)


def study_id(request):
    return _digest("evaluation-study", request)


def resolve(request, catalogue):
    """Every pin must be known, unrevoked and permitted now. `catalogue` is the caller's current record, not the request's word."""
    if not isinstance(request, dict) or set(request) != set(REQUEST) or request["version"] != VERSION:
        raise Refused("REQUEST_INVALID", "fields")
    kind = request["modelClass"]
    if kind not in MODEL_CLASSES or kind not in catalogue["modelClasses"]:
        raise Refused("MODEL_CLASS_UNSUPPORTED")
    named = [("model", ("id", "version", "sha256")), ("protocol", ("id", "version", "sha256")), ("baseline", ("id", "sha256"))]
    if any(not _pin(request[key], keys) for key, keys in named) or not isinstance(request["environmentSha256"], str):
        raise Refused("PIN_MISSING")
    if not isinstance(request["snapshots"], list) or not request["snapshots"] or any(not _pin(row, ("id", "sha256")) for row in request["snapshots"]):
        raise Refused("PIN_MISSING", "snapshots")
    if any(not isinstance(request[key], str) or not request[key] for key in ("purpose", "unit", "horizon")):
        raise Refused("REQUEST_INVALID", "purpose, unit and horizon")
    seeds = request["seeds"]
    if not isinstance(seeds, list) or any(not _whole(s) for s in seeds) or len(set(seeds)) != len(seeds) or (kind != "financial_reconciliation" and not seeds):
        raise Refused("SEED_REQUIRED")
    if not _whole(request["plannedUnits"], 1) or not _whole(request["budgetUnits"], 1) or request["plannedUnits"] * max(1, len(seeds)) > request["budgetUnits"]:
        raise Refused("BUDGET_EXCEEDED")
    if request["budgetUnits"] > catalogue["remainingBudgetUnits"]:
        raise Refused("BUDGET_UNAVAILABLE")
    if (kind == "predictive_evaluation") != isinstance(request["targetVintage"], str):
        raise Refused("TARGET_VINTAGE", "required for forecasts and only for them")
    if request["executionMode"] != "simulation":
        raise Refused("EXECUTION_DISABLED")
    for key in ("model", "protocol", "baseline"):
        if request[key]["sha256"] not in catalogue[key + "s"]:
            raise Refused("PIN_UNKNOWN", key)
    if request["environmentSha256"] not in catalogue["environments"]:
        raise Refused("PIN_UNKNOWN", "environment")
    if catalogue["protocols"][request["protocol"]["sha256"]] != kind:
        raise Refused("PROTOCOL_OF_ANOTHER_CLASS")
    if kind == "financial_reconciliation" and request["baseline"]["sha256"] == request["model"]["sha256"]:
        raise Refused("REFERENCE_NOT_INDEPENDENT")
    for row in request["snapshots"]:
        known = catalogue["snapshots"].get(row["sha256"])
        if known is None:
            raise Refused("PIN_UNKNOWN", "snapshot")
        if known["revoked"]:
            raise Refused("SNAPSHOT_REVOKED")
        if request["purpose"] not in known["purposes"]:
            raise Refused("PURPOSE_NOT_PERMITTED")
    if kind == "predictive_evaluation" and not any(catalogue["snapshots"][row["sha256"]]["labels"] for row in request["snapshots"]):
        raise Refused("LABELS_MISSING", "a forecast without observed outcomes cannot be scored")
    return study_id(request)


def dispatch(request, read_catalogue, attempts, attempt_id, compute):
    """Run one attempt. `attempts` is the study history the caller keeps; entries are added and never changed."""
    identity = resolve(request, read_catalogue())
    mine = [row for row in attempts if row["studyId"] == identity]
    done = next((row for row in mine if row["outcome"] == "completed"), None)
    if done:
        return done
    if any(row["attemptId"] == attempt_id for row in attempts):
        raise Refused("ATTEMPT_ALREADY_USED")

    def keep(outcome, reason=None, result=None):
        attempts.append({"studyId": identity, "attemptId": attempt_id, "number": len(mine) + 1, "outcome": outcome, "reason": reason, "result": result})
        return attempts[-1]
    try:
        result = CLASS_FUNCTIONS[request["modelClass"]](request, compute())
    except Refused as error:
        return keep("failed", error.code)
    except Exception as error:  # a crashed producer is an attempt too, not a result
        return keep("failed", type(error).__name__)
    try:
        resolve(request, read_catalogue())
    except Refused as error:
        return keep("withheld", error.code)
    return keep("completed", None, result | {"studyId": identity, "attemptId": attempt_id})


def _result(request, status, reason, observed, excluded, measures, uncertainty):
    """Units that were neither observed nor excluded are missing, and nothing with a gap can pass or fail."""
    ids = [*observed, *(row["id"] for row in excluded)]
    if len(set(ids)) != len(ids) or len(ids) > request["plannedUnits"]:
        raise Refused("POPULATION_INVALID", "a unit is repeated or was not planned")
    missing = request["plannedUnits"] - len(ids)
    if missing:
        status, reason = "incomplete", f"{missing} planned units were not delivered"
    return {"version": VERSION, "modelClass": request["modelClass"], "status": status, "statusReason": reason, "unit": request["unit"], "horizon": request["horizon"], "baselineId": request["baseline"]["id"],
            "counts": {"planned": request["plannedUnits"], "distinct": len(ids), "observed": len(observed), "excluded": len(excluded), "missing": missing}, "exclusions": excluded,
            "measures": measures, "uncertainty": uncertainty, "scoredAgainstOutcomes": request["modelClass"] == "predictive_evaluation", "promotesModel": False}


def reconciliation(request, delivered):
    """Rows of {id, unit, computed, reference}, compared exactly within the declared tolerance."""
    tolerance, differences = _number(delivered["tolerance"], "tolerance"), {}
    if tolerance < 0:
        raise Refused("NUMBER_INVALID", "tolerance")
    for row in delivered["rows"]:
        if row["unit"] != request["unit"]:
            raise Refused("UNIT_MISMATCH", row["id"])
        if row["id"] in differences:
            raise Refused("POPULATION_INVALID", row["id"])
        differences[row["id"]] = _number(row["computed"], row["id"]) - _number(row["reference"], row["id"])
    wrong = sorted(key for key, value in differences.items() if abs(value) > tolerance)
    status = "failed" if wrong else "passed" if differences else "inconclusive"
    return _result(request, status, f"{len(wrong)} of {len(differences)} differ from the independent reference by more than the tolerance", list(differences), [],
                   {"largestDifference": str(max(map(abs, differences.values()), default=F(0))), "outsideTolerance": wrong}, {"method": "none", "reason": "exact arithmetic"})


def generated_paths(request, delivered):
    """{seeds: {seed: [{id, value, violations}]}, reference: [values], tail: {level, tolerance}, distanceLimit}. Same units under every registered seed."""
    reference, (level, tolerance) = sorted(delivered["reference"]), (delivered["tail"]["level"], delivered["tail"]["tolerance"])
    if len(reference) < 2 or not 0 < level < 1 or not all(math.isfinite(v) for v in reference):
        raise Refused("REFERENCE_INVALID")
    if set(delivered["seeds"]) - set(request["seeds"]):
        raise Refused("SEED_NOT_REGISTERED")
    threshold, by_seed, population = reference[max(0, math.ceil(level * len(reference)) - 1)], {}, None
    for seed in request["seeds"]:
        rows = delivered["seeds"].get(seed, [])
        ids = {row["id"] for row in rows}
        if len(ids) != len(rows) or any(not math.isfinite(row["value"]) or not _whole(row["violations"]) for row in rows):
            raise Refused("POPULATION_INVALID", f"seed {seed}")
        population = ids if population is None else population & ids
        values = sorted(row["value"] for row in rows)
        share = lambda sample, x: sum(v <= x for v in sample) / len(sample)
        by_seed[seed] = {"paths": len(rows), "violations": sum(row["violations"] for row in rows), "tailCoverage": share(values, threshold) if values else None,
                         "distance": max(abs(share(values, x) - share(reference, x)) for x in {*values, *reference}) if values else None}
    rows = by_seed.values()
    if any(row["paths"] == 0 for row in rows):
        population = set()
    violations = sum(row["violations"] for row in rows)
    outside = [seed for seed, row in by_seed.items() if row["paths"] and (abs(row["tailCoverage"] - level) > tolerance or row["distance"] > delivered["distanceLimit"])]
    covered = [row["tailCoverage"] for row in rows if row["paths"]]
    status = "failed" if violations or outside else "passed"
    return _result(request, status, f"{violations} constraint violations; {len(outside)} of {len(by_seed)} seeds outside the declared distribution limits", sorted(population), [],
                   {"tailLevel": level, "bySeed": {str(k): v for k, v in by_seed.items()}, "note": "Compared with a declared target, not with later outcomes."},
                   {"method": "range over registered seeds", "tailCoverage": [min(covered), max(covered)] if covered else None})


def forecasts(request, delivered):
    """{samples, vintages, folds, forecasts: {id: {forecast, baseline, regime, interval, quantiles}}, comparison}. The label is the sample's own.

    Folds come from `rolling_origin`, so future features, late vintages, purging and the embargo are checked here and not taken on trust.
    """
    samples = [row if isinstance(row, Sample) else Sample(**row) for row in delivered["samples"]]
    if {row.vintage_id for row in samples} != {request["targetVintage"]}:
        raise Refused("TARGET_VINTAGE", "samples use another target vintage")
    try:
        folds = rolling_origin(samples, delivered["vintages"], delivered["folds"])
    except ValueError as error:
        raise Refused("LEAKAGE_OR_FOLD_ERROR", str(error)) from error
    by_id, rows, excluded, tested = {row.id: row for row in samples}, [], [], set()
    for fold in folds["folds"]:
        tested |= set(fold["test"])
        for name in fold["test"]:
            if fold["status"] != "ready":
                excluded.append({"id": name, "reason": fold["status"]})
                continue
            made = delivered["forecasts"].get(name)
            if made is not None:
                rows.append({"id": name, "at": by_id[name].prediction_at, "fold": fold["fold"], "actual": by_id[name].actual, **made})
    if set(delivered["forecasts"]) - tested:
        raise Refused("POPULATION_INVALID", "a forecast outside the test windows")
    spec = delivered["comparison"] | {"protocolDigest": request["protocol"]["sha256"], "baselineId": request["baseline"]["id"], "unit": request["unit"], "horizon": request["horizon"], "seed": request["seeds"][0], "proofStatus": "not_requested"}
    compared = compare_forecasts(rows, spec)
    status, reason = compared["status"], compared["statusReason"]
    if excluded and status in ("passed", "failed"):
        status, reason = "incomplete", f"{len(excluded)} test rows fall in windows without enough training data"
    return _result(request, status, reason, [row["id"] for row in rows if row["forecast"] is not None], excluded + [{"id": name, "reason": "no_forecast"} for name in compared["population"]["missingForecasts"]],
                   {"targetVintage": request["targetVintage"], "foldManifest": folds["manifestDigest"], "purged": sum(len(f["purged"]) for f in folds["folds"]), "lossUnit": compared["unit"], "pooled": compared["pooled"],
                    "byFold": compared["byFold"], "calibration": compared["calibration"], "failureCases": compared["failureCases"]},
                   {"method": "moving-block bootstrap of the loss difference from the baseline", "interval": compared["bootstrap"]})


def strategy(request, delivered):
    """{trades, bars, costs, universe: {asset: [first, last] dates}, openingCash, maxParticipation, baselineNet: {id: money}, blockLength}.

    A trade fills at a later bar, in an asset that belonged to the universe that day, within capacity, and with cash that
    is free when it opens. Cash from a closing trade is free from the next date. Rejected trades keep their reason.
    """
    bars, costs, cash = delivered["bars"], delivered["costs"], _number(delivered["openingCash"], "openingCash")
    if not _whole(costs["latencyBars"], 1):
        raise Refused("SAME_BAR_FILL", "a signal cannot fill at the price that produced it")
    limit, accepted, excluded = _number(delivered["maxParticipation"], "maxParticipation"), [], []
    candidates = []
    for trade in delivered["trades"]:
        path, entry, leave = bars.get(trade["asset"], []), trade["entrySignal"] + costs["latencyBars"], trade["exitSignal"] + costs["latencyBars"]
        quantity, member = F(trade["quantity"]), delivered["universe"].get(trade["asset"])
        reason = None
        if leave >= len(path):
            reason = "no_eligible_price"
        elif member is None or not date.fromisoformat(member[0]) <= date.fromisoformat(path[entry]["date"]) <= date.fromisoformat(member[1]):
            reason = "not_in_universe_at_entry"
        elif any(quantity > limit * F(path[i]["volume"]) for i in (entry, leave)):
            reason = "over_capacity"
        if reason:
            excluded.append({"id": trade["id"], "reason": reason})
        else:
            candidates.append((path[entry]["date"], trade["id"], path[leave]["date"], quantity * F(path[entry]["mid"]), trade))
    nets, held = {}, []
    for opened, name, closed, notional, trade in sorted(candidates, key=lambda row: row[:2]):
        cash += sum(amount for when, amount in held if when < opened)
        held = [(when, amount) for when, amount in held if when >= opened]
        if notional > cash:
            excluded.append({"id": name, "reason": "not_funded"})
            continue
        row = execute_trades([trade], bars, costs)["trades"][0]
        cash -= notional
        held.append((closed, notional + F(row["net"])))
        nets[name] = F(row["net"])
        accepted.append(row)
    if set(nets) - set(delivered["baselineNet"]):
        raise Refused("BASELINE_MISSING")
    differences = [float(nets[row["id"]] - _number(delivered["baselineNet"][row["id"]], row["id"])) for row in accepted]
    interval = block_bootstrap(differences, delivered["blockLength"], 1000, request["seeds"][0], 0.95) if len(differences) >= 2 else None
    if interval is None:
        status, reason = "inconclusive", "fewer than two funded trades"
    elif interval["lower"] > 0 or interval["upper"] < 0:
        status = "passed" if interval["lower"] > 0 else "failed"
        reason = "the interval of net result less baseline excludes zero"
    else:
        status, reason = "inconclusive", "the interval of net result less baseline includes zero"
    total = lambda key: str(sum((F(row[key]) for row in accepted), F(0)))
    return _result(request, status, reason, list(nets), excluded, {"gross": total("grossAtSignal"), "costs": {k: total(k) for k in ("fees", "spread_slippage", "funding_borrow", "latency")}, "net": total("net"),
                                                                 "closingCash": str(cash + sum(amount for _, amount in held)), "trades": accepted, "execution": "simulated"},
                   {"method": "moving-block bootstrap of net result less baseline, by trade", "interval": interval})


CLASS_FUNCTIONS = dict(zip(MODEL_CLASSES, (reconciliation, forecasts, generated_paths, strategy)))
