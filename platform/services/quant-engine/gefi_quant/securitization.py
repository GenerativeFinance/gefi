"""GF-M50 versioned sequential-pay securitisation waterfall; exact minor units.

Pool behaviour is either an explicit, validated collection schedule or a
deterministic constant-rate projection. Neither is a fitted credit model.
"""

from __future__ import annotations

from datetime import timedelta
from fractions import Fraction

from .cash import NumericalError, checked, day, round_even
from .dated_returns import dated_irr
from .waterfall import largest_remainder
from .reference_common import blocked, fields, identity, integer, metadata, nonnegative, ratio

MODEL, VERSION = "GF-M50", "securitization-1.1.0"
WATERFALL = "sequential_pay_oc_ic_turbo_v1"
PRO_RATA = "pro_rata_until_trigger_v1"
VERSIONS = (WATERFALL, PRO_RATA)
TRIGGER_KINDS = ("overcollateralization", "interest_coverage", "cumulative_net_loss")
DAY_COUNT = "actual_365_fixed"
PPM, YEAR = 1_000_000, 365


def _accrue(balance: int, rate_ppm: int, days: int) -> int:
    return checked(round_even(balance * rate_ppm * days, YEAR * PPM), "accrual")


def _share(value: int, rate_ppm: int) -> int:
    return checked(round_even(value * rate_ppm, PPM), "share")


def _ratio_or_none(numerator, denominator):
    return None if denominator == 0 else ratio(Fraction(numerator, denominator))


def _pool_explicit(pool: dict, closing) -> dict:
    fields(pool, "kind openingBalanceMinor periods", "pool")
    balance = nonnegative(pool["openingBalanceMinor"], "openingBalanceMinor")
    if not isinstance(pool["periods"], list) or not 1 <= len(pool["periods"]) <= 480:
        raise NumericalError("PERIOD_LIMIT", "pool.periods")
    previous, defaults, recovered, rows = closing, [], [], []
    for index, row in enumerate(pool["periods"]):
        fields(row, "date interestMinor scheduledPrincipalMinor prepaymentMinor defaultMinor recoveries", "pool.period")
        current = day(row["date"], "pool.period.date")
        days = (current - previous).days
        if not 1 <= days <= 366:
            raise NumericalError("PERIOD_DATE_ORDER", "pool.period.date")
        values = {k: nonnegative(row[k], k) for k in ("interestMinor", "scheduledPrincipalMinor", "prepaymentMinor", "defaultMinor")}
        reduction = values["scheduledPrincipalMinor"] + values["prepaymentMinor"] + values["defaultMinor"]
        if reduction > balance:
            raise NumericalError("POOL_BALANCE_NEGATIVE", f"pool.periods[{index}]")
        if balance == 0 and values["interestMinor"]:
            raise NumericalError("INTEREST_ON_ZERO_POOL", f"pool.periods[{index}]")
        if not isinstance(row["recoveries"], list) or len(row["recoveries"]) > 480:
            raise NumericalError("RECOVERY_LIMIT", "recoveries")
        recovery_total = 0
        for item in row["recoveries"]:
            fields(item, "defaultPeriodIndex amountMinor", "recovery")
            source = integer(item["defaultPeriodIndex"], 0, len(pool["periods"]) - 1, "defaultPeriodIndex")
            if source >= index:
                raise NumericalError("RECOVERY_BEFORE_DEFAULT", "defaultPeriodIndex")
            value = nonnegative(item["amountMinor"], "recovery.amountMinor")
            recovered[source] += value
            if recovered[source] > defaults[source]:
                raise NumericalError("DOUBLE_RECOVERY", f"pool.periods[{source}]")
            recovery_total += value
        opening = balance
        balance -= reduction
        defaults.append(values["defaultMinor"])
        recovered.append(0)
        rows.append({"date": row["date"], "days": days, "openingBalance": opening, "endingBalance": balance,
                     "interest": values["interestMinor"], "scheduled": values["scheduledPrincipalMinor"],
                     "prepayment": values["prepaymentMinor"], "default": values["defaultMinor"],
                     "recovery": recovery_total})
        previous = current
    return {"opening": nonnegative(pool["openingBalanceMinor"], "openingBalanceMinor"), "rows": rows,
            "recoveriesBeyondHorizon": 0, "unrecoveredDefaults": sum(defaults) - sum(recovered),
            "recoveredDefaults": sum(recovered)}


