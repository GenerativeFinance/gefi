"""Independent high-precision recomputation of the eight non-trading financial products' key outputs (S09-T18).

Written from the producers' documented rules and input fields, NOT from their code: this module imports nothing
from ``gefi_quant`` (a test enforces it) and implements its own exact rational arithmetic (``Fraction``), its own
half-even rounding, its own periodic discounting and its own 80-digit ``Decimal`` dated-IRR root.

Every check returns rows ``{"field", "basis", "expected", "observed", "agree"}``. ``basis`` says how independent the
expected value is:

* ``inputs`` - recomputed from the pinned input alone;
* ``reported_debt`` - recomputed from the input plus the producer's reported debt-facility rows (interest due,
  mandatory principal, draws, cash paid, principal, maturity). The shared debt engine is not re-implemented here,
  so these values check the product's own arithmetic on top of the debt schedule, not the schedule itself;
* ``reported_flows`` - an IRR recomputed by this module's own root finder from the producer's reported dated cash
  flows, where those flows depend on the debt schedule.

Exact money is compared exactly (tolerance zero). IRRs are compared to the producer's reported bracket
[lowerAnnualRate, upperAnnualRate] widened by 1e-12 and to its float within 1e-9 relative.
"""
from __future__ import annotations

from datetime import date
from decimal import Decimal, localcontext
from fractions import Fraction

PPM = 1_000_000
IRR_TOLERANCE = Fraction(1, 10**12)


# ---------------------------------------------------------------- primitives

def rhe(x) -> int:
    """Round an exact rational half to even."""
    x = Fraction(x)
    floor = x.numerator // x.denominator
    rest = x - floor
    if rest > Fraction(1, 2) or (rest == Fraction(1, 2) and floor % 2):
        return floor + 1
    return floor


def frac(r):
    return None if r is None else Fraction(int(r["numerator"]), int(r["denominator"]))


def d(value: str) -> date:
    return date.fromisoformat(value)


def pv(flows, rate_ppm) -> Fraction:
    """Present value at t=0 of end-of-period flows[i] at period i, rate per period in ppm."""
    one_plus = Fraction(PPM + rate_ppm, PPM)
    total, factor = Fraction(0), Fraction(1)
    for c in flows:
        total += Fraction(c) / factor
        factor *= one_plus
    return total


def dated_root(flows: dict) -> Decimal | None:
    """ACT/365F annual IRR by bisection on log(1+r) at 80 digits; None unless exactly one sign change."""
    rows = sorted((k, v) for k, v in flows.items() if v)
    signs = [v > 0 for _, v in rows]
    if not rows or sum(a != b for a, b in zip(signs, signs[1:])) != 1:
        return None
    with localcontext() as ctx:
        ctx.prec = 80
        origin = rows[0][0]
        timed = [(Decimal((k - origin).days) / Decimal(365), Decimal(v)) for k, v in rows]

        def value(x):
            return sum(c * (-x * t).exp() for t, c in timed)

        lo, hi = Decimal(-40), Decimal(40)
        f_lo = value(lo)
        if f_lo * value(hi) > 0:
            return None
        for _ in range(400):
            mid = (lo + hi) / 2
            f_mid = value(mid)
            if (f_mid > 0) == (f_lo > 0) and f_mid != 0:
                lo, f_lo = mid, f_mid
            else:
                hi = mid
        return ((lo + hi) / 2).exp() - 1


def row(field, basis, expected, observed, agree=None):
    if agree is None:
        agree = expected == observed
    return {"field": field, "basis": basis, "expected": _show(expected), "observed": _show(observed), "agree": bool(agree)}


def _show(v):
    if isinstance(v, Fraction):
        return f"{v.numerator}/{v.denominator}" if v.denominator != 1 else str(v.numerator)
    if isinstance(v, Decimal):
        return format(v, ".30g")
    return v


