"""Formation-frozen GF-M58 research replay over the preregistered synthetic tapes."""

import argparse
from datetime import datetime, timedelta
from fractions import Fraction
from hashlib import sha256
import json
import math
from pathlib import Path
import random
from statistics import mean
from unittest.mock import patch

from gefi_quant import pairs_financing, pairs_trading

HERE = Path(__file__).resolve().parent
PROTOCOL = HERE / "protocols/gfm58-frozen-pairs-v1.json"
RETAINED = HERE / "results/gfm58-frozen-pairs/attempt-1.json"
PREREGISTRATION = "062c87f2e0698c1552431188b0c36688e90c2f45"


def encode(value):
    return (json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False) + "\n").encode()


def digest(value):
    return sha256(value).hexdigest()


def _walk(seed, start, length, increments):
    rng = random.Random(seed)
    values = [start]
    for _ in range(length - 1):
        values.append(values[-1] + rng.randint(*increments))
    return values


def make_tapes(protocol):
    length = protocol["formationBars"] + protocol["evaluationBars"]
    first = datetime.fromisoformat(protocol["firstCloseUtc"])
    timestamps = [(first + timedelta(days=i)).isoformat() for i in range(length)]
    tapes = {}
    for case in protocol["population"]:
        if case["kind"] == "related":
            x = protocol["relatedFormationX"] + protocol["relatedEvaluationX"]
            residuals = protocol["relatedFormationResiduals"] + case["residuals"]
            y = [float(case["intercept"] + Fraction(case["slope"]) * x_i + noise)
                 for x_i, noise in zip(x, residuals, strict=True)]
        elif case["kind"] == "independent_walks":
            settings = protocol["walkConstruction"]
            x = _walk(case["xSeed"], settings["xStart"], length, settings["incrementsInclusive"])
            y = _walk(case["ySeed"], settings["yStart"], length, settings["incrementsInclusive"])
        elif case["kind"] == "matched_stress":
            parent_prices = tapes[case["parent"]]["prices"]
            y, x = parent_prices["y"], parent_prices["x"]
        else:
            raise ValueError(f"unknown population kind: {case['kind']}")
        if len(x) != length or len(y) != length or min(*x, *y) <= 0:
            raise ValueError("invalid synthetic tape")
        terms = {leg: {
            "borrowAvailable": [True] * length,
            "borrowPerBar": [protocol["costs"]["borrowRate"][leg]] * length,
            "fundingPerBar": [protocol["costs"]["fundingRate"][leg]] * length,
        } for leg in ("y", "x")}
        if "recall" in case:
            recall = case["recall"]
            at = protocol["formationBars"] + recall["evaluationBar"]
            terms[recall["leg"]]["borrowAvailable"][at:] = [False] * (length - at)
        tapes[case["id"]] = {
            "closesUtc": timestamps, "prices": {"y": y, "x": x}, "terms": terms,
            "delayBars": case.get("delayBars", protocol["fill"]["delayBars"]),
        }
    return tapes


def _rational(value):
    return Fraction(str(value))


def _near(expected, actual, tolerance, context):
    if not math.isclose(float(expected), actual, rel_tol=0, abs_tol=tolerance):
        raise ValueError(f"{context}: expected {expected}, found {actual}")


