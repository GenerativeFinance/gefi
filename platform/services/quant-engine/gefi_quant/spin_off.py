"""GF-M25 historical pools and explicit standalone cash assumptions."""

from fractions import Fraction
from .cash import NumericalError, amount, checked, day, format_money, round_even
from .debt import _fields, _nonnegative
from .cap_table import _id
from .waterfall import largest_remainder


def spin_off(c):
    _fields(
        c,
        {
            "currency",
            "minorDigits",
            "historicalPeriodStart",
            "historicalPeriodEndExclusive",
            "history",
            "pools",
            "parentOpeningCashMinor",
            "spinOpeningCashMinor",
            "transitionStartDate",
            "transitionEndExclusive",
            "periods",
        },
        "spinOff",
    )
    format_money("0", c["currency"], c["minorDigits"])
    hs = day(c["historicalPeriodStart"], "historicalPeriodStart")
    he = day(c["historicalPeriodEndExclusive"], "historicalPeriodEndExclusive")
    ts = day(c["transitionStartDate"], "transitionStartDate")
    te = day(c["transitionEndExclusive"], "transitionEndExclusive")
    if not 1 <= (he - hs).days <= 366 or te < ts:
        raise NumericalError("SEPARATION_DATES", "history")
    h = c["history"]
    _fields(
        h,
        {
            "parentRevenueMinor",
            "spinRevenueMinor",
            "parentDirectCostMinor",
            "spinDirectCostMinor",
            "reportedRevenueMinor",
            "reportedCostMinor",
        },
        "history",
    )
    v = {k: _nonnegative(x, k) for k, x in h.items()}
    pools = c["pools"]
    if not isinstance(pools, list) or len(pools) > 100:
        raise NumericalError("POOL_LIMIT", "pools")
    ids = set()
    allocations = []
    totalpool = 0
    for pool in pools:
        _fields(
            pool, {"id", "costMinor", "basis", "parentDriver", "spinDriver"}, "pool"
        )
        identity = _id(pool["id"])
        if identity in ids:
            raise NumericalError("DUPLICATE_POOL", "id")
        ids.add(identity)
        cost = _nonnegative(pool["costMinor"], "costMinor")
        pa = _nonnegative(pool["parentDriver"], "parentDriver")
        sp = _nonnegative(pool["spinDriver"], "spinDriver")
        if (
            pool["basis"] not in ("revenue", "headcount", "usage")
            or not pa + sp
            or (
                pool["basis"] == "revenue"
                and (pa != v["parentRevenueMinor"] or sp != v["spinRevenueMinor"])
            )
        ):
            raise NumericalError("POOL_DRIVER", "basis")
        allocation = largest_remainder(
            {
                "parent": Fraction(cost * pa, pa + sp),
                "spin": Fraction(cost * sp, pa + sp),
            },
            cost,
        )
        allocations.append(
            {
                "id": identity,
                "basis": pool["basis"],
                "parentAllocatedMinor": str(allocation["parent"]),
                "spinAllocatedMinor": str(allocation["spin"]),
            }
        )
        totalpool = checked(totalpool + cost)
    if (
        v["reportedRevenueMinor"] != v["parentRevenueMinor"] + v["spinRevenueMinor"]
        or v["reportedCostMinor"]
        != v["parentDirectCostMinor"] + v["spinDirectCostMinor"] + totalpool
    ):
        raise NumericalError("REPORTED_HISTORY_RECONCILIATION", "history")
    pc = amount(c["parentOpeningCashMinor"])
    sc = amount(c["spinOpeningCashMinor"])
    periods = c["periods"]
    if not isinstance(periods, list) or not 1 <= len(periods) <= 120:
        raise NumericalError("SEPARATION_PERIOD_LIMIT", "periods")
    rows = []
    prior = he
    for period in periods:
        _fields(
            period,
            {
                "startDate",
                "endExclusive",
                "parentRevenueMinor",
                "spinRevenueMinor",
                "parentDirectCostMinor",
                "spinDirectCostMinor",
                "poolOutcomes",
                "spinNewCostMinor",
                "parentOneTimeCostMinor",
                "spinOneTimeCostMinor",
                "fullPeriodTransitionFeeMinor",
            },
            "period",
        )
        a = day(period["startDate"], "startDate")
        b = day(period["endExclusive"], "endExclusive")
        if a < he or (rows and a != prior) or not 1 <= (b - a).days <= 366:
            raise NumericalError("SEPARATION_PERIOD_ORDER", "period")
        prior = b
        pv = {
            k: _nonnegative(period[k], k)
            for k in [
                "parentRevenueMinor",
                "spinRevenueMinor",
                "parentDirectCostMinor",
                "spinDirectCostMinor",
                "spinNewCostMinor",
                "parentOneTimeCostMinor",
                "spinOneTimeCostMinor",
                "fullPeriodTransitionFeeMinor",
            ]
        }
        outcomes = period["poolOutcomes"]
        if not isinstance(outcomes, list) or len(outcomes) != len(ids):
            raise NumericalError("MISSING_POOL_OUTCOME", "poolOutcomes")
        seen = set()
        parentcost = spincost = baseline = eliminated = stranded = 0
        for x in outcomes:
            _fields(
                x,
                {
                    "poolId",
                    "unseparatedCostMinor",
                    "parentCostMinor",
                    "spinCostMinor",
                    "eliminatedMinor",
                    "parentStrandedSubsetMinor",
                },
                "poolOutcome",
            )
            identity = x["poolId"]
            if not isinstance(identity, str) or identity not in ids or identity in seen:
                raise NumericalError("DOUBLE_OR_UNKNOWN_POOL", "poolId")
            seen.add(identity)
            z = {
                k: _nonnegative(x[k], k)
                for k in [
                    "unseparatedCostMinor",
                    "parentCostMinor",
                    "spinCostMinor",
                    "eliminatedMinor",
                    "parentStrandedSubsetMinor",
                ]
            }
            if (
                z["parentCostMinor"] + z["spinCostMinor"] + z["eliminatedMinor"]
                != z["unseparatedCostMinor"]
                or z["parentStrandedSubsetMinor"] > z["parentCostMinor"]
            ):
                raise NumericalError("POOL_OUTCOME_CONSERVATION", "poolOutcome")
            parentcost += z["parentCostMinor"]
            spincost += z["spinCostMinor"]
            baseline += z["unseparatedCostMinor"]
            eliminated += z["eliminatedMinor"]
            stranded += z["parentStrandedSubsetMinor"]
        overlap = max(0, (min(b, te) - max(a, ts)).days)
        tsa = round_even(pv["fullPeriodTransitionFeeMinor"] * overlap, (b - a).days)
        parentnet = (
            pv["parentRevenueMinor"]
            - pv["parentDirectCostMinor"]
            - parentcost
            - pv["parentOneTimeCostMinor"]
            + tsa
        )
        spinnet = (
            pv["spinRevenueMinor"]
            - pv["spinDirectCostMinor"]
            - spincost
            - pv["spinNewCostMinor"]
            - pv["spinOneTimeCostMinor"]
            - tsa
        )
        original = (
            pv["parentRevenueMinor"]
            + pv["spinRevenueMinor"]
            - pv["parentDirectCostMinor"]
            - pv["spinDirectCostMinor"]
            - baseline
        )
        adjustment = (
            eliminated
            - pv["spinNewCostMinor"]
            - pv["parentOneTimeCostMinor"]
            - pv["spinOneTimeCostMinor"]
        )
        pc = checked(pc + parentnet)
        sc = checked(sc + spinnet)
        rows.append(
            {
                "endExclusive": b.isoformat(),
                "parentOperatingCashMinor": str(checked(parentnet)),
                "spinOperatingCashMinor": str(checked(spinnet)),
                "unseparatedOperatingCashMinor": str(checked(original)),
                "documentedSeparationAdjustmentMinor": str(checked(adjustment)),
                "combinedResidualMinor": str(
                    parentnet + spinnet - original - adjustment
                ),
                "parentStrandedCostMinor": str(checked(stranded)),
                "transitionFeeMinor": str(tsa),
                "parentClosingCashMinor": str(pc),
                "spinClosingCashMinor": str(sc),
                "parentFundingGapMinor": str(max(0, -pc)),
                "spinFundingGapMinor": str(max(0, -sc)),
            }
        )
    return {
        "model": "GF-M25",
        "modelVersion": "spin-off-1.0.0",
        "experimentStatus": "not_run",
        "assurance": "unsupported_complete_workload",
        "currency": c["currency"],
        "minorDigits": c["minorDigits"],
        "historicalAllocations": allocations,
        "historicalResidualMinor": "0",
        "periods": rows,
        "forecastStatus": "explicit_standalone_assumptions_not_historical_allocations",
        "computationStatus": (
            "blocked_funding"
            if any(
                int(x["parentFundingGapMinor"]) or int(x["spinFundingGapMinor"])
                for x in rows
            )
            else "computed"
        ),
    }