def irr_row(field, flows, reported):
    """Compare this module's root with a producer IRR object ({status, annualRate, lower/upperAnnualRate})."""
    mine = dated_root(flows)
    if mine is None or reported is None or reported.get("status") != "unique":
        return row(field, "reported_flows", "no_unique_root" if mine is None else mine,
                   None if reported is None else reported.get("status"),
                   agree=(mine is None) == (reported is None or reported.get("status") != "unique"))
    lower, upper = Fraction(reported["lowerAnnualRate"]), Fraction(reported["upperAnnualRate"])
    exact = Fraction(mine)
    inside = lower - IRR_TOLERANCE <= exact <= upper + IRR_TOLERANCE
    close = abs(float(mine) - reported["annualRate"]) <= 1e-9 * max(1.0, abs(float(mine)))
    return row(field, "reported_flows", mine, reported["annualRate"], agree=inside and close)


def dated_flows(items):
    return {d(x["date"]): int(x["amountMinor"]) for x in items}


# ---------------------------------------------------------------- GF-M42 project finance

def project_cfads(p) -> int:
    return (int(p["revenueMinor"]) - int(p["cashOperatingCostMinor"]) - int(p["taxPaidMinor"])
            - int(p["workingCapitalIncreaseMinor"]) - int(p["maintenanceCapexMinor"]))


def check_project_finance(cfg: dict, out: dict, prefix="") -> list:
    rows, ran = [], out["periods"]
    project_cash, sponsor_cash = {}, {}
    coverages = []
    for i, (p, got) in enumerate(zip(cfg["periods"], ran)):
        cfads = project_cfads(p)
        rows.append(row(f"{prefix}periods[{i}].cfadsMinor", "inputs", cfads, int(got["cfadsMinor"])))
        facilities = got["debt"]["facilities"]
        service = sum(int(f["interestDueMinor"]) + int(f["mandatoryPrincipalDueMinor"]) for f in facilities)
        rows.append(row(f"{prefix}periods[{i}].debtServiceDueMinor", "reported_debt", service, int(got["debtServiceDueMinor"])))
        dscr = Fraction(cfads, service) if service else None
        rows.append(row(f"{prefix}periods[{i}].dscr", "reported_debt", dscr, frac(got["dscr"]) if got["dscr"]["status"] == "finite" else None))
        if p["phase"] == "operation" and dscr is not None:
            coverages.append(dscr)
        principal = sum(int(f["principalBeforePaymentMinor"]) for f in facilities)
        llcr = None
        if principal:
            maturity = max(d(f["maturityDate"]) for f in facilities if int(f["principalBeforePaymentMinor"]))
            future = [q for q in cfg["periods"][i:] if d(q["endExclusive"]) <= maturity]
            if future and d(future[-1]["endExclusive"]) == maturity:
                eligible = [project_cfads(q) if q["phase"] == "operation" else 0 for q in future]
                llcr = pv([0] + eligible, cfg["loanDiscountRatePpmPerPeriod"]) / principal
        rows.append(row(f"{prefix}periods[{i}].llcr", "reported_debt", llcr, frac(got["llcr"]) if got["llcr"]["status"] == "finite" else None))
        opening = int(cfg["openingCashMinor"]) if i == 0 else int(ran[i - 1]["closingCashMinor"])
        operating = cfads - int(p["constructionCapexMinor"]) + int(p["equityContributionMinor"])
        residual = (opening + operating + int(got["debt"]["drawsMinor"]) - int(got["debt"]["cashPaidMinor"])
                    - int(got["sponsorDistributionMinor"]) - int(got["closingCashMinor"]))
        rows.append(row(f"{prefix}periods[{i}].cashResidual", "reported_debt", 0, residual))
        a, b = d(p["startDate"]), d(p["endExclusive"])
        project_cash[b] = project_cash.get(b, 0) + cfads - int(p["constructionCapexMinor"])
        sponsor_cash[a] = sponsor_cash.get(a, 0) - int(p["equityContributionMinor"])
        sponsor_cash[b] = sponsor_cash.get(b, 0) + int(got["sponsorDistributionMinor"])
    rows.append(row(f"{prefix}projectCashFlows", "inputs", {k.isoformat(): v for k, v in sorted(project_cash.items())},
                    {x["date"]: int(x["amountMinor"]) for x in out["projectCashFlows"]}))
    rows.append(row(f"{prefix}sponsorCashFlows", "reported_debt", {k.isoformat(): v for k, v in sorted(sponsor_cash.items())},
                    {x["date"]: int(x["amountMinor"]) for x in out["sponsorCashFlows"]}))
    rows.append(row(f"{prefix}minimumOperationDscr", "reported_debt", min(coverages) if coverages else None,
                    frac(out["minimumOperationDscr"])))
    if out["computationStatus"] == "computed":
        rows.append(irr_row(f"{prefix}projectIrr", project_cash, out["projectIrr"]))
        rows.append(irr_row(f"{prefix}sponsorIrr", sponsor_cash, out["sponsorIrr"]))
    return rows