def _pool_projection(pool: dict, closing, stress=None) -> dict:
    fields(pool, "kind openingBalanceMinor periodCount periodDays couponPpmAnnual scheduledAmortisationPpm "
                 "prepaymentPpm defaultPpm recoveryRatePpm recoveryLagPeriods", "pool")
    balance = nonnegative(pool["openingBalanceMinor"], "openingBalanceMinor")
    n = integer(pool["periodCount"], 1, 480, "periodCount")
    days = integer(pool["periodDays"], 1, 366, "periodDays")
    coupon = integer(pool["couponPpmAnnual"], 0, PPM, "couponPpmAnnual")
    amort = integer(pool["scheduledAmortisationPpm"], 0, PPM, "scheduledAmortisationPpm")
    prepay = integer(pool["prepaymentPpm"], 0, PPM, "prepaymentPpm")
    default = integer(pool["defaultPpm"], 0, PPM, "defaultPpm")
    recovery_rate = integer(pool["recoveryRatePpm"], 0, PPM, "recoveryRatePpm")
    lag = integer(pool["recoveryLagPeriods"], 1, 120, "recoveryLagPeriods")
    if stress is not None:
        default = min(PPM, _share(default, stress["defaultMultiplierPpm"]))
        prepay = min(PPM, _share(prepay, stress["prepaymentMultiplierPpm"]))
        recovery_rate = stress["recoveryRatePpm"]
    rows, pending = [], [0] * (n + lag + 1)
    for index in range(n):
        opening = balance
        lost = _share(opening, default)
        performing = opening - lost
        interest = _accrue(performing, coupon, days)
        scheduled = _share(performing, amort)
        prepaid = _share(performing - scheduled, prepay)
        pending[index + lag] += _share(lost, recovery_rate)
        balance = performing - scheduled - prepaid
        rows.append({"date": (closing + timedelta(days=days * (index + 1))).isoformat(), "days": days,
                     "openingBalance": opening, "endingBalance": balance, "interest": interest,
                     "scheduled": scheduled, "prepayment": prepaid, "default": lost, "recovery": pending[index]})
    total_default = sum(r["default"] for r in rows)
    recovered = sum(r["recovery"] for r in rows)
    beyond = sum(pending[n:])
    return {"opening": nonnegative(pool["openingBalanceMinor"], "openingBalanceMinor"), "rows": rows,
            "recoveriesBeyondHorizon": beyond, "unrecoveredDefaults": total_default - recovered,
            "recoveredDefaults": recovered}


def _deal(c: dict):
    if c["waterfallVersion"] not in VERSIONS or c["dayCountConvention"] != DAY_COUNT:
        raise NumericalError("UNSUPPORTED_WATERFALL_VERSION", "waterfallVersion")
    closing = day(c["closingDate"], "closingDate")
    fields(c["fees"], "servicingFeePpmAnnual trusteeFeeMinorPerPeriod", "fees")
    fees = {"servicing": integer(c["fees"]["servicingFeePpmAnnual"], 0, 100_000, "servicingFeePpmAnnual"),
            "trustee": nonnegative(c["fees"]["trusteeFeeMinorPerPeriod"], "trusteeFeeMinorPerPeriod")}
    fields(c["reserve"], "openingMinor targetMinor", "reserve")
    reserve = {"opening": nonnegative(c["reserve"]["openingMinor"], "reserve.openingMinor"),
               "target": nonnegative(c["reserve"]["targetMinor"], "reserve.targetMinor")}
    if reserve["opening"] > reserve["target"]:
        raise NumericalError("RESERVE_ABOVE_TARGET", "reserve")
    if not isinstance(c["tranches"], list) or not 1 <= len(c["tranches"]) <= 12:
        raise NumericalError("TRANCHE_LIMIT", "tranches")
    tranches, seen = [], set()
    for row in c["tranches"]:
        fields(row, "id priority openingBalanceMinor couponPpmAnnual", "tranche")
        tid = identity(row["id"], "tranche.id")
        if tid in seen:
            raise NumericalError("DUPLICATE_TRANCHE", tid)
        seen.add(tid)
        tranches.append({"id": tid, "priority": integer(row["priority"], 1, 100, "priority"),
                         "balance": nonnegative(row["openingBalanceMinor"], "tranche.openingBalanceMinor"),
                         "coupon": integer(row["couponPpmAnnual"], 0, PPM, "couponPpmAnnual")})
    if len({t["priority"] for t in tranches}) != len(tranches):
        raise NumericalError("PAYMENT_PRIORITY_AMBIGUOUS", "tranches.priority")
    tranches.sort(key=lambda t: t["priority"])
    if not isinstance(c["triggers"], list) or len(c["triggers"]) > 24:
        raise NumericalError("TRIGGER_LIMIT", "triggers")
    triggers, ids = [], set()
    for row in c["triggers"]:
        fields(row, "id kind trancheId thresholdPpm", "trigger")
        gid = identity(row["id"], "trigger.id")
        if gid in ids or row["kind"] not in TRIGGER_KINDS or row["trancheId"] not in seen:
            raise NumericalError("TRIGGER_TERMS", gid)
        ids.add(gid)
        triggers.append({"id": gid, "kind": row["kind"], "trancheId": row["trancheId"],
                         "threshold": integer(row["thresholdPpm"], 1, 10 * PPM, "thresholdPpm")})
    return closing, fees, reserve, tranches, triggers


