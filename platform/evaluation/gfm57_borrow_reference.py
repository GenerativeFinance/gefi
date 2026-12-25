"""Independent borrow/funding/delisting readback of the unchanged GF-M57 stat-arb-causal-1.0.0 producer.

The frozen case file (fixtures/gfm57-borrow-funding-cases-v1.json) was committed before this checker and before any
observation of its cases. Each case is a declared edit of the retained stat-arb-causal-2026-12-07 base input. This
module calls only the public ``stat_arb_causal`` entry point and recomputes every ledger field in exact rationals from
the declared decimal inputs and the producer's own weights; it imports no producer helper.

What it measures, which the frozen stat-arb-causal-2026-12-09 reference does not (all its cases have every borrow flag
true and zero funding): a short name without borrow at the fill bar refuses the whole basket; unavailability only at
the decision bar, or on a long name, refuses nothing; borrowCost = borrowPerBar x short gross and fundingCost =
fundingPerBar x long gross with nonzero funding; net = gross - transaction - borrow - funding; summary totals equal row
sums; and a short-constrained name delisted inside the test window settles once and is never held again.

Synthetic numerical conformance only: no borrow-market, financing, cointegration, crowding or market-utility claim,
and the full GF-M57 experiment stays not_run.
"""
import copy
from decimal import Decimal
from fractions import Fraction
import hashlib
import json
from pathlib import Path
import platform as _platform
import sys

PLATFORM = Path(__file__).resolve().parents[1]
FIXTURE = PLATFORM / "evaluation/fixtures/gfm57-borrow-funding-cases-v1.json"
REPORT = PLATFORM / "evaluation/results/gfm57-borrow-reference/report.json"
SOURCES = (
    "services/quant-engine/gefi_quant/stat_arb_causal.py",
    "services/quant-engine/gefi_quant/stat_arb.py",
    "services/quant-engine/gefi_quant/strategy_common.py",
    "services/quant-engine/gefi_quant/reference_common.py",
    "evaluation/gfm57_borrow_reference.py",
    "evaluation/fixtures/gfm57-borrow-funding-cases-v1.json",
)
COMMAND = "cd platform && PYTHONPATH=services/quant-engine:evaluation python3 evaluation/gfm57_borrow_reference.py --write"
# The commit that added the frozen case file, before this checker existed.
FIXTURE_COMMIT = "4d2c379e5e4aa060b25d134b6b5bbd2377612631"
FORMATION_KEYS = ("innerFormationNames", "outerFormationNames", "innerFits", "fits")