# ---------------------------------------------------------------- GF-M43 infrastructure

def check_infrastructure(cfg: dict, out: dict) -> list:
    completion, concession = d(cfg["completionDate"]), d(cfg["concessionEndExclusive"])
    end = d(cfg["terminationDate"]) if cfg["terminationDate"] is not None else concession
    comp, handback = int(cfg["terminationCompensationMinor"]), int(cfg["handbackCostMinor"])
    rows, kept, n = [], [], 0
    for source, x in zip(cfg["project"]["periods"], cfg["operatingDrivers"]):
        a, b = d(source["startDate"]), d(source["endExclusive"])
        if a >= end:
            continue  # dated at or after the concession end: ignored
        active = max(0, (min(b, end) - max(a, completion)).days)
        quantity = Fraction(int(x["fullPeriodUnits"]) * x["utilizationPpm"] * active, PPM * (b - a).days)
        price = int(x["tariffMinorPerUnit"])
        if x["tariffCapMinorPerUnit"] is not None:
            price = min(price, int(x["tariffCapMinorPerUnit"]))
        revenue = rhe(quantity * price)
        got = out["operatingTimeline"][n] if n < len(out["operatingTimeline"]) else {}
        rows += [row(f"timeline[{n}].activeDays", "inputs", active, got.get("activeDays")),
                 row(f"timeline[{n}].quantityExact", "inputs", quantity, frac(got.get("quantityExact"))),
                 row(f"timeline[{n}].operatingRevenueMinor", "inputs", revenue, int(got.get("operatingRevenueMinor", -1)))]
        period = dict(source, revenueMinor=str(revenue + (comp if b == end else 0)),
                      maintenanceCapexMinor=str(int(source["maintenanceCapexMinor"]) + (handback if b == end else 0)),
                      phase="operation" if active else "construction")
        kept.append(period)
        n += 1
    rows.append(row("timeline.length", "inputs", n, len(out["operatingTimeline"])))
    project = dict(cfg["project"], periods=kept)
    rows += check_project_finance(project, out["projectFinance"], prefix="projectFinance.")
    if out["projectNpvMinor"] is not None:
        flows = [0] + [project_cfads(p) - int(p["constructionCapexMinor"]) for p in kept]
        rows.append(row("projectNpvMinor", "inputs", pv(flows, cfg["discountRatePpmPerPeriod"]), frac(out["projectNpvMinor"])))
    return rows


# ---------------------------------------------------------------- GF-M44 renewable

def check_renewable(cfg: dict, out: dict) -> list:
    capacity, cod = cfg["capacityMilliMw"], d(cfg["commercialOperationDate"])
    rows, periods = [], []
    for k, (period, x) in enumerate(zip(cfg["project"]["periods"], cfg["intervals"])):
        a, b = d(period["startDate"]), d(period["endExclusive"])
        hours = max(0, (b - max(a, cod)).days * 24)
        years = a.year - cod.year - ((a.month, a.day) < (cod.month, cod.day))
        years = max(0, years)
        retain = Fraction(PPM - cfg["annualDegradationPpm"], PPM) ** years
        energy = (Fraction(capacity, 1000) * (hours - x["outageHours"]) * Fraction(x["capacityFactorPpm"], PPM)
                  * Fraction(PPM - x["curtailmentPpm"], PPM) * retain)
        share = Fraction(x["contractSharePpm"], PPM)
        price = share * int(x["contractPriceMinorPerMwh"]) + (1 - share) * int(x["merchantPriceMinorPerMwh"])
        settlement = rhe(energy * price)
        got = out["generation"][k]
        rows += [row(f"generation[{k}].activeHours", "inputs", hours, got["activeHours"]),
                 row(f"generation[{k}].completedDegradationYears", "inputs", years, got["completedDegradationYears"]),
                 row(f"generation[{k}].generationMwh", "inputs", energy, frac(got["generationMwh"])),
                 row(f"generation[{k}].blendedPriceMinorPerMwh", "inputs", price, frac(got["blendedPriceMinorPerMwh"])),
                 row(f"generation[{k}].electricitySettlementExactMinor", "inputs", energy * price, frac(got["electricitySettlementExactMinor"])),
                 row(f"generation[{k}].electricitySettlementMinor", "inputs", settlement, int(got["electricitySettlementMinor"])),
                 row(f"generation[{k}].negativeSettlementPaymentMinor", "inputs", max(0, -settlement), int(got["negativeSettlementPaymentMinor"]))]
        periods.append(dict(period, phase="operation" if hours else "construction",
                            revenueMinor=str(max(0, settlement) + int(x["realizedCreditCashMinor"])),
                            cashOperatingCostMinor=str(int(period["cashOperatingCostMinor"]) + max(0, -settlement))))
    rows += check_project_finance(dict(cfg["project"], periods=periods), out["projectFinance"], prefix="projectFinance.")
    return rows