def _waterfall(pool: dict, fees: dict, reserve_terms: dict, tranches: list, triggers: list,
               version: str = WATERFALL) -> dict:
    state = {t["id"]: {"balance": t["balance"], "arrears": 0, "interestPaid": 0, "principalPaid": 0,
                       "writedown": 0, "reimbursed": 0, "weightedPrincipalDays": 0} for t in tranches}
    order = [t["id"] for t in tranches]
    rank = {tid: i for i, tid in enumerate(order)}
    reserve, fee_arrears, elapsed, periods = reserve_terms["opening"], 0, 0, []
    residual_total, last = 0, len(pool["rows"]) - 1
    cash = {tid: [] for tid in order}
    locked, cumulative_default, cumulative_recovery = version == WATERFALL, 0, 0
    for index, p in enumerate(pool["rows"]):
        cumulative_default += p["default"]
        cumulative_recovery += p["recovery"]
        elapsed += p["days"]
        start = {tid: state[tid]["balance"] for tid in order}
        interest_funds = p["interest"]
        principal_funds = p["scheduled"] + p["prepayment"] + p["recovery"]
        inflow = interest_funds + principal_funds
        draw = release = deposit = 0
        fee_due = _accrue(p["openingBalance"], fees["servicing"], p["days"]) + fees["trustee"] + fee_arrears
        tranche_due = {tid: _accrue(start[tid], next(t["coupon"] for t in tranches if t["id"] == tid), p["days"])
                       + state[tid]["arrears"] for tid in order}
        tests, breach = [], None
        after_fees = max(0, interest_funds - fee_due)
        for g in triggers:
            senior = [tid for tid in order if rank[tid] <= rank[g["trancheId"]]]
            if g["kind"] == "overcollateralization":
                num, den = p["endingBalance"], sum(start[tid] for tid in senior)
            elif g["kind"] == "interest_coverage":
                num, den = after_fees, sum(tranche_due[tid] for tid in senior)
            else:
                num, den = cumulative_default - cumulative_recovery, pool["opening"]
            # No covered notes or no interest due: the test is not applicable, never passed by division.
            applicable = den > 0
            if g["kind"] == "cumulative_net_loss":  # a loss trigger fails ABOVE its threshold
                failed = applicable and Fraction(num, den) * PPM > g["threshold"]
            else:
                failed = applicable and Fraction(num, den) * PPM < g["threshold"]
            tests.append({"id": g["id"], "kind": g["kind"], "trancheId": g["trancheId"], "thresholdPpm": str(g["threshold"]),
                          "numeratorMinor": str(num), "denominatorMinor": str(den),
                          "ratio": _ratio_or_none(num, den), "state": "failed" if failed else "passed" if applicable else "not_applicable"})
            if failed and (breach is None or rank[g["trancheId"]] < rank[breach["trancheId"]]):
                breach = g

        def pay(due, funds):
            paid = min(due, funds)
            return paid, funds - paid

        fee_paid, interest_funds = pay(fee_due, interest_funds)
        if fee_paid < fee_due:
            take = min(reserve, fee_due - fee_paid)
            reserve, draw, fee_paid = reserve - take, draw + take, fee_paid + take
        fee_arrears = fee_due - fee_paid
        cut = len(order) if breach is None else rank[breach["trancheId"]] + 1
        rows = {tid: {"trancheId": tid, "openingBalanceMinor": str(start[tid]), "interestDueMinor": str(tranche_due[tid]),
                      "interestPaidMinor": "0", "principalPaidMinor": "0", "writedownMinor": "0"} for tid in order}
        for tid in order:
            if rank[tid] >= cut:
                continue  # junior interest diverted by the most senior failed test; due amount carries forward.
            paid, interest_funds = pay(tranche_due[tid], interest_funds)
            if paid < tranche_due[tid]:
                take = min(reserve, tranche_due[tid] - paid)
                reserve, draw, paid = reserve - take, draw + take, paid + take
            state[tid]["interestPaid"] += paid
            rows[tid]["interestPaidMinor"] = str(paid)
        for tid in order:
            state[tid]["arrears"] = tranche_due[tid] - int(rows[tid]["interestPaidMinor"])
        turbo = 0
        if breach is not None:
            turbo, interest_funds = interest_funds, 0
        else:
            deposit = min(interest_funds, reserve_terms["target"] - reserve)
            reserve, interest_funds = reserve + deposit, interest_funds - deposit
        if index == last:
            release, reserve = reserve, 0
        principal_funds += turbo + release
        if breach is not None:
            locked = True  # pro-rata principal switches to sequential permanently on any failed test
        mode = "sequential" if locked else "pro_rata"
        if not locked:
            outstanding = {tid: state[tid]["balance"] for tid in order if state[tid]["balance"]}
            total = sum(outstanding.values())
            amount = min(principal_funds, total)
            shares = {} if not total else largest_remainder(
                {tid: Fraction(b * amount, total) for tid, b in outstanding.items()}, amount)
        for tid in order:
            due = state[tid]["balance"] if locked else shares.get(tid, 0)
            paid, principal_funds = pay(due, principal_funds)
            state[tid]["balance"] -= paid
            state[tid]["principalPaid"] += paid
            state[tid]["weightedPrincipalDays"] += paid * elapsed
            rows[tid]["principalPaidMinor"] = str(paid)
        leftover = interest_funds + principal_funds
        for tid in order:  # unpaid interest arrears, then written-down principal, by priority
            paid, leftover = pay(state[tid]["arrears"], leftover)
            state[tid]["arrears"] -= paid
            state[tid]["interestPaid"] += paid
            rows[tid]["arrearsPaidMinor"] = str(paid)
        for tid in order:
            paid, leftover = pay(state[tid]["writedown"] - state[tid]["reimbursed"], leftover)
            state[tid]["reimbursed"] += paid
            state[tid]["weightedPrincipalDays"] += paid * elapsed
            rows[tid]["writedownReimbursedMinor"] = str(paid)
        residual = leftover
        residual_total += residual
        for tid in order:
            received = sum(int(rows[tid][k]) for k in ("interestPaidMinor", "principalPaidMinor",
                                                        "arrearsPaidMinor", "writedownReimbursedMinor"))
            cash[tid].append((p["date"], received))
        excess = sum(state[tid]["balance"] for tid in order) - p["endingBalance"]
        for tid in reversed(order):
            if excess <= 0:
                break
            loss = min(excess, state[tid]["balance"])
            state[tid]["balance"] -= loss
            state[tid]["writedown"] += loss
            rows[tid]["writedownMinor"] = str(loss)
            excess -= loss
        outflow = (fee_paid + deposit + residual + sum(
            int(rows[t][k]) for t in order
            for k in ("interestPaidMinor", "principalPaidMinor", "arrearsPaidMinor", "writedownReimbursedMinor")))
        conservation = inflow + draw + release - outflow
        if conservation != 0 or not 0 <= reserve <= reserve_terms["target"]:
            raise NumericalError("WATERFALL_CONSERVATION", f"periods[{index}]")
        cumulative = 0
        for tid in order:
            cumulative += state[tid]["balance"]
            rows[tid]["closingBalanceMinor"] = str(state[tid]["balance"])
            rows[tid]["interestArrearsMinor"] = str(state[tid]["arrears"])
            rows[tid]["creditEnhancement"] = _ratio_or_none(p["endingBalance"] + reserve - cumulative, p["endingBalance"])
        periods.append({
            "index": index, "date": p["date"], "days": p["days"], "principalMode": mode,
            "pool": {k: str(p[v]) for k, v in (("openingBalanceMinor", "openingBalance"), ("endingBalanceMinor", "endingBalance"),
                     ("interestMinor", "interest"), ("scheduledPrincipalMinor", "scheduled"), ("prepaymentMinor", "prepayment"),
                     ("defaultMinor", "default"), ("recoveryMinor", "recovery"))},
            "feesDueMinor": str(fee_due), "feesPaidMinor": str(fee_paid), "feeArrearsMinor": str(fee_arrears),
            "triggerTests": tests,
            "diversion": None if breach is None else {"cause": breach["id"], "trancheId": breach["trancheId"], "divertedToPrincipalMinor": str(turbo)},
            "reserve": {"drawMinor": str(draw), "depositMinor": str(deposit), "releaseMinor": str(release), "closingMinor": str(reserve)},
            "tranches": [rows[t] for t in order], "residualMinor": str(residual), "conservationResidualMinor": "0",
        })
    summary = []
    for t in tranches:
        s = state[t["id"]]
        summary.append({
            "trancheId": t["id"], "promisedCouponPpmAnnual": str(t["coupon"]), "openingBalanceMinor": str(t["balance"]),
            "interestPaidMinor": str(s["interestPaid"]), "principalPaidMinor": str(s["principalPaid"]),
            "writedownMinor": str(s["writedown"]), "closingBalanceMinor": str(s["balance"]),
            "interestShortfallMinor": str(s["arrears"]),
            "writedownReimbursedMinor": str(s["reimbursed"]),
            "principalShortfallMinor": str(t["balance"] - s["principalPaid"] - s["reimbursed"]),
            "weightedAverageLifeYears": None if s["principalPaid"] + s["reimbursed"] == 0 else ratio(
                Fraction(s["weightedPrincipalDays"], (s["principalPaid"] + s["reimbursed"]) * YEAR)),
            "cashMultiple": _ratio_or_none(s["interestPaid"] + s["principalPaid"] + s["reimbursed"], t["balance"]),
            "realisedYield": {"status": "unavailable", "reason": "PRICE_AND_DATED_IRR_POLICY_REQUIRED"},
        })
    first = next((p for p in periods if p["diversion"]), None)
    return {"periods": periods, "tranches": summary, "residualTotalMinor": str(residual_total),
            "firstDiversion": None if first is None else {"date": first["date"], "cause": first["diversion"]["cause"]},
            "feeArrearsMinor": str(fee_arrears), "_cash": cash}


