"""GF-M28 supplied fair-value allocation; no inferred tax/accounting certification."""

from datetime import timedelta
from .cash import NumericalError, checked, day, format_money, integer, month, round_even
from .debt import _fields, _nonnegative
from .cap_table import _id


def purchase_allocation(config):
    _fields(
        config,
        {
            "currency",
            "minorDigits",
            "valuationDate",
            "amortizationStartDate",
            "horizonMonths",
            "measurementPolicy",
            "cashConsiderationMinor",
            "stockFairValueMinor",
            "contingentFairValueMinor",
            "noncontrollingFairValueMinor",
            "previousInterestFairValueMinor",
            "transactionExpenseMinor",
            "deferredTaxLiabilityMinor",
            "assets",
            "liabilities",
        },
        "purchaseAllocation",
    )
    format_money("0", config["currency"], config["minorDigits"])
    valuation = day(config["valuationDate"], "valuationDate")
    start = day(config["amortizationStartDate"], "amortizationStartDate")
    if (
        start.day != 1
        or start < valuation
        or config["measurementPolicy"]
        != "supplied_fair_values_and_deferred_tax_no_jurisdiction_inference"
    ):
        raise NumericalError("PPA_POLICY_DATE", "policy")
    horizon = integer(config["horizonMonths"], 1, 600, "horizonMonths")
    month(start, horizon)
    values = {
        k: _nonnegative(config[k], k)
        for k in (
            "cashConsiderationMinor",
            "stockFairValueMinor",
            "contingentFairValueMinor",
            "noncontrollingFairValueMinor",
            "previousInterestFairValueMinor",
            "transactionExpenseMinor",
            "deferredTaxLiabilityMinor",
        )
    }
    if any(
        not isinstance(config[k], list) or len(config[k]) > 100
        for k in ("assets", "liabilities")
    ):
        raise NumericalError("PPA_ITEM_LIMIT", "assets_liabilities")
    seen = set()
    assets = []
    total_assets = 0
    total_liabilities = values["deferredTaxLiabilityMinor"]
    unresolved = []
    charges = [0] * horizon
    for asset in config["assets"]:
        _fields(
            asset,
            {
                "id",
                "fairValueMinor",
                "taxBaseMinor",
                "amortizationPolicy",
                "usefulLifeMonths",
            },
            "asset",
        )
        identity = _id(asset["id"])
        if identity in seen:
            raise NumericalError("DUPLICATE_ALLOCATION_ITEM", identity)
        seen.add(identity)
        _nonnegative(asset["taxBaseMinor"], "taxBaseMinor")
        if asset["fairValueMinor"] is None:
            unresolved.append(identity)
            continue
        fair = _nonnegative(asset["fairValueMinor"], "fairValueMinor")
        total_assets = checked(total_assets + fair)
        if asset["amortizationPolicy"] == "none" and asset["usefulLifeMonths"] is None:
            life = None
        elif asset["amortizationPolicy"] == "straight_line_month_end":
            life = integer(asset["usefulLifeMonths"], 1, 600, "usefulLifeMonths")
        else:
            raise NumericalError("UNRESOLVED_USEFUL_LIFE_POLICY", identity)
        rows = _asset_schedule(fair, life, start, horizon)
        closing = int(rows[-1]["closingBookMinor"])
        for i, row in enumerate(rows):
            charges[i] = checked(charges[i] + int(row["chargeMinor"]))
        assets.append(
            {
                "id": identity,
                "fairValueMinor": str(fair),
                "schedule": rows,
                "amortizationResidualMinor": str(
                    fair - sum(int(r["chargeMinor"]) for r in rows) - closing
                ),
            }
        )
    for liability in config["liabilities"]:
        _fields(liability, {"id", "fairValueMinor"}, "liability")
        identity = _id(liability["id"])
        if identity in seen:
            raise NumericalError("DUPLICATE_ALLOCATION_ITEM", identity)
        seen.add(identity)
        if liability["fairValueMinor"] is None:
            unresolved.append(identity)
        else:
            total_liabilities = checked(
                total_liabilities
                + _nonnegative(liability["fairValueMinor"], "fairValueMinor")
            )
    consideration = checked(
        values["cashConsiderationMinor"]
        + values["stockFairValueMinor"]
        + values["contingentFairValueMinor"]
    )
    measurement = checked(
        consideration
        + values["noncontrollingFairValueMinor"]
        + values["previousInterestFairValueMinor"]
    )
    net = checked(total_assets - total_liabilities)
    residual = checked(measurement - net)
    return {
        "model": "GF-M28",
        "modelVersion": "purchase-allocation-1.0.0",
        "experimentStatus": "not_run",
        "assurance": "unsupported_complete_workload",
        "currency": config["currency"],
        "minorDigits": config["minorDigits"],
        "considerationMinor": str(consideration),
        "measurementTotalMinor": str(measurement),
        "netIdentifiableAssetsMinor": None if unresolved else str(net),
        "signedResidualMinor": None if unresolved else str(residual),
        "goodwillMinor": None if unresolved else str(max(0, residual)),
        "bargainAmountRequiringReviewMinor": (
            None if unresolved else str(max(0, -residual))
        ),
        "allocationResidualMinor": (
            None if unresolved else str(measurement - net - residual)
        ),
        "assets": assets,
        "amortizationByMonthMinor": [str(v) for v in charges],
        "transactionExpenseExcludedFromConsiderationMinor": str(
            values["transactionExpenseMinor"]
        ),
        "unresolvedValuationIds": unresolved,
        "computationStatus": (
            "blocked_unresolved_valuations"
            if unresolved
            else "bargain_review_required" if residual < 0 else "computed_provisional"
        ),
        "journalStatus": "not_generated_requires_reviewed_policy_and_carrying_values",
    }


def _asset_schedule(value, life, start, horizon):
    rows = []
    for i in range(horizon):
        cumulative = round_even(value * min(i + 1, life), life) if life else 0
        prior = round_even(value * min(i, life), life) if life else 0
        rows.append(
            {
                "date": (month(start, i + 1) - timedelta(days=1)).isoformat(),
                "chargeMinor": str(cumulative - prior),
                "closingBookMinor": str(value - cumulative),
            }
        )
    return rows
