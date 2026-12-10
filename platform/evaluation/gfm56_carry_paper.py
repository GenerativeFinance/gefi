"""Frozen synthetic FX carry evaluation over the accepted producer, not a service.

The independent reference uses only supplied inputs, Fraction/Decimal and date
arithmetic. It never imports the producer's accrual, CIP, posting or risk helpers.
All execution is paper-only. No scenario frequency is a market probability.
"""
from copy import deepcopy
from datetime import date
from decimal import Decimal, localcontext, ROUND_HALF_EVEN
from fractions import Fraction as F
import hashlib
import json
import math
from pathlib import Path
import platform
import subprocess
import sys
import time

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
QUANT = ROOT / "platform/services/quant-engine"
PROTOCOL = HERE / "protocols/gfm56-carry-paper-v1.json"
FIXTURE = HERE / "fixtures/gfm56-carry-paper-v1.json"
sys.path.insert(0, str(QUANT))


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()


def sha(data):
    return hashlib.sha256(data).hexdigest()


def ratio(value):
    value = F(value)
    return {"numerator": str(value.numerator), "denominator": str(value.denominator)}


def dec(value):
    value = F(value)
    return Decimal(value.numerator) / Decimal(value.denominator)


def posted(value):
    with localcontext() as context:
        context.prec = 70
        return str(int(dec(value).quantize(Decimal(1), rounding=ROUND_HALF_EVEN)))


def fraction_days(a, b, basis):
    return F((date.fromisoformat(b) - date.fromisoformat(a)).days, 360 if basis == "ACT/360" else 365)


def entry_forward(c):
    """Entry-only contract. No mark, subsequent rate or observed output is read."""
    q, p = c["quote"], c["position"]
    n, s, rb, rq = (F(v) for v in (p["baseNotional"], q["spot"], q["baseRate"], q["quoteRate"]))
    tb, tq = (fraction_days(q["asOf"], q["maturity"], c["dayCounts"][leg]) for leg in ("base", "quote"))
    h = n * (1 + rb * tb)
    theoretical = s * (1 + rq * tq) / (1 + rb * tb)
    return {"baseAmount": h, "quotedForward": F(q["forwardOutright"]), "theoreticalForward": theoretical,
            "quotePrincipal": n * s, "entryQuoteFundingAtMaturity": n * s * rq * tq,
            "baseYearFraction": tb, "quoteYearFraction": tq}


def drawdown(values):
    peak, worst = F(0), F(0)
    for value in values:
        peak = max(peak, value)
        worst = max(worst, peak - value)
    return worst


