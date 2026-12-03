"""GF-M21 post-close cash/debt and reporting earnings with incremental PPA charges."""

from copy import deepcopy
from datetime import timedelta
from fractions import Fraction
from .cash import NumericalError, amount, checked, day, integer, round_even
from .debt import _fields, _nonnegative, debt_schedule, FACILITY_FIELDS
from .discounting import ratio
from .merger import merger
from .purchase_allocation_stepup import purchase_allocation_stepup


def _fraction(x):
    return Fraction(int(x["numerator"]), int(x["denominator"]))


def _post(x):
    return checked(round_even(x.numerator, x.denominator))


def merger_forecast(c):
    _fields(
        c,
        {"transaction", "stepup", "acquisitionDebt", "periods", "forecastPolicy"},
        "mergerForecast",
    )
    if (
        c["forecastPolicy"]
        != "explicit_postclose_flows_existing_debt_in_standalone_no_new_draws"
    ):
        raise NumericalError("MERGER_FORECAST_POLICY", "forecastPolicy")
    tx = c["transaction"]
    closing = merger(tx)
    stepup = purchase_allocation_stepup(c["stepup"])
    if c["stepup"]["allocation"] != tx["allocation"]:
        raise NumericalError("STEPUP_TRANSACTION_CONTEXT", "stepup")
    meta = {
        "model": "GF-M21",
        "modelVersion": "merger-forecast-1.0.0",
        "experimentStatus": "not_run",
        "assurance": "unsupported_complete_workload",
        "currency": tx["currency"],
        "minorDigits": tx["minorDigits"],
        "purchaseAccountingStepup": stepup,
        "forecastBalanceSheetStatus": "unavailable_working_capital_and_other_accrual_bridges_required",
    }
    if (
        closing["computationStatus"] != "computed_provisional"
        or stepup["computationStatus"] != "computed_provisional"
    ):
        return {
            **meta,
            "computationStatus": "blocked_closing_or_purchase_review",
            "periods": None,
            "closing": None,
        }
    book = c["stepup"]
    bookassets = sum(int(x["bookValueMinor"]) for x in book["bookAssets"])
    bookliabs = sum(int(x["bookValueMinor"]) for x in book["bookLiabilities"]) + int(
        book["bookDeferredTaxLiabilityMinor"]
    )
    if (
        bookassets != int(tx["target"]["bookAssetsMinor"])
        or bookliabs != int(tx["target"]["bookLiabilitiesMinor"])
        or book["bookEquityMinor"] != tx["target"]["bookEquityMinor"]
    ):
        raise NumericalError("TARGET_STEPUP_BOOK_CONTEXT", "stepup")
    selected = {
        k: closing[k]
        for k in [
            "sourcesMinor",
            "cashUsesMinor",
            "retainedFinancingCashMinor",
            "sourcesUsesResidualMinor",
            "closingBalanceSheet",
            "newUnitsExact",
            "closingUnitsExact",
        ]
    }
    meta["closing"] = selected
    periods = c["periods"]
    debt = deepcopy(c["acquisitionDebt"])
    if (
        not isinstance(periods, list)
        or not 1 <= len(periods) <= 120
        or not isinstance(debt, dict)
        or not isinstance(debt.get("periods"), list)
        or len(debt["periods"]) != len(periods)
    ):
        raise NumericalError("FORECAST_PERIOD_LIMIT", "periods")
    if (
        debt.get("currency") != tx["currency"]
        or debt.get("minorDigits") != tx["minorDigits"]
        or debt.get("openingCashMinor") != "0"
        or not isinstance(debt.get("facilities"), list)
    ):
        raise NumericalError("ACQUISITION_DEBT_CONTEXT", "acquisitionDebt")
    principal = 0
    for facility in debt["facilities"]:
        _fields(facility, FACILITY_FIELDS, "facility")
        principal += _nonnegative(
            facility["openingPrincipalMinor"], "openingPrincipalMinor"
        )
        if (
            facility["openingUnpaidInterestMinor"] != "0"
            or facility["openingUnpaidFeesMinor"] != "0"
        ):
            raise NumericalError("ACQUISITION_DEBT_ARREARS", "acquisitionDebt")
    if principal != int(tx["newDebtMinor"]):
        raise NumericalError("ACQUISITION_DEBT_PRINCIPAL", "acquisitionDebt")
    debt["openingCashMinor"] = closing["closingBalanceSheet"]["cashMinor"]
    close = day(tx["closingDate"], "closingDate")
    prior = None
    prepared = []
    horizonend = day(stepup["months"][-1]["date"], "date") + timedelta(days=1)
    for i, (period, dp) in enumerate(zip(periods, debt["periods"])):
        _fields(
            dp,
            {"startDate", "endExclusive", "operatingCashFlowMinor", "actions"},
            "debtPeriod",
        )
        _fields(
            period,
            {
                "startDate",
                "endExclusive",
                "buyerFullPeriodNetIncomeMinor",
                "buyerPostCloseNetIncomeMinor",
                "targetPostCloseNetIncomeMinor",
                "buyerPostCloseOperatingCashMinor",
                "targetPostCloseOperatingCashMinor",
                "targetBookAmortizationIncludedMinor",
                "fullPeriodAfterTaxSynergyMinor",
                "incomeInterestTaxShieldPpm",
                "incomeAmortizationTaxShieldPpm",
                "cashTaxShieldMinor",
                "afterTaxCashYieldPpmPerPeriod",
            },
            "forecastPeriod",
        )
        a = day(period["startDate"], "startDate")
        b = day(period["endExclusive"], "endExclusive")
        ownedstart = max(a, close)
        if (
            not 1 <= (b - a).days <= 366
            or (
                i == 0
                and (
                    period["startDate"] != tx["periodStart"]
                    or period["endExclusive"] != tx["periodEndExclusive"]
                )
            )
            or (prior is not None and a != prior)
            or b > horizonend
        ):
            raise NumericalError("MERGER_FORECAST_GRID", "period")
        if (
            dp.get("startDate") != ownedstart.isoformat()
            or dp.get("endExclusive") != period["endExclusive"]
            or dp.get("operatingCashFlowMinor") != "0"
        ):
            raise NumericalError("FORECAST_DEBT_GRID", "acquisitionDebt")
        prior = b
        fraction = Fraction((b - ownedstart).days, (b - a).days)
        charges = [
            x for x in stepup["months"] if ownedstart <= day(x["date"], "date") < b
        ]
        increment = checked(sum(int(x["incrementalChargeMinor"]) for x in charges))
        bookcharge = checked(sum(int(x["standaloneBookChargeMinor"]) for x in charges))
        if (
            _nonnegative(
                period["targetBookAmortizationIncludedMinor"],
                "targetBookAmortizationIncludedMinor",
            )
            != bookcharge
        ):
            raise NumericalError("TARGET_BOOK_CHARGE_CONTEXT", "period")
        ni = amount(period["buyerFullPeriodNetIncomeMinor"])
        postni = amount(period["buyerPostCloseNetIncomeMinor"])
        target = amount(period["targetPostCloseNetIncomeMinor"])
        buyer_cash = amount(period["buyerPostCloseOperatingCashMinor"])
        target_cash = amount(period["targetPostCloseOperatingCashMinor"])
        if ownedstart == a and ni != postni:
            raise NumericalError("BUYER_POSTCLOSE_EARNINGS_CONTEXT", "period")
        interestshield = integer(
            period["incomeInterestTaxShieldPpm"],
            0,
            1000000,
            "incomeInterestTaxShieldPpm",
        )
        amortshield = integer(
            period["incomeAmortizationTaxShieldPpm"],
            0,
            1000000,
            "incomeAmortizationTaxShieldPpm",
        )
        cashshield = _nonnegative(period["cashTaxShieldMinor"], "cashTaxShieldMinor")
        yieldrate = integer(
            period["afterTaxCashYieldPpmPerPeriod"],
            0,
            1000000,
            "afterTaxCashYieldPpmPerPeriod",
        )
        synergy = amount(period["fullPeriodAfterTaxSynergyMinor"]) * fraction
        lostyield = (
            Fraction(int(tx["existingCashUseMinor"]) * yieldrate, 1000000) * fraction
        )
        cash = buyer_cash + target_cash + synergy - lostyield + cashshield
        amort = Fraction(increment * (1000000 - amortshield), 1000000)
        if not isinstance(dp.get("actions"), list) or any(
            not isinstance(x, dict) for x in dp["actions"]
        ):
            raise NumericalError("FORECAST_DEBT_ACTION_REQUIRED", "actions")
        if any(x.get("drawMinor") != "0" for x in dp["actions"]):
            raise NumericalError("UNSUPPORTED_FORECAST_NEW_DRAWS", "actions")
        dp["operatingCashFlowMinor"] = str(_post(cash))
        prepared.append(
            {
                "startDate": a.isoformat(),
                "endExclusive": b.isoformat(),
                "ownedPeriodFraction": ratio(fraction),
                "weightedAverageUnitsExact": ratio(
                    int(tx["buyer"]["units"])
                    + _fraction(closing["newUnitsExact"]) * fraction
                ),
                "standaloneBuyerNetIncomeMinor": str(ni),
                "buyerPostCloseNetIncomeMinor": str(postni),
                "targetPostCloseNetIncomeMinor": str(target),
                "targetBookAmortizationIncludedMinor": str(bookcharge),
                "incrementalPretaxAmortizationMinor": str(increment),
                "afterTaxIncrementalAmortizationExactMinor": ratio(amort),
                "fullPeriodAfterTaxSynergyMinor": period[
                    "fullPeriodAfterTaxSynergyMinor"
                ],
                "postCloseSynergyExactMinor": ratio(synergy),
                "cashTaxShieldMinor": str(cashshield),
                "postCloseOperatingCashBeforeAcquisitionDebtExactMinor": ratio(cash),
                "postCloseOperatingCashPostedMinor": str(_post(cash)),
                "lostCashYieldExactMinor": ratio(lostyield),
                "_ni": ni + target + synergy - amort - lostyield,
                "_postni": postni + target + synergy - amort - lostyield,
                "_interestshield": interestshield,
            }
        )
    actual = debt_schedule(debt)
    fees = checked(
        int(tx["allocation"]["transactionExpenseMinor"]) + int(tx["financingFeesMinor"])
    )
    rows = []
    for i, (row, period) in enumerate(zip(prepared, actual["periods"])):
        interest = checked(
            sum(int(x["accruedInterestMinor"]) for x in period["facilities"])
        )
        paid = checked(sum(int(x["interestPaidMinor"]) for x in period["facilities"]))
        loanfees = checked(
            sum(int(x["accruedFeesMinor"]) for x in period["facilities"])
        )
        expense = Fraction(interest * (1000000 - row.pop("_interestshield")), 1000000)
        closingexpense = fees if i == 0 else 0
        net = row.pop("_ni") - expense - loanfees - closingexpense
        postnet = row.pop("_postni") - expense - loanfees
        rows.append(
            {
                **row,
                "reportedNetIncomeExactMinor": ratio(net),
                "reportedNetIncomePostedMinor": str(_post(net)),
                "postCloseNetIncomeExcludingAlreadyBookedClosingFeesExactMinor": ratio(
                    postnet
                ),
                "acquisitionInterestAccruedMinor": str(interest),
                "acquisitionInterestPaidMinor": str(paid),
                "afterTaxAcquisitionInterestExactMinor": ratio(expense),
                "recurringAcquisitionFeesMinor": str(loanfees),
                "closingFeesExpensedInReportMinor": str(closingexpense),
                "closingFeesPaidAgainMinor": "0",
                "closingCashMinor": period["closingCashMinor"],
                "cashRollforwardResidualMinor": period["cashResidualMinor"],
                "acquisitionDebtClosingMinor": str(
                    checked(
                        sum(
                            int(x["closingPrincipalMinor"])
                            for x in period["facilities"]
                        )
                    )
                ),
                "fundingShortfallMinor": period["fundingShortfallMinor"],
            }
        )
    return {
        **meta,
        "computationStatus": (
            "computed_provisional"
            if actual["fundingStatus"] == "covered"
            else "blocked_debt_funding"
        ),
        "periods": rows,
        "uncomputedPeriodCount": len(prepared) - len(rows),
        "acquisitionDebtSchedule": actual,
        "assumptionsStatus": "supplied_postclose_standalone_flows_and_tax_effects_not_predicted_synergies",
    }
