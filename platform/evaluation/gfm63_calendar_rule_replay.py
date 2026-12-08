"""Registered fixed calendar-spread replay over immutable synthetic fixtures.

Uses the accepted signed-marks ledger and roll-attribution engine unchanged.
No fitting, exchange connection, orders, empirical performance or margin claim.
"""
import argparse
from collections import Counter
from copy import deepcopy
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, localcontext
from fractions import Fraction as F
from hashlib import sha256
import json
from pathlib import Path
import platform
import resource
import signal
import subprocess
import sys
import time

HERE = Path(__file__).resolve().parent
PLATFORM = HERE.parent
REPO = PLATFORM.parent
sys.path.insert(0, str(PLATFORM / "services/quant-engine"))
from gefi_quant.cash import NumericalError
from gefi_quant.futures_calendar_marks import futures_calendar_marks, COSTS, VERSION as MARKS_VERSION
from gefi_quant.calendar_roll_attribution import calendar_roll_attribution, VERSION as ATTRIBUTION_VERSION

PROTOCOL = HERE / "protocols/gfm63-fixed-calendar-replay-v1.json"
ENGINES = {"marks": futures_calendar_marks, "attribution": calendar_roll_attribution}


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()


def digest(value):
    return sha256(value).hexdigest()


def ratio(value):
    value = F(value)
    return {"numerator": str(value.numerator), "denominator": str(value.denominator)}


def fraction(value):
    return F(int(value["numerator"]), int(value["denominator"]))


def decimal_text(value):
    value = F(value)
    with localcontext() as context:
        context.prec = 80
        text = format(Decimal(value.numerator) / Decimal(value.denominator), "f")
    if F(text) != value:
        raise ValueError("nonterminating scenario amount")
    return text


def load():
    protocol = json.loads(PROTOCOL.read_bytes())
    fixtures = PLATFORM / protocol["fixture"]["path"]
    if digest(fixtures.read_bytes()) != protocol["fixture"]["sha256"]:
        raise ValueError("registered fixtures changed")
    for path, expected in protocol["sourceSha256"].items():
        if digest((PLATFORM / path).read_bytes()) != expected:
            raise ValueError("registered producer changed:" + path)
    if (MARKS_VERSION, ATTRIBUTION_VERSION) != (protocol["producerVersions"]["marks"], protocol["producerVersions"]["attribution"]):
        raise ValueError("producer version mismatch")
    return protocol, json.loads(fixtures.read_bytes())


class Recorder:
    def __init__(self, mutation=None):
        self.calls = []
        self.mutation = mutation

    def invoke(self, name, supplied):
        before = canonical(supplied)
        try:
            output = ENGINES[name](supplied)
        except NumericalError as error:
            output = {"errorCode": error.code, "field": error.field}
        if self.mutation:
            output = self.mutation(name, supplied, deepcopy(output))
        return output, before != canonical(supplied)

    def __call__(self, name, supplied):
        original = deepcopy(supplied)
        output, changed = self.invoke(name, supplied)
        self.calls.append({"engine": name, "input": original, "output": deepcopy(output), "inputMutated": changed})
        return output

    def replay_errors(self):
        return sum(changed or output != call["output"] or call["inputMutated"]
                   for call in self.calls for output, changed in [self.invoke(call["engine"], deepcopy(call["input"]))])


def book(row, index):
    return {q["contractId"]: q for q in row["marks"][index]["quotes"]}


def instant(value):
    if not isinstance(value, str) or not value.endswith("Z"):
        raise ValueError("UTC availability timestamp required")
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def mid(row, index, name):
    quote = book(row, index)[name]
    return (F(quote["bid"]) + F(quote["ask"])) / 2