def reference(c):
    """Independent paper accounting, including explicit metric scope boundaries."""
    q, p = c["quote"], c["position"]
    n, s0, capital = F(p["baseNotional"]), F(q["spot"]), F(p["capitalQuote"])
    if s0 <= 0:
        return {"status": "error:NONPOSITIVE_VALUE", "errorField": "quote.spot"}
    if str(p["baseNotional"]).startswith("-"):
        return {"status": "error:INVALID_AMOUNT", "errorField": "position.baseNotional"}
    age = (date.fromisoformat(q["asOf"]) - date.fromisoformat(q["quotedOn"])).days
    leverage = n * s0 / capital
    state = ("unavailable_stale_quote" if age > q["maxQuoteAgeDays"] else
             "infeasible_leverage" if leverage > F(p["maxLeverage"]) else "computed_provisional")
    out = {"status": state, "quoteAgeDays": age, "entryLeverage": leverage}
    if state != "computed_provisional":
        return out
    frozen = entry_forward(c)
    entry = n * s0 * F(p["entryCostBps"]) / 10000
    hedge_fee = n * s0 * F(p["hedgeCostBps"]) / 10000
    rb, rq, prev_spot, prev_date = F(q["baseRate"]), F(q["quoteRate"]), s0, q["asOf"]
    interest = carry = funding = principal_fx = interest_fx = F(0)
    cumulative, daily, mark_path, leverage_path = -entry, [], [], []
    for mark in c["marks"]:
        sb = F(mark["spot"])
        ib = n * rb * fraction_days(prev_date, mark["date"], c["dayCounts"]["base"])
        iq = n * s0 * rq * fraction_days(prev_date, mark["date"], c["dayCounts"]["quote"])
        principal_move, interest_move = n * (sb - prev_spot), interest * (sb - prev_spot)
        converted_carry = ib * sb
        pnl = converted_carry - iq + principal_move + interest_move
        cumulative += pnl
        interest += ib
        carry += converted_carry
        funding += iq
        principal_fx += principal_move
        interest_fx += interest_move
        mark_path.append(cumulative)
        equity = capital + cumulative
        leverage_path.append(None if equity <= 0 else (n + interest) * sb / equity)
        daily.append({"date": mark["date"], "depositInterestBase": ib, "accruedCarry": converted_carry,
                      "fundingCost": iq, "principalSpotMovement": principal_move,
                      "accruedInterestFxMovement": interest_move, "markToMarket": principal_move + interest_move, "pnl": pnl})
        # The mark's new rates apply strictly AFTER this date.
        rb, rq, prev_spot, prev_date = F(mark["baseRate"]), F(mark["quoteRate"]), sb, mark["date"]
    exit_fee = n * prev_spot * F(p["exitCostBps"]) / 10000
    net = carry - funding + principal_fx + interest_fx - entry - exit_fee
    conversion = carry + principal_fx + interest_fx - (interest * prev_spot + n * (prev_spot - s0))
    mature = prev_date == q["maturity"]
    residual = n + interest - frozen["baseAmount"]
    residual_fee = abs(residual * prev_spot) * F(p["exitCostBps"]) / 10000
    forward_net = (frozen["baseAmount"] * frozen["quotedForward"] + residual * prev_spot - n * s0 - funding
                   - entry - hedge_fee - residual_fee) if mature else None
    static = frozen["baseAmount"] * frozen["quotedForward"] - n * s0 - frozen["entryQuoteFundingAtMaturity"] - hedge_fee - entry
    all_in = drawdown([F(0), -entry] + mark_path + [net])
    legacy_dd = drawdown([F(0)] + mark_path)
    scenarios = []
    for sc in c["scenarios"]:
        end = s0 * (1 + F(sc["spotMove"]))
        br, qr = F(q["baseRate"]) + F(sc["baseRateShiftBps"]) / 10000, F(q["quoteRate"]) + F(sc["quoteRateShiftBps"]) / 10000
        gross_interest = n * br * frozen["baseYearFraction"] * end
        quote_funding = n * s0 * qr * frozen["quoteYearFraction"]
        spot_move = n * (end - s0)
        case_net = gross_interest - quote_funding + spot_move - entry - n * end * F(p["exitCostBps"]) / 10000
        with localcontext() as ctx:
            ctx.prec = 60
            tail = dec(n * s0) * dec(F(c["risk"]["annualVolatility"])) * dec(frozen["quoteYearFraction"]).sqrt() * dec(F(sc["volatilityMultiplier"])) * dec(F(c["risk"]["tailZ"]))
        scenarios.append({"id": sc["id"], "accruedBaseInterestQuote": gross_interest, "fundingCost": quote_funding,
                          "carry": gross_interest - quote_funding, "markToMarket": spot_move,
                          "netPnl": case_net, "netReturn": case_net / capital,
                          "netPnlMinor": posted(case_net * 10 ** c["minorDigits"]), "tailLossAtDeclaredZ": F(tail)})
    out.update(frozenForward=frozen, maturityObserved=mature, observedThrough=prev_date,
               depositInterestBase=interest, accruedCarryQuote=carry, fundingQuote=funding,
               principalSpotMovementQuote=principal_fx, accruedInterestFxQuote=interest_fx,
               spotAndInterestFxQuote=principal_fx + interest_fx, entryCostQuote=entry, exitCostQuote=exit_fee,
               unhedgedNetQuote=net, unhedgedNetReturn=net / capital,
               unhedgedNetMinor=posted(net * 10 ** c["minorDigits"]), currencyConversionResidual=conversion,
               frozenHedgeBase=frozen["baseAmount"], residualBaseAfterFrozenForward=residual if mature else None,
               residualCloseCostQuote=residual_fee if mature else None, frozenForwardNetQuote=forward_net,
               frozenForwardStatus="maturity_comparable" if mature else "unavailable_truncated_maturity",
               staticEntryHedgeIllustrationQuote=static, hedgeFeeQuote=hedge_fee,
               allInDrawdownQuote=all_in, allInDrawdownFractionOfCapital=all_in / capital,
               legacyPreExitDrawdownQuote=legacy_dd, drawdownScopeGapQuote=all_in - legacy_dd,
               allInQuotePath=[F(0), -entry] + mark_path + [net],
               fundedAssetLeverageOnPaperEquity=leverage_path,
               additionalFundingVsFlatQuote=funding - frozen["entryQuoteFundingAtMaturity"],
               daily=daily, scenarios=scenarios)
    return out


def plain(value):
    if isinstance(value, F):
        return ratio(value)
    if isinstance(value, dict):
        return {k: plain(v) for k, v in value.items()}
    if isinstance(value, list):
        return [plain(v) for v in value]
    return value