def sha256(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def q(value):
    """Exact rational of a declared decimal string or of a producer float."""
    return Fraction(Decimal(value)) if isinstance(value, str) else Fraction(value)


def load_fixture():
    spec = json.loads(FIXTURE.read_bytes())
    base_path = PLATFORM / spec["base"]["path"]
    if sha256(base_path) != spec["base"]["sha256"]:
        raise ValueError("retained base input changed: " + spec["base"]["path"])
    node = json.loads(base_path.read_bytes())
    for part in spec["base"]["pointer"].split("/"):
        node = node[int(part)] if isinstance(node, list) else node[part]
    return spec, node


def apply_edits(base, edits):
    case = copy.deepcopy(base)
    assets = {a["id"]: a for a in case["assets"]}
    for edit in edits:
        if edit["op"] == "parameter":
            if edit["field"] not in case:
                raise ValueError("unknown parameter " + edit["field"])
            case[edit["field"]] = edit["value"]
        elif edit["op"] == "borrow_available":
            flags = assets[edit["asset"]]["borrowAvailable"]
            bars = edit.get("bars") or range(edit["fromBar"], len(flags))
            for bar in bars:
                flags[bar] = edit["value"]
        elif edit["op"] == "delist":
            asset = assets[edit["asset"]]
            asset["prices"][edit["fromBar"]:] = [None] * (len(asset["prices"]) - edit["fromBar"])
            asset["delistingReturn"] = edit["delistingReturn"]
        else:
            raise ValueError("unknown edit " + edit["op"])
    return case


def realized(case, asset_id, bar):
    """Exact return earned over (bar-1, bar]; None when no close exists at bar."""
    asset = next(a for a in case["assets"] if a["id"] == asset_id)
    now, before = asset["prices"][bar], asset["prices"][bar - 1]
    return None if now is None else q(now) / q(before) - 1


class Checks:
    def __init__(self, tolerance):
        self.ledger = q(tolerance["ledgerAbsolute"])
        self.identity = q(tolerance["netIdentityAbsolute"])
        self.results = []

    def equal(self, name, observed, expected):
        self.results.append({"check": name, "passed": observed == expected})

    def close(self, name, observed, exact, bound=None):
        self.results.append({"check": name, "passed": abs(q(observed) - exact) <= (bound or self.ledger)})


def ledger_checks(checks, case, output):
    """Recompute every selected row's ledger from the declared inputs and the producer's weights, in exact rationals."""
    cost, borrow, funding = (q(case[k]) for k in ("costPerTurnover", "borrowPerBar", "fundingPerBar"))
    delay = case["fillDelayBars"]
    delisting = {a["id"]: a["delistingReturn"] for a in case["assets"]}
    totals = {k: Fraction(0) for k in ("grossPnl", "transactionCost", "borrowCost", "fundingCost", "turnover", "netPnl")}
    for fold in output["folds"]:
        start, end = fold["test"]
        rows = fold["rows"]
        checks.equal(f"fold{start}:rows cover [start, end-1)", [r["fillBar"] for r in rows], list(range(start, end - 1)))
        carried = {}
        for row in rows:
            t, w = row["fillBar"], row["weights"]
            tag = f"fill{t}"
            checks.equal(tag + ":causal decision and return bars",
                         (row["decisionBar"], row["returnEndBar"]), (t - delay if t - delay >= start else None, t + 1))
            gross, closing, settled = Fraction(0), {}, []
            for k, weight in w.items():
                r = realized(case, k, t + 1)
                if r is None:
                    r = q(delisting[k])
                    settled.append(k)
                else:
                    closing[k] = q(weight) * (1 + r)
                gross += q(weight) * r
            checks.equal(tag + ":delisted ids", sorted(row["delistedIds"]), sorted(settled))
            checks.equal(tag + ":settled names leave the book", sorted(row["closingExposuresBeforeUnwind"]), sorted(closing))
            for k, v in closing.items():
                checks.close(f"{tag}:closing {k}", row["closingExposuresBeforeUnwind"][k], v)
            rebalance = sum((abs(q(w.get(k, 0)) - carried.get(k, 0)) for k in set(w) | set(carried)), Fraction(0))
            unwind = sum((abs(v) for v in closing.values()), Fraction(0)) if t == end - 2 else Fraction(0)
            short = sum((-q(v) for v in w.values() if v < 0), Fraction(0))
            long = sum((q(v) for v in w.values() if v > 0), Fraction(0))
            expected = {"grossPnl": gross, "rebalanceTurnover": rebalance, "terminalTurnover": unwind,
                        "turnover": rebalance + unwind, "transactionCost": cost * (rebalance + unwind),
                        "borrowCost": borrow * short, "fundingCost": funding * long,
                        "grossExposure": short + long, "netExposure": long - short}
            for key, value in expected.items():
                checks.close(f"{tag}:{key}", row[key], value)
            combined = q(row["grossPnl"]) - q(row["transactionCost"]) - q(row["borrowCost"]) - q(row["fundingCost"])
            checks.close(tag + ":net = gross - transaction - borrow - funding", row["netPnl"], combined, checks.identity)
            for key in totals:
                totals[key] += q(row[key])
            carried = {} if t == end - 2 else closing
    for key, value in totals.items():
        checks.close("summary:" + key + " equals row sum", output["summary"]["netPnlFractionOfInitialCapital" if key == "netPnl" else key], value)


def positioned(output):
    return [r["fillBar"] for f in output["folds"] for r in f["rows"] if r["weights"]]


def rows_by_fill(output):
    return {r["fillBar"]: r for f in output["folds"] for r in f["rows"]}


def run_case(entry, spec, base, baseline):
    from gefi_quant.stat_arb_causal import stat_arb_causal  # the public entry point only
    case = apply_edits(base, spec["edits"])
    output = json.loads(json.dumps(stat_arb_causal(case)))
    expect = spec["expect"]
    checks = Checks(entry["tolerance"])
    checks.equal("identity", (output["model"], output["modelVersion"]), (entry["experimentId"], entry["algorithmVersion"]))
    if not expect["computed"]:
        blocked = expect["blocked"]
        checks.equal("blocked outcome", {k: output.get(k) for k in blocked}, blocked)
        checks.equal("no folds or ledger", "folds" in output or "summary" in output, False)
        return checks, {"computationStatus": output["computationStatus"], "code": output.get("code")}
    checks.equal("computed", output["computationStatus"], "computed_provisional")
    ledger_checks(checks, case, output)
    rows = rows_by_fill(output)
    base_rows = rows_by_fill(baseline) if baseline is not None else rows
    if expect.get("identicalToBaseline"):
        # The configuration digest binds the edited input, so it must differ; everything else must not.
        checks.equal("edit reached the producer", output["configurationSha256"] != baseline["configurationSha256"], True)
        strip = lambda value: {k: v for k, v in value.items() if k != "configurationSha256"}
        checks.equal("output identical to baseline", strip(output), strip(baseline))
    if "positionedFills" in expect:
        checks.equal("positioned fills", positioned(output), expect["positionedFills"])
    if expect.get("sameFormationAsBaseline"):
        for i, fold in enumerate(output["folds"]):
            for key in FORMATION_KEYS:
                checks.equal(f"fold{i}:{key} equals baseline", fold[key], baseline["folds"][i][key])
    if "refusal" in expect:
        want = expect["refusal"]
        row = rows[want["fillBar"]]
        checks.equal("refusal reason and ids", (row["reason"], row["unavailableBorrowIds"]), (want["reason"], want["unavailableBorrowIds"]))
        refused = [r["fillBar"] for r in rows.values() if r["reason"] == want["reason"]]
        checks.equal("refused only at the declared fill", refused, [want["fillBar"]])
    for bar in expect.get("flatRows", []):
        row = rows[bar]
        checks.equal(f"fill{bar}:whole basket flat", (row["weights"], row["closingExposuresBeforeUnwind"], row["grossExposure"],
                                                     row["grossPnl"], row["borrowCost"], row["fundingCost"]), ({}, {}, 0, 0, 0, 0))
    if "nextRowRebalanceFromEmpty" in expect:
        row = rows[expect["nextRowRebalanceFromEmpty"]]
        checks.close("next row rebalances from an empty book", row["rebalanceTurnover"],
                     sum((abs(q(v)) for v in row["weights"].values()), Fraction(0)))
    if "weightsEqualBaselineExcept" in expect:
        skip = set(expect["weightsEqualBaselineExcept"])
        checks.equal("decisions unchanged elsewhere", {t: r["weights"] for t, r in rows.items() if t not in skip},
                     {t: r["weights"] for t, r in base_rows.items() if t not in skip})
    if "positionedRowCosts" in expect:
        want = {k: q(v) for k, v in expect["positionedRowCosts"].items()}
        for t in positioned(output):
            for key, value in want.items():
                checks.close(f"fill{t}:{key} declared", rows[t][key], value)
        checks.equal("at least one positioned row", bool(positioned(output)), True)
    if expect.get("flatRowCostsZero"):
        checks.equal("flat rows carry no borrow or funding", [(r["borrowCost"], r["fundingCost"]) for r in rows.values() if not r["weights"]],
                     [(0, 0)] * sum(1 for r in rows.values() if not r["weights"]))
    if expect.get("summaryFundingPositive"):
        checks.equal("summary funding positive", output["summary"]["fundingCost"] > 0, True)
    if "settlement" in expect:
        want = expect["settlement"]
        row = rows[want["fillBar"]]
        checks.close("settled weight declared", row["weights"][want["asset"]], q(want["weight"]))
        checks.equal("settled at the declared fill", row["delistedIds"], [want["asset"]])
        checks.equal("settled exactly once", sum(r["delistedIds"].count(want["asset"]) for r in rows.values()), 1)
        checks.equal("delisting return declared", q(want["delistingReturn"]) * q(want["weight"]), q(want["contribution"]))
        others = sum((q(v) * realized(case, k, want["fillBar"] + 1) for k, v in row["weights"].items() if k != want["asset"]), Fraction(0))
        checks.close("settlement contribution in gross", row["grossPnl"], q(want["contribution"]) + others)
    if "neverHeldAfter" in expect:
        want = expect["neverHeldAfter"]
        checks.equal("never re-entered", [t for t, r in rows.items() if t > want["fillBar"] and want["asset"] in r["weights"]], [])
    if "nextRowRebalanceExcludesSettled" in expect:
        bar = expect["nextRowRebalanceExcludesSettled"]
        row, prior = rows[bar], rows[bar - 1]["closingExposuresBeforeUnwind"]
        survivors = sum((abs(q(row["weights"].get(k, 0)) - q(prior.get(k, 0))) for k in set(row["weights"]) | set(prior)), Fraction(0))
        checks.close("next row rebalances survivors only", row["rebalanceTurnover"], survivors)
    snapshot = {"selectedThreshold": [f["selectedThreshold"] for f in output["folds"]], "positionedFills": positioned(output),
                "refusals": {str(t): r["reason"] for t, r in rows.items() if r["reason"] not in (None, "no_two_sided_signal", "awaiting_delayed_signal")},
                "summary": {k: output["summary"][k] for k in ("grossPnl", "transactionCost", "borrowCost", "fundingCost", "turnover",
                                                              "netPnlFractionOfInitialCapital")}}
    return checks, snapshot


def run_gfm57_borrow_reference():
    entry, base = load_fixture()
    from gefi_quant.stat_arb_causal import stat_arb_causal
    baseline = json.loads(json.dumps(stat_arb_causal(copy.deepcopy(base))))
    cases = []
    for spec in entry["cases"]:
        checks, observed = run_case(entry, spec, base, baseline)
        failed = [c["check"] for c in checks.results if not c["passed"]]
        cases.append({"id": spec["id"], "status": "passed" if not failed else "failed", "checks": len(checks.results),
                      "failedChecks": failed, "observed": observed})
    return {
        "profile": entry["profile"], "experimentId": entry["experimentId"], "experimentStatus": "not_run",
        "algorithmVersion": entry["algorithmVersion"], "producer": entry["producer"], "scope": entry["scope"],
        "admission": "not_admitted", "financialTierRegistration": "handed_off",
        "status": "passed" if all(c["status"] == "passed" for c in cases) else "failed",
        "checks": sum(c["checks"] for c in cases), "failedChecks": sum(len(c["failedChecks"]) for c in cases),
        "cases": cases, "command": COMMAND, "fixtureCommit": FIXTURE_COMMIT,
        "sources": {path: sha256(PLATFORM / path) for path in SOURCES},
        "base": {"path": entry["base"]["path"], "sha256": entry["base"]["sha256"], "pointer": entry["base"]["pointer"]},
        "claim": entry["claim"],
    }


if __name__ == "__main__":
    report = run_gfm57_borrow_reference()
    text = json.dumps(report, indent=2, sort_keys=True) + "\n"
    if "--write" in sys.argv:
        REPORT.parent.mkdir(parents=True, exist_ok=True)
        REPORT.write_text(text)
    print(json.dumps({"status": report["status"], "checks": report["checks"], "failedChecks": report["failedChecks"],
                      "cases": {c["id"]: c["status"] for c in report["cases"]}, "python": _platform.python_version()}, indent=2))
    sys.exit(0 if report["status"] == "passed" else 1)
