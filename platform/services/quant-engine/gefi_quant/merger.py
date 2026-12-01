"""GF-M21 100% acquisition closing bridge and explicit stub-period economics."""

from fractions import Fraction
from .cash import (
    NumericalError,
    amount,
    checked,
    day,
    format_money,
    integer,
    round_even,
)
from .debt import _fields, _nonnegative
from .discounting import ratio
from .purchase_allocation import purchase_allocation


def merger(config):
    _fields(
        config,
        {
            "currency",
            "minorDigits",
            "periodStart",
            "periodEndExclusive",
            "closingDate",
            "transactionPolicy",
            "buyer",
            "target",
            "allocation",
            "cashAssetIds",
            "debtLiabilityIds",
            "newDebtMinor",
            "existingCashUseMinor",
            "financingFeesMinor",
            "afterTaxInterestRatePpmPerPeriod",
            "afterTaxCashYieldPpmPerPeriod",
            "fullPeriodAfterTaxSynergyMinor",
            "fullPeriodAfterTaxStepupAmortizationMinor",
        },
        "merger",
    )
    format_money("0", config["currency"], config["minorDigits"])
    a = day(config["periodStart"], "periodStart")
    b = day(config["periodEndExclusive"], "periodEndExclusive")
    close = day(config["closingDate"], "closingDate")
    if (
        not a <= close < b
        or not 1 <= (b - a).days <= 366
        or config["transactionPolicy"]
        != "new_100pct_acquisition_all_fees_expensed_no_tax_inference"
    ):
        raise NumericalError("MERGER_PERIOD_POLICY", "policy")
    fraction = Fraction((b - close).days, (b - a).days)
    buyer = config["buyer"]
    target = config["target"]
    _fields(
        buyer,
        {
            "cashMinor",
            "otherAssetsMinor",
            "debtMinor",
            "otherLiabilitiesMinor",
            "equityMinor",
            "units",
            "unitPriceNumerator",
            "unitPriceDenominator",
            "fullPeriodNetIncomeMinor",
            "fullPeriodOperatingCashFlowMinor",
        },
        "buyer",
    )
    _fields(
        target,
        {
            "bookAssetsMinor",
            "bookLiabilitiesMinor",
            "bookEquityMinor",
            "fullPeriodNetIncomeMinor",
            "fullPeriodOperatingCashFlowMinor",
        },
        "target",
    )
    bv = {
        k: _nonnegative(buyer[k], k)
        for k in (
            "cashMinor",
            "otherAssetsMinor",
            "debtMinor",
            "otherLiabilitiesMinor",
            "units",
            "unitPriceNumerator",
            "unitPriceDenominator",
        )
    }
    equity = amount(buyer["equityMinor"])
    if bv["cashMinor"] + bv["otherAssetsMinor"] != bv["debtMinor"] + bv[
        "otherLiabilitiesMinor"
    ] + equity or _nonnegative(
        target["bookAssetsMinor"], "bookAssetsMinor"
    ) != _nonnegative(
        target["bookLiabilitiesMinor"], "bookLiabilitiesMinor"
    ) + amount(
        target["bookEquityMinor"]
    ):
        raise NumericalError("STANDALONE_BALANCE_SHEET", "buyer_target")
    if (
        not bv["units"]
        or not bv["unitPriceNumerator"]
        or not bv["unitPriceDenominator"]
    ):
        raise NumericalError("BUYER_UNITS_PRICE", "buyer")
    allocation = config["allocation"]
    ppa = purchase_allocation(allocation)
    if (
        allocation["currency"] != config["currency"]
        or allocation["minorDigits"] != config["minorDigits"]
        or allocation["valuationDate"] != close.isoformat()
    ):
        raise NumericalError("ALLOCATION_CONTEXT", "allocation")
    if (
        allocation["noncontrollingFairValueMinor"] != "0"
        or allocation["previousInterestFairValueMinor"] != "0"
    ):
        raise NumericalError("UNSUPPORTED_PREVIOUS_OR_NCI", "allocation")
    metadata = {
        "model": "GF-M21",
        "modelVersion": "merger-1.0.0",
        "experimentStatus": "not_run",
        "assurance": "unsupported_complete_workload",
        "currency": config["currency"],
        "minorDigits": config["minorDigits"],
        "ownedPeriodFraction": ratio(fraction),
        "purchaseAllocation": ppa,
    }
    if ppa["computationStatus"] != "computed_provisional":
        return {
            **metadata,
            "computationStatus": "blocked_purchase_accounting_review",
            "closingBalanceSheet": None,
        }
    assets = {x["id"]: int(x["fairValueMinor"]) for x in allocation["assets"]}
    liabilities = {x["id"]: int(x["fairValueMinor"]) for x in allocation["liabilities"]}
    for key, available in [("cashAssetIds", assets), ("debtLiabilityIds", liabilities)]:
        ids = config[key]
        if (
            not isinstance(ids, list)
            or any(not isinstance(x, str) or x not in available for x in ids)
            or len(set(ids)) != len(ids)
        ):
            raise NumericalError("ALLOCATION_ITEM_CLASSIFICATION", key)
    acq_cash = checked(sum(assets[x] for x in config["cashAssetIds"]))
    assumed_debt = checked(sum(liabilities[x] for x in config["debtLiabilityIds"]))
    new_debt = _nonnegative(config["newDebtMinor"], "newDebtMinor")
    cash_use = _nonnegative(config["existingCashUseMinor"], "existingCashUseMinor")
    fin_fee = _nonnegative(config["financingFeesMinor"], "financingFeesMinor")
    if cash_use > bv["cashMinor"]:
        raise NumericalError("EXISTING_CASH_EXCEEDED", "existingCashUseMinor")
    fees = checked(int(allocation["transactionExpenseMinor"]) + fin_fee)
    uses = checked(int(allocation["cashConsiderationMinor"]) + fees)
    sources = checked(new_debt + cash_use)
    gap = max(0, uses - sources)
    if gap:
        return {
            **metadata,
            "computationStatus": "blocked_insufficient_funding",
            "fundingGapMinor": str(gap),
            "closingBalanceSheet": None,
        }
    retained = sources - uses
    cash = checked(bv["cashMinor"] - cash_use + retained + acq_cash)
    other_assets = checked(
        bv["otherAssetsMinor"]
        + sum(assets.values())
        - acq_cash
        + int(ppa["goodwillMinor"])
    )
    debt = checked(bv["debtMinor"] + new_debt + assumed_debt)
    other_liab = checked(
        bv["otherLiabilitiesMinor"]
        + sum(liabilities.values())
        - assumed_debt
        + int(allocation["deferredTaxLiabilityMinor"])
        + int(allocation["contingentFairValueMinor"])
    )
    closing_equity = checked(equity + int(allocation["stockFairValueMinor"]) - fees)
    price = Fraction(bv["unitPriceNumerator"], bv["unitPriceDenominator"])
    new_units = Fraction(int(allocation["stockFairValueMinor"])) / price
    weighted_units = bv["units"] + new_units * fraction
    interest = (
        Fraction(
            new_debt
            * integer(
                config["afterTaxInterestRatePpmPerPeriod"],
                0,
                1000000,
                "afterTaxInterestRatePpmPerPeriod",
            ),
            1000000,
        )
        * fraction
    )
    lost_yield = (
        Fraction(
            cash_use
            * integer(
                config["afterTaxCashYieldPpmPerPeriod"],
                0,
                1000000,
                "afterTaxCashYieldPpmPerPeriod",
            ),
            1000000,
        )
        * fraction
    )
    synergy = amount(config["fullPeriodAfterTaxSynergyMinor"]) * fraction
    amort = (
        _nonnegative(
            config["fullPeriodAfterTaxStepupAmortizationMinor"],
            "fullPeriodAfterTaxStepupAmortizationMinor",
        )
        * fraction
    )
    income = (
        amount(buyer["fullPeriodNetIncomeMinor"])
        + amount(target["fullPeriodNetIncomeMinor"]) * fraction
        + synergy
        - amort
        - interest
        - lost_yield
        - fees
    )
    op_cash = (
        amount(buyer["fullPeriodOperatingCashFlowMinor"])
        + amount(target["fullPeriodOperatingCashFlowMinor"]) * fraction
        + synergy
        - interest
        - lost_yield
        - fees
    )
    return {
        **metadata,
        "computationStatus": "computed_provisional",
        "fundingGapMinor": "0",
        "sourcesMinor": str(sources),
        "cashUsesMinor": str(uses),
        "retainedFinancingCashMinor": str(retained),
        "sourcesUsesResidualMinor": str(sources - uses - retained),
        "closingBalanceSheet": {
            "cashMinor": str(cash),
            "otherAssetsMinor": str(other_assets),
            "debtMinor": str(debt),
            "otherLiabilitiesMinor": str(other_liab),
            "equityMinor": str(closing_equity),
            "residualMinor": str(
                cash + other_assets - debt - other_liab - closing_equity
            ),
        },
        "newUnitsExact": ratio(new_units),
        "closingUnitsExact": ratio(bv["units"] + new_units),
        "weightedAverageUnitsExact": ratio(weighted_units),
        "proFormaNetIncomeExactMinor": ratio(income),
        "proFormaNetIncomeMinor": str(
            checked(round_even(income.numerator, income.denominator))
        ),
        "proFormaOperatingCashFlowExactMinor": ratio(op_cash),
        "netIncomeToOperatingCashBridgeMinor": ratio(op_cash - income),
        "periodFinancingExpenseExactMinor": ratio(interest + lost_yield),
        "assumptionsStatus": "synergies_and_policy_inputs_not_observed_outcomes",
    }
