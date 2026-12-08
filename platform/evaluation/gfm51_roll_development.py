"""Frozen synthetic roll-date exercise; never imports or scores the #803 study."""
from copy import deepcopy
from datetime import date
from decimal import Decimal, ROUND_HALF_EVEN, localcontext
from fractions import Fraction as F
from hashlib import sha256
import argparse
import json
from pathlib import Path
import platform
import subprocess

from gefi_quant.trend_following import trend_following

ROOT = Path(__file__).resolve().parents[2]
EVAL = ROOT / "platform/evaluation"
PROTOCOL = EVAL / "protocols/gfm51-roll-development-v1.json"
PRODUCER = "trend-following-1.0.0"


def digest(path):
    return sha256(path.read_bytes()).hexdigest()


def rational(value):
    value = F(value)
    return {"numerator": str(value.numerator), "denominator": str(value.denominator)}


def display(value):
    with localcontext() as ctx:
        ctx.prec = 60
        ctx.rounding = ROUND_HALF_EVEN
        return format((Decimal(value.numerator) / Decimal(value.denominator)).quantize(Decimal("0.000000000001")), "f")


def load():
    plan = json.loads(PROTOCOL.read_bytes())
    fixture_path = EVAL / plan["population"]["fixture"]
    if digest(fixture_path) != plan["population"]["sha256"]:
        raise ValueError("fixture digest mismatch")
    for path, expected in plan["producer"]["files"].items():
        if digest(ROOT / path) != expected:
            raise ValueError("producer source mismatch: " + path)
    fixture = json.loads(fixture_path.read_bytes())
    validate(plan, fixture)
    return plan, fixture


def validate(plan, fixture):
    fixed = plan["fixed"]
    if (fixed["parameters"], fixed["executionLagBars"], fixed["costBpsPerUnitTurnover"]) != (
            {"rule": "time_series_momentum", "fastBars": 1, "slowBars": 3}, 1, 5):
        raise ValueError("fixed strategy/lag/cost changed")
    days = fixture["dates"]
    if len(days) != 13 or days != sorted(set(days)):
        raise ValueError("date population mismatch")
    if any(date.fromisoformat(day) >= date.fromisoformat(fixture["frontExpiry"]) for day in days):
        raise ValueError("front expiry reached")
    if len(fixture["panels"]) != 5 or len({p["id"] for p in fixture["panels"]}) != 5:
        raise ValueError("panel population mismatch")
    for panel in fixture["panels"]:
        for leg in ("front", "deferred"):
            if len(panel[leg]) != len(days) or any(F(x) <= 0 for x in panel[leg]):
                raise ValueError("missing/nonpositive contract mark")
    conventions = plan["rollConventions"]
    if [(x["id"], x["closeBarIndex"]) for x in conventions] != [("early", 4), ("nominal", 6), ("late", 8)]:
        raise ValueError("roll convention changed")
    if F(fixture["multiplier"]) != 10 or fixture["currency"] != "USD":
        raise ValueError("financial unit mismatch")


def configuration(plan, fixture, panel, roll):
    bars = [{"date": day, "contractId": "FRONT" if t < roll else "DEFERRED",
             "close": panel["front" if t < roll else "deferred"][t],
             "rollFromClose": panel["front"][t] if t == roll else None}
            for t, day in enumerate(fixture["dates"])]
    fixed = {k: deepcopy(v) for k, v in plan["fixed"].items() if k != "initialEquityUSD"}
    return {**fixed, "bars": bars, "priceAdjustmentPolicy": "explicit_roll_closes",
            "regimes": [], "sensitivityGrid": [], "walkForward": None}


