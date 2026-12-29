"""GF-M50 securitization 1.2.0: the collateral test counts the principal cash that is held on its date.

Version 1.1.0 divides the pool after the period's repayments by the notes before they receive that cash. A prepayment
then fails the test although every note is better covered. Here the numerator is the pool after the period plus the
scheduled principal, prepayments and recoveries collected in it, all of which goes to the notes on the same date.
Every other rule is that of 1.1.0, and a deal without a collateral test gives the same cash.
"""
from decimal import Decimal, localcontext
from fractions import Fraction

from . import securitization as earlier
from .cash import NumericalError, day
from .reference_common import blocked, fields, metadata, ratio
from .waterfall import largest_remainder

MODEL, VERSION = "GF-M50", "securitization-1.2.0"
YEAR = earlier.YEAR
NO_PRICE = {"status": "unavailable", "reason": "PURCHASE_PRICE_REQUIRED"}
PAID = ("interestPaidMinor", "principalPaidMinor", "arrearsPaidMinor", "writedownReimbursedMinor")


def _covered(trigger, order, notes, pool_row, dues, after_fees, losses, pool_opening):
    """numerator and denominator of one test"""
    covered = order[:order.index(trigger["trancheId"]) + 1]
    if trigger["kind"] == "overcollateralization":
        held = pool_row["scheduled"] + pool_row["prepayment"] + pool_row["recovery"]
        return pool_row["endingBalance"] + held, sum(notes[i]["balance"] for i in covered)
    if trigger["kind"] == "interest_coverage":
        return after_fees, sum(dues[i] for i in covered)
    return losses, pool_opening


def _state(trigger, numerator, denominator):
    """A value equal to the threshold passes. Without a denominator the test does not apply."""
    if denominator == 0:
        return "not_applicable"
    value = Fraction(numerator, denominator) * earlier.PPM
    failed = value > trigger["threshold"] if trigger["kind"] == "cumulative_net_loss" else value < trigger["threshold"]
    return "failed" if failed else "passed"


