"""GF-M22 exact multi-period EPS and explicitly funded sensitivity scenarios."""

from copy import deepcopy
from fractions import Fraction
from itertools import product
from .cash import NumericalError, amount, checked, day, integer, round_even
from .debt import _fields
from .discounting import ratio
from .merger_forecast import merger_forecast, _fraction


def accretion_dilution_forecast(c):
    _fields(c, {"forecast", "splitEvents"}, "accretionForecast")
    forecast = merger_forecast(c["forecast"])
    events = c["splitEvents"]
    if not isinstance(events, list) or len(events) > 120:
        raise NumericalError("SPLIT_EVENT_LIMIT", "splitEvents")
    starts = {day(p["startDate"], "startDate") for p in c["forecast"]["periods"]}
    splits = {}
    prior = None
    for event in events:
        _fields(event, {"date", "numerator", "denominator"}, "splitEvent")
        date = day(event["date"], "splitDate")
        if date not in starts or (prior is not None and date <= prior):
            raise NumericalError("SPLIT_REPORT_BOUNDARY_REQUIRED", "date")
        prior = date
        splits[date] = Fraction(
            integer(event["numerator"], 1, 1000000, "splitNumerator"),
            integer(event["denominator"], 1, 1000000, "splitDenominator"),
        )
    meta = {
        "model": "GF-M22",
        "modelVersion": "accretion-forecast-1.0.0",
        "experimentStatus": "not_run",
        "assurance": "unsupported_complete_workload",
        "currency": forecast["currency"],
        "minorDigits": forecast["minorDigits"],
        "forecast": forecast,
        "epsUnit": "currency_minor_per_weighted_share",
    }
    if forecast["computationStatus"] != "computed_provisional":
        return {
            **meta,
            "computationStatus": forecast["computationStatus"],
            "periods": None,
        }
    original = int(c["forecast"]["transaction"]["buyer"]["units"])
    factor = Fraction(1)
    rows = []
    for period in forecast["periods"]:
        start = day(period["startDate"], "startDate")
        factor *= splits.get(start, Fraction(1))
        weighted = _fraction(period["weightedAverageUnitsExact"]) * factor
        buyer = original * factor
        income = _fraction(period["reportedNetIncomeExactMinor"])
        standalone = Fraction(int(period["standaloneBuyerNetIncomeMinor"])) / buyer
        eps = income / weighted
        change = eps - standalone
        owned = _fraction(period["ownedPeriodFraction"])
        supplied = amount(period["fullPeriodAfterTaxSynergyMinor"])
        required = supplied + (standalone * weighted - income) / owned
        residual = (income + (required - supplied) * owned) / weighted - standalone
        rows.append(
            {
                "startDate": period["startDate"],
                "endExclusive": period["endExclusive"],
                "cumulativeSplitFactor": ratio(factor),
                "weightedAverageUnits": ratio(weighted),
                "standaloneBuyerUnits": ratio(buyer),
                "standaloneEps": ratio(standalone),
                "proFormaEps": ratio(eps),
                "absoluteEpsChange": ratio(change),
                "relativeChange": (
                    ratio(change / standalone) if standalone > 0 else None
                ),
                "relativeChangeStatus": (
                    "defined"
                    if standalone > 0
                    else (
                        "undefined_zero_baseline"
                        if standalone == 0
                        else "undefined_negative_baseline"
                    )
                ),
                "breakEvenFullPeriodAfterTaxSynergyMinor": ratio(required),
                "integerSynergyMinorAtOrAboveBreakEven": str(
                    checked(-(-required.numerator // required.denominator))
                ),
                "breakEvenEpsResidual": ratio(residual),
                "breakEvenBasis": "current_period_synergy_only_same_prior_debt_path",
                "breakEvenFundingFeasibility": "not_evaluated_rerun_posted_scenario_required",
                "accretionInterpretation": "arithmetic_comparison_not_economic_value",
            }
        )
    return {
        **meta,
        "computationStatus": "computed_provisional",
        "periods": rows,
        "shareBasis": "all_buyer_and_issued_units_split_together_no_operational_issuance_claim",
    }


def _axis(values, field, parse):
    if not isinstance(values, list) or not 1 <= len(values) <= 5:
        raise NumericalError("SENSITIVITY_AXIS_LIMIT", field)
    result = [parse(x) for x in values]
    if result != sorted(set(result)):
        raise NumericalError("SENSITIVITY_AXIS_ORDER", field)
    return result


def accretion_dilution_sensitivity(c):
    return _sensitivity(c, accretion_dilution_forecast)


def _sensitivity(c, evaluate):
    _fields(
        c,
        {
            "baseForecast",
            "splitEvents",
            "priceMultipliersPpm",
            "cashMixPpm",
            "synergyChangesMinor",
            "fundingPolicy",
        },
        "accretionSensitivity",
    )
    if c["fundingPolicy"] != "fixed_new_debt_cap_existing_cash_and_retain_excess":
        raise NumericalError("SENSITIVITY_FUNDING_POLICY", "fundingPolicy")
    prices = _axis(
        c["priceMultipliersPpm"],
        "priceMultipliersPpm",
        lambda x: integer(x, 1, 5000000, "priceMultiplierPpm"),
    )
    mixes = _axis(
        c["cashMixPpm"], "cashMixPpm", lambda x: integer(x, 0, 1000000, "cashMixPpm")
    )
    shocks = _axis(
        c["synergyChangesMinor"],
        "synergyChangesMinor",
        lambda x: amount(x, "synergyChangeMinor"),
    )
    base = evaluate(
        {"forecast": c["baseForecast"], "splitEvents": c["splitEvents"]}
    )
    meta = {
        "model": "GF-M22",
        "modelVersion": "accretion-sensitivity-1.0.0",
        "experimentStatus": "not_run",
        "assurance": "unsupported_complete_workload",
        "currency": base["currency"],
        "minorDigits": base["minorDigits"],
        "base": base,
        "fundingPolicy": c["fundingPolicy"],
    }
    if base["computationStatus"] != "computed_provisional":
        return {**meta, "computationStatus": base["computationStatus"], "cells": None}
    tx = c["baseForecast"]["transaction"]
    a = tx["allocation"]
    count = len(prices) * len(mixes) * len(shocks)
    work = count * a["horizonMonths"] * max(1, 2 * len(a["assets"]))
    if (
        work > 1000000
        or count
        * len(c["baseForecast"]["periods"])
        * max(1, len(c["baseForecast"]["acquisitionDebt"]["facilities"]))
        > 5000
    ):
        raise NumericalError("SENSITIVITY_RESOURCE_LIMIT", "grid")
    consideration = checked(
        int(a["cashConsiderationMinor"]) + int(a["stockFairValueMinor"])
    )
    oldcash = int(a["cashConsiderationMinor"])
    cashuse = int(tx["existingCashUseMinor"])
    available = int(tx["buyer"]["cashMinor"])
    initialprice = Fraction(
        int(tx["buyer"]["unitPriceNumerator"]), int(tx["buyer"]["unitPriceDenominator"])
    )
    cells = []
    blocked = 0
    for multiplier, mix, shock in product(prices, mixes, shocks):
        candidate = deepcopy(c["baseForecast"])
        ct = candidate["transaction"]
        ca = ct["allocation"]
        price = initialprice * Fraction(multiplier, 1000000)
        ct["buyer"].update(
            unitPriceNumerator=str(checked(price.numerator)),
            unitPriceDenominator=str(checked(price.denominator)),
        )
        cash = round_even(consideration * mix, 1000000)
        ca.update(
            cashConsiderationMinor=str(cash),
            stockFairValueMinor=str(consideration - cash),
        )
        ct["existingCashUseMinor"] = str(
            min(available, max(0, cashuse + cash - oldcash))
        )
        candidate["stepup"]["allocation"] = deepcopy(ca)
        for period in candidate["periods"]:
            period["fullPeriodAfterTaxSynergyMinor"] = str(
                checked(amount(period["fullPeriodAfterTaxSynergyMinor"]) + shock)
            )
        outcome = evaluate(
            {"forecast": candidate, "splitEvents": c["splitEvents"]}
        )
        status = outcome["computationStatus"]
        isblocked = status != "computed_provisional"
        blocked += isblocked
        cells.append(
            {
                "priceMultiplierPpm": multiplier,
                "cashMixPpm": mix,
                "synergyChangeMinor": str(shock),
                "newDebtMinor": ct["newDebtMinor"],
                "existingCashUsedMinor": ct["existingCashUseMinor"],
                "cashConsiderationMinor": ca["cashConsiderationMinor"],
                "stockConsiderationMinor": ca["stockFairValueMinor"],
                "computationStatus": status,
                "periods": outcome["periods"],
            }
        )
    return {
        **meta,
        "computationStatus": (
            "computed_with_blocked_cells" if blocked else "computed_provisional"
        ),
        "cellCount": len(cells),
        "blockedCellCount": blocked,
        "computedCellCount": len(cells) - blocked,
        "cells": cells,
        "timingPolicy": "supplied_postclose_dates_and_flows_fixed_no_hidden_timing_inference",
        "scenarioInterpretation": "bounded_arithmetic_sensitivities_not_forecast_distribution",
    }