def independent(plan, fixture, panel, roll):
    """Oracle from each actual contract's two endpoint marks, not stitched bars.

    Momentum is a product of the last three held-contract price relatives;
    it does not call producer signals, positions, roll adjustment or accounting.
    """
    n = len(fixture["dates"])
    returns = [None]
    for end in range(1, n):
        leg = panel["front" if end <= roll else "deferred"]
        returns.append(F(leg[end]) / F(leg[end - 1]) - 1)
    signals, positions = [], []
    for t in range(n):
        if t < 3:
            signal = None
        else:
            relative = F(1)
            for r in returns[t - 2:t + 1]:
                relative *= 1 + r
            signal = (relative > 1) - (relative < 1)
        signals.append(signal)
        positions.append(0 if signal is None else signal)  # frozen lag 1
    gross, net, peak, drawdown, turnover = F(1), F(1), F(1), F(0), F(0)
    cost = F(plan["fixed"]["costBpsPerUnitTurnover"], 10000)
    previous = 0
    rows = []
    for start in range(n - 1):
        position = positions[start]
        trade = abs(position - previous)
        g = position * returns[start + 1]
        charge = trade * cost
        gross *= 1 + g
        net *= 1 + g - charge
        peak = max(peak, net)
        drawdown = max(drawdown, 1 - net / peak)
        turnover += trade
        rows.append({"start": start, "end": start + 1, "position": position,
                     "gross": g, "cost": charge, "net": g - charge, "equity": net})
        previous = position
    return {"dates": fixture["dates"], "signals": signals, "positions": positions, "returns": returns, "rows": rows,
            "grossReturn": gross - 1, "netReturn": net - 1, "maxDrawdown": drawdown,
            "turnover": turnover, "costTotal": turnover * cost}


def cash_ledger(plan, fixture, panel, roll, positions):
    """Exact fixed-one-contract futures variation-margin ledger, distinct sizing."""
    cash = initial = F(plan["fixed"]["initialEquityUSD"])
    multiplier = F(fixture["multiplier"])
    rate = F(plan["fixed"]["costBpsPerUnitTurnover"], 10000)
    total_gross = total_cost = F(0)
    previous = 0
    legs = 0
    rows = []
    for t in range(len(fixture["dates"]) - 1):
        leg = "front" if t < roll else "deferred"
        a, b = F(panel[leg][t]), F(panel[leg][t + 1])
        position = positions[t]
        outgoing = F(panel["front"][t]) if t == roll else None
        if t == roll:
            traded_notional = (abs(previous) * outgoing + abs(position) * a) * multiplier
            traded_contracts = abs(previous) + abs(position)
        else:
            traded_notional = abs(position - previous) * a * multiplier
            traded_contracts = abs(position - previous)
        charge = rate * traded_notional
        pnl = position * multiplier * (b - a)
        before = cash
        cash += pnl - charge
        if cash <= 0:
            raise ValueError("paper cash exhausted")
        total_gross += pnl
        total_cost += charge
        legs += traded_contracts
        rows.append({"start": t, "startDate": fixture["dates"][t], "endDate": fixture["dates"][t + 1],
                     "contract": leg, "positionContracts": position, "previousContracts": previous,
                     "signalSourceDate": fixture["dates"][t] if t >= 3 else None,
                     "startMark": rational(a), "endMark": rational(b),
                     "isRoll": t == roll, "outgoingMark": None if outgoing is None else rational(outgoing),
                     "contractLegs": traded_contracts, "tradedNotionalUSD": rational(traded_notional),
                     "grossPnlUSD": rational(pnl), "costUSD": rational(charge),
                     "cashBeforeUSD": rational(before), "cashAfterUSD": rational(cash)})
        previous = position
    if cash - initial != total_gross - total_cost:
        raise ValueError("cash bridge failed")
    return {"rows": rows, "grossPnlUSD": total_gross, "costUSD": total_cost,
            "netPnlUSD": cash - initial, "endingCashUSD": cash, "contractLegs": legs}


def check_producer(actual, oracle, tolerance):
    if actual["modelVersion"] != PRODUCER:
        raise ValueError("producer version mismatch")
    if len(actual["bars"]) != len(oracle["positions"]) or actual["strategy"]["intervals"] != len(oracle["rows"]):
        raise ValueError("independent position population mismatch")
    for i, bar in enumerate(actual["bars"]):
        if bar["date"] != oracle["dates"][i]:
            raise ValueError("independent position date mismatch")
        if bar["signal"] != oracle["signals"][i] or F(bar["exposureOverNextInterval"]) != oracle["positions"][i]:
            raise ValueError("independent position mismatch")
        equity = F(1) if i == 0 else oracle["rows"][i - 1]["equity"]
        if abs(F(bar["researchEquity"]) - equity) > tolerance:
            raise ValueError("independent equity mismatch")
    for key in ("grossReturn", "netReturn", "maxDrawdown", "turnover"):
        if abs(F(actual["strategy"][key]) - oracle[key]) > tolerance:
            raise ValueError("independent summary mismatch: " + key)
    if abs(F(actual["costTotal"]) - oracle["costTotal"]) > tolerance:
        raise ValueError("independent normalized cost mismatch")


