"""Registered GF-M59 convertible limits, contractual boundaries and paper P&L."""

import argparse
from decimal import Decimal as D, localcontext
import hashlib
import json
import math
from pathlib import Path
import sys


HERE = Path(__file__).resolve().parent
QUANT = HERE.parent / "services/quant-engine"
PROTOCOL = HERE / "protocols/gfm59-convertible-paper-stress-v1.json"
RESULT = HERE / "results/gfm59-convertible-paper-stress/attempt-1.json"
DECLARATION = QUANT / "declarations/convertible-arb-1.0.0.json"
EXAMPLE = QUANT / "declarations/convertible-arb-1.0.0-example.json"
REGISTRATION = "6b69597cd583a660ff77a09c8a478d107ef66a24"
PROTOCOL_SHA256 = "231c60b5f6ad03d1a0f4138119ff0373f9dd317be981b2dc15bee4189b237d0d"
TOLERANCE = 1e-7

sys.path.insert(0, str(QUANT))
from gefi_quant.cash import NumericalError
from gefi_quant.convertible_arb import convertible_arb


def checked_bytes(path, expected):
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != expected:
        raise ValueError(f"digest mismatch: {path.name}")
    return data


def load_protocol():
    protocol = json.loads(checked_bytes(PROTOCOL, PROTOCOL_SHA256))
    pins = protocol["producer"]
    for name, sha in pins["filesSha256"].items():
        checked_bytes(QUANT / "gefi_quant" / name, sha)
    for kind, key in (("inputs", "legacyInputsSha256"), ("observed", "legacyObservedSha256")):
        checked_bytes(QUANT / f"tests/reference_studies/convertible-arb-2026-12-04-{kind}.json", pins[key])
    checked_bytes(DECLARATION, pins["declarationSha256"])
    checked_bytes(EXAMPLE, pins["workedExampleSha256"])
    return protocol


def note(example, *, ratio, spot, steps, coupons=(), maturity=None, call=None, scenarios=None):
    return {**example, "bond": {**example["bond"], "conversionRatio": ratio, "coupons": list(coupons),
                                "maturityYears": maturity or example["bond"]["maturityYears"], "call": call, "put": None},
            "market": {**example["market"], "spot": spot, "marketPrice": None}, "model": {**example["model"], "steps": steps},
            "scenarios": scenarios if scenarios is not None else [
                {"id": "stationary", "stockMove": "0", "spreadShiftBps": "0", "elapsedYears": "0"},
            ]}


def discounted_debt(config, elapsed=D(0)):
    bond, market = config["bond"], config["market"]
    discount_rate = D(market["riskFreeRate"]) + D(market["creditSpread"])
    payments = [(D(bond["maturityYears"]), D(bond["face"]))]
    payments.extend((D(coupon["timeYears"]), D(coupon["amount"])) for coupon in bond["coupons"])
    return sum(amount * (-(due - elapsed) * discount_rate).exp() for due, amount in payments if due > elapsed)


def coupon_free_lattice(config, spot, spread, elapsed):
    """Independent Decimal reference for the coupon-free, no-call/no-put cohort."""
    bond, market = config["bond"], config["market"]
    term = D(bond["maturityYears"]) - elapsed
    ratio, face = D(bond["conversionRatio"]), D(bond["face"])
    rate, vol, dividend = (D(market[k]) for k in ("riskFreeRate", "volatility", "dividendYield"))

    def lattice(n):
        dt = term / n
        u = (vol * dt.sqrt()).exp()
        down = 1 / u
        p = (((rate - dividend) * dt).exp() - down) / (u - down)
        discount_stock = (-rate * dt).exp()
        discount_cash = (-(rate + spread) * dt).exp()
        forward = [u**k for k in range(-n, n + 1)]

        def equity_exercise(step, idx):
            return ratio * spot * forward[n + 2 * idx - step]

        cells = [(payoff, D(0)) if payoff >= face else (D(0), face)
                 for payoff in (equity_exercise(n, j) for j in range(n + 1))]
        levels = {}
        for step in range(n - 1, -1, -1):
            parent = []
            for j, ((down_e, down_d), (up_e, up_d)) in enumerate(zip(cells[:-1], cells[1:], strict=True)):
                stock = discount_stock * (down_e + p * (up_e - down_e))
                cash = discount_cash * (down_d + p * (up_d - down_d))
                convert = equity_exercise(step, j)
                parent.append((convert, D(0)) if convert >= stock + cash else (stock, cash))
            cells = parent
            if step in (1, 2):
                levels[step] = [e + d for e, d in cells]
        low, high = levels[1]
        d_spot = spot * (u - down)
        bottom, middle, top = levels[2]
        d_low, d_high = spot * (1 - down**2), spot * (u**2 - 1)
        gamma = ((top - middle) / d_high - (middle - bottom) / d_low) / ((d_low + d_high) / 2)
        equity, debt = cells[0]
        return {"value": equity + debt, "equity": equity, "debt": debt, "delta": (high - low) / d_spot, "gamma": gamma}

    first = lattice(config["model"]["steps"])
    second = lattice(config["model"]["steps"] + 1)
    return {key: (value + second[key]) / 2 for key, value in first.items()}