def produce(config):
    from gefi_quant.carry_trade import carry_trade
    return carry_trade(config)


def evaluate_case(case, producer=produce):
    c = deepcopy(case["input"])
    expected = reference(c)
    checks = []
    errors = {name: 0 for name in ("accounting-errors", "control-errors", "manual-reference-errors", "input-mutation-errors", "forward-freeze-errors", "tail-reference-errors")}

    def check(path, actual, wanted, group="accounting-errors", tolerance=F(1, 1_000_000)):
        numeric = isinstance(wanted, F)
        if numeric:
            valid = type(actual) in (int, float, F) and math.isfinite(actual)
            difference = abs(F(actual) - wanted) if valid else None
            matched = valid and difference <= tolerance
        else:
            difference, matched = None, type(actual) is type(wanted) and actual == wanted
        checks.append({"path": path, "actual": plain(actual), "expected": plain(wanted), "absoluteTolerance": float(tolerance) if numeric else 0,
                       "absoluteDifference": None if difference is None else float(difference), "matches": matched, "criterion": group})
        errors[group] += int(not matched)

    from gefi_quant.cash import NumericalError
    try:
        observed = producer(c)
        status = observed["computationStatus"]
    except NumericalError as error:
        observed, status = {"errorCode": error.code, "field": error.field}, "error:" + error.code
    check("classification", status, case["expectedStatus"], "control-errors")
    check("independent-classification", status, expected["status"], "control-errors")
    check("input-unchanged", canonical(c) == canonical(case["input"]), True, "input-mutation-errors")
    if status.startswith("error:"):
        check("error.field", observed["field"], expected["errorField"], "control-errors")
    else:
        check("quoteAgeDays", observed["quoteAgeDays"], expected["quoteAgeDays"], "control-errors")
        check("leverage", observed["leverage"], expected["entryLeverage"], "control-errors", F(1, 10**10))
        check("experimentStatus", observed["experimentStatus"], "not_run", "control-errors")
        check("modelVersion", observed["modelVersion"], "carry-trade-1.0.0", "control-errors")
    if status != "computed_provisional":
        if not status.startswith("error:"):
            check("unavailable-result", observed["result"], None, "control-errors")
        return {"id": case["id"], "input": case["input"], "notes": case["notes"], "observed": observed,
                "reference": plain(expected), "checks": checks, "errors": errors}

    realised = observed["realised"]
    money = {"accruedCarry": "accruedCarryQuote", "fundingCost": "fundingQuote", "markToMarket": "spotAndInterestFxQuote",
             "entryCost": "entryCostQuote", "exitCost": "exitCostQuote", "totalNetPnl": "unhedgedNetQuote", "maxDrawdown": "legacyPreExitDrawdownQuote"}
    for output_key, reference_key in money.items():
        check("realised." + output_key, realised[output_key], expected[reference_key])
    check("realised.totalNetReturn", realised["totalNetReturn"], expected["unhedgedNetReturn"], tolerance=F(1, 10**10))
    check("realised.totalNetPnlMinor", realised["totalNetPnlMinor"], expected["unhedgedNetMinor"])
    check("realised.decompositionResidual", realised["decompositionResidual"], ratio(expected["currencyConversionResidual"]))
    check("independent-conversion-identity", expected["currencyConversionResidual"], F(0), tolerance=F(0))
    check("daily-count", len(realised["daily"]), len(expected["daily"]))
    for i, (actual, want) in enumerate(zip(realised["daily"], expected["daily"])):
        check(f"daily.{i}.date", actual["date"], want["date"])
        for key in ("accruedCarry", "fundingCost", "markToMarket", "pnl"):
            check(f"daily.{i}.{key}", actual[key], want[key])
    check("hedged.entry-rate-illustration", observed["hedged"]["netPnl"], expected["staticEntryHedgeIllustrationQuote"])
    check("hedged.hedgeCost", observed["hedged"]["hedgeCost"], expected["hedgeFeeQuote"])
    check("cip.theoreticalForward", observed["cip"]["theoreticalForward"], expected["frozenForward"]["theoreticalForward"], tolerance=F(1, 10**10))
    basis = (F(c["quote"]["forwardOutright"]) / expected["frozenForward"]["theoreticalForward"] - 1) * 10000
    check("cip.basisBps", observed["cip"]["basisBps"], basis, tolerance=F(1, 10**10))
    check("cip.withinTolerance", observed["cip"]["withinTolerance"], abs(basis) <= F(c["quote"]["maxBasisBps"]))
    for key, value in case["manualReference"].items():
        check("hand-reference." + key, expected[key], F(value), "manual-reference-errors", F(0))
    future = deepcopy(c)
    for mark in future["marks"]:
        mark.update(spot="1", baseRate="0.9", quoteRate="0.8")
    check("entry-forward-freeze", entry_forward(c) == entry_forward(future), True, "forward-freeze-errors")
    if not expected["maturityObserved"]:
        check("truncated-comparator", expected["frozenForwardNetQuote"], None, "control-errors")
    check("scenario-count", len(observed["scenarios"]), len(expected["scenarios"]), "tail-reference-errors")
    for i, (actual, want) in enumerate(zip(observed["scenarios"], expected["scenarios"])):
        for key in ("id", "carry", "markToMarket", "netPnl", "netReturn", "netPnlMinor", "tailLossAtDeclaredZ"):
            check(f"scenario.{i}.{key}", actual[key], want[key], "tail-reference-errors",
                  F(1, 10**10) if key == "netReturn" else F(1, 10**6))
    return {"id": case["id"], "input": case["input"], "notes": case["notes"], "observed": observed,
            "reference": plain(expected), "checks": checks, "errors": errors}