def plan(row):
    """Metadata/dates only: never inspect a future or current price here."""
    marks, contracts = row["marks"], row["contracts"]
    dates = [date.fromisoformat(m["date"]) for m in marks]
    if len(dates) != 4 or any(a >= b for a, b in zip(dates, dates[1:])):
        raise ValueError("ordered four-date fixture required")
    if len({c["contractId"] for c in contracts.values()}) != len(contracts):
        raise ValueError("duplicate contract identity")
    target = F(1000)
    sizes = {}
    for name, contract in contracts.items():
        for key in ("expiryDate", "exitBeforeDate", "deliveryStart", "deliveryEnd"):
            date.fromisoformat(contract[key])
        multiplier = F(contract["multiplier"])
        if multiplier <= 0 or (target / multiplier).denominator != 1:
            raise ValueError("non_integral_contract_size")
        sizes[name] = int(target / multiplier)
    near = contracts["NEAR"]
    trigger = date.fromisoformat(near["expiryDate"]) - timedelta(days=10)
    roll = next((i for i, d in enumerate(dates) if d >= trigger), None)
    if roll is None or roll in (0, len(dates)-1):
        raise ValueError("roll_not_inside_window")
    candidates = sorted((c["expiryDate"], name) for name, c in contracts.items()
                        if near["expiryDate"] < c["expiryDate"] < contracts["FAR"]["expiryDate"])
    if not candidates:
        raise ValueError("replacement_unavailable")
    replacement = candidates[0][1]
    return {"rollIndex": roll, "rollDate": marks[roll]["date"], "replacement": replacement,
            "quantities": sizes, "targetUnderlyingUnits": "1000", "scheduleUses": "contract_metadata_and_dates_only"}


def contract_safe(row, near, far, end):
    a, b = row["contracts"][near], row["contracts"][far]
    def safe(c):
        return end < c["exitBeforeDate"] <= c["expiryDate"] <= c["deliveryStart"] <= c["deliveryEnd"]
    return safe(a) and safe(b) and a["expiryDate"] < b["expiryDate"] and a["deliveryEnd"] < b["deliveryStart"]


def events(row, schedule, rolled=True):
    q, r, nxt = schedule["quantities"], schedule["rollIndex"], schedule["replacement"]
    entry = [(0, "NEAR", -q["NEAR"], "entry"), (0, "FAR", q["FAR"], "entry")]
    if not rolled:
        return entry + [(3, "NEAR", q["NEAR"], "exit"), (3, "FAR", -q["FAR"], "exit")]
    return entry + [(r, "NEAR", q["NEAR"], "roll"), (r, nxt, -q[nxt], "roll"),
                    (3, nxt, q[nxt], "exit"), (3, "FAR", -q["FAR"], "exit")]


def liquidity(row, event):
    index, contract, quantity, reason = event
    mark = row["marks"][index]
    at = instant(mark["eventAt"])
    if at.date().isoformat() != mark["date"]:
        raise ValueError("event date mismatch")
    quote = book(row, index).get(contract)
    flags = []
    if quote is None or instant(quote["availableAt"]) > at:
        return {"date": mark["date"], "contractId": contract, "reason": reason, "flags": ["quote_unavailable_at_action"]}
    if F(quote["bid"]) > F(quote["ask"]):
        flags.append("invalid_quote")
    size = quote["askSize"] if quantity > 0 else quote["bidSize"]
    adv = row["averageDailyVolume"].get(contract)
    if type(size) is not int or size < 4 * abs(quantity):
        flags.append("displayed_floor")
    if (instant(row["advAvailableAt"]) > at or type(adv) is not int or adv < 20 * abs(quantity)):
        flags.append("adv_floor_or_unavailable")
    return {"date": mark["date"], "contractId": contract, "reason": reason, "signedQuantity": quantity,
            "displayedSize": size, "averageDailyVolume": adv, "flags": flags}


def known_costs_before_block(row, schedule, blocked_index):
    """Only previously preflighted action pairs; never count the refused pair."""
    known = F(2 * (date.fromisoformat(row["marks"][blocked_index]["date"]) - date.fromisoformat(row["marks"][0]["date"])).days)
    for index, name, quantity, _ in events(row, schedule):
        if index >= blocked_index:
            continue
        quote = book(row, index)[name]
        units = abs(quantity * F(row["contracts"][name]["multiplier"]))
        known += units * (F(quote["ask"]) - F(quote["bid"])) / 2 + abs(quantity) * 2 + units / 200
    return ratio(known)


