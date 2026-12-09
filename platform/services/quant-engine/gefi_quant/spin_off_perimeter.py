"""GF-M25 spin-off-1.1.0: debt allocation and opening balance-sheet perimeter at separation.

The spin-off-1.0.0 output is returned unchanged under ``spinOff``. This module only allocates a supplied combined
balance sheet at the separation date, preserving each line's allocation method and driver, and reconciles the result
to the 1.0.0 opening cash. Nothing is inferred: an unmapped line blocks the perimeter.
"""

from fractions import Fraction

from .cash import NumericalError, amount, checked, day
from .cap_table import _id
from .debt import _fields, _nonnegative
from .spin_off import spin_off
from .waterfall import largest_remainder

VERSION = "spin-off-1.1.0"
CATEGORIES = ("cash", "operating_asset", "operating_liability", "debt")
METHODS = ("specific_parent", "specific_spin", "explicit_amounts", "pro_rata_driver", "unmapped")
BASES = ("revenue", "headcount", "usage", "asset_register")
LINE = {"id", "category", "amountMinor", "method", "basis", "parentDriver", "spinDriver", "parentMinor", "spinMinor",
        "repaidAtSeparationMinor"}


def _null(line, keys, code):
    if any(line[k] is not None for k in keys):
        raise NumericalError(code, "balanceLine")


def _allocate(line, history):
    """Return (parent, spin, repaid) for one line, or None when the line is unmapped."""
    value = _nonnegative(line["amountMinor"], "amountMinor")
    repaid = _nonnegative(line["repaidAtSeparationMinor"], "repaidAtSeparationMinor")
    if line["category"] != "debt" and repaid:
        raise NumericalError("REPAYMENT_NOT_DEBT", "repaidAtSeparationMinor")
    if repaid > value:
        raise NumericalError("LINE_CONSERVATION", "repaidAtSeparationMinor")
    rest = value - repaid
    method = line["method"]
    if method == "unmapped":
        _null(line, ("basis", "parentDriver", "spinDriver", "parentMinor", "spinMinor"), "ALLOCATION_TERMS")
        if repaid:
            raise NumericalError("ALLOCATION_TERMS", "balanceLine")
        return None
    if method in ("specific_parent", "specific_spin"):
        _null(line, ("basis", "parentDriver", "spinDriver", "parentMinor", "spinMinor"), "ALLOCATION_TERMS")
        return (rest, 0, repaid) if method == "specific_parent" else (0, rest, repaid)
    if method == "explicit_amounts":
        _null(line, ("basis", "parentDriver", "spinDriver"), "ALLOCATION_TERMS")
        parent = _nonnegative(line["parentMinor"], "parentMinor")
        spin = _nonnegative(line["spinMinor"], "spinMinor")
        if parent + spin != rest:
            raise NumericalError("LINE_CONSERVATION", "balanceLine")
        return parent, spin, repaid
    _null(line, ("parentMinor", "spinMinor"), "ALLOCATION_TERMS")
    if line["basis"] not in BASES:
        raise NumericalError("ALLOCATION_TERMS", "basis")
    pa = _nonnegative(line["parentDriver"], "parentDriver")
    sp = _nonnegative(line["spinDriver"], "spinDriver")
    if not pa + sp or (line["basis"] == "revenue" and (pa, sp) != history):
        raise NumericalError("ALLOCATION_DRIVER", "basis")
    shares = largest_remainder({"parent": Fraction(rest * pa, pa + sp), "spin": Fraction(rest * sp, pa + sp)}, rest)
    return shares["parent"], shares["spin"], repaid


