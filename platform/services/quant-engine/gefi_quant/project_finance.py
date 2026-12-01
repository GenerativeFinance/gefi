"""GF-M42 linked project/sponsor cash and explicit portfolio coverage policy."""

from __future__ import annotations

from copy import deepcopy
from fractions import Fraction

from .cash import NumericalError, amount, checked, day, format_money, integer
from .debt import _fields, _nonnegative, debt_schedule
from .discounting import npv, ratio
from .dated_returns import dated_irr


def project_finance(config: dict) -> dict:
    _fields(
        config,
        {
            "currency",
            "minorDigits",
            "openingCashMinor",
            "reserveCashMinor",
            "periodDays",
            "facilities",
            "periods",
            "cfadsDefinition",
            "dscrDefinition",
            "llcrDefinition",
            "reservePolicy",
            "dscrMinimumPpm",
            "llcrMinimumPpm",
            "loanDiscountRatePpmPerPeriod",
        },
        "projectFinance",
    )
    format_money("0", config["currency"], config["minorDigits"])
    if (
        config["cfadsDefinition"] != "revenue_minus_cash_opex_tax_wc_maintenance_capex"
        or config["dscrDefinition"]
        != "cfads_over_due_interest_and_mandatory_principal_excludes_fees_sweep"
        or config["llcrDefinition"]
        != "portfolio_operation_cfads_to_latest_current_loan_maturity_over_drawn_principal"
        or config["reservePolicy"]
        != "available_for_mandatory_service_refill_before_distributions"
    ):
        raise NumericalError("UNRESOLVED_PROJECT_COVENANT_POLICY", "policy")
    cash = _nonnegative(config["openingCashMinor"], "openingCashMinor")
    reserve = _nonnegative(config["reserveCashMinor"], "reserveCashMinor")
    days = integer(config["periodDays"], 1, 366, "periodDays")
    dscr_min = Fraction(
        integer(config["dscrMinimumPpm"], 0, 10_000_000, "dscrMinimumPpm"), 1_000_000
    )
    llcr_min = Fraction(
        integer(config["llcrMinimumPpm"], 0, 10_000_000, "llcrMinimumPpm"), 1_000_000
    )
    npv([0], config["loanDiscountRatePpmPerPeriod"])
    if (
        not isinstance(config["periods"], list)
        or not 1 <= len(config["periods"]) <= 120
    ):
        raise NumericalError("PERIOD_LIMIT", "periods")
    drivers, previous = [], None
    keys = {
        "startDate",
        "endExclusive",
        "phase",
        "revenueMinor",
        "cashOperatingCostMinor",
        "taxPaidMinor",
        "workingCapitalIncreaseMinor",
        "maintenanceCapexMinor",
        "constructionCapexMinor",
        "equityContributionMinor",
        "permittedDistributionMinorMax",
        "debtActions",
    }
    for p in config["periods"]:
        _fields(p, keys, "period")
        a, b = day(p["startDate"], "startDate"), day(p["endExclusive"], "endExclusive")
        if (b - a).days != days or (previous is not None and a != previous):
            raise NumericalError("PROJECT_PERIOD_GRID", "period")
        previous = b
        if p["phase"] not in ("construction", "operation"):
            raise NumericalError("PROJECT_PHASE", "phase")
        v = {
            key: _nonnegative(p[key], key)
            for key in keys
            - {
                "startDate",
                "endExclusive",
                "phase",
                "workingCapitalIncreaseMinor",
                "debtActions",
            }
        }
        v["workingCapitalIncreaseMinor"] = amount(
            p["workingCapitalIncreaseMinor"], "workingCapitalIncreaseMinor"
        )
        cfads = checked(
            v["revenueMinor"]
            - v["cashOperatingCostMinor"]
            - v["taxPaidMinor"]
            - v["workingCapitalIncreaseMinor"]
            - v["maintenanceCapexMinor"]
        )
        drivers.append({**p, "_v": v, "_cfads": cfads})
    facilities = deepcopy(config["facilities"])
    results, sponsor_cash, project_cash, breaches = [], {}, {}, []
    status = "computed"
    for i, p in enumerate(drivers):
        v = p["_v"]
        a, b = day(p["startDate"], "startDate"), day(p["endExclusive"], "endExclusive")
        opening = cash
        operating = checked(
            p["_cfads"] - v["constructionCapexMinor"] + v["equityContributionMinor"]
        )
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
                        "operatingCashFlowMinor": str(operating),
                        "actions": p["debtActions"],
                    }
                ],
            }
        )["periods"][0]
        cash = amount(debt["closingCashMinor"])
        service = checked(
            sum(
                int(f["interestDueMinor"]) + int(f["mandatoryPrincipalDueMinor"])
                for f in debt["facilities"]
            )
        )
        dscr = Fraction(p["_cfads"], service) if service else None
        principal = checked(
            sum(int(f["principalBeforePaymentMinor"]) for f in debt["facilities"])
        )
        maturities = [
            day(f["maturityDate"], "maturityDate")
            for f in debt["facilities"]
            if int(f["principalBeforePaymentMinor"])
        ]
        llcr = None
        llcr_reason = "zero_drawn_principal"
        if principal:
            maturity = max(maturities)
            future = [
                q
                for q in drivers[i:]
                if day(q["endExclusive"], "endExclusive") <= maturity
            ]
            if future and day(future[-1]["endExclusive"], "endExclusive") == maturity:
                eligible = [
                    q["_cfads"] if q["phase"] == "operation" else 0 for q in future
                ]
                llcr = (
                    npv([0] + eligible, config["loanDiscountRatePpmPerPeriod"])
                    / principal
                )
            else:
                llcr_reason = "incomplete_loan_life_cashflows"
        if p["phase"] == "construction":
            covenant = "not_tested_construction"
        elif (
            dscr is not None and dscr < dscr_min or llcr is not None and llcr < llcr_min
        ):
            covenant = "breach"
        elif principal and llcr is None:
            covenant = "unavailable"
        elif not principal and dscr is None:
            covenant = "not_applicable_no_debt"
        else:
            covenant = "compliant_with_declared_definitions"
        if covenant == "breach":
            breaches.append(p["endExclusive"])
        trapped = covenant in (
            "breach",
            "unavailable",
            "not_tested_construction",
        ) or bool(int(debt["fundingShortfallMinor"]))
        distribution = (
            0
            if trapped
            else min(v["permittedDistributionMinorMax"], max(0, cash - reserve))
        )
        cash = checked(cash - distribution)
        reserve_balance = min(reserve, max(0, cash))
        result = {
            "startDate": p["startDate"],
            "endExclusive": p["endExclusive"],
            "phase": p["phase"],
            "cfadsMinor": str(p["_cfads"]),
            "debtServiceDueMinor": str(service),
            "dscr": (
                {"status": "finite", **ratio(dscr)}
                if dscr is not None
                else {"status": "undefined", "reason": "zero_debt_service"}
            ),
            "llcr": (
                {"status": "finite", **ratio(llcr)}
                if llcr is not None
                else {
                    "status": "unavailable" if principal else "undefined",
                    "reason": llcr_reason,
                }
            ),
            "covenantStatus": covenant,
            "cashTrap": trapped,
            "sponsorDistributionMinor": str(distribution),
            "closingCashMinor": str(cash),
            "closingReserveMinor": str(reserve_balance),
            "reserveShortfallMinor": str(reserve - reserve_balance),
            "fundingShortfallMinor": debt["fundingShortfallMinor"],
            "cashResidualMinor": str(
                opening
                + operating
                + int(debt["drawsMinor"])
                - int(debt["cashPaidMinor"])
                - distribution
                - cash
            ),
            "debt": debt,
        }
        results.append(result)
        sponsor_cash[a] = checked(sponsor_cash.get(a, 0) - v["equityContributionMinor"])
        sponsor_cash[b] = checked(sponsor_cash.get(b, 0) + distribution)
        project_cash[b] = checked(
            project_cash.get(b, 0) + p["_cfads"] - v["constructionCapexMinor"]
        )
        by_id = {f["facilityId"]: f for f in debt["facilities"]}
        for f in facilities:
            state = by_id[f["id"]]
            f.update(
                openingPrincipalMinor=state["closingPrincipalMinor"],
                openingUnpaidInterestMinor=state["unpaidInterestMinor"],
                openingUnpaidFeesMinor=state["unpaidFeesMinor"],
            )
        if int(debt["unpaidMandatoryMinor"]) and i + 1 < len(drivers):
            status = "blocked_default_terms_required"
            break
    coverages = [
        Fraction(int(p["dscr"]["numerator"]), int(p["dscr"]["denominator"]))
        for p in results
        if p["phase"] == "operation" and p["dscr"]["status"] == "finite"
    ]
    return {
        "model": "GF-M42",
        "modelVersion": "project-finance-1.0.0",
        "experimentStatus": "not_run",
        "assurance": "unsupported_complete_workload",
        "currency": config["currency"],
        "minorDigits": config["minorDigits"],
        "computationStatus": status,
        "periods": results,
        "breachDates": breaches,
        "minimumOperationDscr": ratio(min(coverages)) if coverages else None,
        "debtTailMinor": str(
            checked(sum(int(f["openingPrincipalMinor"]) for f in facilities))
        ),
        "sponsorCashFlows": [
            {"date": d.isoformat(), "amountMinor": str(c)}
            for d, c in sorted(sponsor_cash.items())
        ],
        "projectCashFlows": [
            {"date": d.isoformat(), "amountMinor": str(c)}
            for d, c in sorted(project_cash.items())
        ],
        "sponsorIrr": (
            dated_irr(sponsor_cash)
            if status == "computed"
            else {"status": "unavailable", "reason": "incomplete_default_path"}
        ),
        "projectIrr": (
            dated_irr(project_cash)
            if status == "computed"
            else {"status": "unavailable", "reason": "incomplete_default_path"}
        ),
    }