def entry_signature(row):
    schedule = plan(row)
    r = schedule["rollIndex"]
    valid = contract_safe(row, "NEAR", "FAR", row["marks"][r]["date"]) and contract_safe(
        row, schedule["replacement"], "FAR", row["marks"][-1]["date"])
    return {"plan": schedule, "contractSafe": valid,
            "entryLiquidity": [liquidity(row, e) for e in events(row, schedule) if e[0] == 0]}


def legacy_input(row, schedule, rolled):
    def leg(name, identifier, signed):
        return {"id": identifier, "contractId": name, "quantity": signed, "multiplier": row["contracts"][name]["multiplier"]}
    q, r, nxt = schedule["quantities"], schedule["rollIndex"], schedule["replacement"]
    return {"positionId": row["id"] + ("-rolled" if rolled else "-no-roll"), "priceUnit": "USD_per_bbl",
        "legs": [leg("NEAR", "near", -q["NEAR"]), leg("FAR", "far", q["FAR"])],
        "rolls": [{"date": row["marks"][r]["date"], "closeLegId": "near", "openLeg": leg(nxt, "next", -q[nxt])}] if rolled else [],
        "marks": [{"date": m["date"], "quotes": [{key: quote[key] for key in
                   ("contractId", "bid", "ask", "bidSize", "askSize", "sourceId")} for quote in m["quotes"]]} for m in row["marks"]],
        "averageDailyVolume": row["averageDailyVolume"], "feePerContract": "2", "maxDisplayedFraction": "0.25",
        "maxAdvFraction": "0.05", "requestedAssurance": "none"}


def cost_groups(row, schedule, attributed, rolled):
    groups = [{key: F(0) for key in COSTS} for _ in range(2 if rolled else 1)]
    multiplier = {"near": F(row["contracts"]["NEAR"]["multiplier"]), "far": F(row["contracts"]["FAR"]["multiplier"]),
                  "next": F(row["contracts"][schedule["replacement"]]["multiplier"])}
    for trade in attributed["trades"]:
        group = groups[1 if rolled and trade["reason"] == "exit" else 0]
        key = "entryCrossingMajor" if trade["reason"] == "entry" else "exitCrossingMajor" if trade["reason"] == "exit" else "rollCostMajor"
        group[key] += fraction(trade["halfSpreadCost"]["exact"])
        group["feesMajor"] += fraction(trade["feeCost"]["exact"])
        group["slippageMajor"] += trade["contracts"] * multiplier[trade["legId"]] / 200
    d = [date.fromisoformat(m["date"]) for m in row["marks"]]
    if rolled:
        r = schedule["rollIndex"]
        groups[0]["marginFundingMajor"] = 2 * (d[r] - d[0]).days
        groups[1]["marginFundingMajor"] = 2 * (d[-1] - d[r]).days
    else:
        groups[0]["marginFundingMajor"] = 2 * (d[-1] - d[0]).days
    return groups


def mark_input(row, near, start, end, schedule, costs):
    def leg(name, quantity):
        contract = row["contracts"][name]
        return {**contract, "underlyingId": row["underlyingId"], "underlyingUnit": row["underlyingUnit"],
            "currency": row["currency"], "quantity": quantity, "entryPrice": decimal_text(mid(row, start, name)),
            "exitPrice": decimal_text(mid(row, end, name)), "priceBasis": "tradable_contract_price", "sourceId": "fixture-" + row["id"] + "-" + name}
    q = schedule["quantities"]
    return {"currency": row["currency"], "minorDigits": row["minorDigits"], "underlyingId": row["underlyingId"],
            "underlyingUnit": row["underlyingUnit"], "entryDate": row["marks"][start]["date"], "exitDate": row["marks"][end]["date"],
            "near": leg(near, -q[near]), "far": leg("FAR", q["FAR"]), "maxAbsUnderlyingUnits": "1000",
            "costs": {key: decimal_text(value) for key, value in costs.items()}, "requestedAssurance": "none"}