def frozen_positions(tape, protocol):
    """Run the pinned dated-position state machine with an immutable formation fit."""
    start = protocol["formationBars"]
    end = start + protocol["evaluationBars"]
    y, x = tape["prices"]["y"], tape["prices"]["x"]
    controls = protocol["fill"]
    tolerance = protocol["thresholds"]["absoluteReconciliationUsd"]
    fit = pairs_trading.rolling_fit(y[:start], x[:start], start, start)
    # Independently solve the normal equations in rational arithmetic.
    fit_x, fit_y = [list(map(_rational, seq[:start])) for seq in (x, y)]
    n, sx, sy = start, sum(fit_x), sum(fit_y)
    beta = (n * sum(a*b for a, b in zip(fit_x, fit_y, strict=True)) - sx*sy) / (
        n * sum(a*a for a in fit_x) - sx*sx
    )
    intercept = (sy - beta*sx) / n
    variance = sum((b - intercept - beta*a)**2 for a, b in zip(fit_x, fit_y, strict=True)) / (n - 2)
    for key, expected in {"beta": beta, "intercept": intercept, "residualStd": math.sqrt(variance)}.items():
        _near(expected, fit[key], tolerance, f"formation {key}")
    called = []

    def reuse_formation_fit(_y, _x, bar, _lookback):
        if not start <= bar < end - tape["delayBars"]:
            raise ValueError("position replay requested fit outside the decision window")
        called.append(bar)
        return fit.copy()

    # Local to this offline replay. The standard producer and its own rolling fit are unchanged.
    with patch.object(pairs_trading, "rolling_fit", side_effect=reuse_formation_fit):
        schedule, _, used_betas, _ = pairs_trading.replay(
            y, x, start, start, end, controls["entryZ"], controls["exitZ"], controls["stopZ"],
            tape["delayBars"], 0.0,
        )
    if not called or any(coefficient != fit["beta"] for coefficient in used_betas):
        raise ValueError("missing or inconsistent formation fit")
    clock = tape["closesUtc"]
    for planned in schedule:
        decision, entry, exit_ = (planned[k] for k in ("decisionBar", "entryBar", "exitBar"))
        if decision not in called or entry - decision != tape["delayBars"] or not start <= decision < entry <= exit_ < end:
            raise ValueError("scheduled position has an invalid clock")
        planned.update(decisionUtc=clock[decision], entryUtc=clock[entry], exitUtc=clock[exit_])
    return {"firstUtc": clock[0], "lastUtc": clock[start - 1], **fit}, schedule, called


FIELDS = ("grossPnl", "transactionCost", "slippageCost", "borrowCost", "fundingCost", "turnover", "netPnl")


