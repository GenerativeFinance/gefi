"""Model-specific exact exposure references; no rank/return study or optimizer."""
from copy import deepcopy
import argparse
from datetime import datetime, timezone
from fractions import Fraction as F
from hashlib import sha256
import json
from pathlib import Path
import platform
import subprocess
import sys

from gefi_quant.cross_sectional_reversion import cross_sectional_reversion

ROOT = Path(__file__).resolve().parents[2]
FIXTURE = ROOT / "platform/evaluation/fixtures/gfm52-exposure-check-v1.json"


def ratio(x):
    x = F(x)
    return str(x.numerator) if x.denominator == 1 else f"{x.numerator}/{x.denominator}"


def projection(weights, assets, factors):
    """Signed factor contributions and gross-normalized name concentration."""
    if set(weights) - set(assets):
        raise ValueError("unknown weighted asset")
    gross = sum(map(abs, weights.values()), F(0))
    net = sum(weights.values(), F(0))
    groups = {}
    for key, weight in weights.items():
        group = assets[key]["group"]
        groups[group] = groups.get(group, F(0)) + weight
    exposures = {}
    for factor in factors:
        missing = sorted(a for a, w in weights.items() if w and factor not in assets[a]["factorLoadings"])
        contributions = {a: weight * F(assets[a]["factorLoadings"][factor])
                         for a, weight in weights.items() if factor in assets[a]["factorLoadings"]}
        known = sum(contributions.values(), F(0))
        exposures[factor] = {"contributions": {a: ratio(v) for a, v in contributions.items()},
                             "knownPartial": ratio(known), "full": None if missing else ratio(known), "missing": missing}
    residual = net != 0 or any(v != 0 for v in groups.values()) or any(
        x["full"] is not None and F(x["full"]) != 0 for x in exposures.values())
    incomplete = any(x["missing"] for x in exposures.values())
    longs = any(w > 0 for w in weights.values())
    shorts = any(w < 0 for w in weights.values())
    state = "no_active_portfolio" if not gross else "residual_exposure" if residual else "factor_evidence_incomplete" if incomplete else "neutral_under_supplied_factors"
    return {"weights": {k: ratio(v) for k, v in sorted(weights.items())}, "gross": ratio(gross), "net": ratio(net),
            "groups": {g: ratio(v) for g, v in groups.items()}, "factors": exposures,
            "maxAbsWeight": ratio(max(map(abs, weights.values()), default=F(0))),
            "maxGrossShare": ratio(max(map(abs, weights.values())) / gross) if gross else None,
            "hhiGross": ratio(sum((w * w for w in weights.values()), F(0)) / gross ** 2) if gross else None,
            "residualPresent": residual, "factorEvidenceComplete": not incomplete,
            "state": state, "positiveGrossNeutralityImpossibleWithRetainedSide": bool(gross and longs != shorts)}


def constrain(weights, cap, exclusions):
    if cap is not None and F(cap) <= 0:
        raise ValueError("nonpositive cap")
    if len(exclusions) != len(set(exclusions)) or set(exclusions) - set(weights):
        raise ValueError("unknown/duplicate exclusion")
    if any(weights[k] >= 0 for k in exclusions):
        raise ValueError("borrow exclusion must refer to a short")
    clipped = {a: w if cap is None else (1 if w >= 0 else -1) * min(abs(w), F(cap)) for a, w in weights.items()}
    return {a: w for a, w in clipped.items() if a not in exclusions and w}