def mismatch(expected, observed):
    return sorted(key for key, value in expected.items()
                  if not math.isclose(float(value), observed[key], rel_tol=0, abs_tol=TOLERANCE))


def debt_limit(example, observe):
    actual = observe(example)
    expected = {"value": discounted_debt(example), "debtComponent": discounted_debt(example),
                "equityComponent": 0, "deltaSharesPerBond": 0}
    observed = {"value": actual["value"], "debtComponent": actual["debtComponent"],
                "equityComponent": actual["equityComponent"], "deltaSharesPerBond": actual["checks"]["treeDelta"]}
    errors = mismatch(expected, observed)
    if actual["hedgeRatioShares"] is not None:
        errors.append("normalizedHedgeUnavailable")
    return {"observed": observed, "closedFormValue": float(expected["value"]), "mismatches": errors}


def conversion_limit(protocol, example, observe):
    spec = protocol["conversionLimit"]
    config = note(example, ratio=spec["conversionRatio"], spot=spec["spot"], steps=spec["steps"])
    actual = observe(config)
    ratio, spot = D(spec["conversionRatio"]), D(spec["spot"])
    vol = D(config["market"]["volatility"])
    lowest_parity = ratio * spot * (-vol * (D(config["bond"]["maturityYears"]) * (spec["steps"] + 1)).sqrt()).exp()
    expected = {"value": ratio * spot, "deltaSharesPerBond": ratio, "debtComponent": 0, "normalizedHedgeDiagnostic": 1}
    observed = {"value": actual["value"], "deltaSharesPerBond": actual["checks"]["treeDelta"],
                "debtComponent": actual["debtComponent"], "normalizedHedgeDiagnostic": actual["hedgeRatioShares"]}
    errors = mismatch(expected, observed)
    if lowest_parity <= D(config["bond"]["face"]):
        errors.append("notAllTerminalNodesConvert")
    return {"observed": observed, "closedFormValue": float(expected["value"]),
            "lowestTerminalConversionValue": float(lowest_parity), "mismatches": errors}


def smooth_audit(protocol, example, observe):
    settings = protocol["smoothBond"]
    config = note(example, ratio=settings["conversionRatio"], spot=settings["spot"], steps=settings["steps"],
                  maturity=settings["maturityYears"], scenarios=protocol["shocks"])
    config["model"]["finiteDifferenceBump"] = settings["finiteDifferenceBump"]
    observed = observe(config)
    spot, spread = D(settings["spot"]), D(config["market"]["creditSpread"])
    shift = spot * D(settings["finiteDifferenceBump"])
    base = coupon_free_lattice(config, spot, spread, D(0))
    down = coupon_free_lattice(config, spot - shift, spread, D(0))
    up = coupon_free_lattice(config, spot + shift, spread, D(0))
    hedge_expected = {"treeDelta": base["delta"], "treeGamma": base["gamma"],
                      "finiteDifferenceDelta": (up["value"] - down["value"]) / (2 * shift),
                      "finiteDifferenceGamma": (up["delta"] - down["delta"]) / (2 * shift)}
    checks = {key: observed["checks"][key] for key in hedge_expected}
    errors = mismatch(hedge_expected, checks)
    if abs(checks["treeDelta"] - checks["finiteDifferenceDelta"]) > 0.10:
        errors.append("smoothDeltaCrossCheck")
    reference_errors = mismatch({"value": base["value"], "equityComponent": base["equity"], "debtComponent": base["debt"]}, observed)
    funding = protocol["funding"]
    repo, borrow = D(funding["annualBondFinancingRate"]), D(funding["annualStockBorrowRate"])
    costs = -(base["value"] * D(config["hedge"]["convertibleCostBps"])
              + abs(base["delta"]) * spot * D(config["hedge"]["stockCostBps"])) / 10_000
    rows = {}
    for spec, actual in zip(config["scenarios"], observed["scenarios"], strict=True):
        elapsed = D(spec["elapsedYears"])
        new_spot = spot * (1 + D(spec["stockMove"]))
        new_spread = spread + D(spec["spreadShiftBps"]) / 10_000
        time_mark = coupon_free_lattice(config, spot, spread, elapsed)["value"]
        equity_mark = coupon_free_lattice(config, new_spot, spread, elapsed)["value"]
        final = coupon_free_lattice(config, new_spot, new_spread, elapsed)["value"]
        stock_hedge = -base["delta"] * (new_spot - spot)
        attribution = {"timeAndCoupon": time_mark - base["value"], "equityHedgeError": equity_mark - time_mark + stock_hedge,
                       "credit": final - equity_mark, "transactionCosts": costs}
        bond_financing = -base["value"] * repo * elapsed
        stock_borrow = -abs(base["delta"]) * spot * borrow * elapsed
        expected_net = sum(attribution.values()) + bond_financing + stock_borrow
        expected_direct = final - base["value"] + stock_hedge + costs + bond_financing + stock_borrow
        observed_bond_funding = -observed["value"] * float(repo) * float(elapsed)
        observed_stock_borrow = -abs(checks["treeDelta"]) * float(spot * borrow * elapsed)
        net = actual["hedgedPnlAfterCosts"] + observed_bond_funding + observed_stock_borrow
        reconciliation = mismatch(attribution, actual["decomposition"]) + mismatch({
            "convertibleValue": final, "stockHedgePnl": stock_hedge, "decompositionResidual": 0,
        }, actual)
        reconciliation += mismatch({"directLedgerNet": expected_direct, "attributedNet": expected_net},
                                   {"directLedgerNet": net, "attributedNet": net})
        if abs(expected_direct - expected_net) > D("1e-48"):
            reconciliation.append("independentAttributionDoesNotTelescope")
        rows[spec["id"]] = {"observed": actual, "conversionExposureBeforeHedge": float(equity_mark - time_mark),
                           "bondFinancing": observed_bond_funding, "stockBorrow": observed_stock_borrow,
                           "netPaperPnl": net, "referenceNetPaperPnl": float(expected_net), "mismatches": reconciliation}
    return {"openingValue": observed["value"], "observedHedge": checks,
            "referenceHedge": {key: float(value) for key, value in hedge_expected.items()},
            "valueMismatches": reference_errors, "finiteDifferenceMismatches": errors, "shocks": rows}