def _waterfall(pool, fees, reserve_terms, tranches, triggers, version):
    order = [t["id"] for t in tranches]
    coupon = {t["id"]: t["coupon"] for t in tranches}
    notes = {t["id"]: {"balance": t["balance"], **dict.fromkeys(("arrears", "interest", "principal", "writedown", "reimbursed", "days"), 0)} for t in tranches}
    cash = {i: [] for i in order}
    reserve, target = reserve_terms["opening"], reserve_terms["target"]
    sequential = version == earlier.WATERFALL
    fee_arrears = elapsed = losses = residual_total = 0
    periods = []
    for index, row in enumerate(pool["rows"]):
        elapsed += row["days"]
        losses += row["default"] - row["recovery"]
        interest, principal = row["interest"], row["scheduled"] + row["prepayment"] + row["recovery"]
        draw = deposit = release = turbo = 0
        fee_due = earlier._accrue(row["openingBalance"], fees["servicing"], row["days"]) + fees["trustee"] + fee_arrears
        dues = {i: earlier._accrue(n["balance"], coupon[i], row["days"]) + n["arrears"] for i, n in notes.items()}
        lines = {i: {"trancheId": i, "openingBalanceMinor": n["balance"], "interestDueMinor": dues[i], "interestPaidMinor": 0,
                     "principalPaidMinor": 0, "writedownMinor": 0} for i, n in notes.items()}

        tests = []
        for trigger in triggers:
            numerator, denominator = _covered(trigger, order, notes, row, dues, max(0, interest - fee_due), losses, pool["opening"])
            tests.append({"id": trigger["id"], "kind": trigger["kind"], "trancheId": trigger["trancheId"], "thresholdPpm": str(trigger["threshold"]),
                          "numeratorMinor": str(numerator), "denominatorMinor": str(denominator),
                          "ratio": earlier._ratio_or_none(numerator, denominator), "state": _state(trigger, numerator, denominator)})
        # The most senior failed test cuts off the interest of every tranche below it. Of two on one tranche the id
        # decides which is named, so the order of the list does not matter.
        breach = min((t for t in tests if t["state"] == "failed"), key=lambda t: (order.index(t["trancheId"]), t["id"]), default=None)
        entitled = order if breach is None else order[:order.index(breach["trancheId"]) + 1]

        def supported(due, funds):
            """pay from the interest collected, then from the reserve"""
            nonlocal reserve, draw
            paid = min(due, funds)
            take = min(reserve, due - paid)
            reserve, draw = reserve - take, draw + take
            return paid + take, funds - paid

        fee_paid, interest = supported(fee_due, interest)
        fee_arrears = fee_due - fee_paid
        for i in entitled:
            lines[i]["interestPaidMinor"], interest = supported(dues[i], interest)
        for i, note in notes.items():
            note["arrears"] = dues[i] - lines[i]["interestPaidMinor"]
        if breach is None:
            deposit = min(interest, target - reserve)
            reserve, interest = reserve + deposit, interest - deposit
        else:
            turbo, interest, sequential = interest, 0, True  # one failed test ends pro rata payment for good
        if index == len(pool["rows"]) - 1:
            release, reserve = reserve, 0
        principal += turbo + release

        balances = {i: n["balance"] for i, n in notes.items()}
        if not sequential and any(balances.values()):
            amount, total = min(principal, sum(balances.values())), sum(balances.values())
            balances = largest_remainder({i: Fraction(b * amount, total) for i, b in balances.items() if b}, amount)
        for i, note in notes.items():
            paid = min(balances.get(i, 0), principal)
            principal -= paid
            note["balance"] -= paid
            note["principal"] += paid
            note["days"] += paid * elapsed
            lines[i]["principalPaidMinor"] = paid
        left = interest + principal
        for i, note in notes.items():
            paid = min(note["arrears"], left)
            left -= paid
            note["arrears"] -= paid
            lines[i]["arrearsPaidMinor"] = paid
            note["interest"] += lines[i]["interestPaidMinor"] + paid
        for i, note in notes.items():
            paid = min(note["writedown"] - note["reimbursed"], left)
            left -= paid
            note["reimbursed"] += paid
            note["days"] += paid * elapsed
            lines[i]["writedownReimbursedMinor"] = paid
        residual_total += left

        uncovered = max(0, sum(n["balance"] for n in notes.values()) - row["endingBalance"])
        for i in reversed(order):
            loss = min(uncovered, notes[i]["balance"])
            uncovered -= loss
            notes[i]["balance"] -= loss
            notes[i]["writedown"] += loss
            lines[i]["writedownMinor"] = loss
        received = {i: sum(lines[i][k] for k in PAID) for i in order}
        if row["interest"] + row["scheduled"] + row["prepayment"] + row["recovery"] + draw + release != fee_paid + deposit + left + sum(received.values()):
            raise NumericalError("WATERFALL_CONSERVATION", f"periods[{index}]")
        senior = 0
        for i, note in notes.items():
            senior += note["balance"]
            cash[i].append((row["date"], received[i]))
            lines[i].update(closingBalanceMinor=note["balance"], interestArrearsMinor=note["arrears"],
                            creditEnhancement=earlier._ratio_or_none(row["endingBalance"] + reserve - senior, row["endingBalance"]))
        periods.append({
            "index": index, "date": row["date"], "days": row["days"], "principalMode": "sequential" if sequential else "pro_rata",
            "pool": {k: str(row[v]) for k, v in (("openingBalanceMinor", "openingBalance"), ("endingBalanceMinor", "endingBalance"), ("interestMinor", "interest"),
                     ("scheduledPrincipalMinor", "scheduled"), ("prepaymentMinor", "prepayment"), ("defaultMinor", "default"), ("recoveryMinor", "recovery"))},
            "feesDueMinor": str(fee_due), "feesPaidMinor": str(fee_paid), "feeArrearsMinor": str(fee_arrears), "triggerTests": tests,
            "diversion": None if breach is None else {"cause": breach["id"], "trancheId": breach["trancheId"], "divertedToPrincipalMinor": str(turbo)},
            "reserve": {"drawMinor": str(draw), "depositMinor": str(deposit), "releaseMinor": str(release), "closingMinor": str(reserve)},
            "tranches": [{k: str(v) if k.endswith("Minor") else v for k, v in lines[i].items()} for i in order],
            "residualMinor": str(left), "conservationResidualMinor": "0",
        })
    summary = []
    for t in tranches:
        note = notes[t["id"]]
        repaid = note["principal"] + note["reimbursed"]
        summary.append({
            "trancheId": t["id"], "promisedCouponPpmAnnual": str(t["coupon"]), "openingBalanceMinor": str(t["balance"]),
            "interestPaidMinor": str(note["interest"]), "principalPaidMinor": str(note["principal"]), "writedownMinor": str(note["writedown"]),
            "closingBalanceMinor": str(note["balance"]), "interestShortfallMinor": str(note["arrears"]), "writedownReimbursedMinor": str(note["reimbursed"]),
            "principalShortfallMinor": str(t["balance"] - repaid),
            "weightedAverageLifeYears": ratio(Fraction(note["days"], repaid * YEAR)) if repaid else None,
            "cashMultiple": earlier._ratio_or_none(note["interest"] + repaid, t["balance"]), "realisedYield": dict(NO_PRICE),
        })
    first = next((p for p in periods if p["diversion"]), None)
    return {"periods": periods, "tranches": summary, "residualTotalMinor": str(residual_total),
            "firstDiversion": None if first is None else {"date": first["date"], "cause": first["diversion"]["cause"]},
            "feeArrearsMinor": str(fee_arrears), "_cash": cash}