def check_native(case, output, spec):
    config = case["config"]
    if output["model"] != "GF-M52" or output["modelVersion"] != spec["producerVersion"]:
        raise ValueError("model/version mismatch")
    config_sha = sha256(json.dumps(config, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
    if output["configurationSha256"] != config_sha:
        raise ValueError("configuration provenance mismatch")
    if len(output["rebalances"]) != 1:
        raise ValueError("formation population mismatch")
    row = output["rebalances"][0]
    if row["formationDate"] != config["panel"][1]["date"] or row["tradeDate"] != config["panel"][2]["date"]:
        raise ValueError("formation/trade identity mismatch")
    exact = {a: F(w) for a, w in case["nativeWeights"].items()}
    tolerance = F(spec["roundingTolerance"])
    if set(row["weights"]) != set(exact) or any(abs(F(row["weights"][a]) - w) > tolerance for a, w in exact.items()):
        raise ValueError("exact reference weight mismatch")
    assets = {a["id"]: a for a in config["panel"][1]["assets"]}
    reference = projection(exact, assets, spec["factorIds"])
    for key, desired in (("grossExposure", reference["gross"]), ("netExposure", reference["net"])):
        if abs(F(row[key]) - F(desired)) > tolerance:
            raise ValueError("reported exposure mismatch")
    if set(row["groupNetExposure"]) != set(reference["groups"]) or any(
            abs(F(row["groupNetExposure"][g]) - F(v)) > tolerance for g, v in reference["groups"].items()):
        raise ValueError("reported group residual mismatch")
    supplied = {f for a in exact for f in assets[a]["factorLoadings"]}
    if set(row["factorExposure"]) != supplied:
        raise ValueError("reported factor population mismatch")
    for factor in supplied:
        known = sum((w * F(assets[a]["factorLoadings"][factor]) for a, w in exact.items()
                     if factor in assets[a]["factorLoadings"]), F(0))
        if abs(F(row["factorExposure"][factor]) - known) > tolerance:
            raise ValueError("reported factor contribution mismatch")
    legacy_missing = sorted(f for f in supplied if any(f not in assets[a]["factorLoadings"] for a in exact))
    if row["factorLoadingsMissing"] != legacy_missing:
        raise ValueError("reported missing factor mismatch")
    return exact, assets


def metrics_for(profile):
    def metric(id, value, unit):
        return {"id": id, "value": None if value is None else float(F(value)), "unit": unit, "denominator": None, "interval": None}
    # The exact Boolean is computed BEFORE conversion; no rounded value can
    # promote a nonzero residual to a neutral state.
    metrics = [metric("residual-exposure-present", int(profile["residualPresent"]), "exact_policy_flag"),
               metric("active-portfolio", int(F(profile["gross"]) > 0), "positive_gross_flag"),
               metric("full-factor-evidence", 1 if profile["factorEvidenceComplete"] else None, "evidence_flag"),
               metric("gross-exposure", profile["gross"], "fraction_initial_capital"),
               metric("net-residual-exposure", profile["net"], "signed_fraction_initial_capital"),
               metric("max-name-weight", profile["maxAbsWeight"], "fraction_initial_capital"),
               metric("max-name-share-of-gross", profile["maxGrossShare"], "fraction_remaining_gross"),
               metric("name-concentration-HHI", profile["hhiGross"], "sum_squared_gross_shares")]
    for factor, value in profile["factors"].items():
        metrics += [metric("factor-residual-" + factor, value["full"], "signed_loading_weight"),
                    metric("known-partial-" + factor, value["knownPartial"], "signed_loading_weight")]
    for a, weight in profile["weights"].items():
        metrics.append(metric("weight-" + a, weight, "signed_fraction_initial_capital"))
    return metrics


def readback(case, stage, output, spec):
    native, assets = check_native(case, output, spec)
    weights = constrain(native, stage["cap"], stage["excludeBorrowShorts"])
    if weights != {a: F(w) for a, w in stage["expectedWeights"].items()}:
        raise ValueError("constraint reference mismatch")
    profile = projection(weights, assets, spec["factorIds"])
    expected = stage["expected"]
    for key in ("gross", "net", "maxAbsWeight", "maxGrossShare", "hhiGross"):
        if profile[key] != expected[key]:
            raise ValueError("independent concentration/exposure reference mismatch: " + key)
    if profile["factors"]["style"]["full"] != expected["style"] or profile["factors"]["style"]["missing"] != expected["missingStyle"]:
        raise ValueError("independent factor reference mismatch")
    if profile["state"] == "no_active_portfolio":
        status, reason = "blocked", "No active portfolio: no neutral long/short pair. Zero gross is not an active neutral strategy."
    elif profile["residualPresent"]:
        status = "failed"
        reason = "Residual exposure remains under the stated constraints. Net=" + profile["net"] + "; " + "; ".join(
            f"{f}={p['full'] if p['full'] is not None else 'unavailable'}" for f, p in profile["factors"].items())
        if profile["positiveGrossNeutralityImpossibleWithRetainedSide"]:
            reason += ". Positive-gross neutrality cannot be attained with only the retained side; no reallocation is authorized."
    elif not profile["factorEvidenceComplete"]:
        status, reason = "inconclusive", "Full factor exposure unavailable: missing loadings; known partial contributions are separate."
    else:
        status, reason = "passed", "Neutral only under the supplied factors and declared exact fixture weights; no omitted risk factor is measured."
    return {"case": case["id"], "stage": stage["id"], "policy": spec["policy"],
            "formationDate": output["rebalances"][0]["formationDate"],
            "tradeDate": output["rebalances"][0]["tradeDate"],
            "constraintScope": "formation reference" if stage["id"] == "formation" else "hypothetical trade-close constraint, no return rescore",
            "profile": profile, "readerMetrics": metrics_for(profile), "readerStatus": status, "readerReason": reason,
            "nativeReportedFactors": output["rebalances"][0]["factorExposure"],
            "nativeMissingFlags": output["rebalances"][0]["factorLoadingsMissing"]}


def build():
    start = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    spec = json.loads(FIXTURE.read_bytes())
    for path, expected in spec["producerPins"].items():
        if sha256((ROOT / path).read_bytes()).hexdigest() != expected:
            raise ValueError("producer digest mismatch")
    records, outputs = [], []
    for case in spec["cases"]:
        before = deepcopy(case["config"])
        output = cross_sectional_reversion(case["config"])
        if before != case["config"]:
            raise ValueError("input mutated")
        outputs.append({"case": case["id"], "output": output})
        records.extend(readback(case, stage, output, spec) for stage in case["stages"])
    return {"scope": spec["scope"], "fixtureSha256": sha256(FIXTURE.read_bytes()).hexdigest(),
            "startedAt": start, "completedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
            "python": sys.version, "system": platform.system(), "producerPins": spec["producerPins"],
            "checkerSha256": sha256(Path(__file__).read_bytes()).hexdigest(),
            "sourceRevision": subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip(),
            "sourceDirty": bool(subprocess.check_output(["git", "status", "--porcelain"], cwd=ROOT, text=True).strip()),
            "criteria": [{"id": "no-residual", "metricId": "residual-exposure-present", "unit": "exact_policy_flag", "operator": "eq", "threshold": 0, "description": "Exact net/group/supplied-factor residuals are zero."},
                         {"id": "active-portfolio", "metricId": "active-portfolio", "unit": "positive_gross_flag", "operator": "eq", "threshold": 1, "description": "A nonempty positive-gross portfolio exists; an empty book is not an active neutral strategy."},
                         {"id": "full-evidence", "metricId": "full-factor-evidence", "unit": "evidence_flag", "operator": "eq", "threshold": 1, "description": "All declared factor loadings are supplied."}],
            "records": records, "producerOutputs": outputs,
            "limits": ["Synthetic output-policy checks only; not the GF-M52 rank/return study, calibration or empirical validation.",
                       "Clipping and trade-time exclusions are hypothetical diagnostic positions, not a producer optimization or authorized portfolio.",
                       "Failed means a requested neutrality diagnostic is unmet, not that the accepted producer's group-balancing arithmetic failed.",
                       "Metrics use double projections of exact rational references; classifications and exact residual strings never use rounded metrics."]}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--verify", type=Path)
    args = parser.parse_args()
    current = build()
    if args.verify:
        old = json.loads(args.verify.read_bytes())
        keys = ("scope", "fixtureSha256", "producerPins", "records", "producerOutputs", "criteria", "limits")
        if any(current[key] != old[key] for key in keys):
            raise ValueError("retained numerical/consumer projection differs")
        print("All ten retained exact exposure/consumer records reproduce; execution metadata excluded")
    else:
        print(json.dumps(current, indent=2, allow_nan=False))
