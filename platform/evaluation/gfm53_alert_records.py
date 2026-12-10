"""Model-local immutable research review artifacts, not a store or trade approval.

The accepted producer is unchanged. A separately supplied session calendar and
expiry policy govern whether a synthetic review may accept a structural alert.
No scoring, tuning, clock inference, forward fill or order execution occurs.
"""
from copy import deepcopy
from datetime import date, datetime, timezone
from fractions import Fraction as F
from hashlib import sha256
import json
from pathlib import Path
import platform
import subprocess
import sys

from gefi_quant.breakout import MODEL, VERSION, breakout_signals

ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT / "evaluation/fixtures/gfm53-alert-records-v1.json"
FORMAT = "gfm53-alert-records-v1"


def digest(value):
    return sha256(json.dumps(value, sort_keys=True, separators=(",", ":"),
                             ensure_ascii=False, allow_nan=False).encode()).hexdigest()


def require(condition, code):
    if not condition:
        raise ValueError(code)


def reference_events(config):
    """Independent structural-only reconstruction; never calculates returns."""
    end = len(config["bars"]) - 1 if config["asOfIndex"] is None else config["asOfIndex"]
    bars = config["bars"][:end + 1]
    n, k = config["lookbackBars"], config["confirmationBars"]
    until, result = {"up": -1, "down": -1}, []
    for i in range(n, len(bars)):
        prior, event = bars[i-n:i], bars[i]
        levels = {"up": max(F(b["high"]) for b in prior),
                  "down": min(F(b["low"]) for b in prior)}
        for direction, level in levels.items():
            beyond = lambda b: F(b["close"]) > level if direction == "up" else F(b["close"]) < level
            if not beyond(event) or i <= until[direction]:
                continue
            observation, state = None, "pending"
            evidence = []
            for j in range(i + 1, min(i + k + 1, len(bars))):
                evidence.append(deepcopy(bars[j]))
                if not beyond(bars[j]):
                    state, observation = "failed", bars[j]["date"]
                    break
                if j == i + k:
                    state, observation = "confirmed", bars[j]["date"]
            until[direction] = len(bars) if observation is None else next(j for j, b in enumerate(bars) if b["date"] == observation)
            # These source prices are exactly representable at 12 places; no
            # rounding-based equality is used to infer an exact price.
            scaled = level * 10**12
            require(scaled.denominator == 1, "unsupported_price_precision")
            number = scaled.numerator
            price = f"{number // 10**12}.{number % 10**12:012d}"
            close = F(event["close"]) * 10**12
            require(close.denominator == 1, "unsupported_price_precision")
            result.append({"eventDate": event["date"], "direction": direction,
                           "levelPrice": price, "closePrice": f"{close.numerator // 10**12}.{close.numerator % 10**12:012d}",
                           "signalState": state, "stateObservedAt": observation,
                           "priorBars": deepcopy(prior), "observation": deepcopy(event),
                           "confirmationObservations": evidence})
    return result


def make_artifact(config, output, evaluation, context, policy, calendar, decisions):
    require(set(evaluation) == {"runId", "attemptId", "parentAttemptId"}
            and all(isinstance(evaluation[k], str) and evaluation[k] for k in ("runId", "attemptId")), "evaluation_identity")
    require(set(context) == {"instrument", "currency", "priceUnit", "sourceVersion"}
            and all(isinstance(v, str) and v for v in context.values()), "source_provenance")
    require(set(policy) == {"id", "expiresAfterSessions", "gapPolicy", "acceptance", "meaning"}
            and type(policy["expiresAfterSessions"]) is int and 1 <= policy["expiresAfterSessions"] <= 500
            and policy["gapPolicy"] == "block_acceptance_if_required_session_missing"
            and policy["acceptance"] == "confirmed_and_unexpired_and_complete_only"
            and policy["meaning"] == "research_disposition_not_trading_authorization", "review_policy")
    require(isinstance(calendar, list) and calendar and all(isinstance(x, str) for x in calendar), "session_calendar")
    require(calendar == sorted(set(calendar)) and all(date.fromisoformat(x).isoformat() == x for x in calendar), "session_calendar")
    # Reject mismatched artifacts; this is producer conformance, not an oracle.
    require(output == breakout_signals(config), "producer_output_mismatch")
    require(output.get("computationStatus") == "computed", "computed_output_required")
    require(output["model"] == MODEL and output["modelVersion"] == VERSION
            and output["configurationSha256"] == digest(config), "configuration_identity")
    require(all(b["date"] in calendar for b in config["bars"]), "source_outside_calendar")
    expected = reference_events(config)
    require(len(expected) == len(output["events"]) == len(decisions), "alert_population")
    choices = {(d["eventDate"], d["direction"]): d for d in decisions}
    require(len(choices) == len(decisions), "duplicate_disposition")
    records = []
    for event, native in zip(expected, output["events"]):
        require(all(native[k] == event[k] for k in ("eventDate", "direction", "levelPrice", "closePrice", "signalState", "stateObservedAt")), "event_reference_mismatch")
        key = event["eventDate"], event["direction"]
        require(key in choices, "missing_disposition")
        choice = choices[key]
        require(set(choice) == {"eventDate", "direction", "disposition", "reason"}
                and choice["disposition"] in ("accepted", "dismissed")
                and isinstance(choice["reason"], str) and 1 <= len(choice["reason"].strip()) <= 1000, "disposition")
        expiry_index = calendar.index(event["eventDate"]) + policy["expiresAfterSessions"]
        require(expiry_index < len(calendar), "expiry_calendar_incomplete")
        expires = calendar[expiry_index]
        start, end = calendar.index(event["priorBars"][0]["date"]), calendar.index(min(expires, output["asOf"]))
        present = {b["date"] for b in config["bars"] if b["date"] <= output["asOf"]}
        missing = [d for d in calendar[start:end+1] if d not in present]
        expired = output["asOf"] >= expires
        availability = "data_gap" if missing else "expired" if expired else "available" if event["signalState"] == "confirmed" else event["signalState"]
        require(choice["disposition"] != "accepted" or availability == "available", "acceptance_unavailable")
        occurrence = {"instrument": context["instrument"], "eventDate": key[0], "direction": key[1]}
        body = {"occurrenceKey": digest(occurrence), **event, "expiresAt": expires,
                "missingSessions": missing, "expired": expired, "availability": availability,
                "disposition": choice["disposition"], "reason": choice["reason"]}
        record_id = digest({"format": FORMAT, "evaluation": evaluation,
                            "configurationSha256": digest(config), "sourceSha256": digest(config["bars"]),
                            "outputSha256": digest(output), "context": context,
                            "policy": policy, "calendar": calendar, "record": body})
        records.append({"recordId": record_id, **body})
    return {"format": FORMAT, "scope": "synthetic_research_dispositions_not_execution",
            "model": MODEL, "modelVersion": VERSION, "configurationSha256": digest(config),
            "sourceSha256": digest(config["bars"]), "outputSha256": digest(output),
            "evaluation": deepcopy(evaluation), "context": deepcopy(context),
            "policy": deepcopy(policy), "calendar": deepcopy(calendar),
            "producerOutput": deepcopy(output), "records": records}


