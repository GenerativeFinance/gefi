"""GF-M28 incremental accounting charges versus supplied standalone books."""

from .cash import NumericalError, amount, checked, day, integer
from .debt import _fields, _nonnegative
from .cap_table import _id
from .purchase_allocation import purchase_allocation, _asset_schedule


def purchase_allocation_stepup(c):
    _fields(
        c,
        {
            "allocation",
            "bookAssets",
            "bookLiabilities",
            "bookDeferredTaxLiabilityMinor",
            "bookEquityMinor",
            "comparisonPolicy",
        },
        "purchaseAllocationStepup",
    )
    if (
        c["comparisonPolicy"]
        != "supplied_remaining_book_schedule_vs_fair_value_schedule"
    ):
        raise NumericalError("STEPUP_POLICY", "comparisonPolicy")
    allocation = purchase_allocation(c["allocation"])
    a = c["allocation"]
    start = day(a["amortizationStartDate"], "amortizationStartDate")
    horizon = a["horizonMonths"]
    dtl = _nonnegative(
        c["bookDeferredTaxLiabilityMinor"], "bookDeferredTaxLiabilityMinor"
    )
    equity = amount(c["bookEquityMinor"], "bookEquityMinor")
    assetids = {x["id"] for x in a["assets"]}
    liabilityids = {x["id"] for x in a["liabilities"]}
    seen = set()
    bookassets = bookliabs = 0
    unresolved = []
    bookcharges = [0] * horizon
    bookrows = {}
    if (
        not isinstance(c["bookAssets"], list)
        or len(c["bookAssets"]) != len(assetids)
        or not isinstance(c["bookLiabilities"], list)
        or len(c["bookLiabilities"]) != len(liabilityids)
    ):
        raise NumericalError("BOOK_PERIMETER_REQUIRED", "bookAssets_bookLiabilities")
    for x in c["bookAssets"]:
        _fields(
            x,
            {"id", "bookValueMinor", "remainingLifeMonths", "amortizationPolicy"},
            "bookAsset",
        )
        identity = _id(x["id"])
        if identity in seen or identity not in assetids:
            raise NumericalError("BOOK_ASSET_ID", "bookAssets")
        seen.add(identity)
        if x["amortizationPolicy"] == "none" and x["remainingLifeMonths"] is None:
            life = None
        elif x["amortizationPolicy"] == "straight_line_month_end":
            life = integer(x["remainingLifeMonths"], 1, 600, "remainingLifeMonths")
        else:
            raise NumericalError("BOOK_AMORTIZATION_POLICY", "bookAsset")
        if x["bookValueMinor"] is None:
            unresolved.append(identity)
            continue
        value = _nonnegative(x["bookValueMinor"], "bookValueMinor")
        bookassets = checked(bookassets + value)
        rows = _asset_schedule(value, life, start, horizon)
        bookrows[identity] = rows
        for i, row in enumerate(rows):
            bookcharges[i] = checked(bookcharges[i] + int(row["chargeMinor"]))
    seen = set()
    for x in c["bookLiabilities"]:
        _fields(x, {"id", "bookValueMinor"}, "bookLiability")
        identity = _id(x["id"])
        if identity in seen or identity not in liabilityids:
            raise NumericalError("BOOK_LIABILITY_ID", "bookLiabilities")
        seen.add(identity)
        if x["bookValueMinor"] is None:
            unresolved.append(identity)
        else:
            bookliabs = checked(
                bookliabs + _nonnegative(x["bookValueMinor"], "bookValueMinor")
            )
    meta = {
        "model": "GF-M28",
        "modelVersion": "purchase-allocation-stepup-1.0.0",
        "experimentStatus": "not_run",
        "assurance": "unsupported_complete_workload",
        "currency": a["currency"],
        "minorDigits": a["minorDigits"],
        "purchaseAllocation": allocation,
        "unresolvedBookIds": sorted(unresolved),
        "taxTreatment": "pre_tax_incremental_charges_no_tax_shield_inferred",
    }
    if unresolved or allocation["computationStatus"] != "computed_provisional":
        return {
            **meta,
            "computationStatus": "blocked_book_or_purchase_review",
            "months": None,
            "goodwillBridgeResidualMinor": None,
        }
    booknet = checked(bookassets - bookliabs - dtl)
    if booknet != equity:
        raise NumericalError("TARGET_BOOK_EQUITY_RECONCILIATION", "bookEquityMinor")
    adjustment = checked(int(allocation["netIdentifiableAssetsMinor"]) - booknet)
    months = []
    cumulative = 0
    grid = _asset_schedule(0, None, start, horizon)
    for i, fair in enumerate(allocation["amortizationByMonthMinor"]):
        extra = checked(int(fair) - bookcharges[i])
        cumulative = checked(cumulative + extra)
        # The reused schedule supplies one canonical month-end grid, even with no assets.
        date = grid[i]["date"]
        months.append(
            {
                "date": date,
                "fairValueChargeMinor": fair,
                "standaloneBookChargeMinor": str(bookcharges[i]),
                "incrementalChargeMinor": str(extra),
                "cumulativeIncrementalChargeMinor": str(cumulative),
            }
        )
    return {
        **meta,
        "computationStatus": "computed_provisional",
        "bookNetIdentifiableMinor": str(booknet),
        "fairValueNetAdjustmentMinor": str(adjustment),
        "goodwillBridgeResidualMinor": str(
            int(allocation["measurementTotalMinor"])
            - booknet
            - adjustment
            - int(allocation["goodwillMinor"])
        ),
        "months": months,
        "assetBookSchedules": [
            {"id": k, "schedule": v} for k, v in sorted(bookrows.items())
        ],
        "chargeBridgeResidualMinor": str(
            sum(map(int, allocation["amortizationByMonthMinor"]))
            - sum(bookcharges)
            - cumulative
        ),
    }
