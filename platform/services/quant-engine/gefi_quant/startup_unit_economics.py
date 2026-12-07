"""Deterministic GF-M31 unit economics over the unchanged startup statements."""

from fractions import Fraction

from .cash import NumericalError, amount, integer
from .reference_common import blocked, fields, metadata, nonnegative, ratio
from .startup import startup_model


VERSION = "startup-unit-economics-1.0.0"


def measured(value, missing_reason):
    if value is None:
        return {"status": "unavailable", "value": None, "reason": missing_reason}
    return {"status": "computed", "value": value}


def expense(raw, name):
    return None if raw is None else nonnegative(raw, name)


def project_startup_unit_economics(config: dict) -> dict:
    fields(config, "requestedAssurance startup expenseBreakdown lifetimeMonths", "startupUnitEconomics")
    meta = metadata(config, "GF-M31", VERSION)
    if config["requestedAssurance"] == "proof_required":
        return blocked(meta)
    months = integer(config["lifetimeMonths"], 1, 120, "lifetimeMonths")
    startup = startup_model(config["startup"])
    breakdown = config["expenseBreakdown"]
    if not isinstance(breakdown, list) or len(breakdown) != len(startup["periods"]):
        raise NumericalError("EXPENSE_PERIOD_COUNT", "expenseBreakdown")
    churn = Fraction(config["startup"]["churnPpm"], 1_000_000)
    retention = 1 - churn
    customer_months = Fraction(months) if not churn else (1 - retention ** months) / churn
    rows = []
    for index, (period, costs) in enumerate(zip(startup["periods"], breakdown)):
        field = f"expenseBreakdown.{index}"
        fields(costs, "startDate acquisitionSpendMinor otherVariableOperatingExpenseMinor", field)
        if costs["startDate"] != period["startDate"]:
            raise NumericalError("EXPENSE_PERIOD_MISMATCH", field)
        acquisition = expense(costs["acquisitionSpendMinor"], f"{field}.acquisitionSpendMinor")
        variable = expense(costs["otherVariableOperatingExpenseMinor"], f"{field}.otherVariableOperatingExpenseMinor")
        opex = amount(period["operatingExpenseMinor"])
        if (acquisition or 0) + (variable or 0) > opex:
            raise NumericalError("EXPENSES_EXCEED_OPERATING_TOTAL", field)
        revenue = amount(period["recognizedRevenueMinor"])
        gross = revenue - amount(period["costOfRevenueMinor"])
        contribution = gross - variable if variable is not None else None
        new, active = period["newCustomers"], period["activeCustomers"]
        cac = Fraction(acquisition, new) if acquisition is not None and new else None
        ltv = Fraction(contribution, active) * customer_months if contribution is not None and active else None
        contribution_reason = "variable_operating_expenses_missing"
        cac_reason = "acquisition_spend_missing" if acquisition is None else "no_new_customers"
        ltv_reason = contribution_reason if contribution is None else "no_active_customers"
        multiple_reason = "zero_acquisition_cost" if cac == 0 and ltv is not None else "unit_economics_unavailable"
        margin = Fraction(contribution, revenue) if contribution is not None and revenue else None
        multiple = ltv / cac if ltv is not None and cac else None
        rows.append({
            "startDate": period["startDate"],
            "endExclusive": period["endExclusive"],
            "newCustomers": new,
            "activeCustomers": active,
            "grossProfitMinor": str(gross),
            "grossMargin": measured(ratio(Fraction(gross, revenue)) if revenue else None, "zero_revenue"),
            "contributionProfitMinor": measured(str(contribution) if contribution is not None else None, contribution_reason),
            "contributionMargin": measured(ratio(margin) if margin is not None else None,
                                           contribution_reason if contribution is None else "zero_revenue"),
            "acquisitionCostPerNewCustomerMinor": measured(ratio(cac) if cac is not None else None, cac_reason),
            "lifetimeContributionPerCustomerMinor": measured(ratio(ltv) if ltv is not None else None, ltv_reason),
            "lifetimeContributionToAcquisitionCost": measured(ratio(multiple) if multiple is not None else None, multiple_reason),
        })
    return {
        **meta, "computationStatus": "computed", "currency": startup["currency"], "minorDigits": startup["minorDigits"],
        "basis": "constant_period_unit_contribution_and_churn_bounded_undiscounted",
        "lifetimeMonths": months, "monthlyChurnPpm": config["startup"]["churnPpm"],
        "expectedActiveCustomerMonths": ratio(customer_months), "periods": rows, "startup": startup,
    }