def build():
    spec = json.loads(FIXTURE.read_bytes())
    for path, pin in spec["sourceFiles"].items():
        require(sha256((ROOT.parent / path).read_bytes()).hexdigest() == pin, "accepted_source_changed")
    source = json.loads((ROOT / "services/quant-engine/tests/breakout-fixtures.json").read_bytes())
    base = next(c["input"] for c in source["cases"] if c["id"] == spec["fixtureCase"])
    cases = []
    for case in spec["cases"]:
        config, policy = deepcopy(base), {**spec["policy"], "expiresAfterSessions": case["expiry"]}
        if case["variant"] == "corrected_prior_high":
            next(b for b in config["bars"] if b["date"] == case["changes"]["date"])["high"] = case["changes"]["high"]
        if case["variant"] == "missing_session":
            config["bars"] = [b for b in config["bars"] if b["date"] != case["removeDate"]]
        if case["variant"] == "as_of":
            config["asOfIndex"] = case["asOfIndex"]
        output = breakout_signals(config)
        choices = deepcopy(spec["cases"][0]["decisions"] if case["id"] in ("first", "second", "corrected") else [
            {"eventDate": e["eventDate"], "direction": e["direction"], "disposition": "dismissed", "reason": "Authored lifecycle refusal fixture."} for e in output["events"]])
        evaluation = {"runId": "alert-run-first" if case["id"] == "second" else "alert-run-" + case["id"],
                      "attemptId": "alert-attempt-" + case["id"], "parentAttemptId": "alert-attempt-first" if case["id"] == "second" else None}
        artifact = make_artifact(config, output, evaluation, spec["context"], policy, spec["calendar"], choices)
        first = artifact["records"][0]
        for row, expected in zip(artifact["records"], case.get("expected", [])):
            require(all(row[k] == v for k, v in expected.items()), "authored_reference")
        for src, dest in [("expectedLevel", "levelPrice"), ("expectedExpiresAt", "expiresAt"),
                          ("expectedAvailability", "availability"), ("expectedMissing", "missingSessions"),
                          ("expectedState", "signalState"), ("expectedObservedAt", "stateObservedAt")]:
            if src in case:
                require(first[dest] == case[src], "authored_" + dest)
        cases.append({"id": case["id"], "input": config, "decisions": choices, "artifact": artifact})
    return {"format": FORMAT, "fixtureSha256": sha256(FIXTURE.read_bytes()).hexdigest(), "cases": cases}


if __name__ == "__main__":
    import argparse
    p = argparse.ArgumentParser()
    p.add_argument("--verify", type=Path)
    args = p.parse_args()
    started = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    result = build()
    if args.verify:
        require(json.loads(args.verify.read_bytes())["result"] == result, "retained_record_mismatch")
        print("Six synthetic evaluations reproduce; original and corrected/retry records remain distinct.")
    else:
        execution = {"startedAt": started, "completedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
                     "python": sys.version, "platform": platform.platform(),
                     "sourceRevision": subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip(),
                     "sourceDirty": bool(subprocess.check_output(["git", "status", "--porcelain"], cwd=ROOT, text=True)),
                     "checkerSha256": sha256(Path(__file__).read_bytes()).hexdigest()}
        print(json.dumps({"result": result, "execution": execution}, indent=2))