def audit_ledger(tape, schedule, trades, rows, formation, protocol):
    """Rebuild cash flows leg by leg using rational prices and formation quantities."""
    start, end = protocol["formationBars"], len(tape["closesUtc"])
    tolerance = protocol["thresholds"]["absoluteReconciliationUsd"]
    fee, slip = (_rational(protocol["costs"][k]) for k in ("feeRate", "slippageRate"))
    expected = {t: dict.fromkeys(FIELDS, Fraction(0)) for t in range(start, end)}
    prices = {leg: list(map(_rational, values)) for leg, values in tape["prices"].items()}
    # Form exact quantities from the normal equations, independently of the trade result.
    xs, ys = prices["x"][:start], prices["y"][:start]
    xbar, ybar = mean(xs), mean(ys)
    beta = sum((a-xbar)*(b-ybar) for a, b in zip(xs, ys, strict=True)) / sum((a-xbar)**2 for a in xs)
    _near(beta, formation["beta"], tolerance, "audit hedge")
    breakdowns = []
    for planned, observed in zip(schedule, trades, strict=True):
        sign = 1 if planned["direction"] == "long_spread" else -1
        quantities = {"y": sign, "x": -sign * beta}
        lo, scheduled = planned["entryBar"], planned["exitBar"]
        for key in ("decisionBar", "entryBar", "direction", "hedgeRatio"):
            if planned[key] != observed[key]:
                raise ValueError(f"ledger changed the position {key}")
        if observed["scheduledExitBar"] != scheduled or observed["scheduledExitReason"] != planned["exitReason"]:
            raise ValueError("ledger changed the planned exit")
        shorts = [leg for leg, qty in quantities.items() if qty < 0]
        unavailable = [leg for leg in shorts if not tape["terms"][leg]["borrowAvailable"][lo]]
        gross_entry = sum(abs(qty) * prices[leg][lo] for leg, qty in quantities.items())
        _near(gross_entry, observed["entryGrossNotional"], tolerance, "entry notional")
        for leg, qty in quantities.items():
            _near(qty, observed["quantities"][leg], tolerance, f"{leg} locked quantity")
        if observed["unavailableBorrowLegs"] != unavailable:
            raise ValueError("entry availability mismatch")
        if unavailable or gross_entry > protocol["fill"]["grossCapUsd"]:
            if observed["status"] != ("refused_borrow" if unavailable else "refused_exposure"):
                raise ValueError("refusal mismatch")
            breakdowns.append(None)
            continue

        recalls = [(i, leg) for leg in shorts for i in range(lo + 1, scheduled)
                   if not tape["terms"][leg]["borrowAvailable"][i]]
        hi = min((i for i, _ in recalls), default=scheduled)
        recalled = [leg for i, leg in recalls if i == hi]
        reason = "borrow_recalled" if recalled else planned["exitReason"]
        if (observed["status"], observed["exitBar"], observed["exitReason"], observed["recalledLegs"],
            observed["barsHeld"]) != ("simulated_closed", hi, reason, recalled, hi - lo):
            raise ValueError("financed position exit, recall or carry clock mismatch")
        per_leg = {}
        for leg, qty in quantities.items():
            terms, series = tape["terms"][leg], prices[leg]
            gross, borrow, funding = Fraction(0), Fraction(0), Fraction(0)
            for close in range(lo + 1, hi + 1):
                opening = close - 1
                mark = qty * (series[close] - series[opening])
                financed = qty * series[opening]
                borrowed = max(-financed, 0) * _rational(terms["borrowPerBar"][opening])
                funded = max(financed, 0) * _rational(terms["fundingPerBar"][opening])
                expected[close]["grossPnl"] += mark
                expected[close]["borrowCost"] += borrowed
                expected[close]["fundingCost"] += funded
                gross += mark
                borrow += borrowed
                funding += funded
            opening_notional, closing_notional = abs(qty) * series[lo], abs(qty) * series[hi]
            for bar, notional in ((lo, opening_notional), (hi, closing_notional)):
                expected[bar]["turnover"] += notional
                expected[bar]["transactionCost"] += fee * notional
                expected[bar]["slippageCost"] += slip * notional
            per_leg[leg] = {
                "grossPnl": gross, "borrowCost": borrow, "fundingCost": funding,
                "entryCost": fee * opening_notional, "exitCost": fee * closing_notional,
                "entrySlippage": slip * opening_notional, "exitSlippage": slip * closing_notional,
                "exitGrossNotional": closing_notional,
            }
        for key in per_leg["y"]:
            _near(sum(v[key] for v in per_leg.values()), observed[key], tolerance, f"trade {key}")
        _near(sum(v["grossPnl"] - sum(v[k] for k in (
            "entryCost", "exitCost", "entrySlippage", "exitSlippage", "borrowCost", "fundingCost"
        )) for v in per_leg.values()), observed["netPnl"], tolerance, "trade net P&L")
        breakdowns.append({leg: {k: float(v) for k, v in values.items()} for leg, values in per_leg.items()})
    for t, actual in zip(range(start, end), rows, strict=True):
        row = expected[t]
        row["netPnl"] = row["grossPnl"] - sum(row[k] for k in (
            "transactionCost", "slippageCost", "borrowCost", "fundingCost"
        ))
        if actual["bar"] != t:
            raise ValueError("ledger row clock mismatch")
        for key in FIELDS:
            _near(row[key], actual[key], tolerance, f"bar {t} {key}")
    return breakdowns


def evaluate_case(tape, protocol):
    fit, schedule, decision_bars = frozen_positions(tape, protocol)
    clock = tape["closesUtc"]
    start = protocol["formationBars"]
    dates = list(map(datetime.fromisoformat, clock))
    if any(b - a != timedelta(days=1) for a, b in zip(dates, dates[1:])):
        raise ValueError("misaligned synthetic close clock")
    costs = protocol["costs"]
    numeric_terms = {leg: {k: seq if k == "borrowAvailable" else list(map(float, seq))
                           for k, seq in values.items()}
                     for leg, values in tape["terms"].items()}
    trades, rows = pairs_financing._finance_schedule(
        tape["prices"]["y"], tape["prices"]["x"], schedule, numeric_terms, start, len(clock),
        float(costs["feeRate"]), float(costs["slippageRate"]), protocol["fill"]["grossCapUsd"],
    )
    breakdowns = audit_ledger(tape, schedule, trades, rows, fit, protocol)
    pnl, peak, drawdown = 0.0, 0.0, 0.0
    for row in rows:
        row["closeUtc"] = clock[row["bar"]]
        pnl += row["netPnl"]
        peak = max(peak, pnl)
        drawdown = max(drawdown, peak - pnl)
    for trade, legs in zip(trades, breakdowns, strict=True):
        trade.update(decisionUtc=clock[trade["decisionBar"]], entryUtc=clock[trade["entryBar"]],
                     scheduledExitUtc=clock[trade["scheduledExitBar"]], independentPerLeg=legs)
        if "exitBar" in trade:
            trade["exitUtc"] = clock[trade["exitBar"]]
    totals = {k: sum(row[k] for row in rows) for k in FIELDS}
    cost = sum(totals[k] for k in ("transactionCost", "slippageCost", "borrowCost", "fundingCost"))
    held = sum(t.get("barsHeld", 0) for t in trades)
    capital = protocol["capitalPerPairUsd"]
    return {
        "tapeSha256": digest(encode(tape)), "formation": fit, "decisionBars": decision_bars,
        "firstEvaluationUtc": clock[start], "lastEvaluationUtc": clock[-1],
        "schedule": schedule, "trades": trades, "ledger": rows,
        "metrics": {**totals, "allInCost": cost, "maxDrawdown": drawdown, "intervalsHeld": held,
                    "timeInPosition": held / (len(clock) - start - 1), "turnoverOnCapital": totals["turnover"] / capital,
                    "netReturnOnCapital": totals["netPnl"] / capital},
    }