def _reproduces(rate, price, settled, receipts):
    """whether the receipts, discounted at the reported binary rate, give the price to one part in a billion"""
    with localcontext() as context:
        context.prec = 50
        growth = 1 + Decimal(rate)
        worth = sum(value * growth ** (-Decimal((day(when, "date") - settled).days) / YEAR) for when, value in receipts if value) if growth > 0 else 0
        return abs(worth - price) <= Decimal(price) / 10 ** 9


def model_securitization(c):
    fields(c, earlier.DEAL_FIELDS + " pool" + (" investorPricing" if isinstance(c, dict) and "investorPricing" in c else ""), "securitization")
    meta = metadata(c, MODEL, VERSION)
    if c["requestedAssurance"] == "proof_required":
        return blocked(meta)
    earlier._check_currency(c)
    closing, fees, reserve, tranches, triggers = earlier._deal(c)
    kinds = {"explicit_schedule": earlier._pool_explicit, "constant_rate_projection": earlier._pool_projection}
    if not isinstance(c["pool"], dict) or c["pool"].get("kind") not in kinds:
        raise NumericalError("POOL_KIND", "pool.kind")
    pool = kinds[c["pool"]["kind"]](c["pool"], closing)
    if sum(t["balance"] for t in tranches) > pool["opening"]:
        raise NumericalError("NOTES_EXCEED_COLLATERAL", "tranches")
    result = _waterfall(pool, fees, reserve, tranches, triggers, c["waterfallVersion"])
    receipts = result["_cash"]
    earlier._realised_yields(c, closing, tranches, result)
    for row in result["tranches"]:
        found = row["realisedYield"]
        # Close to a total loss within days, a yearly rate is so near -1 that a binary number cannot hold it.
        if found["status"] == "unique" and not _reproduces(found["annualRate"], int(found["purchasePriceMinor"]), day(c["investorPricing"]["settlementDate"], "settlementDate"), receipts[row["trancheId"]]):
            row["realisedYield"] = {"status": "inconclusive", "reason": "rate_too_close_to_total_loss", "annualRate": None,
                                    "purchasePriceMinor": found["purchasePriceMinor"], "basis": found["basis"]}
    result.pop("_cash", None)
    return {**meta, "computationStatus": "computed", "currency": c["currency"], "minorDigits": c["minorDigits"],
            "waterfallVersion": c["waterfallVersion"], "dayCountConvention": earlier.DAY_COUNT, "poolModel": c["pool"]["kind"],
            "poolAssumptionStatus": "caller_supplied_not_fitted",
            "poolSummary": {"openingBalanceMinor": str(pool["opening"]), "endingBalanceMinor": str(pool["rows"][-1]["endingBalance"]),
                            "recoveredDefaultsMinor": str(pool["recoveredDefaults"]), "unrecoveredDefaultsMinor": str(pool["unrecoveredDefaults"]),
                            "recoveriesBeyondHorizonMinor": str(pool["recoveriesBeyondHorizon"])},
            **result,
            "limitations": ["Loss and timing are conditional on the supplied pool path and this waterfall version.",
                            "Excess interest that no failed test holds back leaves the deal before a loss of the same date is written down.",
                            "Promised coupon is not realised yield; no price or default model is fitted."]}
