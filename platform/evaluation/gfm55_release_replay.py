"""Paper release-calendar walk-forward replay of the unchanged GF-M55 kernel.

The evaluation performs timestamp availability/provenance checks before each
date-only kernel call. Persistent target-exposure accounting is evaluation-only.
No market-data authenticity, trade execution, model fitting or federation.
"""
from copy import deepcopy
from datetime import datetime, timedelta
from fractions import Fraction as F
import hashlib
import json
import math
from pathlib import Path
import subprocess
import sys
import platform
import time

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
QUANT = ROOT / "platform/services/quant-engine"
PROTOCOL = HERE / "protocols/gfm55-release-replay-v1.json"
FIXTURE = HERE / "fixtures/gfm55-release-replay-v1.json"
sys.path.insert(0, str(QUANT))
GROUPS = ("availability-errors", "provenance-errors", "signal-errors", "ledger-errors", "canary-errors", "timing-mutation-errors")


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()


def sha(value):
    return hashlib.sha256(value).hexdigest()


def stamp(value):
    if not isinstance(value, str) or not value.endswith("Z"):
        raise ValueError("UTC timestamp required")
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def rehash(row):
    row["sha256"] = sha(canonical({k: v for k, v in row.items() if k != "sha256"}))


def verify_rows(data):
    ids, first_keys = set(), set()
    for row in data["releases"] + data["consensus"]:
        if row["id"] in ids or row["sha256"] != sha(canonical({k: v for k, v in row.items() if k != "sha256"})):
            raise ValueError("source identity or digest")
        ids.add(row["id"])
        if row.get("kind") == "first":
            key = row["series"], row["period"]
            if key in first_keys:
                raise ValueError("ambiguous first release")
            first_keys.add(key)
        published = row.get("publishedAt", row.get("snapshotAt"))
        if stamp(row["availableAt"]) < stamp(published):
            raise ValueError("receipt before source event")


def available(row, cutoff):
    return stamp(row["publishedAt"]) <= cutoff and stamp(row["availableAt"]) <= cutoff


def project(data, event, naive=False):
    """Select available input records, never recalculate old events using new data."""
    verify_rows(data)
    cutoff = stamp(event["signalAt"])
    if stamp(event["tradeAt"]) != cutoff + timedelta(days=data["policy"]["tradeLagDays"]):
        raise ValueError("implementation lag mismatch")
    if stamp(event["returnEndAt"]) != stamp(event["tradeAt"]) + timedelta(days=8):
        raise ValueError("return horizon mismatch")
    firsts = {(r["series"], r["period"]): r for r in data["releases"] if r["kind"] == "first"}
    releases, seen = [], set()
    eligible = {key for key, row in firsts.items() if naive or available(row, cutoff)}
    for row in data["releases"]:
        key = row["series"], row["period"]
        if key not in firsts or stamp(row["publishedAt"]) < stamp(firsts[key]["publishedAt"]):
            raise ValueError("revision precedes first release")
        if key not in eligible or not naive and not available(row, cutoff):
            continue
        day_key = (*key, row["publishedAt"][:10])
        if day_key in seen:
            raise ValueError("intraday vintages unsupported by date-only kernel")
        seen.add(day_key)
        releases.append({"series": row["series"], "period": row["period"], "value": row["value"], "publishedOn": row["publishedAt"][:10]})
    consensus = []
    for row in data["consensus"]:
        key = row["series"], row["period"]
        if key not in eligible:
            continue
        first = firsts[key]
        if stamp(row["snapshotAt"]) >= stamp(first["publishedAt"]) or stamp(row["availableAt"]) >= stamp(first["publishedAt"]):
            raise ValueError("consensus was not available before first release")
        if row["snapshotAt"][:10] >= first["publishedAt"][:10]:
            raise ValueError("intraday consensus unsupported by date-only kernel")
        if not naive and stamp(row["availableAt"]) > cutoff:
            continue
        consensus.append({"series": row["series"], "period": row["period"], "value": row["value"], "snapshotOn": row["snapshotAt"][:10]})
    return {"series": deepcopy(data["series"]), "releases": releases, "consensus": consensus,
            "assets": deepcopy(data["assets"]), "policy": deepcopy(data["policy"]), "baselines": deepcopy(data["baselines"]),
            "events": [{"id": event["id"], "signalOn": event["signalAt"][:10], "tradeOn": event["tradeAt"][:10],
                        "forwardReturns": deepcopy(event["forwardReturns"])}], "requestedAssurance": "none"}


