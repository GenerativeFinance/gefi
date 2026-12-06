"""GF-M27 full refinancing bridge; explicit contractual definitions only."""

from copy import deepcopy
from fractions import Fraction
from .cash import NumericalError, amount, checked, day, format_money
from .debt import _fields, _nonnegative, debt_schedule
from .discounting import ratio
from .cap_table import _id


def recapitalization(c):
    _fields(
        c,
        {
            "currency",
            "minorDigits",
            "closingDate",
            "openingCashMinor",
            "equityInjectionMinor",
            "requestedDistributionMinor",
            "transactionFeesMinor",
            "oldFacilities",
            "proposedDebt",
            "covenantEbitdaMinor",
            "maxNetLeveragePpm",
        },
        "recapitalization",
    )
    format_money("0", c["currency"], c["minorDigits"])
    day(c["closingDate"], "closingDate")
    old = c["oldFacilities"]
    if not isinstance(old, list) or len(old) > 50:
        raise NumericalError("OLD_FACILITY_LIMIT", "oldFacilities")
    ids = set()
    payoff = 0
    before = 0
    for f in old:
        _fields(
            f,
            {"id", "principalMinor", "accruedInterestMinor", "prepaymentFeeMinor"},
            "oldFacility",
        )
        identity = _id(f["id"])
        if identity in ids:
            raise NumericalError("DUPLICATE_PAYOFF", "id")
        ids.add(identity)
        before += _nonnegative(f["principalMinor"], "principalMinor")
        payoff += sum(
            _nonnegative(f[k], k)
            for k in ["principalMinor", "accruedInterestMinor", "prepaymentFeeMinor"]
        )
    debt = deepcopy(c["proposedDebt"])
    validated = debt_schedule(debt)
    if (
        debt["currency"] != c["currency"]
        or debt["minorDigits"] != c["minorDigits"]
        or debt["periods"][0]["startDate"] != c["closingDate"]
        or debt["openingCashMinor"] != "0"
    ):
        raise NumericalError("REFINANCING_DEBT_CONTEXT", "proposedDebt")
    if any(
        f["openingUnpaidInterestMinor"] != "0" or f["openingUnpaidFeesMinor"] != "0"
        for f in debt["facilities"]
    ):
        raise NumericalError("NEW_DEBT_ARREARS", "proposedDebt")
    new = checked(sum(int(f["openingPrincipalMinor"]) for f in debt["facilities"]))
    cash = _nonnegative(c["openingCashMinor"], "openingCashMinor")
    equity = _nonnegative(c["equityInjectionMinor"], "equityInjectionMinor")
    fees = _nonnegative(c["transactionFeesMinor"], "transactionFeesMinor")
    requested = _nonnegative(
        c["requestedDistributionMinor"], "requestedDistributionMinor"
    )
    sources = checked(cash + equity + new)
    mandatory = checked(payoff + fees)
    gap = max(0, mandatory - sources)
    distribution = (
        0
        if gap
        else min(requested, max(0, sources - mandatory - int(debt["reserveCashMinor"])))
    )
    retained = max(0, sources - mandatory - distribution)
    ebitda = amount(c["covenantEbitdaMinor"])
    cap = _nonnegative(c["maxNetLeveragePpm"], "maxNetLeveragePpm")
    net = Fraction(new - retained, ebitda) if ebitda > 0 else None
    result = {
        "model": "GF-M27",
        "modelVersion": "recapitalization-1.0.0",
        "experimentStatus": "not_run",
        "assurance": "unsupported_complete_workload",
        "currency": c["currency"],
        "minorDigits": c["minorDigits"],
        "computationStatus": "blocked_insufficient_refinancing" if gap else "computed",
        "sourcesMinor": str(sources),
        "payoffMinor": str(payoff),
        "transactionFeesMinor": str(fees),
        "distributionMinor": str(distribution),
        "unfulfilledDistributionMinor": str(requested - distribution),
        "retainedCashMinor": str(retained),
        "fundingGapMinor": str(gap),
        "closingResidualMinor": str(
            sources + gap - mandatory - distribution - retained
        ),
        "oldPrincipalMinor": str(checked(before)),
        "newPrincipalMinor": str(new),
        "netLeverage": ratio(net) if net is not None else None,
        "netLeverageStatus": (
            "defined" if net is not None else "undefined_nonpositive_ebitda"
        ),
        "suppliedCovenantHeadroom": (
            ratio(Fraction(cap, 1000000) - net) if net is not None else None
        ),
        "covenantDefinition": "supplied_net_debt_over_ebitda_not_legal_interpretation",
        "debtSchedule": None,
    }
    if not gap:
        debt["openingCashMinor"] = str(retained)
        result["debtSchedule"] = debt_schedule(debt)
        if result["debtSchedule"]["fundingStatus"] != "covered":
            result["computationStatus"] = "blocked_debt_funding"
    return result


def recapitalization_funding_priority(c):
    """Withhold a proposed distribution if the resulting debt schedule is unfunded."""
    proposed = recapitalization(c)
    withheld = proposed["computationStatus"] == "blocked_debt_funding" and proposed["distributionMinor"] != "0"
    result = recapitalization({**c, "requestedDistributionMinor": "0"}) if withheld else proposed
    return {
        **result,
        "modelVersion": "recapitalization-1.1.0",
        "requestedDistributionMinor": c["requestedDistributionMinor"],
        "unfulfilledDistributionMinor": str(int(c["requestedDistributionMinor"]) - int(result["distributionMinor"])),
        "proposedDistributionFundingStatus": proposed["computationStatus"],
        "distributionWithheldForDebtFunding": withheld,
    }
