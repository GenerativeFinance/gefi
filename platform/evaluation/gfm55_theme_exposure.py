"""Exact synthetic constituent/theme readback around unchanged macro_signal.

Consumes the kernel's selected source identities; does not select vintages,
replay a calendar, admit a model or issue permission to execute.
"""
from copy import deepcopy
from datetime import datetime, timezone, date
from fractions import Fraction as F
from hashlib import sha256
import json
import math
from pathlib import Path
import platform
import re
import subprocess
import sys

from gefi_quant.macro_signal import macro_signal

ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT / "evaluation/fixtures/gfm55-theme-exposure-v1.json"
FORMAT = "gfm55-theme-exposure-v1"
EPS = F(1, 10**12)


def digest(value):
    return sha256(json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()).hexdigest()


def require(value, reason):
    if not value:
        raise ValueError(reason)


def decimal(value):
    require(isinstance(value, str) and re.fullmatch(r"-?(?:0|[1-9][0-9]{0,17})(?:\.[0-9]{1,12})?", value), "decimal")
    return F(value)


def near(actual, expected):
    return type(actual) in (int, float) and math.isfinite(actual) and abs(F(str(actual)) - expected) <= EPS


def exact_positions(c, output):
    require(output["model"] == "GF-M55" and output["modelVersion"] == "macro-signal-1.0.0"
            and output["configurationSha256"] == digest(c)
            and output["computationStatus"] == "computed_provisional", "native_identity")
    require(len(c["events"]) == len(output["events"]) == 1, "single_dated_event_required")
    e, row = c["events"][0], output["events"][0]
    require(all(e[k] == row[k] for k in ("id", "signalOn", "tradeOn")), "dated_event_identity")
    series = {s["id"]: s for s in c["series"]}
    used, scores = set(), {}
    for u in row["inputsUsed"]:
        require(u["series"] in series and u["series"] not in used, "selected_source_identity")
        used.add(u["series"])
        # Match the kernel-supplied selection to its configured source record.
        # No latest/first vintage selection is implemented here.
        releases = [r for r in c["releases"] if r["series"] == u["series"] and r["period"] == u["period"] and r["publishedOn"] == u["firstPublishedOn"]]
        consensus = [r for r in c["consensus"] if r["series"] == u["series"] and r["period"] == u["period"]]
        require(len(releases) == len(consensus) == 1 and u["firstPublishedOn"] <= e["signalOn"], "selected_source_binding")
        r, k, s = releases[0], consensus[0], series[u["series"]]
        require(k["snapshotOn"] < r["publishedOn"] and near(u["firstReleaseValue"], decimal(r["value"]))
                and near(u["consensus"], decimal(k["value"])), "selected_source_value")
        z = (decimal(r["value"]) - decimal(k["value"])) / decimal(s["scale"])
        require(near(u["standardisedSurprise"], z), "selected_surprise")
        scores.setdefault(s["theme"], []).append(s["sign"] * z)
    themes = sorted({s["theme"] for s in c["series"]})
    scores = {t: sum(scores.get(t, []), F(0)) / len(scores[t]) if scores.get(t) else F(0) for t in themes}
    require(set(row["themeScores"]) == set(themes) and all(near(row["themeScores"][t], scores[t]) for t in themes), "theme_score")
    raw = {a["id"]: decimal(c["policy"]["positionScale"]) * sum((decimal(a["exposures"].get(t, "0")) * scores[t] for t in themes), F(0)) for a in c["assets"]}
    gross = sum(map(abs, raw.values()), F(0))
    factor = min(F(1), decimal(c["policy"]["maxGrossPosition"]) / gross) if gross else F(1)
    positions = {a: factor * v for a, v in raw.items()}
    require(set(row["positions"]) == set(positions) and all(near(row["positions"][a], v) for a, v in positions.items()), "native_position")
    require(near(row["grossExposure"], sum(map(abs, positions.values()), F(0)))
            and near(row["netExposure"], sum(positions.values(), F(0)))
            and near(row["grossScaleFactor"], factor), "native_totals")
    return positions, themes, row


