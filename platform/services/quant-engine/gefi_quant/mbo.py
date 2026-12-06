"""GF-M24 equal-price common rollover and explicit vested profit incentive."""

from fractions import Fraction
from .cash import NumericalError, integer, day
from .debt import _fields, _nonnegative
from .discounting import ratio
from .lbo import lbo
from .waterfall import largest_remainder
from .sparse_dated_returns import sparse_dated_irrs


MBO_FIELDS = {
    "transaction", "sponsorCashMinor", "managementCashMinor", "managementRolloverMinor",
    "incentivePoolPpm", "vestedPpm", "incentiveHurdleMinor", "allocationPolicy",
}


def mbo(c):
    _fields(c, MBO_FIELDS, "mbo")
    return _mbo(c)


def mbo_dated_vesting(c):
    """Apply a supplied schedule of discrete awards at the modelled exit date."""
    _fields(c, (MBO_FIELDS - {"vestedPpm"}) | {"vestingSchedule"}, "mbo")
    schedule = c["vestingSchedule"]
    if not isinstance(schedule, list) or not 1 <= len(schedule) <= 120:
        raise NumericalError("MBO_VESTING_SCHEDULE", "vestingSchedule")
    return _mbo(c, schedule)


def _vesting_as_of(schedule, opening, exit_date):
    vested = total = 0
    seen = set()
    rows = []
    for row in schedule:
        _fields(row, {"vestDate", "awardPpm"}, "vestingSchedule")
        date = day(row["vestDate"], "vestDate")
        if date < opening or date in seen:
            raise NumericalError("MBO_VESTING_DATE", "vestDate")
        seen.add(date)
        award = integer(row["awardPpm"], 1, 1_000_000, "awardPpm")
        earned = date <= exit_date
        total += award
        vested += award if earned else 0
        rows.append({"vestDate": date.isoformat(), "awardPpm": award, "vestedAtExit": earned})
    if total != 1_000_000:
        raise NumericalError("MBO_VESTING_TOTAL", "vestingSchedule")
    return vested, sorted(rows, key=lambda row: row["vestDate"])


def _mbo(c, schedule=None):
    if (
        c["allocationPolicy"]
        != "equal_price_common_then_vested_share_of_excess_over_absolute_hurdle"
    ):
        raise NumericalError("MBO_POLICY", "allocationPolicy")
    sponsor = _nonnegative(c["sponsorCashMinor"], "sponsorCashMinor")
    cash = _nonnegative(c["managementCashMinor"], "managementCashMinor")
    roll = _nonnegative(c["managementRolloverMinor"], "managementRolloverMinor")
    total = sponsor + cash + roll
    pool = integer(c["incentivePoolPpm"], 0, 1000000, "incentivePoolPpm")
    if schedule is None:
        vest = integer(c["vestedPpm"], 0, 1000000, "vestedPpm")
    hurdle = _nonnegative(c["incentiveHurdleMinor"], "incentiveHurdleMinor")
    result = lbo(c["transaction"])
    if (
        total != int(c["transaction"]["equityInvestmentMinor"])
        or total <= 0
        or roll > int(c["transaction"]["entryEnterpriseValueMinor"])
    ):
        raise NumericalError("MBO_EQUITY_RECONCILIATION", "transaction")
    dated = {}
    if schedule is not None:
        transaction = c["transaction"]
        periods = transaction["debt"]["periods"]
        opening = day(periods[0]["startDate"], "entryDate")
        exit_date = day(periods[transaction["exitPeriodCount"] - 1]["endExclusive"], "exitDate")
        vest, rows = _vesting_as_of(schedule, opening, exit_date)
        dated = {"vestingAsOfDate": exit_date.isoformat(), "vestingSchedule": rows}
    meta = {
        "model": "GF-M24",
        "modelVersion": "mbo-1.0.0" if schedule is None else "mbo-1.1.0",
        "experimentStatus": "not_run",
        "assurance": "unsupported_complete_workload",
        "currency": result["currency"],
        "minorDigits": result["minorDigits"],
        "lbo": result,
        "newCashEquityMinor": str(sponsor + cash),
        "noncashRolloverMinor": str(roll),
        "cashSellerConsiderationMinor": str(
            int(c["transaction"]["entryEnterpriseValueMinor"]) - roll
        ),
        "vestedPpm": vest,
        "incentivePoolPpm": pool,
        "incentiveHurdleMinor": str(hurdle),
        "commonOwnership": {
            "sponsor": ratio(Fraction(sponsor, total)),
            "management": ratio(Fraction(cash + roll, total)),
        },
        "headlineMaximumIncentiveShare": ratio(Fraction(pool, 1000000)),
        **dated,
    }
    if result["equityProceedsMinor"] is None:
        return {
            **meta,
            "computationStatus": result["computationStatus"],
            "stakeholderPayouts": None,
        }
    value = int(result["equityProceedsMinor"])
    incentive = Fraction(max(0, value - hurdle) * pool * vest, 1000000**2)
    common = value - incentive
    exact = {
        "sponsor": common * Fraction(sponsor, total),
        "managementCommon": common * Fraction(cash + roll, total),
        "managementIncentive": incentive,
    }
    posted = largest_remainder(exact, value)
    opening = day(result["sponsorCashFlows"][0]["date"], "entryDate")
    exitday = day(result["exitDate"], "exitDate")
    management = posted["managementCommon"] + posted["managementIncentive"]
    metrics = {}
    for identity, investment, payout in [
        ("sponsor", sponsor, posted["sponsor"]),
        ("management", cash + roll, management),
    ]:
        metrics[identity] = {
            "economicInvestmentIncludingRolloverMinor": str(investment),
            "payoutMinor": str(payout),
            "moic": ratio(Fraction(payout, investment)) if investment else None,
            "irr": sparse_dated_irrs({opening: -investment, exitday: payout}),
        }
    return {
        **meta,
        "computationStatus": "computed",
        "stakeholderPayouts": {k: str(v) for k, v in posted.items()},
        "exactPayoutsMinor": {k: ratio(v) for k, v in exact.items()},
        "payoutResidualMinor": str(value - sum(posted.values())),
        "effectiveManagementProceedsShare": (
            ratio(Fraction(management, value)) if value else None
        ),
        "returnMetrics": metrics,
        "returnBasis": "economic_opportunity_cost_rollover_is_not_new_cash",
    }