def completed(row, schedule, rolled, call):
    legacy = call("attribution", legacy_input(row, schedule, rolled))
    if "errorCode" in legacy:
        return {"error": legacy}
    groups = cost_groups(row, schedule, legacy, rolled)
    r, nxt = schedule["rollIndex"], schedule["replacement"]
    segments = [("NEAR", 0, r), (nxt, r, 3)] if rolled else [("NEAR", 0, 3)]
    ledgers = [call("marks", mark_input(row, near, start, end, schedule, costs))
               for (near, start, end), costs in zip(segments, groups)]
    if any("summary" not in ledger for ledger in ledgers):
        return {"error": ledgers, "attribution": legacy}
    totals = {key: sum((group[key] for group in groups), F(0)) for key in COSTS}
    gross = sum((fraction(l["summary"]["exactGrossMajor"]) for l in ledgers), F(0))
    costs = sum(totals.values(), F(0))
    crossing = sum((totals[key] for key in ("entryCrossingMajor", "exitCrossingMajor", "rollCostMajor")), F(0))
    return {"summary": {"grossMajor": ratio(gross), "crossingMajor": ratio(crossing), "feesMajor": ratio(totals["feesMajor"]),
        "slippageMajor": ratio(totals["slippageMajor"]), "fundingMajor": ratio(totals["marginFundingMajor"]),
        "totalCostsMajor": ratio(costs), "netMajor": ratio(gross - costs),
        "netMinor": str(sum(int(l["summary"]["roundedNetMinor"]) for l in ledgers))},
        "costs": {key: ratio(v) for key, v in totals.items()}, "ledgers": ledgers, "attribution": legacy}


def episode(row, call):
    signature = entry_signature(row)
    schedule = signature["plan"]
    r, nxt = schedule["rollIndex"], schedule["replacement"]
    out = {"id": row["id"], "split": row["split"], "entryDecision": signature, "strategy": None, "baseline": None,
           "grossRollContributionMajor": None, "netRollContributionMajor": None}
    if not signature["contractSafe"]:
        out.update(status="excluded_contract", reason="exclusive_cutoff_or_contract_window")
        # Diagnostic refusal only; never a simulated fill or accepted PnL.
        out["cutoffControl"] = call("marks", mark_input(row, "NEAR", 0, r, schedule, {key: F(0) for key in COSTS}))
        return out
    if any(item["flags"] for item in signature["entryLiquidity"]):
        out.update(status="excluded_entry_liquidity", reason="entry_action_floor")
        return out
    baseline_events = events(row, schedule, False)
    baseline_checks = [liquidity(row, event) for event in baseline_events]
    if contract_safe(row, "NEAR", "FAR", row["marks"][-1]["date"]) and not any(q["flags"] for q in baseline_checks):
        out["baseline"] = completed(row, schedule, False, call)
    else:
        out["baselineUnavailableReason"] = "unsafe_or_unavailable_no_roll_exit"
    action_checks = [liquidity(row, event) for event in events(row, schedule)]
    out["actionChecks"] = action_checks
    failures = [q for q in action_checks if q["flags"]]
    if failures:
        first = failures[0]
        out.update(status="blocked_roll_liquidity" if first["reason"] == "roll" else "blocked_exit_liquidity",
                   blockedAt=first["date"], reason="future_action_floor_no_liquidation_assumption")
        # Existing ledger describes a held mark, not an exit fill; leave PnL null.
        old_position = first["reason"] == "roll"
        live, start, stop = ("NEAR", 0, r) if old_position else (nxt, r, 3)
        out["partialMarkLedger"] = call("marks", mark_input(row, live, start, stop, schedule, {key: F(0) for key in COSTS}))
        out["partialMarkMeaning"] = "unliquidated_mark_observation_not_completed_trade_net_PnL"
        out["openContracts"] = {live: -schedule["quantities"][live], "FAR": schedule["quantities"]["FAR"]}
        out["knownCostsThroughBlockMajor"] = known_costs_before_block(row, schedule, stop)
        return out
    out["strategy"] = completed(row, schedule, True, call)
    out["status"] = "completed" if "summary" in out["strategy"] else "producer_error"
    if out["status"] == "completed" and out["baseline"] is not None and "summary" in out["baseline"]:
        for kind, field in (("gross", "grossMajor"), ("net", "netMajor")):
            out[kind + "RollContributionMajor"] = ratio(fraction(out["strategy"]["summary"][field]) - fraction(out["baseline"]["summary"][field]))
        out["rollGapPerUnit"] = ratio(mid(row, r, nxt) - mid(row, r, "NEAR"))
        out["rollGapMeaning"] = "replacement_price_level_gap_not_PnL"
    return out