def _realised_yields(c, closing, tranches, result):
    """Investor yield from a supplied price at settlement and the realised dated tranche cash."""
    pricing = c.get("investorPricing")
    if pricing is None:
        return
    fields(pricing, "settlementDate purchasePricesMinor", "investorPricing")
    settle = day(pricing["settlementDate"], "settlementDate")
    if settle < closing or not isinstance(pricing["purchasePricesMinor"], dict):
        raise NumericalError("SETTLEMENT_TERMS", "investorPricing")
    known = {t["id"] for t in tranches}
    for tid in pricing["purchasePricesMinor"]:
        if tid not in known:
            raise NumericalError("PRICE_FOR_UNKNOWN_TRANCHE", tid)
    cash = result.pop("_cash")
    for row in result["tranches"]:
        tid = row["trancheId"]
        if tid not in pricing["purchasePricesMinor"]:
            continue
        price = nonnegative(pricing["purchasePricesMinor"][tid], "purchasePriceMinor")
        if price == 0:
            raise NumericalError("POSITIVE_PRICE_REQUIRED", tid)
        flows = [(day(d, "date"), v) for d, v in cash[tid]]
        if any(d <= settle for d, v in flows if v):
            raise NumericalError("CASH_BEFORE_SETTLEMENT", tid)
        if row["closingBalanceMinor"] != "0" or row["interestShortfallMinor"] != "0":
            row["realisedYield"] = {"status": "unavailable", "reason": "OUTSTANDING_CLAIM_AT_HORIZON",
                                    "purchasePriceMinor": str(price)}
            continue
        series = {settle: -price}
        for d, v in flows:
            series[d] = series.get(d, 0) + v
        row["realisedYield"] = {**dated_irr(series), "purchasePriceMinor": str(price),
                                "basis": "realised_path_cash_not_promised_coupon"}


