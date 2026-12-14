"""Preregistered threshold mechanics on already inspected synthetic references.

No predictive population, split audit, score fitting or threshold selection.
The accepted evaluator and reference-admission code remain unchanged.
"""
from collections import Counter
from copy import deepcopy
from datetime import datetime, timezone
from fractions import Fraction as F
from hashlib import sha256
import json
from pathlib import Path
import platform
import subprocess
import sys

from gefi_quant.reversal_detector import reversal_detector
from s07_model_references import run_s07_model_reference

ROOT = Path(__file__).resolve().parents[1]
PROTOCOL = ROOT / "evaluation/protocols/gfm54-alarm-threshold-development-v1.json"
PROTOCOL_SHA256 = "0694288d4d06a1a6c0a655f77ee3292310e5362074a85369abed170c40137515"
REGISTRATION = "b32fa60f5df88f7ebfad2981c724eeb5893f1db0"
PROFILE = "reversal-detector-2026-12-04"


def digest(value):
    return sha256(json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()).hexdigest()


def frozen_protocol(path=PROTOCOL):
    raw = path.read_bytes()
    if sha256(raw).hexdigest() != PROTOCOL_SHA256:
        raise ValueError("registered_protocol_changed")
    spec = json.loads(raw)
    for name, pin in spec["sourcePins"].items():
        if sha256((ROOT.parent / name).read_bytes()).hexdigest() != pin:
            raise ValueError("accepted_source_changed:" + name)
    owner = spec["referenceAdmissionPlan"]
    entries = [p for p in json.loads((ROOT.parent / owner["path"]).read_bytes()) if p["id"] == owner["id"]]
    if len(entries) != 1 or digest(entries[0]) != owner["canonicalSha256"]:
        raise ValueError("owned_reference_admission_changed")
    return spec


def labels_from_prices(config):
    """Independent exact-rational extrema/invalidation/first-confirmation oracle."""
    prices = [F(p) for p in config["prices"]]
    prior, horizon, move = (config["event"][k] for k in ("priorBars", "horizonBars", "minimumMove"))
    move = F(move)
    result = []
    for i in range(prior, len(prices)):
        for direction in ("top", "bottom"):
            is_top = direction == "top"
            previous = prices[i-prior:i]
            if not (prices[i] > max(previous) if is_top else prices[i] < min(previous)):
                continue
            for j in range(i + 1, min(len(prices), i + horizon + 1)):
                if (prices[j] > prices[i] if is_top else prices[j] < prices[i]):
                    break
                if (prices[j] <= prices[i] * (1 - move) if is_top else prices[j] >= prices[i] * (1 + move)):
                    result.append({"bar": i, "direction": direction, "confirmationBar": j,
                                   "targetWindow": [i-prior, i+horizon]})
                    break
    return result