def stability(rows):
    transitions, paths, flips = [], [], 0
    for row in rows:
        values = [mid(row, i, "FAR") - mid(row, i, "NEAR") for i in range(4)]
        changes = [b - a for a, b in zip(values, values[1:])]
        transitions.extend(changes)
        flips += sum(a * b < 0 for a, b in zip(values, values[1:]))
        paths.append({"id": row["id"], "spreadMajorPerUnit": [ratio(v) for v in values],
                      "endMinusStart": ratio(values[-1] - values[0]), "persistenceMAE": ratio(sum(map(abs, changes)) / len(changes))})
    return {"ids": [r["id"] for r in rows], "episodes": len(rows), "transitions": len(transitions), "paths": paths,
        "persistenceMAE": ratio(sum(map(abs, transitions)) / len(transitions)) if transitions else None,
        "maxAbsoluteAdjacentChange": ratio(max(map(abs, transitions))) if transitions else None,
        "withinOneUnitFraction": ratio(F(sum(abs(v) <= 1 for v in transitions), len(transitions))) if transitions else None,
        "nonzeroLevelSignChanges": flips, "basis": "fixed_original_contract_ids_not_stitched_roll_levels",
        "uncertainty": None, "uncertaintyReason": "authored synthetic panels, not an empirical random sample"}


def curve_check(config, output):
    failures, checked, max_error = 0, 0, 0.0
    if "summary" not in output:
        return failures, checked, max_error
    gap = (date.fromisoformat(config["far"]["expiryDate"]) - date.fromisoformat(config["near"]["expiryDate"])).days
    for field, price in (("entryCurve", "entryPrice"), ("exitCurve", "exitPrice")):
        checked += 1
        near, far = F(config["near"][price]), F(config["far"][price])
        curve = output[field]
        failures += fraction(curve["spreadPerUnit"]) != far - near
        carry = curve["logCarry"]
        if near <= 0 or far <= 0:
            failures += carry != {"status": "unavailable", "value": None, "reason": "NONPOSITIVE_FUTURES_PRICE"}
        else:
            with localcontext() as context:
                context.prec = 60
                expected = (Decimal(far.numerator) / Decimal(far.denominator) / (Decimal(near.numerator) / Decimal(near.denominator))).ln() * 365 / gap
                error = abs(Decimal(str(carry["value"])) - expected) if carry["value"] is not None else Decimal("Infinity")
            if error.is_finite():
                max_error = max(max_error, float(error))
            failures += carry["status"] != "available" or error > Decimal("1e-12")
    return failures, checked, max_error


