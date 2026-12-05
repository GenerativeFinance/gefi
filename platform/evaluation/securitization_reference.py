"""Independent reference for GF-M50 (`securitization-1.1.0`) cash allocation, for the #162 stress study.

Written from the documented rules in `services/quant-engine/SECURITIZATION-HANDOFF.md` and the protocol
`protocols/gfm50-stress-conservation-v1.json`, NOT from the producer. It imports nothing from `gefi_quant`.
All arithmetic is exact (`int` and `Fraction`); every rounded money amount is rounded half-to-even once,
from an exact rational, in minor units.

Rules implemented (one constant-rate projection pool, one deal, both waterfall versions):
  Pool, per period on the opening balance B: default D = rhe(B * mdr), performing P = B - D,
  interest = rhe(P * coupon * days / 365), scheduled S = rhe(P * amort), prepaid = rhe((P - S) * smm),
  recovery of D (rhe(D * recoveryRate)) arrives `lag` periods later; recoveries beyond the horizon are
  not booked. Stress scales mdr and smm by declared multipliers (rhe, capped at 1) and replaces the
  recovery rate.
  Waterfall each date: interest funds pay fees due (servicing on B accrued ACT/365F + trustee + fee
  arrears), then tranche interest due (coupon on opening tranche balance + arrears) by priority, with the
  reserve covering shortfalls. Triggers are tested on the date (OC: pool ending / opening notes of the
  tested tranche and seniors; IC: interest after fees / interest due on that set; cumulative net loss:
  (cum defaults - cum recoveries) / original pool, failing strictly above its threshold; coverage tests
  fail strictly below). The most senior failed test cuts junior interest (it becomes arrears) and turbos
  remaining interest into principal; otherwise remaining interest refills the reserve to target. The
  reserve is released on the last date into principal. Principal is sequential, or for
  `pro_rata_until_trigger_v1` pro rata to outstanding balances (largest remainder, ties by tranche id)
  until the first failed test locks it sequential for good. Leftover pays arrears, then reimburses
  written-down principal, by priority; then the residual holder. Notes above the pool ending balance are
  written down junior-first.
"""
from __future__ import annotations

from datetime import date, timedelta
from fractions import Fraction

PPM, YEAR = 1_000_000, 365


def rhe(x: Fraction) -> int:
    """Round an exact rational half to even."""
    x = Fraction(x)
    fl = x.numerator // x.denominator
    rem = x - fl
    if rem > Fraction(1, 2) or (rem == Fraction(1, 2) and fl % 2 == 1):
        return fl + 1
    return fl