def feature_digest(config):
    copied = deepcopy(config)
    copied["events"][0].pop("forwardReturns")
    return sha(canonical(copied))


def source_reference(data, event):
    """Independent reconstruction from immutable rows, not kernel/as_of helpers."""
    cutoff = stamp(event["signalAt"])
    chosen = []
    for series in data["series"]:
        candidates = [r for r in data["releases"] if r["series"] == series["id"] and r["kind"] == "first"
                      and stamp(r["publishedAt"]) <= cutoff and stamp(r["availableAt"]) <= cutoff]
        if not candidates:
            continue
        first = max(candidates, key=lambda r: (stamp(r["publishedAt"]), r["period"]))
        if (cutoff.date() - stamp(first["publishedAt"]).date()).days > data["policy"]["maxStalenessDays"]:
            continue
        snapshots = [r for r in data["consensus"] if r["series"] == first["series"] and r["period"] == first["period"]]
        if not snapshots:
            continue
        if len(snapshots) != 1:
            raise ValueError("ambiguous consensus")
        consensus = snapshots[0]
        if not stamp(consensus["snapshotAt"]) <= stamp(consensus["availableAt"]) < stamp(first["publishedAt"]):
            raise ValueError("invalid pre-release consensus")
        vintages = [r for r in data["releases"] if r["series"] == first["series"] and r["period"] == first["period"]
                    and stamp(r["publishedAt"]) <= cutoff and stamp(r["availableAt"]) <= cutoff]
        latest = max(vintages, key=lambda r: stamp(r["publishedAt"]))
        chosen.append({"series": series["id"], "period": first["period"], "first": first, "latest": latest, "consensus": consensus})
    return chosen


def ranks(values):
    return [F(1) + sum(other < value for other in values) + F(sum(other == value for other in values) - 1, 2) for value in values]


def rank_corr(x, y):
    x, y = ranks(x), ranks(y)
    mx, my = sum(x) / len(x), sum(y) / len(y)
    cross = sum((a - mx) * (b - my) for a, b in zip(x, y))
    xx, yy = sum((a - mx) ** 2 for a in x), sum((b - my) ** 2 for b in y)
    return None if xx == 0 or yy == 0 else float(cross) / math.sqrt(float(xx * yy))


def oracle(data, event):
    selected = source_reference(data, event)
    z = {row["series"]: (F(row["first"]["value"]) - F(row["consensus"]["value"])) /
         F(next(s["scale"] for s in data["series"] if s["id"] == row["series"])) for row in selected}
    themes = {}
    for theme in sorted({s["theme"] for s in data["series"]}):
        members = [s["sign"] * z[s["id"]] for s in data["series"] if s["theme"] == theme and s["id"] in z]
        themes[theme] = sum(members, F(0)) / len(members) if members else F(0)
    scale, cap = F(data["policy"]["positionScale"]), F(data["policy"]["maxGrossPosition"])
    raw = {a["id"]: scale * sum(F(a["exposures"].get(t, "0")) * score for t, score in themes.items()) for a in data["assets"]}
    gross = sum(abs(v) for v in raw.values())
    factor = cap / gross if gross > cap else F(1)
    positions = {key: value * factor for key, value in raw.items()}
    attribution = {t: sum(factor * scale * F(a["exposures"].get(t, "0")) * themes[t] * F(event["forwardReturns"][a["id"]])
                            for a in data["assets"]) for t in themes}
    simple_id = data["baselines"]["simpleSurpriseSeries"]
    simple_z = z.get(simple_id, F(0))
    sign = (simple_z > 0) - (simple_z < 0)
    series = next(s for s in data["series"] if s["id"] == simple_id)
    simple = {a["id"]: sign * series["sign"] * F(a["exposures"].get(series["theme"], "0")) for a in data["assets"]}
    simple_gross = sum(abs(v) for v in simple.values())
    matched = {key: value * (cap / simple_gross if simple_gross > cap else 1) for key, value in simple.items()}
    used = [{"series": r["series"], "period": r["period"], "firstReleaseValue": F(r["first"]["value"]),
             "firstPublishedOn": r["first"]["publishedAt"][:10], "latestVintageOn": r["latest"]["publishedAt"][:10],
             "consensus": F(r["consensus"]["value"]), "standardisedSurprise": z[r["series"]]} for r in selected]
    return {"sources": selected, "inputsUsed": used, "coverage": F(len(selected), len(data["series"])),
            "themeScores": themes, "grossScaleFactor": factor, "positions": positions,
            "grossExposure": sum(abs(v) for v in positions.values()), "netExposure": sum(positions.values()),
            "themeAttribution": attribution,
            "informationCoefficient": rank_corr(list(positions.values()), [F(event["forwardReturns"][a]) for a in positions]),
            "simpleSurpriseNative": simple, "simpleSurpriseMatched": matched,
            "unchangedExposure": {a: F(v) for a, v in data["baselines"]["unchangedExposure"].items()}}