def project(c, output, definition):
    positions, themes, row = exact_positions(c, output)
    require(set(definition) == {"id", "version", "effectiveFrom", "effectiveThrough", "themes", "constituents"}, "definition_fields")
    for k in ("effectiveFrom", "effectiveThrough"):
        require(date.fromisoformat(definition[k]).isoformat() == definition[k], "definition_date")
    require(definition["effectiveFrom"] <= row["signalOn"] <= definition["effectiveThrough"], "definition_not_effective")
    require(definition["themes"] == themes and definition["id"] and definition["version"], "definition_identity")
    members = definition["constituents"]
    require(isinstance(members, list) and 1 <= len(members) <= 500 and len({m["id"] for m in members}) == len(members), "constituent_identity")
    for m in members:
        require(set(m) == {"id", "assetId", "issuerId", "countryId", "weight", "loadings"}
                and m["assetId"] in positions and 0 <= decimal(m["weight"]) <= 1, "constituent_weight")
        require(all(m[k] is None or isinstance(m[k], str) and m[k] for k in ("issuerId", "countryId")), "constituent_identity")
        require(m["loadings"] is None or set(m["loadings"]) == set(themes) and all(abs(decimal(v)) <= 100 for v in m["loadings"].values()), "constituent_loading")
    for a in c["assets"]:
        rows = [m for m in members if m["assetId"] == a["id"]]
        require(sum((decimal(m["weight"]) for m in rows), F(0)) == 1, "constituent_weights_must_sum_to_one")
        if all(m["loadings"] is not None for m in rows):
            require(all(sum((decimal(m["weight"]) * decimal(m["loadings"][t]) for m in rows), F(0)) == decimal(a["exposures"].get(t, "0")) for t in themes), "constituent_loading_mismatch")
    contributions = []
    for m in members:
        capital = positions[m["assetId"]] * decimal(m["weight"])
        contributions.append({**deepcopy(m), "netCapital": str(capital), "grossCapital": str(abs(capital)),
            "themes": {t: str(capital * decimal(m["loadings"][t])) if m["loadings"] is not None else "0" if capital == 0 else None for t in themes}})
    gross, net = sum(map(abs, positions.values()), F(0)), sum(positions.values(), F(0))
    unresolved = sum((F(r["grossCapital"]) for r in contributions if r["issuerId"] is None or r["countryId"] is None or r["loadings"] is None), F(0))
    theme_totals = {t: {"knownPartial": str(sum((F(r["themes"][t]) for r in contributions if r["themes"][t] is not None), F(0))),
                        "full": None if any(r["themes"][t] is None for r in contributions) else str(sum((F(r["themes"][t]) for r in contributions), F(0)))} for t in themes}
    def groups(key):
        grouped = {}
        for r in contributions:
            if r[key] is None:
                continue
            g = grouped.setdefault(r[key], {"netCapitalKnown": F(0), "grossCapitalKnown": F(0), "themeKnownPartial": {t: F(0) for t in themes}})
            g["netCapitalKnown"] += F(r["netCapital"]); g["grossCapitalKnown"] += F(r["grossCapital"])
            for t in themes:
                if r["themes"][t] is not None: g["themeKnownPartial"][t] += F(r["themes"][t])
        unknown = [r for r in contributions if r[key] is None]
        return {"status": "partial" if any(F(r["grossCapital"]) for r in unknown) else "complete",
            "knownGroups": {i: {"netCapitalKnown": str(g["netCapitalKnown"]), "grossCapitalKnown": str(g["grossCapitalKnown"]),
                                "themeKnownPartial": {t: str(v) for t, v in g["themeKnownPartial"].items()}} for i, g in sorted(grouped.items())},
            "unresolvedNetCapital": str(sum((F(r["netCapital"]) for r in unknown), F(0))),
            "unresolvedGrossCapital": str(sum((F(r["grossCapital"]) for r in unknown), F(0)))}
    native_themes = {t: str(sum((positions[a["id"]] * decimal(a["exposures"].get(t, "0")) for a in c["assets"]), F(0))) for t in themes}
    p = {"definitionId": definition["id"], "definitionVersion": definition["version"], "definitionSha256": digest(definition),
        "effectiveFrom": definition["effectiveFrom"], "effectiveThrough": definition["effectiveThrough"],
        "eventId": row["id"], "signalOn": row["signalOn"], "tradeOn": row["tradeOn"],
        "positions": {a: str(v) for a, v in positions.items()}, "gross": str(gross), "net": str(net),
        "nativeThemes": native_themes, "themes": theme_totals, "constituents": contributions,
        "issuers": groups("issuerId"), "countries": groups("countryId"),
        "unresolvedActiveGross": str(unresolved), "resolvedActiveGross": str(gross - unresolved),
        "resolvedGrossFraction": str((gross - unresolved) / gross) if gross else None,
        "availability": "partial" if unresolved else "no_active_exposure" if gross == 0 else "complete"}
    return p