def _bootstrap(values):
    rng = random.Random(170)
    draws = sorted(mean(rng.choices(values, k=len(values))) for _ in range(4096))
    return [draws[math.ceil(p * len(draws)) - 1] for p in (0.025, 0.975)]


def execute():
    raw = PROTOCOL.read_bytes()
    protocol = json.loads(raw)
    tapes = make_tapes(protocol)
    cases = {k: evaluate_case(v, protocol) for k, v in tapes.items()}
    stopped = any(t.get("exitReason") == "stop" for t in cases["structural-break"]["trades"])
    ordinary = cases["reversion-a"]["trades"][0]
    delayed = cases["delayed-fill"]["trades"][0]
    recalled = cases["borrow-recall"]["trades"][0]
    recall_case = next(case for case in protocol["population"] if case["id"] == "borrow-recall")
    recall = recall_case["recall"]
    recall_bar = protocol["formationBars"] + recall["evaluationBar"]
    if (len(cases) != 8 or not stopped or delayed["decisionBar"] != ordinary["decisionBar"] or
        delayed["entryBar"] <= ordinary["entryBar"] or recalled.get("exitReason") != "borrow_recalled" or
        recalled["exitBar"] != recall_bar or recalled["exitBar"] >= recalled["scheduledExitBar"] or
        recalled["recalledLegs"] != [recall["leg"]]):
        raise ValueError("preregistered scenario coverage failed")
    primary = [case["id"] for case in protocol["population"] if case["kind"] != "matched_stress"]
    effects = [cases[k]["metrics"]["netReturnOnCapital"] for k in primary]
    lower, upper = _bootstrap(effects)
    threshold = protocol["thresholds"]["minimumEffectOverCash"]
    outcome = "passed" if lower > threshold else "failed" if upper < threshold else "inconclusive"
    modules = Path(pairs_financing.__file__).parent
    return {
        "studyId": protocol["studyId"], "preregistrationCommit": PREREGISTRATION, "protocolSha256": digest(raw),
        "producerSourceSha256": {name: digest((modules / name).read_bytes())
                                 for name in ("pairs_trading.py", "pairs_financing.py", "reference_common.py",
                                              "strategy_common.py", "cash.py")},
        "versions": {"positions": pairs_trading.VERSION, "financing": pairs_financing.VERSION},
        "classification": protocol["classification"], "currency": protocol["currency"],
        "registeredEmpiricalExperiment": "not_run", "attempt": "synthetic-attempt-1",
        "cases": cases, "primaryCases": primary, "sampleSize": len(primary),
        "syntheticOutcome": outcome, "meanNetReturnVersusCash": mean(effects),
        "bootstrap95PercentileInterval": [lower, upper],
        "matchedDeltaNetPnl": {case["id"]: cases[case["id"]]["metrics"]["netPnl"] -
                               cases[case["parent"]]["metrics"]["netPnl"]
                               for case in protocol["population"] if case["kind"] == "matched_stress"},
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--verify", action="store_true", help="compare replay with the retained receipt")
    args = parser.parse_args()
    observed = encode(execute())
    if args.verify:
        if observed != RETAINED.read_bytes():
            raise SystemExit("replay differs from retained receipt")
        print(f"verified {len(observed)} bytes sha256={digest(observed)}")
    else:
        print(observed.decode(), end="")


if __name__ == "__main__":
    main()