# ---------------------------------------------------------------- GF-M45 real-estate development

def check_re_development(cfg: dict, out: dict) -> list:
    rows, contracts, total_receipts, total_cost, equity_total, flows = [], {}, 0, 0, 0, {}
    sold = {p["id"]: 0 for p in cfg["phases"]}
    for k, (period, x) in enumerate(zip(cfg["debt"]["periods"], cfg["months"])):
        a = d(period["startDate"])
        for z in x["contracts"]:
            contracts[z["id"]] = [int(z["units"]) * int(z["priceMinorPerUnit"]), 0]
            sold[z["phaseId"]] += int(z["units"])
        received = 0
        for z in x["receipts"]:
            contracts[z["contractId"]][1] += int(z["amountMinor"])
            received += int(z["amountMinor"])
        cost = int(x["landCostMinor"]) + int(x["otherCashCostsMinor"]) + sum(int(z["amountMinor"]) for z in x["phaseCosts"])
        equity = int(x["equityContributionMinor"])
        total_receipts, total_cost, equity_total = total_receipts + received, total_cost + cost, equity_total + equity
        flows[a] = flows.get(a, 0) - equity
        got = out["months"][k]
        rows += [row(f"months[{k}].collectedCashMinor", "inputs", received, int(got["collectedCashMinor"])),
                 row(f"months[{k}].cashCostMinor", "inputs", cost, int(got["cashCostMinor"])),
                 row(f"months[{k}].receivableMinor", "inputs", sum(v - c for v, c in contracts.values()), int(got["receivableMinor"]))]
    unsold = sum(int(p["units"]) for p in cfg["phases"]) - sum(sold.values())
    uncollected = sum(v - c for v, c in contracts.values())
    rows += [row("unsoldUnits", "inputs", unsold, int(out["unsoldUnits"])),
             row("uncollectedContractMinor", "inputs", uncollected, int(out["uncollectedContractMinor"])),
             row("collectionResidualMinor", "inputs", 0, int(out["collectionResidualMinor"]))]
    if out["developerProfitMinor"] is not None:
        financing = sum(int(f["interestPaidMinor"]) + int(f["feesPaidMinor"])
                        for p in out["debtSchedule"]["periods"] for f in p["facilities"])
        rows.append(row("developerProfitMinor", "reported_debt", total_receipts - total_cost - financing, int(out["developerProfitMinor"])))
        last = out["debtSchedule"]["periods"][-1]
        proceeds = max(0, int(last["closingCashMinor"]) - int(cfg["debt"]["reserveCashMinor"]))
        rows.append(row("finalDistributionMinor", "reported_debt", proceeds, int(out["finalDistributionMinor"])))
        rows.append(row("developerMoic", "reported_debt", Fraction(proceeds, equity_total) if equity_total else None, frac(out["developerMoic"])))
        end = d(last["endExclusive"])
        flows[end] = flows.get(end, 0) + proceeds
        rows.append(irr_row("developerIrr", flows, out["developerIrr"]))
    else:
        rows.append(row("realizationStatus", "inputs", "incomplete" if unsold or uncollected else "complete_or_debt",
                        out["realizationStatus"], agree=bool(unsold or uncollected) == (out["realizationStatus"] != "complete")))
    return rows


# ---------------------------------------------------------------- GF-M46 real-estate acquisition

