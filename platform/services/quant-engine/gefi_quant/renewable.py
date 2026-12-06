"""GF-M44 exact dimensional energy and signed electricity settlements."""

from copy import deepcopy
from fractions import Fraction
from .cash import NumericalError, amount, checked, day, integer, round_even
from .debt import _fields, _nonnegative
from .discounting import ratio
from .project_finance import project_finance


def renewable(c):
    """Replay renewable-1.0.0 under the original recorded policy."""
    return _renewable(c, enforce_terminal_and_credit_policy=False)


def renewable_v1_1(c):
    """Apply the debt-tail and operating-credit acceptance rules for new runs."""
    return _renewable(c, enforce_terminal_and_credit_policy=True)


def _renewable(c, *, enforce_terminal_and_credit_policy):
    _fields(
        c,
        {
            "project",
            "capacityMilliMw",
            "commercialOperationDate",
            "annualDegradationPpm",
            "intervals",
            "resourcePolicy",
        },
        "renewable",
    )
    if (
        c["resourcePolicy"]
        != "supplied_capacity_factor_scenario_no_exceedance_probability"
    ):
        raise NumericalError("RESOURCE_POLICY", "resourcePolicy")
    capacity = integer(c["capacityMilliMw"], 1, 1000000000, "capacityMilliMw")
    cod = day(c["commercialOperationDate"], "commercialOperationDate")
    degradation = integer(c["annualDegradationPpm"], 0, 1000000, "annualDegradationPpm")
    project = deepcopy(c["project"])
    intervals = c["intervals"]
    if (
        not isinstance(project, dict)
        or not isinstance(project.get("periods"), list)
        or not isinstance(intervals, list)
        or len(intervals) != len(project["periods"])
        or not 1 <= len(intervals) <= 120
    ):
        raise NumericalError("RENEWABLE_INTERVAL_LIMIT", "intervals")
    rows = []
    for period, x in zip(project["periods"], intervals):
        _fields(
            x,
            {
                "capacityFactorPpm",
                "outageHours",
                "curtailmentPpm",
                "contractSharePpm",
                "contractPriceMinorPerMwh",
                "merchantPriceMinorPerMwh",
                "realizedCreditCashMinor",
            },
            "interval",
        )
        a = day(period["startDate"], "startDate")
        b = day(period["endExclusive"], "endExclusive")
        if not 1 <= (b - a).days <= 366 or period["revenueMinor"] != "0":
            raise NumericalError("RENEWABLE_INTERVAL_CONTEXT", "period")
        hours = max(0, (b - max(a, cod)).days * 24)
        outage = integer(x["outageHours"], 0, hours, "outageHours")
        cf = integer(x["capacityFactorPpm"], 0, 1000000, "capacityFactorPpm")
        curtail = integer(x["curtailmentPpm"], 0, 1000000, "curtailmentPpm")
        contract = integer(x["contractSharePpm"], 0, 1000000, "contractSharePpm")
        years = max(0, a.year - cod.year - ((a.month, a.day) < (cod.month, cod.day)))
        if years > 100:
            raise NumericalError("DEGRADATION_HORIZON", "period")
        retain = Fraction(1000000 - degradation, 1000000) ** years
        envelope = Fraction(capacity * hours, 1000)
        energy = (
            Fraction(
                capacity * (hours - outage) * cf * (1000000 - curtail),
                1000 * 1000000**2,
            )
            * retain
        )
        price = Fraction(
            contract * amount(x["contractPriceMinorPerMwh"])
            + (1000000 - contract) * amount(x["merchantPriceMinorPerMwh"]),
            1000000,
        )
        exact = energy * price
        settlement = checked(round_even(exact.numerator, exact.denominator))
        credits = _nonnegative(x["realizedCreditCashMinor"], "realizedCreditCashMinor")
        if enforce_terminal_and_credit_policy and credits and not hours:
            # Realized generation-linked credit cash cannot arise in a period with no operating hours.
            raise NumericalError("CREDIT_WITHOUT_OPERATION", "realizedCreditCashMinor")
        period["phase"] = "operation" if hours else "construction"
        period["revenueMinor"] = str(checked(max(0, settlement) + credits))
        period["cashOperatingCostMinor"] = str(
            checked(
                _nonnegative(period["cashOperatingCostMinor"], "cashOperatingCostMinor")
                + max(0, -settlement)
            )
        )
        rows.append(
            {
                "startDate": a.isoformat(),
                "endExclusive": b.isoformat(),
                "activeHours": hours,
                "outageHours": outage,
                "completedDegradationYears": years,
                "retainedCapacityFraction": ratio(retain),
                "energyUnit": "MWh",
                "physicalEnvelopeMwh": ratio(envelope),
                "generationMwh": ratio(energy),
                "generationEnvelopeExcessMwh": ratio(
                    max(Fraction(0), energy - envelope)
                ),
                "blendedPriceMinorPerMwh": ratio(price),
                "electricitySettlementExactMinor": ratio(exact),
                "electricitySettlementMinor": str(settlement),
                "negativeSettlementPaymentMinor": str(max(0, -settlement)),
                "realizedCreditCashMinor": str(credits),
            }
        )
    result = project_finance(project)
    status = result["computationStatus"]
    if enforce_terminal_and_credit_policy and status == "computed" and int(result["debtTailMinor"]):
        # Same terminal rule as GF-M43: debt left after the last period is not a completed result.
        status = "blocked_terminal_debt"
    return {
        "model": "GF-M44",
        "modelVersion": "renewable-1.1.0" if enforce_terminal_and_credit_policy else "renewable-1.0.0",
        "experimentStatus": "not_run",
        "assurance": "unsupported_complete_workload",
        "currency": project["currency"],
        "minorDigits": project["minorDigits"],
        "computationStatus": status,
        "generation": rows,
        "projectFinance": result,
        "probabilisticYieldStatus": "unavailable_resource_calibration_required",
        "taxCreditStatus": "supplied_realized_cash_no_eligibility_or_tax_capacity_inference",
        "cashMapping": "negative_electricity_settlements_are_payments_not_clipped_revenue",
    }