def spin_off_perimeter(c):
    _fields(c, {"separation", "balanceSheet"}, "spinOffPerimeter")
    base = spin_off(c["separation"])
    meta = {
        "model": "GF-M25",
        "modelVersion": VERSION,
        "experimentStatus": "not_run",
        "assurance": "unsupported_complete_workload",
        "currency": base["currency"],
        "minorDigits": base["minorDigits"],
        "spinOff": base,
    }
    sheet = c["balanceSheet"]
    if sheet is None:
        return {**meta, "perimeterStatus": "not_supplied", "unmappedBalanceIds": [], "perimeter": None}
    _fields(sheet, {"asOf", "combinedEquityMinor", "lines", "spinNewDebtMinor", "spinDistributionToParentMinor"},
            "balanceSheet")
    sep = c["separation"]
    if day(sheet["asOf"], "asOf") != day(sep["historicalPeriodEndExclusive"], "historicalPeriodEndExclusive"):
        raise NumericalError("BALANCE_SHEET_DATE", "asOf")
    equity = amount(sheet["combinedEquityMinor"], "combinedEquityMinor")
    new_debt = _nonnegative(sheet["spinNewDebtMinor"], "spinNewDebtMinor")
    distribution = _nonnegative(sheet["spinDistributionToParentMinor"], "spinDistributionToParentMinor")
    lines = sheet["lines"]
    if not isinstance(lines, list) or not 1 <= len(lines) <= 1000:
        raise NumericalError("BALANCE_LINE_LIMIT", "lines")
    history = (_nonnegative(sep["history"]["parentRevenueMinor"], "parentRevenueMinor"),
               _nonnegative(sep["history"]["spinRevenueMinor"], "spinRevenueMinor"))
    combined = dict.fromkeys(CATEGORIES, 0)
    sides = {"parent": dict.fromkeys(CATEGORIES, 0), "spin": dict.fromkeys(CATEGORIES, 0)}
    seen, unmapped, rows, repaid_total = set(), [], [], 0
    for line in lines:
        _fields(line, LINE, "balanceLine")
        identity = _id(line["id"])
        if identity in seen:
            raise NumericalError("DUPLICATE_BALANCE_LINE", "id")
        seen.add(identity)
        if line["category"] not in CATEGORIES or line["method"] not in METHODS:
            raise NumericalError("BALANCE_CLASSIFICATION", "balanceLine")
        allocated = _allocate(line, history)
        combined[line["category"]] = checked(combined[line["category"]] + int(line["amountMinor"]))
        if allocated is None:
            unmapped.append(identity)
            continue
        parent, spin, repaid = allocated
        sides["parent"][line["category"]] = checked(sides["parent"][line["category"]] + parent)
        sides["spin"][line["category"]] = checked(sides["spin"][line["category"]] + spin)
        repaid_total = checked(repaid_total + repaid)
        rows.append({
            "id": identity, "category": line["category"], "method": line["method"], "basis": line["basis"],
            "parentDriver": line["parentDriver"], "spinDriver": line["spinDriver"],
            "parentMinor": str(parent), "spinMinor": str(spin), "repaidAtSeparationMinor": str(repaid),
        })
    # The combined balance sheet must balance against the supplied book equity before anything is separated.
    net = checked(combined["cash"] + combined["operating_asset"] - combined["operating_liability"] - combined["debt"])
    if net != equity:
        raise NumericalError("BALANCE_SHEET_RECONCILIATION", "combinedEquityMinor")
    if unmapped:
        return {**meta, "perimeterStatus": "blocked_unmapped_balance", "unmappedBalanceIds": sorted(unmapped),
                "perimeter": None}

    # Separation financing: repayment uses parent cash; SpinCo borrows and distributes cash to the parent.
    parent_cash = checked(sides["parent"]["cash"] - repaid_total + distribution)
    spin_cash = checked(sides["spin"]["cash"] + new_debt - distribution)
    if (parent_cash, spin_cash) != (amount(sep["parentOpeningCashMinor"]), amount(sep["spinOpeningCashMinor"])):
        raise NumericalError("PERIMETER_CASH_LINK", "parentOpeningCashMinor_spinOpeningCashMinor")

    def statement(side, cash, debt):
        assets, liabilities = sides[side]["operating_asset"], sides[side]["operating_liability"]
        return {
            "cashMinor": str(cash),
            "operatingAssetsMinor": str(assets),
            "operatingLiabilitiesMinor": str(liabilities),
            "debtMinor": str(debt),
            "netDebtMinor": str(checked(debt - cash)),
            "netAssetsMinor": str(checked(cash + assets - liabilities - debt)),
        }

    parent = statement("parent", parent_cash, sides["parent"]["debt"])
    spin = statement("spin", spin_cash, checked(sides["spin"]["debt"] + new_debt))
    residual = int(parent["netAssetsMinor"]) + int(spin["netAssetsMinor"]) - equity
    if residual:
        raise NumericalError("EQUITY_CONSERVATION", "perimeter")
    return {**meta, "perimeterStatus": "computed", "unmappedBalanceIds": [], "perimeter": {
        "asOf": sheet["asOf"],
        "lines": rows,
        "combined": {
            "cashMinor": str(combined["cash"]),
            "operatingAssetsMinor": str(combined["operating_asset"]),
            "operatingLiabilitiesMinor": str(combined["operating_liability"]),
            "debtMinor": str(combined["debt"]),
            "equityMinor": str(equity),
        },
        "separationFinancing": {
            "debtRepaidAtSeparationMinor": str(repaid_total),
            "spinNewDebtMinor": str(new_debt),
            "spinDistributionToParentMinor": str(distribution),
        },
        "parent": parent,
        "spin": spin,
        # Equity moves between the entities only through the distribution; the total is unchanged.
        "equityTransferToParentMinor": str(distribution),
        "combinedBalanceResidualMinor": "0",
        "equityConservationResidualMinor": str(residual),
        "cashLinkResidualMinor": "0",
    }}