def check_real_estate(cfg: dict, out: dict) -> list:
    purchase = int(cfg["purchasePriceMinor"])
    acquisition = purchase + int(cfg["acquisitionCostsMinor"]) + int(cfg["initialCapexMinor"])
    start = d(cfg["acquisitionDate"])
    rows, prop = [], {start: -acquisition}
    last = start
    for k, (p, got) in enumerate(zip(cfg["periods"], out["periods"])):
        gross = sum(int(x["annualRentMinor"]) for x in p["rentRoll"])
        occupied = sum(rhe(Fraction(int(x["annualRentMinor"]) * x["occupancyPpm"], PPM)) for x in p["rentRoll"])
        concessions = sum(int(x["concessionsMinor"]) for x in p["rentRoll"])
        noi = occupied - concessions + int(p["otherIncomeMinor"]) - int(p["propertyOperatingExpensesMinor"])
        service = int(got["debtServiceDueMinor"])
        rows += [row(f"periods[{k}].grossPotentialRentMinor", "inputs", gross, int(got["grossPotentialRentMinor"])),
                 row(f"periods[{k}].occupiedGrossRentMinor", "inputs", occupied, int(got["occupiedGrossRentMinor"])),
                 row(f"periods[{k}].noiMinor", "inputs", noi, int(got["noiMinor"])),
                 row(f"periods[{k}].noiOnPurchasePriceRatio", "inputs", Fraction(noi, purchase), frac(got["noiOnPurchasePriceRatio"])),
                 row(f"periods[{k}].dscr", "reported_debt", Fraction(noi, service) if service else None,
                     frac(got["dscr"]) if got["dscr"]["status"] == "finite" else None),
                 row(f"periods[{k}].breakEvenOccupancy", "reported_debt",
                     Fraction(int(p["propertyOperatingExpensesMinor"]) + service - int(p["otherIncomeMinor"]) + concessions, gross) if gross else None,
                     frac(got["noiDebtServiceBreakEvenOccupancy"]) if got["noiDebtServiceBreakEvenOccupancy"]["status"] == "finite" else None)]
        last = d(p["endExclusive"])
        prop[last] = prop.get(last, 0) + noi - int(p["capexMinor"])
    if out.get("exit") is not None:
        gross_sale = rhe(Fraction(int(cfg["exitNextYearNoiMinor"]) * PPM, cfg["exitCapRatePpm"]))
        selling = rhe(Fraction(gross_sale * cfg["sellingCostPpm"], PPM)) + int(cfg["exitFixedCostMinor"])
        net = gross_sale - selling
        rows += [row("exit.grossSaleMinor", "inputs", gross_sale, int(out["exit"]["grossSaleMinor"])),
                 row("exit.netSaleMinor", "inputs", net, int(out["exit"]["netSaleMinor"]))]
        prop[last] = prop.get(last, 0) + net
        rows.append(row("propertyCashFlows", "inputs", {k.isoformat(): v for k, v in sorted(prop.items())},
                        {x["date"]: int(x["amountMinor"]) for x in out["propertyCashFlows"]}))
        rows.append(irr_row("propertyIrr", prop, out["propertyIrr"]))
        rows.append(irr_row("investorIrr", dated_flows(out["investorCashFlows"]), out["investorIrr"]))
    return rows


# ---------------------------------------------------------------- GF-M47 lease versus buy