def metrics(p):
    result = []
    def add(id, value, unit):
        result.append({"id": id, "value": None if value is None else float(F(value)), "unit": unit, "denominator": 1, "interval": None})
    for key, id in [("gross", "gross-capital"), ("net", "net-capital"), ("unresolvedActiveGross", "unresolved-active-gross")]:
        add(id, p[key], "fraction_of_capital")
    add("full-lookthrough-ready", None if F(p["unresolvedActiveGross"]) else "1", "indicator")
    for t in sorted(p["themes"]):
        for label, value in p["themes"][t].items(): add("theme-" + t + "-" + label, value, "capital_x_theme_loading")
        add("native-asset-map-" + t, p["nativeThemes"][t], "capital_x_theme_loading")
    for dim in ("issuers", "countries"):
        for id, g in sorted(p[dim]["knownGroups"].items()):
            add(dim + "-" + id + "-known-net", g["netCapitalKnown"], "fraction_of_capital")
            for t, v in sorted(g["themeKnownPartial"].items()): add(dim + "-" + id + "-known-" + t, v, "capital_x_theme_loading")
    return result


def build():
    spec = json.loads(FIXTURE.read_bytes())
    for path, pin in spec["sourcePins"].items(): require(sha256((ROOT.parent / path).read_bytes()).hexdigest() == pin, "accepted_source_changed")
    original = json.loads((ROOT / "services/quant-engine/tests/reference_studies/macro-signal-2026-12-04-inputs.json").read_bytes())
    base = next(c["input"] for c in original["cases"] if c["id"] == spec["kernelCase"])
    cases = []
    for case in spec["cases"]:
        c, d = deepcopy(base), deepcopy(spec["definition"])
        c["events"] = [e for e in c["events"] if e["id"] == case["eventId"]]
        if case["variant"] in ("zero_inflation", "zero_book"):
            d["id"] = "synthetic-" + case["id"]
            for a in c["assets"]:
                for t in d["themes"]:
                    if t == "inflation" or case["variant"] == "zero_book": a["exposures"][t] = "0"
            for m in d["constituents"]:
                for t in d["themes"]:
                    if t == "inflation" or case["variant"] == "zero_book": m["loadings"][t] = "0"
        if case["variant"] == "revision_v2":
            d.update(version="v2", effectiveFrom="2026-02-01", effectiveThrough="2026-02-28")
            d["constituents"][1]["loadings"]["growth"] = "2"
            c["assets"][0]["exposures"]["growth"] = "1"
        if case["variant"] == "unresolved_CA":
            d["id"] = "synthetic-incomplete-map"
            d["constituents"][1].update(issuerId=None, countryId=None, loadings=None)
        native = macro_signal(c)
        p = project(c, native, d)
        status = "inconclusive" if p["availability"] == "partial" else "passed"
        for key, value in case["expected"].items():
            observed = status if key == "status" else {k: v["netCapitalKnown"] for k, v in p["countries"]["knownGroups"].items()} if key == "countryNet" else p[key]
            require(observed == value, "authored_reference:" + key)
        cases.append({"id": case["id"], "input": c, "definition": d,
            "artifact": {"format": FORMAT, "scope": "synthetic_macro_theme_exposure_readback", "configurationSha256": digest(c),
                "nativeOutput": native, "projection": p}, "metrics": metrics(p), "status": status})
    return {"format": FORMAT, "fixtureSha256": sha256(FIXTURE.read_bytes()).hexdigest(), "cases": cases}


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(); parser.add_argument("--verify", type=Path); args = parser.parse_args()
    started = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"); result = build()
    if args.verify:
        require(json.loads(args.verify.read_bytes())["result"] == result, "retained_projection_mismatch")
        print("Five synthetic theme projections reproduce; partial full totals remain unavailable.")
    else:
        execution = {"startedAt": started, "completedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
            "python": sys.version, "platform": platform.platform(), "checkerSha256": sha256(Path(__file__).read_bytes()).hexdigest(),
            "sourceRevision": subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip(),
            "sourceDirty": bool(subprocess.check_output(["git", "status", "--porcelain"], cwd=ROOT, text=True))}
        print(json.dumps({"result": result, "execution": execution}, indent=2))
