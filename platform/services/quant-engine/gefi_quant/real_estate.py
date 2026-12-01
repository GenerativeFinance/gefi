"""GF-M46 explicit annual rent roll, property economics and financed equity path."""

from __future__ import annotations

from copy import deepcopy
from fractions import Fraction

from .cash import NumericalError, checked, day, format_money, integer, round_even
from .cap_table import _id
from .debt import _fields, _nonnegative, debt_schedule
from .discounting import ratio
from .dated_returns import dated_irr


def underwrite_acquisition(config: dict) -> dict:
    _fields(
        config,
        {
            "currency",
            "minorDigits",
            "acquisitionDate",
            "purchasePriceMinor",
            "acquisitionCostsMinor",
            "initialCapexMinor",
            "equityContributionMinor",
            "reserveCashMinor",
            "noiDefinition",
            "financingPolicy",
            "distributionPolicy",
            "expenseOccupancyPolicy",
            "facilities",
            "periods",
            "exitNextYearNoiMinor",
            "exitCapRatePpm",
            "sellingCostPpm",
            "exitFixedCostMinor",
            "exitCapScenariosPpm",
        },
        "realEstate",
    )
    format_money("0", config["currency"], config["minorDigits"])
    if (
        config["noiDefinition"]
        != "rent_plus_other_income_minus_property_opex_excludes_debt_capex_income_tax"
        or config["financingPolicy"] != "new_acquisition_no_assumed_debt"
        or config["distributionPolicy"] != "all_excess_after_reserve_no_covenant_test"
        or config["expenseOccupancyPolicy"]
        != "fixed_opex_fixed_concessions_linear_rent"
    ):
        raise NumericalError("UNRESOLVED_UNDERWRITING_POLICY", "policy")
    start = day(config["acquisitionDate"], "acquisitionDate")
    purchase = _nonnegative(config["purchasePriceMinor"], "purchasePriceMinor")
    if purchase == 0:
        raise NumericalError("POSITIVE_PURCHASE_REQUIRED", "purchasePriceMinor")
    acquisition = checked(
        purchase
        + _nonnegative(config["acquisitionCostsMinor"], "acquisitionCostsMinor")
        + _nonnegative(config["initialCapexMinor"], "initialCapexMinor")
    )
    equity = _nonnegative(config["equityContributionMinor"], "equityContributionMinor")
    reserve = _nonnegative(config["reserveCashMinor"], "reserveCashMinor")
    facilities = deepcopy(config["facilities"])
    if not isinstance(facilities, list) or not 1 <= len(facilities) <= 20:
        raise NumericalError("FACILITY_LIMIT", "facilities")
    for f in facilities:
        if any(
            f.get(k) != "0"
            for k in [
                "openingPrincipalMinor",
                "openingUnpaidInterestMinor",
                "openingUnpaidFeesMinor",
            ]
        ):
            raise NumericalError("ASSUMED_DEBT_TERMS_UNSUPPORTED", "facilities")
    if not isinstance(config["periods"], list) or not 1 <= len(config["periods"]) <= 50:
        raise NumericalError("PERIOD_LIMIT", "periods")
    cash = checked(equity - acquisition)
    previous = start
    results = []
    investor = {start: -equity}
    property_cash = {start: -acquisition}
    acquisition_gap = None
    blocked = False
    operating_gap = False
    for i, p in enumerate(config["periods"]):
        _fields(
            p,
            {
                "startDate",
                "endExclusive",
                "rentRoll",
                "otherIncomeMinor",
                "propertyOperatingExpensesMinor",
                "capexMinor",
                "debtActions",
            },
            "period",
        )
        a, b = day(p["startDate"], "startDate"), day(p["endExclusive"], "endExclusive")
        if a != previous or (b - a).days != 365:
            raise NumericalError("ANNUAL_365_DAY_GRID_REQUIRED", "period")
        previous = b
        if not isinstance(p["rentRoll"], list) or len(p["rentRoll"]) > 1000:
            raise NumericalError("RENT_ROLL_LIMIT", "rentRoll")
        potential, occupied, concessions, seen = 0, 0, 0, set()
        for lease in p["rentRoll"]:
            _fields(
                lease,
                {"id", "annualRentMinor", "occupancyPpm", "concessionsMinor"},
                "rentRoll",
            )
            identity = _id(lease["id"])
            if identity in seen:
                raise NumericalError("DUPLICATE_RENT_LINE", identity)
            seen.add(identity)
            gross = _nonnegative(lease["annualRentMinor"], "annualRentMinor")
            earned = checked(
                round_even(
                    gross
                    * integer(lease["occupancyPpm"], 0, 1_000_000, "occupancyPpm"),
                    1_000_000,
                )
            )
            concession = _nonnegative(lease["concessionsMinor"], "concessionsMinor")
            if concession > earned:
                raise NumericalError("CONCESSIONS_EXCEED_OCCUPIED_RENT", identity)
            potential = checked(potential + gross)
            occupied = checked(occupied + earned)
            concessions = checked(concessions + concession)
        effective = checked(occupied - concessions)
        other = _nonnegative(p["otherIncomeMinor"], "otherIncomeMinor")
        opex = _nonnegative(
            p["propertyOperatingExpensesMinor"], "propertyOperatingExpensesMinor"
        )
        capex = _nonnegative(p["capexMinor"], "capexMinor")
        noi = checked(effective + other - opex)
        opening = cash
        debt = debt_schedule(
            {
                "currency": config["currency"],
                "minorDigits": config["minorDigits"],
                "openingCashMinor": str(cash),
                "reserveCashMinor": str(reserve),
                "sweepPpm": 0,
                "waterfall": "facility_priority_fees_interest_principal_then_sweep",
                "facilities": facilities,
                "periods": [
                    {
                        "startDate": p["startDate"],
                        "endExclusive": p["endExclusive"],
                        "operatingCashFlowMinor": str(checked(noi - capex)),
                        "actions": p["debtActions"],
                    }
                ],
            }
        )["periods"][0]
        if i == 0:
            acquisition_gap = checked(
                max(0, reserve - (equity + int(debt["drawsMinor"]) - acquisition))
            )
        cash = int(debt["closingCashMinor"])
        service = checked(
            sum(
                int(f["interestDueMinor"]) + int(f["mandatoryPrincipalDueMinor"])
                for f in debt["facilities"]
            )
        )
        dscr = Fraction(noi, service) if service else None
        distribution = (
            0 if int(debt["unpaidMandatoryMinor"]) else max(0, cash - reserve)
        )
        cash = checked(cash - distribution)
        gap = int(debt["fundingShortfallMinor"])
        operating_gap = operating_gap or bool(gap)
        investor[b] = checked(investor.get(b, 0) + distribution)
        property_cash[b] = checked(property_cash.get(b, 0) + noi - capex)
        results.append(
            {
                "startDate": p["startDate"],
                "endExclusive": p["endExclusive"],
                "grossPotentialRentMinor": str(potential),
                "occupiedGrossRentMinor": str(occupied),
                "concessionsMinor": str(concessions),
                "effectiveRentMinor": str(effective),
                "noiMinor": str(noi),
                "noiUnit": "currency_per_365_day_year",
                "noiOnPurchasePriceRatio": ratio(Fraction(noi, purchase)),
                "debtServiceDueMinor": str(service),
                "dscr": (
                    {"status": "finite", **ratio(dscr)}
                    if dscr is not None
                    else {"status": "undefined", "reason": "zero_debt_service"}
                ),
                "noiDebtServiceBreakEvenOccupancy": (
                    {
                        "status": "finite",
                        **ratio(
                            Fraction(opex + service - other + concessions, potential)
                        ),
                    }
                    if potential
                    else {"status": "undefined", "reason": "zero_gross_potential_rent"}
                ),
                "investorDistributionMinor": str(distribution),
                "cashOnCashBasis": "operating_cash_after_due_service_excludes_draws_and_exit",
                "cashOnCash": (
                    {
                        "status": "finite",
                        **ratio(
                            Fraction(
                                noi
                                - capex
                                - service
                                - sum(
                                    int(f["feesDueMinor"]) for f in debt["facilities"]
                                ),
                                equity,
                            )
                        ),
                    }
                    if equity
                    else {"status": "undefined", "reason": "zero_initial_equity"}
                ),
                "closingCashMinor": str(cash),
                "fundingShortfallMinor": str(gap),
                "rentResidualMinor": str(occupied - concessions - effective),
                "noiResidualMinor": str(effective + other - opex - noi),
                "cashResidualMinor": str(
                    opening
                    + noi
                    - capex
                    + int(debt["drawsMinor"])
                    - int(debt["cashPaidMinor"])
                    - distribution
                    - cash
                ),
                "debt": debt,
            }
        )
        by_id = {f["facilityId"]: f for f in debt["facilities"]}
        for f in facilities:
            state = by_id[f["id"]]
            f.update(
                openingPrincipalMinor=state["closingPrincipalMinor"],
                openingUnpaidInterestMinor=state["unpaidInterestMinor"],
                openingUnpaidFeesMinor=state["unpaidFeesMinor"],
            )
        if int(debt["unpaidMandatoryMinor"]) and i + 1 < len(config["periods"]):
            blocked = True
            break
    tail = checked(
        sum(
            int(f["openingPrincipalMinor"])
            + int(f["openingUnpaidInterestMinor"])
            + int(f["openingUnpaidFeesMinor"])
            for f in facilities
        )
    )
    metadata = {
        "model": "GF-M46",
        "modelVersion": "re-underwriting-1.0.0",
        "experimentStatus": "not_run",
        "assurance": "unsupported_complete_workload",
        "currency": config["currency"],
        "minorDigits": config["minorDigits"],
        "periods": results,
        "entryCapRate": results[0]["noiOnPurchasePriceRatio"],
        "acquisitionFundingGapMinor": str(acquisition_gap),
        "outstandingDebtAndArrearsBeforeExitMinor": str(tail),
        "comparableCoverage": {
            "status": "unavailable",
            "count": None,
            "reason": "no_authorized_dated_submarket_comparables",
        },
        "predictiveAccuracy": {
            "status": "unavailable",
            "reason": "no_held_out_observed_transactions",
        },
    }
    if blocked:
        return {
            **metadata,
            "computationStatus": "blocked_default_terms_required",
            "exit": None,
            "investorIrr": {
                "status": "unavailable",
                "reason": "incomplete_default_path",
            },
        }
    for f in facilities:
        if (
            int(f["openingPrincipalMinor"])
            and not f["prepayAllowed"]
            and day(f["maturityDate"], "maturityDate") > previous
        ):
            raise NumericalError("EXIT_PAYOFF_TERMS_REQUIRED", f["id"])
    exit_noi = _nonnegative(config["exitNextYearNoiMinor"], "exitNextYearNoiMinor")
    costs_ppm = integer(config["sellingCostPpm"], 0, 1_000_000, "sellingCostPpm")
    fixed = _nonnegative(config["exitFixedCostMinor"], "exitFixedCostMinor")

    def exit_at(cap):
        integer(cap, 1, 1_000_000, "exitCapRatePpm")
        gross = checked(round_even(exit_noi * 1_000_000, cap))
        selling = checked(round_even(gross * costs_ppm, 1_000_000) + fixed)
        net = checked(gross - selling)
        net_equity = checked(cash + net - tail)
        scenario = dict(investor)
        scenario[previous] = checked(scenario.get(previous, 0) + net_equity)
        return {
            "exitCapRatePpm": cap,
            "grossSaleMinor": str(gross),
            "sellingCostsMinor": str(selling),
            "netSaleMinor": str(net),
            "equityExitAfterPayoffRequirementMinor": str(net_equity),
            "exitFundingGapMinor": str(max(0, -net_equity)),
            "investorIrr": (
                dated_irr(scenario)
                if net_equity >= 0 and not acquisition_gap and not operating_gap
                else {"status": "unavailable", "reason": "unfunded_scenario"}
            ),
            "exitResidualMinor": str(cash + gross - selling - tail - net_equity),
        }

    exit_result = exit_at(config["exitCapRatePpm"])
    if (
        not isinstance(config["exitCapScenariosPpm"], list)
        or len(config["exitCapScenariosPpm"]) > 20
    ):
        raise NumericalError("SENSITIVITY_LIMIT", "exitCapScenariosPpm")
    sensitivities = [exit_at(cap) for cap in config["exitCapScenariosPpm"]]
    investor[previous] = checked(
        investor.get(previous, 0)
        + int(exit_result["equityExitAfterPayoffRequirementMinor"])
    )
    property_cash[previous] = checked(
        property_cash.get(previous, 0) + int(exit_result["netSaleMinor"])
    )
    return {
        **metadata,
        "computationStatus": (
            "unfunded_scenario"
            if acquisition_gap
            or operating_gap
            or int(exit_result["exitFundingGapMinor"])
            else "funded_scenario"
        ),
        "exit": exit_result,
        "exitSensitivities": sensitivities,
        "investorIrr": exit_result["investorIrr"],
        "propertyIrr": dated_irr(property_cash),
        "investorCashFlows": [
            {"date": d.isoformat(), "amountMinor": str(c)}
            for d, c in sorted(investor.items())
        ],
        "propertyCashFlows": [
            {"date": d.isoformat(), "amountMinor": str(c)}
            for d, c in sorted(property_cash.items())
        ],
    }