def check_lease_buy(cfg: dict, out: dict) -> list:
    n, term = len(cfg["periods"]), cfg["terminationPeriodIndex"]
    penalty = int(cfg["terminationFeeMinor"])
    buy = [int(cfg["purchaseCostMinor"])] + [int(p["buyMaintenanceMinor"]) for p in cfg["periods"]]
    lease = [int(cfg["leaseUpfrontMinor"]) + int(cfg["leaseDepositMinor"])]
    for i, p in enumerate(cfg["periods"], 1):
        lease.append(int(p["leasePaymentMinor"]) + int(p["leaseMaintenanceMinor"]) + int(p["replacementServiceMinor"])
                     + (penalty if i == term else 0))
    lease[term if term is not None else n] -= int(cfg["leaseDepositRefundMinor"])
    residual = int(cfg["purchaseResidualMinor"])
    buy[n] -= residual
    rate = cfg["discountRatePpmPerPeriod"]
    lease_pv, buy_pv = pv(lease, rate), pv(buy, rate)
    growth = Fraction(PPM + rate, PPM) ** n
    without = buy_pv + Fraction(residual) / growth
    diff = lease_pv - buy_pv
    rows = [row("cashFlows", "inputs", [(lv, bv) for lv, bv in zip(lease, buy)],
                [(int(x["leaseCostMinor"]), int(x["buyCostMinor"])) for x in out["cashFlows"]]),
            row("leasePresentCostExactMinor", "inputs", lease_pv, frac(out["leasePresentCostExactMinor"])),
            row("buyPresentCostExactMinor", "inputs", buy_pv, frac(out["buyPresentCostExactMinor"])),
            row("leasePresentCostMinor", "inputs", rhe(lease_pv), int(out["leasePresentCostMinor"])),
            row("buyPresentCostMinor", "inputs", rhe(buy_pv), int(out["buyPresentCostMinor"])),
            row("lowerPresentCost", "inputs", "buy" if diff > 0 else "lease" if diff < 0 else "equal", out["lowerPresentCost"]),
            row("breakEvenTerminalResidualExactMinor", "inputs", (without - lease_pv) * growth,
                frac(out["breakEvenTerminalResidualExactMinor"]))]
    for k, v in enumerate(cfg["residualScenariosMinor"]):
        rows.append(row(f"residualSensitivities[{k}].leaseMinusBuyExactMinor", "inputs",
                        lease_pv - (without - Fraction(int(v)) / growth),
                        frac(out["residualSensitivities"][k]["leaseMinusBuyExactMinor"])))
    return rows


# ---------------------------------------------------------------- GF-M50 securitization

def explicit_path(pool: dict, closing: str) -> dict:
    """Explicit collection schedule as a reference pool path (validated inputs assumed)."""
    previous, balance, rows = d(closing), int(pool["openingBalanceMinor"]), []
    for p in pool["periods"]:
        now = d(p["date"])
        s, pre, dft = int(p["scheduledPrincipalMinor"]), int(p["prepaymentMinor"]), int(p["defaultMinor"])
        rows.append({"date": p["date"], "days": (now - previous).days, "opening": balance, "ending": balance - s - pre - dft,
                     "interest": int(p["interestMinor"]), "scheduled": s, "prepayment": pre, "default": dft,
                     "recovery": sum(int(r["amountMinor"]) for r in p["recoveries"])})
        balance, previous = balance - s - pre - dft, now
    return {"opening": int(pool["openingBalanceMinor"]), "rows": rows, "beyond": 0}


def int_deal(cfg: dict) -> dict:
    return {**cfg, "fees": {"servicingFeePpmAnnual": cfg["fees"]["servicingFeePpmAnnual"],
                            "trusteeFeeMinorPerPeriod": int(cfg["fees"]["trusteeFeeMinorPerPeriod"])},
            "reserve": {k: int(v) for k, v in cfg["reserve"].items()},
            "tranches": [dict(t, openingBalanceMinor=int(t["openingBalanceMinor"])) for t in cfg["tranches"]]}


def check_securitization(cfg: dict, out: dict, waterfall) -> list:
    """``waterfall`` is the independent evaluation reference (``securitization_reference.waterfall``)."""
    ref = waterfall(int_deal(cfg), explicit_path(cfg["pool"], cfg["closingDate"]))
    rows = [row("residualTotalMinor", "inputs", ref["residualTotal"], int(out["residualTotalMinor"]))]
    for t in out["tranches"]:
        s = ref["summary"][t["trancheId"]]
        for mine, theirs in (("interestPaid", "interestPaidMinor"), ("principalPaid", "principalPaidMinor"),
                             ("writedown", "writedownMinor"), ("reimbursed", "writedownReimbursedMinor"),
                             ("closing", "closingBalanceMinor"), ("interestShortfall", "interestShortfallMinor"),
                             ("principalShortfall", "principalShortfallMinor")):
            rows.append(row(f"tranches[{t['trancheId']}].{theirs}", "inputs", s[mine], int(t[theirs])))
        # WAL from the reference's own dated principal and reimbursements.
        weighted = paid = 0
        elapsed = 0
        for p, rp in zip(ref["periods"], explicit_path(cfg["pool"], cfg["closingDate"])["rows"]):
            elapsed += rp["days"]
            tr = p["tranches"][t["trancheId"]]
            amount = tr["principal"] + tr.get("reimbursed", 0)
            weighted, paid = weighted + amount * elapsed, paid + amount
        rows.append(row(f"tranches[{t['trancheId']}].weightedAverageLifeYears", "inputs",
                        Fraction(weighted, paid * 365) if paid else None, frac(t["weightedAverageLifeYears"])))
        y = t["realisedYield"]
        pricing = cfg.get("investorPricing")
        if pricing and t["trancheId"] in pricing["purchasePricesMinor"] and y.get("status") == "unique":
            flows = {d(pricing["settlementDate"]): -int(pricing["purchasePricesMinor"][t["trancheId"]])}
            for p in ref["periods"]:
                tr = p["tranches"][t["trancheId"]]
                cash = tr["interest"] + tr["principal"] + tr.get("arrearsPaid", 0) + tr.get("reimbursed", 0)
                flows[d(p["date"])] = flows.get(d(p["date"]), 0) + cash
            rows.append(irr_row(f"tranches[{t['trancheId']}].realisedYield", flows, y))
    return rows