def produce(config):
    from gefi_quant.macro_signal import macro_signal
    return macro_signal(config)


def plain(value):
    if isinstance(value, F):
        return {"numerator": str(value.numerator), "denominator": str(value.denominator)}
    if isinstance(value, dict):
        return {key: plain(v) for key, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [plain(v) for v in value]
    return value


def compare(actual, expected, path, group, checks, tolerance=1e-10):
    if isinstance(expected, dict):
        if not isinstance(actual, dict):
            checks.append({"path": path, "criterion": group, "matches": False, "actual": plain(actual), "expected": plain(expected)})
            return
        for key, value in expected.items():
            compare(actual.get(key), value, path + "." + key, group, checks, tolerance)
    elif isinstance(expected, list):
        if not isinstance(actual, list) or len(actual) != len(expected):
            checks.append({"path": path, "criterion": group, "matches": False, "actualCount": len(actual) if isinstance(actual, list) else None, "expectedCount": len(expected)})
        else:
            for i, value in enumerate(expected):
                compare(actual[i], value, path + "." + str(i), group, checks, tolerance)
    else:
        numeric = type(expected) in (F, float, int)
        valid = type(actual) in (F, float, int) and math.isfinite(actual) if numeric else True
        diff = float(abs(F(actual) - F(expected))) if numeric and valid else None
        match = valid and diff <= tolerance if numeric else type(actual) is type(expected) and actual == expected
        checks.append({"path": path, "criterion": group, "actual": plain(actual), "expected": plain(expected),
                       "absoluteDifference": diff, "absoluteTolerance": tolerance if numeric else 0, "matches": bool(match)})


def financial_row(weights, previous, event, cost, terminal=False):
    weights = {a: F(v) for a, v in weights.items()}
    turnover = sum(abs(v - previous.get(a, F(0))) for a, v in weights.items())
    unwind = sum(abs(v) for v in weights.values()) if terminal else F(0)
    gross = sum(v * F(event["forwardReturns"][a]) for a, v in weights.items())
    return {"positions": weights, "grossExposure": sum(abs(v) for v in weights.values()), "netExposure": sum(weights.values()),
            "rebalanceTurnover": turnover, "terminalTurnover": unwind, "turnover": turnover + unwind,
            "grossReturn": gross, "cost": cost * (turnover + unwind), "netReturn": gross - cost * (turnover + unwind),
            "rankIC": rank_corr(list(weights.values()), [F(event["forwardReturns"][a]) for a in weights])}


def naive_unavailable(data, event, output):
    cutoff = stamp(event["signalAt"])
    ids = []
    for used in output["inputsUsed"]:
        first = next(r for r in data["releases"] if r["series"] == used["series"] and r["period"] == used["period"] and r["kind"] == "first")
        latest = max((r for r in data["releases"] if r["series"] == used["series"] and r["period"] == used["period"]
                      and r["publishedAt"][:10] <= event["signalAt"][:10]), key=lambda r: stamp(r["publishedAt"]))
        for row in (first, latest):
            if not available(row, cutoff):
                ids.append(row["id"])
    return sorted(set(ids))


def evaluate(data):
    before = canonical(data)
    checks, rows = [], []
    methods = ("model", "unchangedExposure", "simpleSurpriseNative", "simpleSurpriseMatched", "idle")
    previous = {m: {} for m in methods}
    prior_fold, previous_end = None, None
    naive_count = 0
    for i, event in enumerate(data["events"]):
        if previous_end is not None:
            compare(stamp(event["tradeAt"]) >= previous_end, True, event["id"] + ".nonoverlap", "timing-mutation-errors", checks)
        previous_end = stamp(event["returnEndAt"])
        if event["fold"] != prior_fold:
            previous = {m: {} for m in methods}
        prior_fold = event["fold"]
        terminal = i == len(data["events"]) - 1 or data["events"][i + 1]["fold"] != event["fold"]
        config = project(data, event)
        original = canonical(config)
        raw = produce(deepcopy(config))
        observed = raw["events"][0]
        reference = oracle(data, event)
        for key in ("inputsUsed", "coverage", "themeScores", "grossScaleFactor", "positions", "grossExposure", "netExposure", "informationCoefficient", "themeAttribution"):
            compare(observed[key], reference[key], event["id"] + "." + key,
                    "provenance-errors" if key == "inputsUsed" else "signal-errors", checks)
        compare(raw["modelVersion"], "macro-signal-1.0.0", event["id"] + ".version", "signal-errors", checks)
        compare(raw["experimentStatus"], "not_run", event["id"] + ".full-experiment", "signal-errors", checks)
        expected_gross = sum(reference["themeAttribution"].values())
        expected_initial_cost = reference["grossExposure"] * F(data["policy"]["costPerUnitTurnover"])
        for key, value in (("grossReturn", expected_gross), ("turnover", reference["grossExposure"]),
                           ("cost", expected_initial_cost), ("netReturn", expected_gross - expected_initial_cost)):
            compare(observed[key], value, event["id"] + ".kernel-single-event." + key, "signal-errors", checks)
        compare(canonical(config) == original, True, event["id"] + ".input", "timing-mutation-errors", checks)
        for source in reference["sources"]:
            for key in ("first", "latest"):
                compare(available(source[key], stamp(event["signalAt"])), True, event["id"] + "." + key + ".availability", "availability-errors", checks)
            compare(stamp(source["consensus"]["availableAt"]) < stamp(source["first"]["publishedAt"]), True,
                    event["id"] + ".consensus-before-release", "availability-errors", checks)
        # Every request can be rebuilt byte-for-byte from its raw source rows.
        compare(sha(canonical(project(data, event))), sha(canonical(config)), event["id"] + ".request-reconstruction", "provenance-errors", checks)

        portfolios = {"model": {a: F(str(v)) for a, v in observed["positions"].items()},
                      **{m: reference[m] for m in methods if m not in ("model", "idle")},
                      "idle": {a["id"]: F(0) for a in data["assets"]}}
        ledgers = {}
        for method, positions in portfolios.items():
            result = financial_row(positions, previous[method], event, F(data["policy"]["costPerUnitTurnover"]), terminal)
            # Reconcile with a separate closed-form cash/target audit.
            gross = sum(F(event["forwardReturns"][a]) * positions[a] for a in positions)
            notional = sum(abs(positions[a] - previous[method].get(a, 0)) for a in positions) + (sum(abs(v) for v in positions.values()) if terminal else 0)
            compare(result["netReturn"], gross - F(data["policy"]["costPerUnitTurnover"]) * notional,
                    event["id"] + "." + method + ".net", "ledger-errors", checks)
            compare(result["grossReturn"] - result["cost"], result["netReturn"], event["id"] + "." + method + ".bridge", "ledger-errors", checks)
            ledgers[method] = result
            previous[method] = positions
        compare(ledgers["model"]["grossReturn"], sum(reference["themeAttribution"].values()), event["id"] + ".theme-gross", "ledger-errors", checks)
        # Kernel single-event baseline outputs have entry-from-zero costs. Keep
        # them inspectable and verify separately from persistent replay costs.
        for method, key in (("unchangedExposure", "unchangedExposure"), ("simpleSurpriseNative", "simpleSurprise")):
            one = financial_row(portfolios[method], {}, event, F(data["policy"]["costPerUnitTurnover"]))
            compare(observed["baselines"][key], one["netReturn"], event["id"] + ".native-single-event." + method, "ledger-errors", checks)

        future = deepcopy(data)
        for release in future["releases"]:
            if not available(release, stamp(event["signalAt"])):
                release["value"] = "999"
                rehash(release)
        changed = project(future, event)
        compare(feature_digest(changed), feature_digest(config), event["id"] + ".future-source-canary", "canary-errors", checks)
        compare(produce(changed)["events"][0]["positions"], observed["positions"], event["id"] + ".future-signal-canary", "canary-errors", checks)
        labels = deepcopy(config)
        labels["events"][0]["forwardReturns"] = {a: "-0.5" for a in event["forwardReturns"]}
        label_result = produce(labels)["events"][0]
        for key in ("positions", "themeScores", "inputsUsed"):
            compare(label_result[key], observed[key], event["id"] + ".future-labels." + key, "canary-errors", checks)
        naive = produce(project(data, event, naive=True))["events"][0]
        unavailable_ids = naive_unavailable(data, event, naive)
        naive_count += len(unavailable_ids)
        cutoff = stamp(event["signalAt"])
        census = {"futurePublication": sum(stamp(r["publishedAt"]) > cutoff for r in data["releases"]),
                  "publishedButUnreceived": sum(stamp(r["publishedAt"]) <= cutoff < stamp(r["availableAt"]) for r in data["releases"]),
                  "usedSeries": len(reference["sources"]), "missingOrStaleSeries": len(data["series"]) - len(reference["sources"]),
                  "usedRevisedSeries": sum(r["first"]["id"] != r["latest"]["id"] for r in reference["sources"])}
        rows.append({"event": event, "featureInputSha256": feature_digest(config), "requestSha256": sha(canonical(config)),
                     "kernelInput": config, "kernelOutput": raw, "provenance": reference["sources"],
                     "availabilityCensus": census,
                     "independentReference": plain(reference), "portfolios": plain(ledgers),
                     "rankAgreementWithSimple": rank_corr(list(reference["positions"].values()), list(reference["simpleSurpriseMatched"].values())),
                     "naiveDateOnlyUnavailableSourceIds": unavailable_ids})
    compare(naive_count > 0, True, "caught-naive-availability-plant", "canary-errors", checks)
    compare(canonical(data) == before, True, "source-immutability", "timing-mutation-errors", checks)
    # Hand-authored reference is independent of both the kernel and oracle code.
    first = rows[0]
    ref = oracle(data, data["events"][0])
    manual = {**{k: ref[k] for k in ("coverage", "positions", "informationCoefficient", "themeAttribution")},
              **{k: F(int(first["portfolios"]["model"][k]["numerator"]), int(first["portfolios"]["model"][k]["denominator"]))
                 for k in ("grossReturn", "turnover", "cost", "netReturn")}}
    def rationalize(v):
        return {k: rationalize(x) for k, x in v.items()} if isinstance(v, dict) else F(v)
    compare(manual, rationalize(data["manualFirstEvent"]), "hand-first-event", "signal-errors", checks)
    errors = {g: sum(not c["matches"] for c in checks if c["criterion"] == g) for g in GROUPS}
    return rows, checks, errors


def summarize(rows):
    def number(v):
        return F(int(v["numerator"]), int(v["denominator"]))
    result = {}
    for method in rows[0]["portfolios"]:
        result[method] = {key: float(sum(number(r["portfolios"][method][key]) for r in rows))
                          for key in ("grossReturn", "netReturn", "cost", "turnover", "rebalanceTurnover", "terminalTurnover")}
        result[method]["maxGrossExposure"] = max(float(number(r["portfolios"][method]["grossExposure"])) for r in rows)
        ranked = [r["portfolios"][method]["rankIC"] for r in rows if r["portfolios"][method]["rankIC"] is not None]
        result[method]["meanRankIC"] = sum(ranked) / len(ranked) if ranked else None
        result[method]["rankICCount"] = len(ranked)
    ics = [r["kernelOutput"]["events"][0]["informationCoefficient"] for r in rows]
    agreements = [r["rankAgreementWithSimple"] for r in rows if r["rankAgreementWithSimple"] is not None]
    return {"eventCount": len(rows), "methods": result, "meanRankIC": sum(v for v in ics if v is not None) / sum(v is not None for v in ics) if any(v is not None for v in ics) else None,
            "rankICCount": sum(v is not None for v in ics), "meanRankAgreementWithSimple": sum(agreements) / len(agreements) if agreements else None,
            "rankAgreementCount": len(agreements),
            "themeGrossAttribution": {t: sum(r["kernelOutput"]["events"][0]["themeAttribution"][t] for r in rows) for t in rows[0]["kernelOutput"]["events"][0]["themeAttribution"]},
            "naiveUnavailableSourceReferences": sum(len(r["naiveDateOnlyUnavailableSourceIds"]) for r in rows)}


def load_registered():
    spec = json.loads(PROTOCOL.read_bytes())
    if sha(FIXTURE.read_bytes()) != spec["population"]["sha256"]:
        raise ValueError("registered fixture changed")
    for name, expected in spec["producer"]["sourcePins"].items():
        if sha((QUANT / "gefi_quant" / name).read_bytes()) != expected:
            raise ValueError("accepted source pin changed: " + name)
    return spec, json.loads(FIXTURE.read_bytes())


def diagnose(path):
    """Post-observation description of retained bytes; no new producer call."""
    report = json.loads(path.read_bytes())
    number = lambda v: F(int(v["numerator"]), int(v["denominator"]))
    rows = []
    for row in report["rows"]:
        observed = [F(str(v)) for v in row["kernelOutput"]["events"][0]["positions"].values()]
        exact = [number(v) for v in row["independentReference"]["positions"].values()]
        simple = [number(v) for v in row["independentReference"]["simpleSurpriseMatched"].values()]
        rows.append({"event": row["event"]["id"], "observedVsSimple": rank_corr(observed, simple),
                     "exactVsSimple": row["rankAgreementWithSimple"], "exactRankIC": row["independentReference"]["informationCoefficient"],
                     "observedRankIC": row["kernelOutput"]["events"][0]["informationCoefficient"],
                     "observedVsExactRank": rank_corr(observed, exact)})
    keys = ("observedVsSimple", "exactVsSimple", "exactRankIC", "observedRankIC", "observedVsExactRank")
    def recorded_mean(key):
        # The retained diagnostic used CPython 3.11's left-to-right binary64
        # addition. Python 3.12 changed sum(float) to compensated summation.
        # Spell out the original arithmetic order to reproduce retained bytes;
        # do not relax the exact diagnostic regression or rewrite its artifact.
        total, count = 0, 0
        for row in rows:
            if row[key] is not None:
                total += row[key]
                count += 1
        return total / count
    return {"scope": "post_observation_diagnostic_of_retained_attempt_no_new_scoring_or_tuning",
            "sourceAttemptSha256": sha(path.read_bytes()), "rows": rows,
            "summary": {key: recorded_mean(key) for key in keys}}


def main():
    target = Path(sys.argv[1])
    if target.exists():
        raise SystemExit("refusing retained attempt overwrite")
    if subprocess.check_output(["git", "status", "--porcelain"], cwd=ROOT, text=True).strip():
        raise SystemExit("commit all source before scoring")
    spec, data = load_registered()
    rel = str(PROTOCOL.relative_to(ROOT))
    registration = subprocess.check_output(["git", "log", "--reverse", "--diff-filter=A", "--format=%H", "--", rel], cwd=ROOT, text=True).splitlines()[0]
    if subprocess.check_output(["git", "show", registration + ":" + rel], cwd=ROOT) != PROTOCOL.read_bytes():
        raise SystemExit("preregistration changed")
    started = time.monotonic()
    rows, checks, errors = evaluate(data)
    from s07_model_references import run_s07_model_reference
    old = run_s07_model_reference("macro-signal-2026-12-04")
    elapsed = time.monotonic() - started
    status = "passed" if not any(errors.values()) and old["status"] == "passed" and elapsed <= spec["computeBounds"]["wallSeconds"] else "failed"
    report = {"experimentId": spec["experimentId"], "status": status, "scope": spec["scope"], "fullModelExperimentStatus": "not_run", "admission": "not_admitted",
              "protocolSha256": sha(PROTOCOL.read_bytes()), "fixtureSha256": sha(FIXTURE.read_bytes()),
              "registrationCommit": registration, "sourceRevision": subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip(),
              "environment": {"python": sys.version, "platform": platform.platform()}, "command": " ".join(sys.argv), "wallSeconds": elapsed,
              "rows": rows, "checks": checks, "metrics": [{"id": k, "unit": "violations", "value": v, "denominator": sum(c["criterion"] == k for c in checks), "interval": None} for k, v in errors.items()],
              "criterionOutcomes": {k: "passed" if not v else "failed" for k, v in errors.items()}, "summary": summarize(rows),
              "folds": {str(fold): summarize([r for r in rows if r["event"]["fold"] == fold]) for fold in sorted({r["event"]["fold"] for r in rows})},
              "retainedReferenceAdmissionReplay": old, "limitations": spec["unmeasured"],
              "sources": {str(p.relative_to(ROOT)): sha(p.read_bytes()) for p in [Path(__file__), PROTOCOL, FIXTURE] + [QUANT / "gefi_quant" / name for name in spec["producer"]["sourcePins"]]}}
    target.parent.mkdir(parents=True, exist_ok=True)
    with target.open("x") as output:
        output.write(json.dumps(report, indent=2, allow_nan=False) + "\n")
    print(json.dumps({"status": status, "events": len(rows), "checks": len(checks), "errors": errors, "summary": report["summary"]}, sort_keys=True))
    if status != "passed":
        raise SystemExit(1)


if __name__ == "__main__":
    if sys.argv[1:2] == ["--diagnose"]:
        print(json.dumps(diagnose(Path(sys.argv[2])), indent=2, allow_nan=False))
    else:
        main()
