"""GF-M64: preregistered synthetic SVI study; existing producers are unchanged.

Generate inputs, commit them, then --stage final from a clean tree. Final attempts
are append-only; --replay verifies an archived attempt without writing another.
The final worker runs under a parent timeout. No market data or trading path.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import platform
import random
import resource
import subprocess
import sys
import time
from datetime import date, datetime, timedelta
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE.parent / "services/quant-engine"))
from cashflow_generator_experiment import contract_status, criterion_outcome, next_attempt
from gefi_quant.black76_greeks import black76_greeks
from gefi_quant.quote_iv import quote_iv
from gefi_quant.svi_fit import butterfly_g, svi_fit, svi_w

PROTOCOL = HERE / "protocols/gfm64-svi-synthetic-holdout-v1.json"
RESULTS = HERE / "results/gfm64-svi-synthetic-holdout"
INPUTS = RESULTS / "inputs.json"
PARAMS = ("a", "b", "rho", "m", "sigma")
SCALES = dict(zip(PARAMS, (.1, .5, 1., 1., 1.)))


def encoded(value):
    return (json.dumps(value, sort_keys=True, indent=2, allow_nan=False) + "\n").encode()


def digest(data):
    return hashlib.sha256(data).hexdigest()


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT, text=True).strip()


def decimal(x):
    return format(x, ".12f")


def component(f, k, d, t, vol, scenarios=None):
    return black76_greeks({"currency": "USD", "forward": decimal(f), "strike": decimal(k),
                           "discountFactor": decimal(d), "yearFraction": f"{t:.12f}",
                           "volatility": decimal(vol), "optionType": "call", "contractMultiplier": "100",
                           "quantity": "1", "scenarios": scenarios or [], "requestedAssurance": "none"})


def generate(protocol):
    """No fitting/scoring: known-parameter prices, quote noise and dated controls."""
    p, gen = protocol["partitions"], protocol["generator"]
    profiles = []
    for name in gen["profiles"]:
        rng = random.Random(gen["seeds"][name])
        rows, truths = [], {}
        for days in p["tenorDays"]:
            t = days / 365
            expiry = (date.fromisoformat(p["valuationDate"]) + timedelta(days=days)).isoformat()
            truth = dict(gen["knownParametersAtHalfYear"])
            for key in ("a", "b"):
                truth[key] *= t / .5
                if name == "inconsistent-calendar" and days == max(p["tenorDays"]):
                    truth[key] *= .2
            truths[expiry] = truth
            specs = [(strike, role, "fresh") for role, key in (("calibration", "calibrationStrikes"),
                     ("holdout", "holdoutStrikes")) for strike in p[key]]
            specs += [(100, "calibration", "stale"), (100, "calibration", "future")]
            for strike, role, age in specs:
                true_iv = math.sqrt(svi_w(truth, math.log(strike / gen["forward"])) / t)
                jitter = rng.uniform(-.001, .001) if name in ("noisy-a", "noisy-b") else 0.
                dislocation = .02 if name == "dislocated-holdout" and role == "holdout" and strike == 115 else 0.
                stale_bump = .03 if age != "fresh" else 0.
                market_iv = true_iv + jitter + dislocation + stale_bump
                d = math.exp(-gen["discountRate"] * t)
                mid = component(gen["forward"], strike, d, t, market_iv)["pricePerUnit"]
                intrinsic, upper = d * max(gen["forward"] - strike, 0), d * gen["forward"]
                factor = rng.uniform(.75, 1.25) if name in ("noisy-a", "noisy-b") else 1.
                half = min((.025 + .001 * mid) * factor, .2 * (mid - intrinsic), .2 * (upper - mid))
                if half <= 0:
                    raise ValueError("generator produced a nonpositive spread")
                q = {"id": f"d{days}-k{strike}-{age}", "sourceId": f"synthetic-{name}",
                     "contractType": "european_forward_option", "expiryDate": expiry,
                     "yearFraction": f"{t:.12f}", "strike": str(strike), "optionType": "call",
                     "forward": str(gen["forward"]), "discountFactor": decimal(d),
                     "bid": decimal(mid - half), "ask": decimal(mid + half)}
                rows.append({"quote": q, "role": role, "timestamp": p[{"fresh": "freshTimestamp",
                             "stale": "staleTimestamp", "future": "futureTimestamp"}[age]],
                             "control": age, "truthVol": true_iv, "jitterVol": jitter,
                             "dislocationVol": dislocation, "spreadFactor": factor})
        profiles.append({"id": name, "seed": gen["seeds"][name], "truth": truths, "rows": rows})
    return {"generatorVersion": protocol["engine"]["generator"],
            "protocolSha256": digest(PROTOCOL.read_bytes()), "profiles": profiles}


def eligible(row, protocol):
    cutoff = datetime.fromisoformat(protocol["partitions"]["informationCutoff"].replace("Z", "+00:00"))
    observed = datetime.fromisoformat(row["timestamp"].replace("Z", "+00:00"))
    age = (cutoff - observed).total_seconds()
    return "future_quote" if age < 0 else "stale_quote" if age > protocol["partitions"]["maxQuoteAgeSeconds"] else None


def calibration_config(profile, protocol, input_sha):
    """Only eligible calibration rows are visible to quote-IV and the fitter."""
    admitted = [r for r in profile["rows"] if eligible(r, protocol) is None and r["role"] == "calibration"]
    inversion = invert(admitted, protocol)
    expiries = []
    for expiry in sorted({r["quote"]["expiryDate"] for r in admitted}):
        source = [r for r in admitted if r["quote"]["expiryDate"] == expiry]
        expiries.append({"id": expiry, "timeToExpiryYears": source[0]["quote"]["yearFraction"],
                         "forward": source[0]["quote"]["forward"], "priorFit": None,
                         "quotes": [{"id": r["quote"]["id"], "strike": r["quote"]["strike"],
                                     "impliedVol": decimal(inversion[r["quote"]["id"]]["impliedVolatility"]),
                                     "weight": "1", "role": "calibration"} for r in source]})
    return {"underlyingId": "SYN-GFM64", "quoteArtifactSha256": input_sha,
            "gridPoints": protocol["engine"]["gridPoints"], "gridPadding": protocol["engine"]["gridPadding"],
            "expiries": expiries, "requestedAssurance": "none"}, inversion


def invert(rows, protocol):
    result = quote_iv({"currency": "USD", "minorDigits": 2, "underlyingId": "SYN-GFM64",
                       "valuationDate": protocol["partitions"]["valuationDate"],
                       "pricingConvention": "european_black76_forward", "volatilityUnit": "annualized_decimal",
                       "dayCount": "ACT/365F", "solver": protocol["solver"],
                       "quotes": [r["quote"] for r in rows], "requestedAssurance": "none"})
    quotes = result["quotes"]
    failed = [q for q in quotes if not q["acceptedForCalibration"]]
    if failed:
        raise ValueError(f"Required synthetic quote inversion failed: {failed}")
    return {q["id"]: q for q in quotes}


def errors(values):
    return {"count": len(values), "mae": sum(abs(x) for x in values) / len(values),
            "rmse": math.sqrt(sum(x*x for x in values) / len(values)), "maxAbs": max(abs(x) for x in values)}


def diagnostics(fit, source, protocol):
    grid = [-.75 + 1.5*i/200 for i in range(201)]
    params = {e["id"]: e["parameters"] for e in fit["expiries"]}
    butterfly = [{"expiry": eid, "violationCount": sum(butterfly_g(p, k) < -1e-10 for k in grid),
                  "minimumG": min(butterfly_g(p, k) for k in grid)} for eid, p in params.items()]
    calendars = [{"near": a, "far": b, "violationCount": sum(svi_w(params[b], k)-svi_w(params[a], k) < -1e-10 for k in grid),
                  "minimumVarianceIncrease": min(svi_w(params[b], k)-svi_w(params[a], k) for k in grid)}
                 for a, b in zip(params, list(params)[1:])]
    observed, mids = [], {}
    for eid in params:
        qs = sorted([r["quote"] for r in source if r["quote"]["expiryDate"] == eid], key=lambda q: float(q["strike"]))
        prices = [(float(q["bid"])+float(q["ask"]))/2 for q in qs]
        strikes = [float(q["strike"]) for q in qs]
        slopes = [(b-a)/(kb-ka) for a, b, ka, kb in zip(prices, prices[1:], strikes, strikes[1:])]
        observed.append({"expiry": eid, "monotonicityViolations": sum(b-a > 1e-8 for a, b in zip(prices, prices[1:])),
                         "convexityViolations": sum(a-b > 1e-8 for a, b in zip(slopes, slopes[1:]))})
        # Undiscounted call prices on equal-forward curves, to compare total variance across maturities.
        mids[eid] = {q["strike"]: (float(q["bid"])+float(q["ask"]))/2/float(q["discountFactor"]) for q in qs}
    observed_calendars = [{"near": a, "far": b, "violationCount": sum(mids[b][k]-v < -1e-8 for k, v in mids[a].items())}
                          for a, b in zip(params, list(params)[1:])]
    return {"grid": {"from": -.75, "to": .75, "points": 201}, "fittedButterfly": butterfly,
            "fittedCalendar": calendars, "observedCalls": observed, "observedCalendar": observed_calendars,
            "fittedViolationCount": sum(x["violationCount"] for x in butterfly + calendars)}


def paper_edge(model, bid, ask, costs):
    mid = (bid + ask)/2
    residual, spread = model-mid, ask-bid
    funding = costs["fundingAnnualRate"]*costs["fundingNotionalPerUnit"]*costs["fundingDays"]/365
    fees = costs["roundTripFeesPerUnit"]
    direction = "buy" if residual > 0 else "sell" if residual < 0 else "none"
    # Independent executable-side expression: exit at model less/plus half-spread.
    side_edge = (model-spread/2-ask if direction == "buy" else bid-(model+spread/2)) - fees - funding
    net = abs(residual)-spread-fees-funding
    return {"direction": direction, "residualPrice": residual, "roundTripSpread": spread,
            "roundTripFees": fees, "fundingReserve": funding, "netEdgePerUnit": net,
            "netEdgePerContract": net*100, "postCostCandidate": net > 0,
            "arithmeticFailure": int(abs(side_edge-net) > 1e-10)}


def score_profile(profile, protocol, input_sha):
    config, training_iv = calibration_config(profile, protocol, input_sha)
    fit = svi_fit(config)
    fresh = [r for r in profile["rows"] if eligible(r, protocol) is None]
    held = [r for r in fresh if r["role"] == "holdout"]
    # This is the first read of holdout prices by any scoring operation, after fitting.
    held_iv = invert(held, protocol)
    diag = diagnostics(fit, fresh, protocol)
    fitted = {e["id"]: e for e in fit["expiries"]}
    baseline = {r["quote"]["expiryDate"]: training_iv[r["quote"]["id"]]["impliedVolatility"]
                for r in fresh if r["role"] == "calibration" and r["quote"]["strike"] == "100"}
    rows = []
    for row in held:
        q = row["quote"]
        f, k, d, t = (float(q[key]) for key in ("forward", "strike", "discountFactor", "yearFraction"))
        vol = math.sqrt(svi_w(fitted[q["expiryDate"]]["parameters"], math.log(k/f))/t)
        model = component(f, k, d, t, vol)["pricePerUnit"]
        base_vol = baseline[q["expiryDate"]]
        base_price = component(f, k, d, t, base_vol)["pricePerUnit"]
        truth_price = component(f, k, d, t, row["truthVol"])["pricePerUnit"]
        mid = (float(q["bid"])+float(q["ask"]))/2
        observed_vol = held_iv[q["id"]]["impliedVolatility"]
        edge = paper_edge(model, float(q["bid"]), float(q["ask"]), protocol["paperCosts"])
        cost = edge["roundTripSpread"] + edge["roundTripFees"] + edge["fundingReserve"]
        shocks = component(f, k, d, t, vol, [{"id": name, "forwardShift": fs, "volatilityShift": vs,
                            "costPerUnit": decimal(cost)} for name, fs, vs in
                            (("up", "0.01", "0.01"), ("down", "-0.01", "-0.01"))])["scenarios"]
        rows.append({"id": q["id"], "expiry": q["expiryDate"], "modelVol": vol, "observedVol": observed_vol,
                     "modelPrice": model, "mid": mid, "priceError": model-mid, "volErrorPoints": 100*(vol-observed_vol),
                     "truthPriceError": model-truth_price, "truthVolErrorPoints": 100*(vol-row["truthVol"]),
                     "baselinePriceError": base_price-mid, "baselineVolErrorPoints": 100*(base_vol-observed_vol),
                     "paper": {**edge, "admittedCandidate": edge["postCostCandidate"] and diag["fittedViolationCount"] == 0,
                               "suppressedReason": "fitted_static_violation" if diag["fittedViolationCount"] else None},
                     "fixedContextHedgeScenariosPerContract": shocks})
    fields = ("priceError", "volErrorPoints", "truthPriceError", "truthVolErrorPoints", "baselinePriceError", "baselineVolErrorPoints")
    return {"id": profile["id"], "seed": profile["seed"], "fit": fit,
            "excluded": [{"id": r["quote"]["id"], "reason": eligible(r, protocol)} for r in profile["rows"] if eligible(r, protocol)],
            "inversions": {"calibration": training_iv, "holdout": held_iv}, "holdouts": rows,
            "errors": {key: errors([r[key] for r in rows]) for key in fields},
            "errorsByExpiry": {eid: {key: errors([r[key] for r in rows if r["expiry"] == eid]) for key in fields} for eid in fitted},
            "diagnostics": diag, "signals": {"residuals": sum(r["paper"]["direction"] != "none" for r in rows),
                       "postCost": sum(r["paper"]["postCostCandidate"] for r in rows),
                       "admitted": sum(r["paper"]["admittedCandidate"] for r in rows)}}


def stability(profiles):
    by_id = {r["id"]: {e["id"]: e for e in r["fit"]["expiries"]} for r in profiles}
    rows = []
    for a, b in (("clean", "noisy-a"), ("clean", "noisy-b"), ("noisy-a", "noisy-b")):
        for eid in by_id[a]:
            pa, pb = by_id[a][eid]["parameters"], by_id[b][eid]["parameters"]
            t = by_id[a][eid]["timeToExpiryYears"]
            changes = {p: pb[p]-pa[p] for p in PARAMS}
            grid_change = max(abs(math.sqrt(svi_w(pb, k)/t)-math.sqrt(svi_w(pa, k)/t))*100
                              for k in [-.75 + 1.5*i/200 for i in range(201)])
            rows.append({"from": a, "to": b, "expiry": eid, "parameterChange": changes,
                         "scaledMax": max(abs(changes[p])/SCALES[p] for p in PARAMS),
                         "predictionChangeMaxVolPoints": grid_change})
    return rows


def run(protocol, data):
    started = time.monotonic()
    profiles = [score_profile(p, protocol, digest(INPUTS.read_bytes())) for p in data["profiles"]]
    by_id = {r["id"]: r for r in profiles}
    stable = stability(profiles)
    noisy = [r for name in ("noisy-a", "noisy-b") for r in by_id[name]["holdouts"]]
    price = errors([r["priceError"] for r in noisy])["rmse"]
    vol = errors([r["volErrorPoints"] for r in noisy])["rmse"]
    failures = 0
    p = protocol["partitions"]
    expected = {"profiles": 5, "rows": 48, "calibration": 27, "holdout": 15, "excluded": 6}
    failures += len(profiles) != expected["profiles"]
    for source, result in zip(data["profiles"], profiles):
        cal = [q for e in result["fit"]["input"]["expiries"] for q in e["quotes"]]
        failures += len(source["rows"]) != expected["rows"]
        failures += len(cal) != expected["calibration"] or len(result["holdouts"]) != expected["holdout"]
        failures += len(result["excluded"]) != expected["excluded"]
        failures += any(q["role"] != "calibration" or float(q["strike"]) not in p["calibrationStrikes"] for q in cal)
        allowed = {r["quote"]["id"] for r in source["rows"] if not eligible(r, protocol) and r["role"] == "calibration"}
        failures += {q["id"] for q in cal} != allowed
    rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    rss_bytes = int(rss if sys.platform == "darwin" else rss*1024)
    values = {"partition-failures": int(failures),
              "clean-price-rmse": by_id["clean"]["errors"]["priceError"]["rmse"],
              "clean-vol-rmse": by_id["clean"]["errors"]["volErrorPoints"]["rmse"],
              "noisy-price-rmse": price, "noisy-vol-rmse": vol,
              "noisy-price-baseline-ratio": price/errors([r["baselinePriceError"] for r in noisy])["rmse"],
              "noisy-vol-baseline-ratio": vol/errors([r["baselineVolErrorPoints"] for r in noisy])["rmse"],
              "parameter-change-scaled-max": max(r["scaledMax"] for r in stable),
              "prediction-change-max": max(r["predictionChangeMaxVolPoints"] for r in stable),
              "regular-static-violations": sum(by_id[name]["diagnostics"]["fittedViolationCount"] for name in ("clean", "noisy-a", "noisy-b")),
              "inconsistent-calendar-violations": sum(x["violationCount"] for x in by_id["inconsistent-calendar"]["diagnostics"]["fittedCalendar"]),
              "cost-arithmetic-failures": sum(r["paper"]["arithmeticFailure"] for pr in profiles for r in pr["holdouts"]),
              "wall-seconds": time.monotonic()-started, "max-rss-bytes": rss_bytes}
    metrics = [{"id": c["metricId"], "value": values[c["metricId"]], "unit": c["unit"], "interval": None,
                "denominator": 30 if c["id"].startswith("noisy-") else 15 if c["id"].startswith("clean-") else None} for c in protocol["criteria"]]
    contract = {"criteria": protocol["criteria"], "metrics": metrics,
                "criterionOutcomes": {c["id"]: criterion_outcome(c, m) for c, m in zip(protocol["criteria"], metrics)},
                "states": {"computation": contract_status(protocol["criteria"], metrics), "proof": "not_run",
                           "privacy": "not_run", "review": "unreviewed"}, "limitations": protocol["limitations"]}
    return {"experimentId": "GF-M64", "studyId": protocol["id"], "version": protocol["version"], "stage": "final",
            "scope": protocol["scope"], "protocolSha256": digest(PROTOCOL.read_bytes()), "contract": contract, "baseline": protocol["engine"]["baseline"],
            "profiles": profiles, "parameterStability": stable,
            "uncertainty": protocol["measurements"]["uncertainty"],
            "compute": {"wallSeconds": values["wall-seconds"], "maxRssBytes": rss_bytes,
                        "rssIsObservedNotEnforced": True, "cpuSeconds": resource.getrusage(resource.RUSAGE_SELF).ru_utime,
                        "fits": sum(len(r["fit"]["expiries"]) for r in profiles), "monetaryCost": None}}


def verify_pins(protocol):
    for path, expected in protocol["sourcePins"].items():
        if digest((ROOT/path).read_bytes()) != expected:
            raise ValueError(f"Registered source pin mismatch: {path}")


def compare_replay(actual, expected, tolerance):
    """Compare economic outputs, not nonrepeatable resource observations."""
    def walk(a, b, path):
        if isinstance(a, dict) and isinstance(b, dict):
            if set(a) != set(b):
                raise ValueError(f"replay keys: {path}")
            for key in a:
                walk(a[key], b[key], f"{path}.{key}")
        elif isinstance(a, list) and isinstance(b, list):
            if len(a) != len(b):
                raise ValueError(f"replay length: {path}")
            for i, (x, y) in enumerate(zip(a, b)):
                walk(x, y, f"{path}.{i}")
        elif type(a) in (int, float) and type(b) in (int, float):
            if not math.isfinite(a) or not math.isfinite(b) or abs(a-b) > tolerance:
                raise ValueError(f"replay number: {path}: {a} != {b}")
        elif a != b:
            raise ValueError(f"replay value: {path}")
    for key in ("profiles", "parameterStability"):
        walk(actual[key], expected[key], key)
    if len(actual["contract"]["metrics"]) != len(expected["contract"]["metrics"]):
        raise ValueError("replay metric count")
    for a, b in zip(actual["contract"]["metrics"], expected["contract"]["metrics"]):
        if a["id"] not in ("wall-seconds", "max-rss-bytes"):
            walk(a, b, a["id"])


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--generate-inputs", action="store_true")
    mode.add_argument("--stage", choices=["final"])
    mode.add_argument("--replay", type=Path)
    parser.add_argument("--worker", action="store_true", help=argparse.SUPPRESS)
    args = parser.parse_args(argv)
    protocol = json.loads(PROTOCOL.read_bytes())
    verify_pins(protocol)
    if args.generate_inputs:
        RESULTS.mkdir(parents=True, exist_ok=True)
        with INPUTS.open("xb") as handle:
            handle.write(encoded(generate(protocol)))
        print(json.dumps({"inputs": str(INPUTS.relative_to(ROOT)), "sha256": digest(INPUTS.read_bytes())}))
        return 0
    if not args.worker:
        # Parent launch never scores; enforce runtime for the actual scoring subprocess.
        command = [sys.executable, __file__, "--worker"] + (["--replay", str(args.replay)] if args.replay else ["--stage", "final"])
        began = time.monotonic()
        failure = None
        try:
            completed = subprocess.run(command, timeout=protocol["computeBounds"]["wallSeconds"], check=False)
            if completed.returncode == 0 or args.replay:
                return completed.returncode
            failure = {"code": "scoring_worker_failed", "exitCode": completed.returncode}
        except subprocess.TimeoutExpired:
            failure = {"code": "scoring_timeout", "timeoutSeconds": protocol["computeBounds"]["wallSeconds"]}
        if args.replay:
            return 1
        # A crashed/terminated attempt has not supplied all required observations.
        # Retain that completeness failure; unknown metrics stay unavailable.
        metrics = [{"id": c["metricId"], "unit": c["unit"], "interval": None, "denominator": None,
                    "value": 1 if c["id"] == "partition-failures" else time.monotonic()-began if c["id"] == "wall-seconds" else None}
                   for c in protocol["criteria"]]
        attempt = next_attempt(RESULTS, "final")
        path = RESULTS / f"final-attempt-{attempt}.json"
        report = {"experimentId": "GF-M64", "attempt": attempt, "stage": "final", "failure": failure,
                  "protocolSha256": digest(PROTOCOL.read_bytes()), "sourceRevision": git("rev-parse", "HEAD"),
                  "contract": {"criteria": protocol["criteria"], "metrics": metrics,
                      "criterionOutcomes": {c["id"]: criterion_outcome(c, m) for c, m in zip(protocol["criteria"], metrics)},
                      "states": {"computation": contract_status(protocol["criteria"], metrics), "proof": "not_run", "privacy": "not_run", "review": "unreviewed"},
                      "limitations": protocol["limitations"]}}
        with path.open("xb") as handle:
            handle.write(encoded(report))
        return 1
    registered = git("log", "-1", "--format=%H", "--", str(PROTOCOL))
    if protocol["registration"] != "registered" or git("status", "--porcelain"):
        raise ValueError("Final/replay scoring requires registered protocol and clean committed tree")
    if git("rev-parse", "HEAD") == registered:
        raise ValueError("Runner and inputs must follow the separate protocol registration commit")
    data = json.loads(INPUTS.read_bytes())
    if data["protocolSha256"] != digest(PROTOCOL.read_bytes()):
        raise ValueError("Input protocol identity mismatch")
    if encoded(data) != encoded(generate(protocol)):
        raise ValueError("Archived inputs differ from registered deterministic generator")
    if args.replay:
        archived = json.loads(args.replay.read_bytes())
        if archived["artifacts"]["inputsSha256"] != digest(INPUTS.read_bytes()) or archived["artifacts"]["protocolSha256"] != digest(PROTOCOL.read_bytes()):
            raise ValueError("Archived artifact identity mismatch")
        compare_replay(run(protocol, data), archived, protocol["archive"]["replayAbsoluteTolerance"])
        print(json.dumps({"replay": "matched", "artifactSha256": digest(args.replay.read_bytes()), "absoluteTolerance": protocol["archive"]["replayAbsoluteTolerance"]}))
        return 0
    result = run(protocol, data)
    result.update({"sourceRevision": git("rev-parse", "HEAD"), "protocolCommit": registered,
                   "inputsCommit": git("log", "-1", "--format=%H", "--", str(INPUTS)),
                   "environment": {"python": sys.version, "platform": platform.platform(), "dependencies": "Python standard library only"},
                   "artifacts": {"inputsSha256": digest(INPUTS.read_bytes()), "protocolSha256": digest(PROTOCOL.read_bytes()),
                                 "runnerSha256": digest(Path(__file__).read_bytes()), "sourcePins": protocol["sourcePins"]}})
    attempt = next_attempt(RESULTS, "final")
    result["attempt"] = attempt
    path = RESULTS / f"final-attempt-{attempt}.json"
    with path.open("xb") as handle:
        handle.write(encoded(result))
    print(json.dumps({"path": str(path.relative_to(ROOT)), "sha256": digest(path.read_bytes()), "contract": result["contract"],
                      "signals": {p["id"]: p["signals"] for p in result["profiles"]}, "compute": result["compute"]}, indent=2))
    return 0  # A failed scientific threshold is an archived outcome, not an infrastructure crash.


if __name__ == "__main__":
    raise SystemExit(main())