def evaluate(plan, fixture):
    validate(plan, fixture)
    results = []
    for panel in fixture["panels"]:
        panel_rows = []
        oracles, cash = {}, {}
        for convention in plan["rollConventions"]:
            key, roll = convention["id"], convention["closeBarIndex"]
            config = configuration(plan, fixture, panel, roll)
            actual = trend_following(config)
            oracle = independent(plan, fixture, panel, roll)
            check_producer(actual, oracle, F(plan["criteria"]["roundedProducerTolerance"]))
            money = cash_ledger(plan, fixture, panel, roll, oracle["positions"])
            oracles[key], cash[key] = oracle, money
            panel_rows.append({"convention": key, "rollClose": fixture["dates"][roll], "rollIndex": roll,
                               "configuration": config, "producer": actual,
                               "oracle": {"signals": oracle["signals"], "positions": oracle["positions"],
                                          "normalizedReturns": [None if r is None else rational(r) for r in oracle["returns"]]},
                               "fixedContractCash": {k: v if k == "rows" or k == "contractLegs" else rational(v) for k, v in money.items()},
                               "display": {k: display(money[k]) for k in ("grossPnlUSD", "costUSD", "netPnlUSD")},
                               "aroundRoll": money["rows"][roll - 1:roll + 2]})
        nominal = oracles["nominal"]
        for row in panel_rows:
            key = row["convention"]
            counterfactual = cash_ledger(plan, fixture, panel, row["rollIndex"], nominal["positions"])
            price_effect = counterfactual["grossPnlUSD"] - cash["nominal"]["grossPnlUSD"]
            signal_effect = cash[key]["grossPnlUSD"] - counterfactual["grossPnlUSD"]
            fee_effect = cash["nominal"]["costUSD"] - cash[key]["costUSD"]
            delta = cash[key]["netPnlUSD"] - cash["nominal"]["netPnlUSD"]
            if price_effect + signal_effect + fee_effect != delta:
                raise ValueError("attribution bridge failed")
            row["rollSensitivityVsNominal"] = {k: rational(v) for k, v in {
                "heldPriceEffectUSD": price_effect, "signalEffectUSD": signal_effect,
                "feeEffectUSD": fee_effect, "netPnlDeltaUSD": delta,
                "normalizedProducerNetReturnDelta": oracles[key]["netReturn"] - nominal["netReturn"],
                "bridgeResidualUSD": price_effect + signal_effect + fee_effect - delta}.items()}
        if panel["id"].startswith("parallel-"):
            if any(oracles[k]["netReturn"] != nominal["netReturn"] or oracles[k]["positions"] != nominal["positions"] for k in oracles):
                raise ValueError("parallel normalized control failed")
        results.append({"panel": panel["id"], "conventions": panel_rows})
    return {"exerciseId": plan["id"], "scope": plan["classification"], "stage": "development_only",
            "numericalStatus": "passed", "empiricalPerformance": "not_measured", "holdoutExecuted": False,
            "producerVersion": PRODUCER, "protocolSha256": digest(PROTOCOL),
            "fixtureSha256": plan["population"]["sha256"], "panels": results,
            "limits": plan["limits"], "retained803": plan["contextOnly"]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--verify", type=Path)
    args = parser.parse_args()
    plan, fixture = load()
    result = evaluate(plan, fixture)
    if args.verify:
        previous = json.loads(args.verify.read_bytes())
        if result != {k: v for k, v in previous.items() if k != "execution"}:
            raise ValueError("retained development report mismatch")
        print("retained development report reproduced exactly")
    elif args.output:
        result["execution"] = {"sourceRevision": subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip(),
                               "python": platform.python_version(), "system": platform.system(),
                               "producerDigests": plan["producer"]["files"]}
        with args.output.open("x") as out:
            json.dump(result, out, indent=2, allow_nan=False)
            out.write("\n")
        print("15 synthetic development configurations reconciled; no holdout executed")
    else:
        parser.error("choose --output or --verify")


if __name__ == "__main__":
    main()