# ---------------------------------------------------------------- GF-M83 deposit behaviour

def check_deposit(cfg: dict, out: dict) -> list:
    cutoff, reference = d(cfg["informationCutoff"]), d(cfg["balanceReferenceDate"])
    rows = []
    for seg in out["segments"]:
        name = seg["segment"]
        pts = sorted((d(o["date"]), o["depositRatePpm"], o["policyRatePpm"]) for o in cfg["rateObservations"]
                     if o["segment"] == name and d(o["date"]) <= cutoff)
        dx = [b[2] - a[2] for a, b in zip(pts, pts[1:])]
        dy = [b[1] - a[1] for a, b in zip(pts, pts[1:])]
        beta = None
        if len(dx) >= 3:
            mx, my = Fraction(sum(dx), len(dx)), Fraction(sum(dy), len(dy))
            sxx = sum((x - mx) ** 2 for x in dx)
            if sxx:
                beta = sum((x - mx) * (y - my) for x, y in zip(dx, dy)) / sxx
        got = seg["pricingBeta"]
        rows.append(row(f"{name}.pricingBeta.beta", "inputs", beta, frac(got.get("beta"))))
        rows.append(row(f"{name}.pricingBeta.cumulativeBeta", "inputs", Fraction(sum(dy), sum(dx)) if sum(dx) else None,
                        frac(got["cumulativeBeta"])))
        accts = []
        for a in cfg["accounts"]:
            opened = d(a["openDate"])
            if a["segment"] != name or opened > cutoff:
                continue
            gone = kind = None
            if a["exit"] is not None and d(a["exit"]["date"]) <= cutoff:
                gone, kind = d(a["exit"]["date"]), a["exit"]["kind"]
            snaps = sorted((d(s["date"]), int(s["balanceMinor"]), int(s["surgeMinor"])) for s in a["snapshots"]
                           if d(s["date"]) <= cutoff)
            accts.append((opened, gone, kind, snaps))
        events = [(((g or cutoff) - o).days, k == "customer_closure") for o, g, k, _ in accts]
        for h, got_h in zip(cfg["retentionHorizonsDays"], seg["retention"]["atHorizons"]):
            s = Fraction(1)
            for t in sorted({x for x, e in events if e and x <= h}):
                risk = sum(1 for x, _ in events if x >= t)
                s *= Fraction(risk - sum(1 for x, e in events if e and x == t), risk)
            rows.append(row(f"{name}.retention[{h}d]", "inputs", s, frac(got_h["survival"])))

        def bal(acct, when):
            _, gone, _, snaps = acct
            if gone is not None and gone <= when:
                return 0
            return ([b for t, b, _ in snaps if t <= when] or [0])[-1]

        for label, when in (("reference", reference), ("cutoff", cutoff)):
            rows.append(row(f"{name}.balances.all.{label}", "inputs", sum(bal(x, when) for x in accts),
                            int(seg["balances"]["allBalancesMinor"][label])))
        rows.append(row(f"{name}.denominatorAccounts", "inputs", len(accts), seg["balances"]["denominatorAccounts"]))
    return rows