def distribution(values):
    """All observations plus nearest-rank quantiles; empty is unavailable."""
    ordered = sorted(values)
    def quantile(q):
        if not ordered:
            return None
        numerator = q.numerator * len(ordered)
        rank = (numerator + q.denominator - 1) // q.denominator
        return ordered[max(0, rank - 1)]
    return {"count": len(ordered), "values": ordered,
            "histogram": {str(k): v for k, v in sorted(Counter(ordered).items())},
            "minimum": min(ordered) if ordered else None, "maximum": max(ordered) if ordered else None,
            "meanExact": str(F(sum(ordered), len(ordered))) if ordered else None,
            "q25": quantile(F(1, 4)), "q50": quantile(F(1, 2)), "q75": quantile(F(3, 4)),
            "nativeUpperMedian": ordered[len(ordered)//2] if ordered else None}


def alert_reference(config, threshold, *, no_alarm=False):
    threshold = F(threshold)
    if not 0 < threshold <= 1:
        raise ValueError("invalid_threshold")
    test = [i for p in config["partitions"] if p["role"] == "test" for i in range(p["start"], p["end"])]
    eligible = [i for i in test if i >= config["features"]["lookbackBars"] and config["signals"][i] is not None]
    labels = [r for r in labels_from_prices(config) if r["bar"] in test]
    alarms = [] if no_alarm else [i for i in eligible if F(config["signals"][i]["probability"]) >= threshold]
    pairs = []
    for i in alarms:
        signal = config["signals"][i]
        candidates = [r for r in labels if r["direction"] == signal["direction"]
                      and abs(r["bar"] - i) <= config["evaluation"]["matchToleranceBars"]]
        match = min(candidates, key=lambda r: (abs(r["bar"] - i), r["bar"])) if candidates else None
        pairs.append({"signalBar": i, "direction": signal["direction"], "suppliedScore": signal["probability"],
                      "signalRegime": config["regimes"][i], "turningBar": match["bar"] if match else None,
                      "turningRegime": config["regimes"][match["bar"]] if match else None,
                      "confirmationBar": match["confirmationBar"] if match else None,
                      "turningLagBars": i - match["bar"] if match else None,
                      "confirmationLeadBars": match["confirmationBar"] - i if match else None,
                      "targetWindowBeyondSeries": match["targetWindow"][1] >= len(config["prices"]) if match else None})
    rows = []
    for regime in sorted({config["regimes"][i] for i in test}):
        test_rows = [i for i in test if config["regimes"][i] == regime]
        scorable = [i for i in eligible if config["regimes"][i] == regime]
        selected = [p for p in pairs if p["signalRegime"] == regime]
        matched = [p for p in selected if p["turningBar"] is not None]
        rows.append({"regime": regime, "testBars": len(test_rows), "scorableBars": len(scorable),
                     "abstainedBars": len(test_rows) - len(scorable), "alertCount": len(selected),
                     "alertFractionScorable": str(F(len(selected), len(scorable))) if scorable else None,
                     "alertFractionTest": str(F(len(selected), len(test_rows))) if test_rows else None,
                     "thresholdSuppressedBars": len(scorable) - len(selected),
                     "matchedAlerts": len(matched), "unmatchedAlerts": len(selected) - len(matched),
                     "leadCoverage": str(F(len(matched), len(selected))) if selected else None,
                     "crossRegimeMatches": sum(p["turningRegime"] != regime for p in matched),
                     "beyondSeriesTargetMatches": sum(p["targetWindowBeyondSeries"] for p in matched),
                     "turningLagBars": distribution([p["turningLagBars"] for p in matched]),
                     "confirmationLeadBars": distribution([p["confirmationLeadBars"] for p in matched]),
                     "alerts": selected})
    return {"rows": rows, "allPairs": pairs, "labels": labels}


def run_diagnostic(producer=reversal_detector):
    spec = frozen_protocol()
    source = json.loads((ROOT.parent / spec["population"]["inputPath"]).read_bytes())
    selected = [c for identifier in spec["population"]["computedCaseIds"] for c in source["cases"] if c["id"] == identifier]
    errors = {c["id"]: 0 for c in spec["criteria"]}
    checks = []
    def check(category, case, threshold, field, expected, actual):
        ok = expected == actual
        errors[category] += not ok
        checks.append({"criterion": category, "case": case, "threshold": threshold, "field": field,
                       "expected": expected, "observed": actual, "matched": ok})
    try:
        reference = run_s07_model_reference(PROFILE)
        check("reference-errors", "accepted-reference", None, "status", "passed", reference["status"])
    except (AssertionError, ValueError) as error:
        reference = {"status": "failed", "errorType": type(error).__name__, "error": str(error)}
        check("reference-errors", "accepted-reference", None, "status", "passed", "failed")
    archived = json.loads((ROOT / f"services/quant-engine/tests/reference_studies/{PROFILE}-observed.json").read_bytes())
    archived = {c["id"]: c["observed"] for c in archived["cases"]}
    cells, calls = [], 0
    baseline_value = spec["controls"]["originalThreshold"]
    for case in selected:
        original = deepcopy(case["input"])
        case_cells = []
        for threshold in spec["thresholdGrid"]:
            request = deepcopy(original)
            request["evaluation"]["threshold"] = threshold
            before = digest(request)
            output = producer(request); calls += 1
            check("fixed-input-errors", case["id"], threshold, "input_immutable", before, digest(request))
            stripped = deepcopy(request); stripped["evaluation"]["threshold"] = original["evaluation"]["threshold"]
            check("fixed-input-errors", case["id"], threshold, "only_threshold_changes", original, stripped)
            independent = alert_reference(request, threshold)
            check("event-errors", case["id"], threshold, "labels", labels_from_prices(request), output["labels"])
            native_signals = [t["signalBar"] for t in output["evaluation"]["trades"]]
            check("load-errors", case["id"], threshold, "all_alert_bars", [p["signalBar"] for p in independent["allPairs"]], native_signals)
            check("load-errors", case["id"], threshold, "scorable_denominator",
                  sum(r["scorableBars"] for r in independent["rows"]), output["scoredBars"])
            check("load-errors", case["id"], threshold, "abstained_denominator",
                  sum(r["abstainedBars"] for r in independent["rows"]), output["abstainedBars"])
            lags = [p["turningLagBars"] for p in independent["allPairs"] if p["turningBar"] is not None]
            for field, expected in [("values", sorted(lags)), ("median", distribution(lags)["nativeUpperMedian"]),
                                    ("early", sum(v < 0 for v in lags)), ("onTime", lags.count(0)), ("late", sum(v > 0 for v in lags))]:
                check("lead-errors", case["id"], threshold, field, expected, output["evaluation"]["leadLag"][field])
            for row in independent["rows"]:
                native = output["evaluation"]["byRegime"][row["regime"]]
                check("load-errors", case["id"], threshold, row["regime"] + ".alert_count", row["alertCount"], native["signals"])
                check("lead-errors", case["id"], threshold, row["regime"] + ".lead_denominator",
                      row["matchedAlerts"], row["confirmationLeadBars"]["count"])
            cell = {"case": case["id"], "threshold": threshold, "input": request,
                    "inputSha256": digest(request), "producerOutput": output,
                    "outputSha256": digest(output), "diagnostic": independent}
            case_cells.append(cell)
        baseline = next(c for c in case_cells if c["threshold"] == baseline_value)
        check("fixed-input-errors", case["id"], baseline_value, "original_baseline_archive", archived[case["id"]], baseline["producerOutput"])
        prior = None
        for cell in case_cells:
            out = cell["producerOutput"]
            for field in ("labels", "partitions", "trainingBaseRate", "abstainedBars", "scoredBars", "separation", "eventDefinition"):
                check("fixed-input-errors", case["id"], cell["threshold"], field, baseline["producerOutput"][field], out[field])
            for field in ("brierScore", "calibration", "baselines"):
                check("fixed-input-errors", case["id"], cell["threshold"], field, baseline["producerOutput"]["evaluation"][field], out["evaluation"][field])
            current = {p["signalBar"] for p in cell["diagnostic"]["allPairs"]}
            if prior is not None:
                check("monotonicity-errors", case["id"], cell["threshold"], "no_new_alerts", [], sorted(current - prior))
            prior = current
            for row in cell["diagnostic"]["rows"]:
                base = next(r for r in baseline["diagnostic"]["rows"] if r["regime"] == row["regime"])
                row["deltaFromOriginal"] = {"alertCount": row["alertCount"] - base["alertCount"],
                    "alertFractionScorable": str(F(row["alertFractionScorable"]) - F(base["alertFractionScorable"])) if row["scorableBars"] else None,
                    "matchedLeadSamples": row["matchedAlerts"] - base["matchedAlerts"],
                    "confirmationLeadHistogram": {k: row["confirmationLeadBars"]["histogram"].get(k, 0) - base["confirmationLeadBars"]["histogram"].get(k, 0)
                        for k in sorted(set(row["confirmationLeadBars"]["histogram"]) | set(base["confirmationLeadBars"]["histogram"]))}}
            cells.append(cell)
    check("monotonicity-errors", "population", None, "cells", spec["bounds"]["thresholdCells"], len(cells))
    check("monotonicity-errors", "population", None, "regime_rows", spec["bounds"]["expectedRegimeRows"], sum(len(c["diagnostic"]["rows"]) for c in cells))
    return {"id": spec["experimentId"], "version": spec["experimentVersion"], "scope": spec["scope"],
            "status": "failed" if any(errors.values()) else "passed", "fullModelExperimentStatus": "not_run",
            "admission": "not_admitted", "registration": REGISTRATION, "protocolSha256": PROTOCOL_SHA256,
            "grid": spec["thresholdGrid"], "criteria": spec["criteria"], "violations": errors,
            "newGridProducerCalls": calls, "comparisonCount": len(checks), "checks": checks,
            "acceptedReferenceReplay": reference, "cells": cells,
            "noAlarm": [{"case": c["id"], **alert_reference(c["input"], baseline_value, no_alarm=True)} for c in selected],
            "limitations": [spec["population"]["scores"], spec["metrics"]["uncertainty"], spec["remaining"],
                "No final holdout, fitted threshold, new split audit or revision of original scores. Native raw return/score fields are retained without a new utility claim."]}


if __name__ == "__main__":
    import argparse
    p = argparse.ArgumentParser()
    p.add_argument("--verify", type=Path)
    args = p.parse_args()
    started = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    result = run_diagnostic()
    if args.verify:
        if json.loads(args.verify.read_bytes())["result"] != result:
            raise ValueError("retained_diagnostic_differs")
        print(f"{len(result['cells'])} development cells and {result['comparisonCount']} comparisons reproduce; status={result['status']}")
    else:
        execution = {"startedAt": started, "completedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
            "python": sys.version, "platform": platform.platform(),
            "sourceRevision": subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip(),
            "sourceDirty": bool(subprocess.check_output(["git", "status", "--porcelain"], cwd=ROOT, text=True)),
            "checkerSha256": sha256(Path(__file__).read_bytes()).hexdigest()}
        print(json.dumps({"result": result, "execution": execution}, indent=2, allow_nan=False))
    sys.exit(result["status"] != "passed")