def boundaries(protocol, example, observe):
    call = protocol["hardCall"]
    spots, errors = [], []
    for spot in call["spots"]:
        config = note(example, ratio="2", spot=spot, steps=protocol["smoothBond"]["steps"], maturity="1",
                      call={key: call[key] for key in ("price", "fromYears")})
        observed = observe(config)["value"]
        payoff = max(D(call["price"]), 2 * D(spot))
        errors += [f"hardCall.{spot}.{key}" for key in mismatch({"value": payoff}, {"value": observed})]
        spots.append({"spot": spot, "value": observed, "expectedContractValue": float(payoff)})
    left, center, right = spots
    left_slope = (center["value"] - left["value"]) / float(D(center["spot"]) - D(left["spot"]))
    right_slope = (right["value"] - center["value"]) / float(D(right["spot"]) - D(center["spot"]))
    errors += mismatch({"leftSlope": 0, "rightSlope": 2}, {"leftSlope": left_slope, "rightSlope": right_slope})

    coupon = protocol["couponProbe"]
    scenarios = [{"id": f"coupon-{i}", "stockMove": "0", "spreadShiftBps": "0", "elapsedYears": elapsed}
                 for i, elapsed in enumerate(coupon["elapsedYears"])]
    config = note(example, ratio="0", spot=example["market"]["spot"], steps=protocol["smoothBond"]["steps"],
                  maturity=coupon["maturityYears"], coupons=[{"timeYears": coupon["couponTimeYears"], "amount": coupon["couponAmount"]}],
                  scenarios=scenarios)
    observed = observe(config)
    time_rows = []
    for elapsed, actual in zip(coupon["elapsedYears"], observed["scenarios"], strict=True):
        paid = D(coupon["couponAmount"]) if D(elapsed) >= D(coupon["couponTimeYears"]) else D(0)
        pv = discounted_debt(config, D(elapsed))
        errors += [f"coupon.{elapsed}.{key}" for key in mismatch(
            {"mark": pv, "cashAdjusted": pv + paid},
            {"mark": actual["convertibleValue"], "cashAdjusted": observed["value"] + actual["hedgedPnlBeforeCosts"]},
        )]
        time_rows.append({"elapsedYears": elapsed, "mark": actual["convertibleValue"], "paidCoupon": float(paid),
                          "cashAdjusted": observed["value"] + actual["hedgedPnlBeforeCosts"], "referenceMark": float(pv)})
    pre, at, _ = time_rows
    drop = pre["mark"] - at["mark"]
    adjusted_gap = abs(at["cashAdjusted"] - pre["cashAdjusted"])
    if not 4.99 <= drop <= 5.01 or adjusted_gap >= 0.01:
        errors.append("couponCashContinuity")
    return {"hardCall": {"probes": spots, "leftSlope": left_slope, "rightSlope": right_slope, "throughBarrierHedge": None},
            "coupon": {"probes": time_rows, "markDropAtCoupon": drop, "cashAdjustedGap": adjusted_gap, "throughEventGamma": None},
            "mismatches": errors}