DEAL_FIELDS = ("currency minorDigits closingDate waterfallVersion dayCountConvention fees reserve tranches triggers "
               "requestedAssurance")


def _check_currency(c):
    from .cash import format_money
    format_money("0", c["currency"], c["minorDigits"])


def model_securitization(c: dict) -> dict:
    # investorPricing is optional and additive: v1.0 configurations remain valid unchanged.
    fields(c, DEAL_FIELDS + " pool" + (" investorPricing" if isinstance(c, dict) and "investorPricing" in c else ""),
           "securitization")
    meta = metadata(c, MODEL, VERSION)
    if c["requestedAssurance"] == "proof_required":
        return blocked(meta)
    _check_currency(c)
    closing, fees, reserve, tranches, triggers = _deal(c)
    if not isinstance(c["pool"], dict) or c["pool"].get("kind") not in ("explicit_schedule", "constant_rate_projection"):
        raise NumericalError("POOL_KIND", "pool.kind")
    pool = (_pool_explicit if c["pool"]["kind"] == "explicit_schedule" else _pool_projection)(c["pool"], closing)
    if sum(t["balance"] for t in tranches) > pool["opening"]:
        raise NumericalError("NOTES_EXCEED_COLLATERAL", "tranches")
    result = _waterfall(pool, fees, reserve, tranches, triggers, c["waterfallVersion"])
    _realised_yields(c, closing, tranches, result)
    result.pop("_cash", None)
    return {**meta, "computationStatus": "computed", "currency": c["currency"], "minorDigits": c["minorDigits"],
            "waterfallVersion": c["waterfallVersion"], "dayCountConvention": DAY_COUNT, "poolModel": c["pool"]["kind"],
            "poolAssumptionStatus": "caller_supplied_not_fitted",
            "poolSummary": {"openingBalanceMinor": str(pool["opening"]),
                            "endingBalanceMinor": str(pool["rows"][-1]["endingBalance"]),
                            "recoveredDefaultsMinor": str(pool["recoveredDefaults"]),
                            "unrecoveredDefaultsMinor": str(pool["unrecoveredDefaults"]),
                            "recoveriesBeyondHorizonMinor": str(pool["recoveriesBeyondHorizon"])},
            **result,
            "limitations": ["Loss and timing are conditional on the supplied pool path and this waterfall version.",
                            "Promised coupon is not realised yield; no price or default model is fitted.",
                            "Stress scenarios are caller-declared joint shocks, not an estimated correlation model."]}