def load_registered():
    spec = json.loads(PROTOCOL.read_bytes())
    if sha(FIXTURE.read_bytes()) != spec["population"]["sha256"]:
        raise ValueError("registered population changed")
    for name, expected in spec["producer"]["sourcePins"].items():
        if sha((QUANT / "gefi_quant" / name).read_bytes()) != expected:
            raise ValueError("accepted producer source changed: " + name)
    return spec, json.loads(FIXTURE.read_bytes())["cases"]


def evaluate(cases):
    rows = [evaluate_case(case) for case in cases]
    errors = {key: sum(row["errors"][key] for row in rows) for key in rows[0]["errors"]}
    return rows, errors


def registration():
    rel = str(PROTOCOL.relative_to(ROOT))
    commit = subprocess.check_output(["git", "log", "--reverse", "--format=%H", "--diff-filter=A", "--", rel], cwd=ROOT, text=True).splitlines()[0]
    if subprocess.check_output(["git", "show", commit + ":" + rel], cwd=ROOT) != PROTOCOL.read_bytes():
        raise ValueError("source registration bytes changed")
    subprocess.run(["git", "merge-base", "--is-ancestor", commit, "HEAD"], cwd=ROOT, check=True)
    return {"commit": commit, "committedAt": subprocess.check_output(["git", "show", "-s", "--format=%cI", commit], cwd=ROOT, text=True).strip()}


def main():
    target = Path(sys.argv[1])
    if target.exists():
        raise SystemExit("refusing retained attempt overwrite")
    if subprocess.check_output(["git", "status", "--porcelain"], cwd=ROOT, text=True).strip():
        raise SystemExit("commit source before scoring")
    spec, cases = load_registered()
    registered = registration()
    started = time.monotonic()
    rows, errors = evaluate(cases)
    from s07_model_references import run_s07_model_reference
    old = run_s07_model_reference("carry-trade-2026-12-04")
    elapsed = time.monotonic() - started
    metrics = [{"id": key, "unit": "violations", "value": count, "denominator": len(cases), "interval": None} for key, count in errors.items()]
    status = "passed" if not any(errors.values()) and elapsed <= spec["computeBounds"]["wallSeconds"] else "failed"
    report = {"experimentId": spec["experimentId"], "status": status, "scope": spec["scope"],
              "fullModelExperimentStatus": "not_run", "admission": "not_admitted", "protocolSha256": sha(PROTOCOL.read_bytes()),
              "sourceRevision": subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip(),
              "registration": registered, "baseline": spec["baselines"], "populationSha256": sha(FIXTURE.read_bytes()),
              "observations": rows, "metrics": metrics, "criterionOutcomes": {k: "passed" if not v else "failed" for k, v in errors.items()},
              "retainedReferenceAdmissionReplay": old, "wallSeconds": elapsed,
              "environment": {"python": sys.version, "platform": platform.platform()}, "command": " ".join(sys.argv),
              "sources": {str(p.relative_to(ROOT)): sha(p.read_bytes()) for p in [Path(__file__), PROTOCOL, FIXTURE] +
                          [QUANT / "gefi_quant" / name for name in spec["producer"]["sourcePins"]]},
              "limitations": spec["unmeasured"]}
    target.parent.mkdir(parents=True, exist_ok=True)
    with target.open("x") as output:
        output.write(json.dumps(report, indent=2, allow_nan=False) + "\n")
    print(json.dumps({"status": status, "cases": len(rows), "checks": sum(len(r["checks"]) for r in rows),
                      "errors": errors, "wallSeconds": elapsed}, sort_keys=True))
    if status != "passed":
        raise SystemExit(1)


if __name__ == "__main__":
    main()
