"""GF-M39 deterministic new-fund pacing with calls, defaults and recycling."""

from __future__ import annotations

from fractions import Fraction

from .cash import NumericalError, checked, day, format_money, integer, round_even
from .cap_table import _id
from .debt import _fields, _nonnegative
from .waterfall import largest_remainder


def _allocate(total, weights):
    denominator = sum(weights.values())
    if not denominator:
        if total:
            raise NumericalError("NO_ALLOCATION_CAPACITY", "calls")
        return {key: 0 for key in weights}
    return largest_remainder(
        {key: Fraction(total * value, denominator) for key, value in weights.items()},
        total,
    )


def fund_cash_flow(config: dict) -> dict:
    _fields(
        config,
        {
            "currency",
            "minorDigits",
            "startDate",
            "investmentPeriodEndExclusive",
            "recyclingEndExclusive",
            "recyclingLimitMinor",
            "allocationPolicy",
            "openingPolicy",
            "lps",
            "periods",
        },
        "fundCash",
    )
    format_money("0", config["currency"], config["minorDigits"])
    start = day(config["startDate"], "startDate")
    invest_end = day(
        config["investmentPeriodEndExclusive"], "investmentPeriodEndExclusive"
    )
    recycle_end = day(config["recyclingEndExclusive"], "recyclingEndExclusive")
    if invest_end <= start or recycle_end <= start:
        raise NumericalError("DATE_ORDER", "policyEnd")
    if (
        config["openingPolicy"] != "new_fund_zero_prior_activity"
        or config["allocationPolicy"]
        != "remaining_uncalled_commitment_and_original_commitment_distributions"
    ):
        raise NumericalError("FUND_POLICY", "policy")
    limit = _nonnegative(config["recyclingLimitMinor"], "recyclingLimitMinor")
    if not isinstance(config["lps"], list) or not 1 <= len(config["lps"]) <= 100:
        raise NumericalError("LP_LIMIT", "lps")
    states, commitments = {}, {}
    for lp in config["lps"]:
        _fields(lp, {"id", "commitmentMinor", "callFulfillmentPpm"}, "lp")
        identity = _id(lp["id"])
        if identity in states:
            raise NumericalError("DUPLICATE_LP", identity)
        commitment = _nonnegative(lp["commitmentMinor"], "commitmentMinor")
        commitments[identity] = commitment
        states[identity] = {
            "commitment": commitment,
            "fulfillment": integer(
                lp["callFulfillmentPpm"], 0, 1_000_000, "callFulfillmentPpm"
            ),
            "ordinaryCalled": 0,
            "ordinaryPaid": 0,
            "recallCalled": 0,
            "recallPaid": 0,
            "recallableUncalled": 0,
            "distributed": 0,
        }
    checked(sum(commitments.values()), "totalCommitmentMinor")
    if sum(commitments.values()) == 0:
        raise NumericalError("POSITIVE_COMMITMENT_REQUIRED", "lps")
    if (
        not isinstance(config["periods"], list)
        or not 1 <= len(config["periods"]) <= 120
    ):
        raise NumericalError("PERIOD_LIMIT", "periods")
    cash, recycle_pool, recycled_total, results, previous = 0, 0, 0, [], start
    fields = {
        "startDate",
        "endExclusive",
        "ordinaryCallMinor",
        "recallCallMinor",
        "investmentsMinor",
        "recycledInvestmentMinor",
        "feesMinor",
        "expensesMinor",
        "portfolioDistributionsMinor",
        "lpDistributionsMinor",
        "recallableLpDistributionsMinor",
        "retainedForRecyclingMinor",
    }
    for period in config["periods"]:
        _fields(period, fields, "period")
        a, b = day(period["startDate"], "startDate"), day(
            period["endExclusive"], "endExclusive"
        )
        if a != previous or not 1 <= (b - a).days <= 366:
            raise NumericalError("PERIOD_BOUNDARY", "period")
        previous = b
        v = {
            key: _nonnegative(period[key], key)
            for key in fields - {"startDate", "endExclusive"}
        }
        if v["investmentsMinor"] and b > invest_end:
            raise NumericalError("INVESTMENT_PERIOD_EXCEEDED", "period")
        if (
            v["recycledInvestmentMinor"] > v["investmentsMinor"]
            or v["retainedForRecyclingMinor"] > v["portfolioDistributionsMinor"]
        ):
            raise NumericalError("RECYCLING_DOUBLE_COUNT", "period")
        if v["recycledInvestmentMinor"] and b > recycle_end:
            raise NumericalError("RECYCLING_PERIOD_EXCEEDED", "period")
        recycled_total = checked(recycled_total + v["recycledInvestmentMinor"])
        if recycled_total > limit:
            raise NumericalError("RECYCLING_LIMIT", "period")
        if v["recallableLpDistributionsMinor"] > v["lpDistributionsMinor"]:
            raise NumericalError("RECALLABLE_EXCEEDS_DISTRIBUTION", "period")
        uncalled = {
            key: s["commitment"] - s["ordinaryCalled"] for key, s in states.items()
        }
        recallable = {key: s["recallableUncalled"] for key, s in states.items()}
        if v["ordinaryCallMinor"] > sum(uncalled.values()) or v[
            "recallCallMinor"
        ] > sum(recallable.values()):
            raise NumericalError("CALL_CAPACITY_EXCEEDED", "period")
        ordinary = _allocate(v["ordinaryCallMinor"], uncalled)
        recalled = _allocate(v["recallCallMinor"], recallable)
        distributions = _allocate(v["lpDistributionsMinor"], commitments)
        new_recallable = _allocate(v["recallableLpDistributionsMinor"], distributions)
        lp_rows, paid = [], 0
        for key, s in sorted(states.items()):
            actual_ordinary = round_even(ordinary[key] * s["fulfillment"], 1_000_000)
            actual_recall = round_even(recalled[key] * s["fulfillment"], 1_000_000)
            s["ordinaryCalled"] += ordinary[key]
            s["ordinaryPaid"] += actual_ordinary
            s["recallCalled"] = checked(s["recallCalled"] + recalled[key])
            s["recallPaid"] = checked(s["recallPaid"] + actual_recall)
            s["recallableUncalled"] = checked(
                s["recallableUncalled"] - recalled[key] + new_recallable[key]
            )
            s["distributed"] = checked(s["distributed"] + distributions[key])
            paid = checked(paid + actual_ordinary + actual_recall)
            unpaid = (
                s["ordinaryCalled"]
                - s["ordinaryPaid"]
                + s["recallCalled"]
                - s["recallPaid"]
            )
            lp_rows.append(
                {
                    "lpId": key,
                    "ordinaryCallMinor": str(ordinary[key]),
                    "recallCallMinor": str(recalled[key]),
                    "actualContributionMinor": str(actual_ordinary + actual_recall),
                    "distributionMinor": str(distributions[key]),
                    "unfundedOriginalCommitmentMinor": str(
                        s["commitment"] - s["ordinaryPaid"]
                    ),
                    "uncalledOriginalCommitmentMinor": str(
                        s["commitment"] - s["ordinaryCalled"]
                    ),
                    "unpaidCallsMinor": str(unpaid),
                    "recallableUncalledMinor": str(s["recallableUncalled"]),
                    "commitmentResidualMinor": str(
                        s["commitment"]
                        - s["ordinaryPaid"]
                        - (s["commitment"] - s["ordinaryCalled"])
                        - (s["ordinaryCalled"] - s["ordinaryPaid"])
                    ),
                }
            )
        before_pool = recycle_pool
        recycle_pool = checked(
            recycle_pool + v["retainedForRecyclingMinor"] - v["recycledInvestmentMinor"]
        )
        if recycle_pool < 0:
            raise NumericalError("RECYCLING_SOURCE_EXHAUSTED", "period")
        before_cash = cash
        cash = checked(
            cash
            + paid
            + v["portfolioDistributionsMinor"]
            - v["investmentsMinor"]
            - v["feesMinor"]
            - v["expensesMinor"]
            - v["lpDistributionsMinor"]
        )
        gap = checked(max(0, recycle_pool - cash))
        results.append(
            {
                "startDate": a.isoformat(),
                "endExclusive": b.isoformat(),
                "openingCashMinor": str(before_cash),
                "actualContributionsMinor": str(paid),
                "closingCashMinor": str(cash),
                "closingRecyclingReserveMinor": str(recycle_pool),
                "fundingGapMinor": str(gap),
                "lps": lp_rows,
                "cumulativeRecycledInvestmentMinor": str(recycled_total),
                "cashResidualMinor": str(
                    before_cash
                    + paid
                    + v["portfolioDistributionsMinor"]
                    - v["investmentsMinor"]
                    - v["feesMinor"]
                    - v["expensesMinor"]
                    - v["lpDistributionsMinor"]
                    - cash
                ),
                "recyclingResidualMinor": str(
                    before_pool
                    + v["retainedForRecyclingMinor"]
                    - v["recycledInvestmentMinor"]
                    - recycle_pool
                ),
            }
        )
    return {
        "model": "GF-M39",
        "modelVersion": "fund-cash-1.0.0",
        "experimentStatus": "not_run",
        "assurance": "unsupported_complete_workload",
        "currency": config["currency"],
        "minorDigits": config["minorDigits"],
        "periods": results,
        "computationStatus": (
            "unfunded_plan"
            if any(int(p["fundingGapMinor"]) for p in results)
            else "funded_plan"
        ),
        "endingUnfundedOriginalCommitmentMinor": str(
            checked(sum(s["commitment"] - s["ordinaryPaid"] for s in states.values()))
        ),
        "endingRecallableUncalledMinor": str(
            checked(sum(s["recallableUncalled"] for s in states.values()))
        ),
        "forecastError": {
            "status": "unavailable",
            "reason": "no_realised_observations",
        },
        "noticeStatus": "simulation_only_not_issued",
    }