def unsupported(protocol, example, input_schema):
    rows = []
    for term in protocol["unsupportedTerms"]:
        config = {**example, "bond": {**example["bond"], term["key"]: term["value"]}}
        schema_refused = any(error.validator == "additionalProperties" and list(error.absolute_path) == ["bond"]
                             for error in input_schema.iter_errors(config))
        try:
            convertible_arb(config)
        except NumericalError as error:
            if not schema_refused or error.code != "INPUT_FIELDS":
                raise ValueError("unexpected refusal for unsupported contractual feature") from error
            rows.append({"term": term["key"], "status": "unresolved_unsupported_term", "schemaRefused": True,
                         "runtimeError": error.code, "value": None, "hedgeSharesPerBond": None, "netPaperPnl": None})
        else:
            raise ValueError("unsupported contractual feature was accepted")
    return rows


def report(protocol):
    from jsonschema import Draft202012Validator

    declaration = json.loads(DECLARATION.read_bytes())
    example = json.loads(EXAMPLE.read_bytes())["input"]
    input_schema, output_schema = (Draft202012Validator(declaration[f"{key}Schema"]) for key in ("input", "output"))

    def observe(config):
        input_schema.validate(config)
        result = convertible_arb(config)
        output_schema.validate(result)
        if result["modelVersion"] != protocol["producer"]["version"]:
            raise ValueError("unexpected convertible producer version")
        return result

    with localcontext() as context:
        context.prec = 60
        limits = {"straightDebt": debt_limit(example, observe), "deepConversion": conversion_limit(protocol, example, observe)}
        smooth = smooth_audit(protocol, example, observe)
        barriers = boundaries(protocol, example, observe)
        refusals = unsupported(protocol, example, input_schema)
    measured = {"closedFormLimits": len(limits), "shockRows": len(smooth["shocks"]),
                "hardCallSpots": len(barriers["hardCall"]["probes"]), "couponTimes": len(barriers["coupon"]["probes"]),
                "unresolvedUnsupportedTerms": len(refusals),
                "limitMismatches": sum(len(row["mismatches"]) for row in limits.values()),
                "finiteDifferenceMismatches": len(smooth["finiteDifferenceMismatches"]),
                "boundaryMismatches": len(barriers["mismatches"]),
                "paperPnlMismatches": len(smooth["valueMismatches"]) + sum(len(row["mismatches"]) for row in smooth["shocks"].values())}
    criteria = {key: "passed" if measured[key] == value else "failed" for key, value in protocol["criteria"].items()}
    return {"studyId": protocol["studyId"], "attemptId": protocol["attemptId"], "registrationCommit": REGISTRATION,
            "protocolSha256": PROTOCOL_SHA256, "declarationSha256": protocol["producer"]["declarationSha256"],
            "dataClass": protocol["dataClass"], "empiricalStatus": "not_run", "unmeasured": protocol["unmeasured"],
            "status": "failed" if "failed" in criteria.values() else "passed", "measured": measured,
            "criterionOutcomes": criteria, "limits": limits, "smoothAndShocks": smooth, "boundaries": barriers,
            "unsupportedTerms": refusals}


def matches(observed, retained):
    if type(observed) is not type(retained):
        return False
    if isinstance(observed, dict):
        return observed.keys() == retained.keys() and all(matches(value, retained[key]) for key, value in observed.items())
    if isinstance(observed, list):
        return len(observed) == len(retained) and all(matches(a, b) for a, b in zip(observed, retained))
    if isinstance(observed, float):
        return math.isclose(observed, retained, abs_tol=TOLERANCE, rel_tol=0)
    return observed == retained


def verify(protocol, retained):
    reproduced = report(protocol)
    if not matches(reproduced, retained):
        raise ValueError("retained convertible stress differs from the pinned implementation or independent reference")
    return reproduced


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--out", type=Path, help="Write a new synthetic result")
    mode.add_argument("--verify", type=Path, help="Verify the retained result")
    args = parser.parse_args()
    protocol = load_protocol()
    if args.verify:
        observed = verify(protocol, json.loads(args.verify.read_bytes()))
    else:
        if args.out.exists():
            parser.error("stress output already exists")
        observed = report(protocol)
        with args.out.open("x") as target:
            target.write(json.dumps(observed, indent=2) + "\n")
    print(json.dumps({key: observed[key] for key in ("status", "measured")}))
    return 0 if observed["status"] == "passed" else 1


if __name__ == "__main__":
    raise SystemExit(main())
