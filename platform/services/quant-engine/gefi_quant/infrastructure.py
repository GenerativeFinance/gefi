"""GF-M43 nominal concession timeline using linked project finance."""

from copy import deepcopy
from fractions import Fraction
from .cash import NumericalError, checked, day, integer, round_even
from .debt import _fields, _nonnegative
from .discounting import ratio, npv
from .project_finance import project_finance


def infrastructure(c):
    _fields(
        c,
        {
            "project",
            "completionDate",
            "concessionEndExclusive",
            "terminationDate",
            "terminationCompensationMinor",
            "handbackCostMinor",
            "pricingBasis",
            "quantityUnit",
            "operatingDrivers",
            "discountRatePpmPerPeriod",
        },
        "infrastructure",
    )
    if c["pricingBasis"] != "nominal_supplied_tariff_path_no_inferred_escalation" or c[
        "quantityUnit"
    ] not in ("vehicle_trip", "passenger_trip", "throughput_unit"):
        raise NumericalError("INFRASTRUCTURE_UNIT_POLICY", "pricingBasis")
    completion = day(c["completionDate"], "completionDate")
    concession = day(c["concessionEndExclusive"], "concessionEndExclusive")
    termination = (
        day(c["terminationDate"], "terminationDate")
        if c["terminationDate"] is not None
        else None
    )
    if completion >= concession or (
        termination is not None and termination > concession
    ):
        raise NumericalError("CONCESSION_TIMELINE", "dates")
    end = termination if termination is not None else concession
    comp = _nonnegative(
        c["terminationCompensationMinor"], "terminationCompensationMinor"
    )
    handback = _nonnegative(c["handbackCostMinor"], "handbackCostMinor")
    if termination is None and comp:
        raise NumericalError(
            "NO_TERMINATION_COMPENSATION", "terminationCompensationMinor"
        )
    project = deepcopy(c["project"])
    drivers = c["operatingDrivers"]
    if (
        not isinstance(project, dict)
        or not isinstance(project.get("periods"), list)
        or not isinstance(drivers, list)
        or len(drivers) != len(project["periods"])
        or not 1 <= len(drivers) <= 120
    ):
        raise NumericalError("INFRASTRUCTURE_DRIVER_COUNT", "operatingDrivers")
    rows = []
    periods = []
    for source, x in zip(project["periods"], drivers):
        _fields(
            x,
            {
                "fullPeriodUnits",
                "utilizationPpm",
                "tariffMinorPerUnit",
                "tariffCapMinorPerUnit",
            },
            "operatingDriver",
        )
        a = day(source["startDate"], "startDate")
        b = day(source["endExclusive"], "endExclusive")
        if a >= end:
            continue
        if b > end or source["revenueMinor"] != "0":
            raise NumericalError("CONCESSION_BOUNDARY_OR_REVENUE_PLACEHOLDER", "period")
        units = _nonnegative(x["fullPeriodUnits"], "fullPeriodUnits")
        util = integer(x["utilizationPpm"], 0, 1000000, "utilizationPpm")
        tariff = _nonnegative(x["tariffMinorPerUnit"], "tariffMinorPerUnit")
        cap = (
            _nonnegative(x["tariffCapMinorPerUnit"], "tariffCapMinorPerUnit")
            if x["tariffCapMinorPerUnit"] is not None
            else None
        )
        active = max(0, (min(b, end) - max(a, completion)).days)
        quantity = Fraction(units * util * active, 1000000 * (b - a).days)
        price = min(tariff, cap) if cap is not None else tariff
        revenue = checked(round_even(quantity.numerator * price, quantity.denominator))
        source["revenueMinor"] = str(revenue)
        source["phase"] = "operation" if active else "construction"
        if b == end:
            source["revenueMinor"] = str(checked(revenue + comp))
            source["maintenanceCapexMinor"] = str(
                checked(
                    _nonnegative(
                        source["maintenanceCapexMinor"], "maintenanceCapexMinor"
                    )
                    + handback
                )
            )
        periods.append(source)
        rows.append(
            {
                "startDate": a.isoformat(),
                "endExclusive": b.isoformat(),
                "activeDays": active,
                "quantityExact": ratio(quantity),
                "appliedTariffMinorPerUnit": str(price),
                "operatingRevenueMinor": str(revenue),
                "terminationCompensationMinor": str(comp if b == end else 0),
                "handbackCostMinor": str(handback if b == end else 0),
            }
        )
    if not periods or day(periods[-1]["endExclusive"], "endExclusive") != end:
        raise NumericalError("INCOMPLETE_CONCESSION_HORIZON", "project")
    project["periods"] = periods
    result = project_finance(project)
    flows = {
        day(x["date"], "date"): int(x["amountMinor"])
        for x in result["projectCashFlows"]
    }
    origin = day(periods[0]["startDate"], "startDate")
    cash = [flows.get(origin, 0)] + [
        flows.get(day(x["endExclusive"], "endExclusive"), 0) for x in periods
    ]
    status = result["computationStatus"]
    if status == "computed" and int(result["debtTailMinor"]):
        status = "blocked_terminal_debt"
    return {
        "model": "GF-M43",
        "modelVersion": "infrastructure-1.0.0",
        "experimentStatus": "not_run",
        "assurance": "unsupported_complete_workload",
        "currency": project["currency"],
        "minorDigits": project["minorDigits"],
        "quantityUnit": c["quantityUnit"],
        "computationStatus": status,
        "operatingTimeline": rows,
        "projectFinance": result,
        "projectNpvMinor": (
            ratio(npv(cash, c["discountRatePpmPerPeriod"]))
            if len(result["periods"]) == len(periods)
            else None
        ),
        "discountingBasis": "equal_period_input_rate_not_annual_rate",
        "forecastStatus": "uncalibrated_contract_and_utilization_scenarios",
    }