def run(protocol=None, fixtures=None, mutation=None):
    if protocol is None or fixtures is None:
        protocol, fixtures = load()
    recorder = Recorder(mutation)
    rows = fixtures["episodes"]
    observations = [episode(deepcopy(row), recorder) for row in rows]
    errors, denominators, checks = Counter(), Counter(), []
    def check(metric, label, expected, observed):
        good = observed == expected
        errors[metric] += not good; denominators[metric] += 1
        checks.append({"criterion": metric, "check": label, "expected": expected, "observed": observed, "passed": good})
    for source, observed in zip(rows, observations):
        ref = source["reference"]
        check("liquidity-cutoff-errors", source["id"] + ":classification", ref["status"], observed["status"])
        for arm in ("strategy", "baseline"):
            if ref[arm] is None:
                check("independent-reference-errors", source["id"] + ":" + arm + ":unavailable", None, observed[arm])
                continue
            expected = {key: value for key, value in ref[arm].items() if key != "events"}
            arm_row = observed[arm]
            check("independent-reference-errors", source["id"] + ":" + arm, expected, arm_row.get("summary") if arm_row else None)
            if not arm_row or "summary" not in arm_row:
                continue
            summary = arm_row["summary"]
            check("ledger-attribution-errors", source["id"] + ":" + arm + ":gross", summary["grossMajor"], arm_row["attribution"]["grossMarkToMidPnl"]["exact"])
            legacy_cost = sum((fraction(arm_row["costs"][key]) for key in ("entryCrossingMajor", "exitCrossingMajor", "feesMajor", "rollCostMajor")), F(0))
            check("ledger-attribution-errors", source["id"] + ":" + arm + ":touch-fees", ratio(legacy_cost), arm_row["attribution"]["totalCost"]["exact"])
            check("ledger-attribution-errors", source["id"] + ":" + arm + ":minor-net", ref[arm]["netMinor"], summary["netMinor"])
        for field in ("grossRollContributionMajor", "netRollContributionMajor"):
            check("roll-contribution-errors", source["id"] + ":" + field, ref[field], observed[field])
        if observed["status"] == "completed":
            check("roll-contribution-errors", source["id"] + ":gap-not-PnL", ref["rollGapPerUnit"], observed["strategy"]["attribution"]["rollGaps"][0]["newMinusOldMid"]["exact"])
        if observed["status"] == "excluded_contract":
            check("liquidity-cutoff-errors", source["id"] + ":ledger-refusal", "CONTRACT_EXIT_OR_DELIVERY_WINDOW", observed["cutoffControl"].get("errorCode"))
        if observed["status"] == "blocked_roll_liquidity":
            check("independent-reference-errors", source["id"] + ":held-mark-not-fill", ref["partialMarkGrossMajor"], observed["partialMarkLedger"]["summary"]["exactGrossMajor"])
            check("liquidity-cutoff-errors", source["id"] + ":still-open", ref["openContracts"], observed["openContracts"])
        # Future price/depth changes cannot alter entry decision or fixed schedule.
        changed = deepcopy(source)
        for mark in changed["marks"][1:]:
            for quote in mark["quotes"]:
                quote.update(bid="-99", ask="101", bidSize=0, askSize=0)
        check("population-causality-errors", source["id"] + ":future-canary", entry_signature(source), entry_signature(changed))
    unequal = next(row for row in rows if row["id"] == "held-contract-sizes")
    invalid = mark_input(unequal, "NEAR", 0, 2, plan(unequal), {key: F(0) for key in COSTS})
    invalid["far"]["quantity"] = 1
    naive = recorder("marks", invalid)
    check("liquidity-cutoff-errors", "unequal-sizes-equal-contracts-refused", "UNIT_MISMATCH", naive.get("errorCode"))
    check("population-causality-errors", "all-registered-ids", [*protocol["partitions"]["development"]["ids"], *protocol["partitions"]["heldout"]["ids"]], [r["id"] for r in observations])
    held = [r for r in observations if r["split"] == "heldout"]
    check("population-causality-errors", "heldout-state-denominators", protocol["partitions"]["heldout"]["expectedStates"], dict(Counter(r["status"] for r in held)))
    stability_rows = [row for row, out in zip(rows, observations) if row["split"] == "heldout" and out["status"] not in ("excluded_contract", "excluded_entry_liquidity")]
    held_stability = stability(stability_rows)
    check("population-causality-errors", "stability-includes-blocked-roll", protocol["heldoutStability"]["populationIds"], held_stability["ids"])
    check("population-causality-errors", "stability-transition-denominator", protocol["heldoutStability"]["transitions"], held_stability["transitions"])
    max_error = 0.0
    for call in recorder.calls:
        if call["engine"] == "marks":
            failures, count, error = curve_check(call["input"], call["output"])
            errors["signed-carry-errors"] += failures; denominators["signed-carry-errors"] += count
            max_error = max(max_error, error)
            output = call["output"]
            if "summary" in output:
                summary, config = output["summary"], call["input"]
                check("ledger-attribution-errors", "signed-ledger-exact-net",
                      ratio(fraction(summary["exactGrossMajor"]) - fraction(summary["exactCostsMajor"])), summary["exactNetMajor"])
                check("ledger-attribution-errors", "signed-ledger-cost-input",
                      ratio(sum((F(v) for v in config["costs"].values()), F(0))), summary["exactCostsMajor"])
                check("ledger-attribution-errors", "signed-ledger-posted-net",
                      str(int(summary["roundedGrossMinor"]) - int(summary["roundedCostsMinor"])), summary["roundedNetMinor"])
                check("ledger-attribution-errors", "signed-ledger-rounding-residual",
                      ratio(F(int(summary["roundedNetMinor"])) - fraction(summary["exactNetMajor"]) * 10**config["minorDigits"]), summary["roundingResidualMinor"])
    errors["replay-immutability-errors"] = recorder.replay_errors()
    denominators["replay-immutability-errors"] = len(recorder.calls)
    for path, expected in protocol["previousReceiptsSha256"].items():
        check("historical-receipt-errors", path, expected, digest((PLATFORM / path).read_bytes()))
    metrics, outcomes = [], {}
    for criterion in protocol["criteria"]:
        key = criterion["metricId"]
        count = denominators[key]
        outcomes[criterion["id"]] = "passed" if count and errors[key] == 0 else "failed" if count else "inconclusive"
        metrics.append({"id": key, "value": errors[key] if count else None, "unit": criterion["unit"],
                        "denominator": count or None, "interval": None})
    status = "failed" if "failed" in outcomes.values() else "inconclusive" if "inconclusive" in outcomes.values() else "passed"
    def aggregate(split):
        paired = [r for r in observations if r["split"] == split and r["status"] == "completed" and r["baseline"] is not None]
        result = {"pairedIds": [r["id"] for r in paired], "pairedCount": len(paired)}
        for arm in ("strategy", "baseline"):
            result[arm] = {key: ratio(sum((fraction(r[arm]["summary"][key]) for r in paired), F(0)))
                           for key in ("grossMajor", "totalCostsMajor", "netMajor")}
        for field in ("grossRollContributionMajor", "netRollContributionMajor"):
            result[field] = ratio(sum((fraction(r[field]) for r in paired), F(0)))
        return result
    development_stability = stability([r for r in rows if r["split"] == "development"])
    dev_mae = fraction(development_stability["persistenceMAE"]) if development_stability["persistenceMAE"] else 0
    return {"experimentId": protocol["experimentId"], "experimentVersion": protocol["version"], "issue": 175,
        "modelDefinitionId": protocol["modelDefinitionId"], "scope": protocol["scope"], "status": status,
        "protocolSha256": digest(PROTOCOL.read_bytes()), "criteria": protocol["criteria"], "metrics": metrics, "criterionOutcomes": outcomes,
        "contract": {"criteria": protocol["criteria"], "metrics": metrics, "criterionOutcomes": outcomes,
                     "states": {"computation": status, "proof": "not_run", "privacy": "not_run", "review": "unreviewed"}},
        "producerVersions": protocol["producerVersions"], "observations": observations, "independentChecks": checks,
        "producerCalls": recorder.calls, "controls": {"naiveUnequalContractCounts": naive},
        "population": {"episodes": len(rows), "development": 2, "heldout": len(held), "modelExecutions": len(recorder.calls),
                       "heldoutStates": dict(Counter(r["status"] for r in held))},
        "descriptive": {"development": aggregate("development"), "heldoutPaired": aggregate("heldout"),
            "heldoutStability": held_stability, "developmentStability": development_stability,
            "heldoutToDevelopmentMAERatio": ratio(fraction(held_stability["persistenceMAE"]) / dev_mae) if dev_mae else None,
            "maximumFinitePositiveDomainLogDifference": max_error,
            "cashBaseline": {"grossMajor": "0", "netMajor": "0", "meaning": "no exposure, not a fill assumption"}},
        "unavailableMetrics": protocol["unavailableMetrics"], "admission": "not_admitted",
        "limitations": ["Public authored synthetic fixture replay. Period labels do not establish blinded or empirical out-of-sample performance.",
                        "Only completed paired windows enter paired PnL; excluded and still-open cases remain explicit. Stability includes the blocked roll.",
                        "Conditional touch fills and explicit scenario costs, not measured capacity, funding solvency or actual execution.",
                        "Passing reference mechanics does not approve the strategy, data rights, accounting, contract master or model activation."]}


