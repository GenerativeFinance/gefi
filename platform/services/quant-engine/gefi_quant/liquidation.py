"""GF-M19 supplied recovery scenarios and rank/contested-claim allocation."""

from fractions import Fraction
from .cash import NumericalError, checked, day, format_money, integer, round_even
from .debt import _fields, _nonnegative
from .cap_table import _id
from .discounting import ratio
from .waterfall import largest_remainder


def liquidation(config):
    _fields(
        config,
        {
            "currency",
            "minorDigits",
            "valuationDate",
            "distributionDate",
            "openingCashMinor",
            "estateCostsMinor",
            "priorityPolicy",
            "assets",
            "claims",
        },
        "liquidation",
    )
    format_money("0", config["currency"], config["minorDigits"])
    start = day(config["valuationDate"], "valuationDate")
    end = day(config["distributionDate"], "distributionDate")
    if (
        end < start
        or config["priorityPolicy"] != "supplied_rank_contested_reserved_at_rank"
    ):
        raise NumericalError("LIQUIDATION_POLICY", "policy")
    opening = _nonnegative(config["openingCashMinor"], "openingCashMinor")
    costs = _nonnegative(config["estateCostsMinor"], "estateCostsMinor")
    cash = checked(opening - costs)
    if (
        not isinstance(config["assets"], list)
        or len(config["assets"]) > 500
        or not isinstance(config["claims"], list)
        or len(config["claims"]) > 500
    ):
        raise NumericalError("ESTATE_LIMIT", "assets_claims")
    assets = []
    ids = set()
    daily = {start: -costs}
    for a in config["assets"]:
        _fields(
            a,
            {"id", "bookMinor", "recoveryPpm", "saleCostsMinor", "realisationDate"},
            "asset",
        )
        identity = _id(a["id"])
        when = day(a["realisationDate"], "realisationDate")
        if identity in ids or not start <= when <= end:
            raise NumericalError("ASSET_ID_DATE", identity)
        ids.add(identity)
        book = _nonnegative(a["bookMinor"], "bookMinor")
        recovery = integer(a["recoveryPpm"], 0, 2000000, "recoveryPpm")
        sale_cost = _nonnegative(a["saleCostsMinor"], "saleCostsMinor")
        gross = checked(round_even(book * recovery, 1000000))
        net = checked(gross - sale_cost)
        cash = checked(cash + net)
        daily[when] = checked(daily.get(when, 0) + net)
        assets.append(
            {
                "id": identity,
                "grossRecoveryMinor": str(gross),
                "saleCostsMinor": str(sale_cost),
                "netRecoveryMinor": str(net),
                "realisationDate": when.isoformat(),
            }
        )
    claims = []
    ids = set()
    unknown = 0
    for c in config["claims"]:
        _fields(c, {"id", "priority", "allowedClaimMinor", "contested"}, "claim")
        identity = _id(c["id"])
        allowed = _nonnegative(c["allowedClaimMinor"], "allowedClaimMinor")
        if identity in ids or type(c["contested"]) is not bool:
            raise NumericalError("CLAIM_ID_TERMS", identity)
        ids.add(identity)
        if c["priority"] is None:
            unknown += 1
        else:
            integer(c["priority"], 0, 1000, "priority")
        claims.append({**c, "_allowed": allowed})
    balance = opening
    minimum = opening
    points = []
    for when, net in sorted(daily.items()):
        balance = checked(balance + net)
        minimum = min(minimum, balance)
        points.append(
            {"date": when.isoformat(), "cashBeforeDistributionsMinor": str(balance)}
        )
    remaining = max(0, cash)
    payments = {c["id"]: 0 for c in claims}
    reserves = {c["id"]: 0 for c in claims}
    if not unknown:
        for rank in sorted({c["priority"] for c in claims}):
            tier = [c for c in claims if c["priority"] == rank]
            total = sum(c["_allowed"] for c in tier)
            available = min(remaining, total)
            if total:
                allocation = largest_remainder(
                    {c["id"]: Fraction(available * c["_allowed"], total) for c in tier},
                    available,
                )
                for c in tier:
                    (reserves if c["contested"] else payments)[c["id"]] = allocation[
                        c["id"]
                    ]
            remaining -= available
    rows = [
        {
            "id": c["id"],
            "paidMinor": str(payments[c["id"]]),
            "reservedMinor": str(reserves[c["id"]]),
            "unpaidUnreservedMinor": str(
                c["_allowed"] - payments[c["id"]] - reserves[c["id"]]
            ),
            "cashRecoveryRatio": (
                ratio(Fraction(payments[c["id"]], c["_allowed"]))
                if c["_allowed"]
                else None
            ),
        }
        for c in claims
    ]
    paid = sum(payments.values())
    reserved = sum(reserves.values())
    gap = max(0, -cash)
    return {
        "model": "GF-M19",
        "modelVersion": "liquidation-1.0.0",
        "experimentStatus": "not_run",
        "assurance": "unsupported_complete_workload",
        "currency": config["currency"],
        "minorDigits": config["minorDigits"],
        "assets": assets,
        "claims": rows,
        "netEstateCashMinor": str(cash),
        "paidMinor": str(paid),
        "contestedReserveMinor": str(reserved),
        "retainedResidualMinor": str(remaining),
        "terminalFundingGapMinor": str(gap),
        "maximumInterimFundingGapMinor": str(max(0, -minimum)),
        "cashPointsBeforeDistribution": points,
        "unresolvedPriorityCount": unknown,
        "computationStatus": "blocked_unresolved_priorities" if unknown else "computed",
        "conservationResidualMinor": str(cash + gap - paid - reserved - remaining),
        "legalPriorityStatus": "supplied_rules_not_adjudicated",
    }
