"""GF-M47 common-horizon unlevered pre-tax economic cash-cost comparison."""

from __future__ import annotations

from datetime import timedelta
from fractions import Fraction

from .cash import NumericalError, checked, day, format_money, integer, round_even
from .debt import _fields, _nonnegative
from .discounting import npv, ratio


def lease_vs_buy(config: dict) -> dict:
    _fields(
        config,
        {
            "currency",
            "minorDigits",
            "valuationDate",
            "periodDays",
            "discountRatePpmPerPeriod",
            "economicPolicy",
            "servicePolicy",
            "purchaseCostMinor",
            "purchaseResidualMinor",
            "leaseUpfrontMinor",
            "leaseDepositMinor",
            "leaseDepositRefundMinor",
            "terminationPeriodIndex",
            "terminationFeeMinor",
            "periods",
            "residualScenariosMinor",
        },
        "leaseBuy",
    )
    format_money("0", config["currency"], config["minorDigits"])
    if (
        config["economicPolicy"] != "unlevered_pre_tax_no_accounting_policy"
        or config["servicePolicy"] != "equivalent_service_horizon_explicit_replacements"
    ):
        raise NumericalError("UNSUPPORTED_LEASE_TAX_FINANCING_POLICY", "policy")
    start = day(config["valuationDate"], "valuationDate")
    period_days = integer(config["periodDays"], 1, 366, "periodDays")
    if (
        not isinstance(config["periods"], list)
        or not 1 <= len(config["periods"]) <= 120
    ):
        raise NumericalError("PERIOD_LIMIT", "periods")
    n = len(config["periods"])
    terminate = config["terminationPeriodIndex"]
    if terminate is not None:
        integer(terminate, 1, n, "terminationPeriodIndex")
    purchase = _nonnegative(config["purchaseCostMinor"], "purchaseCostMinor")
    residual = _nonnegative(config["purchaseResidualMinor"], "purchaseResidualMinor")
    deposit = _nonnegative(config["leaseDepositMinor"], "leaseDepositMinor")
    refund = _nonnegative(config["leaseDepositRefundMinor"], "leaseDepositRefundMinor")
    upfront = _nonnegative(config["leaseUpfrontMinor"], "leaseUpfrontMinor")
    penalty = _nonnegative(config["terminationFeeMinor"], "terminationFeeMinor")
    if refund > deposit or (terminate is None and penalty):
        raise NumericalError("LEASE_DEPOSIT_OR_TERMINATION_TERMS", "lease")
    buy = [purchase]
    lease = [checked(upfront + deposit)]
    dates = [start.isoformat()]
    for i, p in enumerate(config["periods"], 1):
        _fields(
            p,
            {
                "date",
                "leasePaymentMinor",
                "leaseMaintenanceMinor",
                "replacementServiceMinor",
                "buyMaintenanceMinor",
            },
            "period",
        )
        try:
            expected = start + timedelta(days=i * period_days)
        except OverflowError as error:
            raise NumericalError("DATE_RANGE", "periods") from error
        if day(p["date"], "date") != expected:
            raise NumericalError("REGULAR_DATE_GRID_REQUIRED", "periods")
        values = {key: _nonnegative(p[key], key) for key in set(p) - {"date"}}
        if terminate is None and values["replacementServiceMinor"]:
            raise NumericalError("REPLACEMENT_REQUIRES_TERMINATION", "period")
        if (
            terminate is not None
            and i > terminate
            and (values["leasePaymentMinor"] or values["leaseMaintenanceMinor"])
        ):
            raise NumericalError("LEASE_PAYMENTS_AFTER_TERMINATION", "period")
        buy.append(values["buyMaintenanceMinor"])
        lease.append(
            checked(
                values["leasePaymentMinor"]
                + values["leaseMaintenanceMinor"]
                + values["replacementServiceMinor"]
                + (penalty if i == terminate else 0)
            )
        )
        dates.append(expected.isoformat())
    refund_index = terminate if terminate is not None else n
    lease[refund_index] = checked(lease[refund_index] - refund)
    buy[n] = checked(buy[n] - residual)
    rate = config["discountRatePpmPerPeriod"]
    lease_cost, buy_cost = npv(lease, rate), npv(buy, rate)
    factor = Fraction(1_000_000 + rate, 1_000_000)
    buy_without_residual = buy_cost + Fraction(residual) / factor**n
    break_even = (buy_without_residual - lease_cost) * factor**n
    if (
        not isinstance(config["residualScenariosMinor"], list)
        or len(config["residualScenariosMinor"]) > 30
    ):
        raise NumericalError("SENSITIVITY_LIMIT", "residualScenariosMinor")
    scenarios = []
    for value in config["residualScenariosMinor"]:
        terminal = _nonnegative(value, "residualScenariosMinor")
        cost = buy_without_residual - Fraction(terminal) / factor**n
        scenarios.append(
            {
                "residualMinor": value,
                "buyPresentCostExactMinor": ratio(cost),
                "leaseMinusBuyExactMinor": ratio(lease_cost - cost),
            }
        )
    difference = lease_cost - buy_cost
    return {
        "model": "GF-M47",
        "modelVersion": "lease-buy-1.0.0",
        "experimentStatus": "not_run",
        "assurance": "unsupported_complete_workload",
        "currency": config["currency"],
        "minorDigits": config["minorDigits"],
        "rateUnit": "ratio_per_explicit_period",
        "cashFlows": [
            {"date": d, "leaseCostMinor": str(l), "buyCostMinor": str(b)}
            for d, l, b in zip(dates, lease, buy)
        ],
        "leasePresentCostExactMinor": ratio(lease_cost),
        "buyPresentCostExactMinor": ratio(buy_cost),
        "leasePresentCostMinor": str(
            checked(round_even(lease_cost.numerator, lease_cost.denominator))
        ),
        "buyPresentCostMinor": str(
            checked(round_even(buy_cost.numerator, buy_cost.denominator))
        ),
        "leaseMinusBuyExactMinor": ratio(difference),
        "lowerPresentCost": (
            "buy" if difference > 0 else "lease" if difference < 0 else "equal"
        ),
        "breakEvenTerminalResidualExactMinor": ratio(break_even),
        "residualSensitivities": scenarios,
        "accounting": {
            "status": "unavailable",
            "reason": "no_reviewed_dated_accounting_policy_pack",
        },
        "tax": {"status": "excluded_by_explicit_pre_tax_policy"},
        "flexibilityValue": {"status": "unpriced", "reason": "no_option_value_model"},
    }