def git(*args):
    return subprocess.check_output(["git", *args], cwd=REPO, text=True).strip()


def registration():
    if git("rev-parse", "--is-shallow-repository") == "true":
        raise ValueError("full registration history required for attempt/replay CLI")
    path = str(PROTOCOL.relative_to(REPO))
    registered = git("log", "--diff-filter=A", "--format=%H", "--", path).splitlines()[-1]
    implementation = git("log", "--diff-filter=A", "--format=%H", "--", str(Path(__file__).relative_to(REPO))).splitlines()[-1]
    if registered == implementation or subprocess.run(["git", "merge-base", "--is-ancestor", registered, implementation], cwd=REPO).returncode:
        raise ValueError("registration must precede implementation")
    frozen = subprocess.check_output(["git", "show", registered + ":" + path], cwd=REPO)
    if frozen != PROTOCOL.read_bytes():
        raise ValueError("protocol changed after registration")
    return {"commit": registered, "committedAt": git("show", "-s", "--format=%cI", registered), "protocolSha256": digest(frozen)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path)
    parser.add_argument("--replay", type=Path)
    args = parser.parse_args()
    if bool(args.out) == bool(args.replay):
        parser.error("choose --out NEW_ATTEMPT or --replay EXISTING_ATTEMPT")
    protocol, fixtures = load()
    identities = {**protocol["sourceSha256"], "evaluation/gfm63_calendar_rule_replay.py": digest(Path(__file__).read_bytes()),
                  "evaluation/protocols/gfm63-fixed-calendar-replay-v1.json": digest(PROTOCOL.read_bytes()),
                  protocol["fixture"]["path"]: protocol["fixture"]["sha256"],
                  protocol["fixture"]["builderPath"]: digest((PLATFORM / protocol["fixture"]["builderPath"]).read_bytes())}
    if args.replay:
        prior = json.loads(args.replay.read_bytes())
        if prior["sourceSha256"] != identities or prior["registration"] != registration():
            raise ValueError("retained source or registration mismatch")
        observed = run(protocol, fixtures)
        if observed != prior["evaluation"]:
            raise ValueError("retained evaluation replay mismatch")
        print(json.dumps({"replay": "matched", "status": observed["status"], "population": observed["population"]}))
        return
    if git("status", "--porcelain"):
        parser.error("clean committed checkout required for scoring")
    source, registered = git("rev-parse", "HEAD"), registration()
    started = args.out.with_suffix(".started.json")
    marker = {"sourceRevision": source, "registration": registered, "startedAt": datetime.now(timezone.utc).isoformat(), "sourceSha256": identities}
    if args.out.exists():
        parser.error("attempt already exists; never overwrite")
    with started.open("x") as stream:
        json.dump(marker, stream, indent=2); stream.write("\n")
    begin = time.monotonic()
    def timeout(*_):
        raise TimeoutError("registered wall budget exceeded")
    signal.signal(signal.SIGALRM, timeout); signal.alarm(protocol["computeBounds"]["wallSeconds"])
    try:
        evaluation = run(protocol, fixtures)
    except Exception as error:
        evaluation = {"experimentId": protocol["experimentId"], "status": "blocked", "reason": type(error).__name__ + ":" + str(error)}
    finally:
        signal.alarm(0)
    if git("diff", "HEAD", "--name-only") or any(digest((PLATFORM / p).read_bytes()) != h for p, h in identities.items()):
        raise ValueError("source changed during attempt; retain started marker")
    peak = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    report = {"experimentId": protocol["experimentId"], "protocolSha256": digest(PROTOCOL.read_bytes()), "stage": "final", "attempt": 1,
              "status": evaluation["status"], "registration": registered, "sourceRevision": source, "sourceSha256": identities,
              "startedAt": marker["startedAt"], "completedAt": datetime.now(timezone.utc).isoformat(),
              "environment": {"python": platform.python_version(), "platform": platform.platform()},
              "resources": {"wallSeconds": time.monotonic() - begin, "wallEnforcement": "SIGALRM30seconds", "peakRSS": peak,
                            "peakRSSUnit": "bytes" if sys.platform == "darwin" else "KiB", "memoryEnforcement": "observed_only"},
              "evaluation": evaluation}
    if "contract" in evaluation:
        report["contract"] = evaluation["contract"]
    with args.out.open("x") as stream:
        json.dump(report, stream, indent=2, allow_nan=False); stream.write("\n")
    print(json.dumps({"status": report["status"], "population": evaluation.get("population"), "wallSeconds": report["resources"]["wallSeconds"]}))


if __name__ == "__main__":
    main()