def apportion(weights: dict, total: int) -> dict:
    """Integers summing to `total`, proportional to `weights`: floors, then +1 by largest remainder, ties by key."""
    s = sum(weights.values())
    exact = {k: Fraction(total) * w / s for k, w in weights.items()}
    out = {k: v.numerator // v.denominator for k, v in exact.items()}
    left = total - sum(out.values())
    for k in sorted(exact, key=lambda k: (out[k] - exact[k], k))[:left]:
        out[k] += 1
    return out


def pool_path(pool: dict, closing: str, shock: dict | None = None) -> dict:
    mdr = Fraction(pool["defaultPpm"], PPM)
    smm = Fraction(pool["prepaymentPpm"], PPM)
    rr = Fraction(pool["recoveryRatePpm"], PPM)
    if shock is not None:
        mdr = min(Fraction(1), Fraction(rhe(mdr * shock["defaultMultiplierPpm"]), PPM))
        smm = min(Fraction(1), Fraction(rhe(smm * shock["prepaymentMultiplierPpm"]), PPM))
        rr = Fraction(shock["recoveryRatePpm"], PPM)
    coupon, amort = Fraction(pool["couponPpmAnnual"], PPM), Fraction(pool["scheduledAmortisationPpm"], PPM)
    n, days, lag = pool["periodCount"], pool["periodDays"], pool["recoveryLagPeriods"]
    start = date.fromisoformat(closing)
    balance, arriving, rows = pool["openingBalanceMinor"], {}, []
    for i in range(n):
        d = rhe(balance * mdr)
        perf = balance - d
        s = rhe(perf * amort)
        pre = rhe((perf - s) * smm)
        arriving[i + lag] = arriving.get(i + lag, 0) + rhe(d * rr)
        rows.append({"date": (start + timedelta(days=days * (i + 1))).isoformat(), "days": days,
                     "opening": balance, "ending": perf - s - pre, "interest": rhe(perf * coupon * days / YEAR),
                     "scheduled": s, "prepayment": pre, "default": d, "recovery": arriving.get(i, 0)})
        balance = perf - s - pre
    return {"opening": pool["openingBalanceMinor"], "rows": rows,
            "beyond": sum(v for k, v in arriving.items() if k >= n)}


def waterfall(deal: dict, path: dict) -> dict:
    tranches = sorted(deal["tranches"], key=lambda t: t["priority"])
    ids = [t["id"] for t in tranches]
    pos = {t: k for k, t in enumerate(ids)}
    coupon = {t["id"]: Fraction(t["couponPpmAnnual"], PPM) for t in tranches}
    bal = {t["id"]: t["openingBalanceMinor"] for t in tranches}
    arrears = dict.fromkeys(ids, 0)
    written, reimbursed = dict.fromkeys(ids, 0), dict.fromkeys(ids, 0)
    tot = {t: {"interest": 0, "principal": 0} for t in ids}
    reserve, target = deal["reserve"]["openingMinor"], deal["reserve"]["targetMinor"]
    servicing = Fraction(deal["fees"]["servicingFeePpmAnnual"], PPM)
    trustee = deal["fees"]["trusteeFeeMinorPerPeriod"]
    sequential = deal["waterfallVersion"] == "sequential_pay_oc_ic_turbo_v1"
    fee_arrears, cum_def, cum_rec, residual_total, periods = 0, 0, 0, 0, []
    for k, p in enumerate(path["rows"]):
        cum_def, cum_rec = cum_def + p["default"], cum_rec + p["recovery"]
        opening = dict(bal)
        ifunds, pfunds = p["interest"], p["scheduled"] + p["prepayment"] + p["recovery"]
        fee_due = rhe(p["opening"] * servicing * p["days"] / YEAR) + trustee + fee_arrears
        due = {t: rhe(opening[t] * coupon[t] * p["days"] / YEAR) + arrears[t] for t in ids}
        after_fees = max(0, ifunds - fee_due)
        tests, cut_pos, cause = [], None, None
        for g in deal["triggers"]:
            covered = ids[:pos[g["trancheId"]] + 1]
            if g["kind"] == "overcollateralization":
                num, den = p["ending"], sum(opening[t] for t in covered)
            elif g["kind"] == "interest_coverage":
                num, den = after_fees, sum(due[t] for t in covered)
            else:
                num, den = cum_def - cum_rec, path["opening"]
            if den == 0:
                state = "not_applicable"
            elif g["kind"] == "cumulative_net_loss":
                state = "failed" if Fraction(num, den) * PPM > g["thresholdPpm"] else "passed"
            else:
                state = "failed" if Fraction(num, den) * PPM < g["thresholdPpm"] else "passed"
            tests.append({"id": g["id"], "state": state, "num": num, "den": den})
            if state == "failed" and (cut_pos is None or pos[g["trancheId"]] < cut_pos):
                cut_pos, cause = pos[g["trancheId"]], g["id"]
        draw = 0
        fee_paid = min(fee_due, ifunds)
        ifunds -= fee_paid
        cover = min(reserve, fee_due - fee_paid)
        reserve, draw, fee_paid = reserve - cover, draw + cover, fee_paid + cover
        fee_arrears = fee_due - fee_paid
        row = {t: {"opening": opening[t], "interestDue": due[t], "interest": 0, "principal": 0, "arrearsPaid": 0, "reimbursed": 0,
                   "writedown": 0} for t in ids}
        for t in ids:
            if cut_pos is not None and pos[t] > cut_pos:
                continue
            paid = min(due[t], ifunds)
            ifunds -= paid
            cover = min(reserve, due[t] - paid)
            reserve, draw, paid = reserve - cover, draw + cover, paid + cover
            row[t]["interest"] = paid
        for t in ids:
            arrears[t] = due[t] - row[t]["interest"]
            tot[t]["interest"] += row[t]["interest"]
        deposit = turbo = release = 0
        if cut_pos is not None:
            turbo, ifunds = ifunds, 0
            sequential = True
        else:
            deposit = min(ifunds, target - reserve)
            reserve, ifunds = reserve + deposit, ifunds - deposit
        if k == len(path["rows"]) - 1:
            release, reserve = reserve, 0
        pfunds += turbo + release
        mode = "sequential" if sequential else "pro_rata"
        if sequential:
            alloc = {}
            for t in ids:
                alloc[t] = min(bal[t], pfunds - sum(alloc.values()))
        else:
            live = {t: bal[t] for t in ids if bal[t] > 0}
            alloc = apportion(live, min(pfunds, sum(live.values()))) if live else {}
        for t in ids:
            pay = alloc.get(t, 0)
            bal[t] -= pay
            row[t]["principal"] = pay
            tot[t]["principal"] += pay
        leftover = ifunds + pfunds - sum(alloc.values())
        for t in ids:
            pay = min(arrears[t], leftover)
            arrears[t], leftover = arrears[t] - pay, leftover - pay
            row[t]["arrearsPaid"] = pay
            tot[t]["interest"] += pay
        for t in ids:
            pay = min(written[t] - reimbursed[t], leftover)
            reimbursed[t], leftover = reimbursed[t] + pay, leftover - pay
            row[t]["reimbursed"] = pay
        residual_total += leftover
        excess = sum(bal.values()) - p["ending"]
        for t in reversed(ids):
            loss = max(0, min(excess, bal[t]))
            bal[t], written[t], excess = bal[t] - loss, written[t] + loss, excess - loss
            row[t]["writedown"] = loss
        for t in ids:
            row[t]["closing"], row[t]["arrears"] = bal[t], arrears[t]
        periods.append({"date": p["date"], "mode": mode, "pool": {x: p[x] for x in ("opening", "ending", "interest", "scheduled",
                                                                  "prepayment", "default", "recovery")},
                        "feeDue": fee_due, "feePaid": fee_paid, "feeArrears": fee_arrears, "tests": tests,
                        "diversion": None if cause is None else {"cause": cause, "amount": turbo},
                        "reserve": {"draw": draw, "deposit": deposit, "release": release, "closing": reserve},
                        "tranches": row, "residual": leftover})
    summary = {t["id"]: {"interestPaid": tot[t["id"]]["interest"], "principalPaid": tot[t["id"]]["principal"],
                         "writedown": written[t["id"]], "reimbursed": reimbursed[t["id"]],
                         "closing": bal[t["id"]], "interestShortfall": arrears[t["id"]],
                         "principalShortfall": t["openingBalanceMinor"] - tot[t["id"]]["principal"] - reimbursed[t["id"]]}
               for t in tranches}
    return {"periods": periods, "summary": summary, "residualTotal": residual_total, "feeArrears": fee_arrears,
            "beyond": path["beyond"]}


def reference(deal: dict, shock: dict | None = None) -> dict:
    return waterfall(deal, pool_path(deal["pool"], deal["closingDate"], shock))