def stress_securitization(c: dict) -> dict:
    fields(c, DEAL_FIELDS + " pool scenarios", "securitizationStress")
    meta = metadata(c, MODEL, VERSION)
    if c["requestedAssurance"] == "proof_required":
        return blocked(meta)
    _check_currency(c)
    closing, fees, reserve, tranches, triggers = _deal(c)
    if not isinstance(c["pool"], dict) or c["pool"].get("kind") != "constant_rate_projection":
        raise NumericalError("STRESS_REQUIRES_PROJECTION", "pool.kind")
    if not isinstance(c["scenarios"], list) or not 1 <= len(c["scenarios"]) <= 50:
        raise NumericalError("SCENARIO_LIMIT", "scenarios")
    rows, seen = [], set()
    for s in c["scenarios"]:
        fields(s, "id defaultMultiplierPpm prepaymentMultiplierPpm recoveryRatePpm", "scenario")
        sid = identity(s["id"], "scenario.id")
        if sid in seen:
            raise NumericalError("DUPLICATE_SCENARIO", sid)
        seen.add(sid)
        shock = {"defaultMultiplierPpm": integer(s["defaultMultiplierPpm"], 0, 100 * PPM, "defaultMultiplierPpm"),
                 "prepaymentMultiplierPpm": integer(s["prepaymentMultiplierPpm"], 0, 100 * PPM, "prepaymentMultiplierPpm"),
                 "recoveryRatePpm": integer(s["recoveryRatePpm"], 0, PPM, "recoveryRatePpm")}
        pool = _pool_projection(c["pool"], closing, shock)
        if sum(t["balance"] for t in tranches) > pool["opening"]:
            raise NumericalError("NOTES_EXCEED_COLLATERAL", "tranches")
        out = _waterfall(pool, fees, reserve, [dict(t) for t in tranches], triggers, c["waterfallVersion"])
        rows.append({"id": sid, **{k: str(v) for k, v in shock.items()}, "firstDiversion": out["firstDiversion"],
                     "tranches": [{k: t[k] for k in ("trancheId", "writedownMinor", "interestShortfallMinor",
                                                     "principalShortfallMinor", "weightedAverageLifeYears")}
                                  for t in out["tranches"]]})
    return {**meta, "computationStatus": "computed", "waterfallVersion": c["waterfallVersion"], "scenarios": rows,
            "stressInterpretation": "caller_declared_joint_shock_not_estimated_correlation"}
