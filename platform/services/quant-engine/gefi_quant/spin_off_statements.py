"""GF-M25: balanced statements for the parent and SpinCo after the separation.

spin-off-1.1.0 gives each entity's balance sheet on the separation date, and spin-off-1.0.0 gives its operating
contribution per period, all of it treated as cash. This producer joins the two. It takes the items that separate
profit from cash (capital spending, depreciation, working-capital changes, interest, tax, debt and distributions) and
rolls cash, operating assets, operating liabilities, debt and equity forward one period at a time.

Nothing is forecast here: every item is supplied. A missing item (null) stops both entities at that period, because a
zero would be a guess. A negative cash balance is kept as a funding gap and is never financed in silence.
"""

from .cash import NumericalError, amount, checked, day
from .debt import _fields, _nonnegative
from .spin_off_perimeter import spin_off_perimeter

VERSION = "spin-off-statements-1.0.0"
SIDES = ("parent", "spin")
# Working-capital changes can go either way. Every other item is an amount of zero or more.
SIGNED = ("operatingAssetChangeMinor", "operatingLiabilityChangeMinor")
ITEMS = ("capitalSpendingMinor", "depreciationMinor", *SIGNED, "interestExpenseMinor", "interestPaidMinor",
         "taxExpenseMinor", "taxPaidMinor", "debtDrawnMinor", "debtRepaidMinor", "distributionMinor")


def _items(row, at):
    """The parsed items of one entity in one period, and the names of those that are missing."""
    _fields(row, set(ITEMS), at)
    values = {k: None if row[k] is None else (amount if k in SIGNED else _nonnegative)(row[k], f"{at}.{k}") for k in ITEMS}
    return values, [k for k in ITEMS if values[k] is None]


def _roll(opening, contribution, x, at):
    """One entity's closing balances. Equity is rolled from profit, the other balances from their own movements."""
    income = contribution - x["depreciationMinor"] - x["interestExpenseMinor"] - x["taxExpenseMinor"]
    operating = (contribution - x["operatingAssetChangeMinor"] + x["operatingLiabilityChangeMinor"]
                 - x["interestPaidMinor"] - x["taxPaidMinor"])
    financing = x["debtDrawnMinor"] - x["debtRepaidMinor"] - x["distributionMinor"]
    closing = {
        "cash": opening["cash"] + operating - x["capitalSpendingMinor"] + financing,
        "assets": (opening["assets"] + x["operatingAssetChangeMinor"] + x["capitalSpendingMinor"]
                   - x["depreciationMinor"]),
        "liabilities": (opening["liabilities"] + x["operatingLiabilityChangeMinor"]
                        + x["interestExpenseMinor"] - x["interestPaidMinor"] + x["taxExpenseMinor"] - x["taxPaidMinor"]),
        "debt": opening["debt"] + x["debtDrawnMinor"] - x["debtRepaidMinor"],
        "equity": opening["equity"] + income - x["distributionMinor"],
    }
    for name in ("assets", "liabilities", "debt"):
        if closing[name] < 0:
            raise NumericalError("NEGATIVE_BALANCE", f"{at}.{name}")
    for value in closing.values():
        checked(value)
    return closing, {
        "contributionMinor": str(contribution),
        "netIncomeMinor": str(checked(income)),
        "operatingCashFlowMinor": str(checked(operating)),
        "investingCashFlowMinor": str(-x["capitalSpendingMinor"]),
        "financingCashFlowMinor": str(checked(financing)),
        "closing": _sheet(closing),
        "fundingGapMinor": str(max(0, -closing["cash"])),
    }


def _sheet(balance):
    return {
        "cashMinor": str(balance["cash"]),
        "operatingAssetsMinor": str(balance["assets"]),
        "operatingLiabilitiesMinor": str(balance["liabilities"]),
        "debtMinor": str(balance["debt"]),
        "equityMinor": str(balance["equity"]),
        "balanceResidualMinor": str(
            balance["cash"] + balance["assets"] - balance["liabilities"] - balance["debt"] - balance["equity"]),
    }


def spin_off_statements(c):
    _fields(c, {"perimeter", "periodItems"}, "spinOffStatements")
    perimeter = spin_off_perimeter(c["perimeter"])  # every 1.1.0 and 1.0.0 refusal keeps its precedence
    if perimeter["perimeterStatus"] == "not_supplied":
        raise NumericalError("BALANCE_SHEET_REQUIRED", "perimeter.balanceSheet")
    separation, contributions = c["perimeter"]["separation"], perimeter["spinOff"]["periods"]
    items = c["periodItems"]
    if not isinstance(items, list) or len(items) != len(contributions):
        raise NumericalError("PERIOD_ITEM_COUNT", "periodItems")
    if day(separation["periods"][0]["startDate"], "startDate") != day(
            separation["historicalPeriodEndExclusive"], "historicalPeriodEndExclusive"):
        # Whatever happened between the separation and the first period would be missing from every statement.
        raise NumericalError("ROLL_FORWARD_GAP", "periods[0].startDate")
    parsed, missing = [], []
    for i, row in enumerate(items):
        _fields(row, set(SIDES), f"periodItems[{i}]")
        both = {}
        for side in SIDES:
            both[side], absent = _items(row[side], f"periodItems[{i}].{side}")
            missing += [{"periodIndex": i, "entity": side, "item": name} for name in absent]
        parsed.append(both)
    result = {
        "model": "GF-M25",
        "modelVersion": VERSION,
        "experimentStatus": "not_run",
        "assurance": "unsupported_complete_workload",
        "currency": perimeter["currency"],
        "minorDigits": perimeter["minorDigits"],
        "separationDate": separation["historicalPeriodEndExclusive"],
        "perimeterVersion": perimeter["modelVersion"],
        "missingItems": missing,
    }
    if perimeter["perimeter"] is None:
        return {**result, "statementStatus": "blocked_unmapped_balance", "opening": None, "periods": [], "funding": None}

    balances = {}
    for side in SIDES:
        sheet = perimeter["perimeter"][side]
        balances[side] = {"cash": int(sheet["cashMinor"]), "assets": int(sheet["operatingAssetsMinor"]),
                          "liabilities": int(sheet["operatingLiabilitiesMinor"]), "debt": int(sheet["debtMinor"]),
                          "equity": int(sheet["netAssetsMinor"])}
    opening = {side: _sheet(balances[side]) for side in SIDES}
    gaps = {side: [(result["separationDate"], max(0, -balances[side]["cash"]))] for side in SIDES}
    stop = missing[0]["periodIndex"] if missing else len(parsed)
    rows = []
    for i, contribution in enumerate(contributions[:stop]):
        row = {"startDate": separation["periods"][i]["startDate"], "endExclusive": contribution["endExclusive"]}
        for side in SIDES:
            balances[side], row[side] = _roll(balances[side], int(contribution[f"{side}OperatingCashMinor"]),
                                              parsed[i][side], f"periodItems[{i}].{side}")
            gaps[side].append((contribution["endExclusive"], int(row[side]["fundingGapMinor"])))
        rows.append(row)
    if any(int(sheet["balanceResidualMinor"]) for sheet in (
            *opening.values(), *(row[side]["closing"] for row in rows for side in SIDES))):
        raise NumericalError("STATEMENT_BALANCE", "periods")
    funding = {side: {"maximumFundingGapMinor": str(max(gap for _, gap in gaps[side])),
                      "firstFundingGapDate": next((when for when, gap in gaps[side] if gap), None)} for side in SIDES}
    short = any(f["firstFundingGapDate"] for f in funding.values())
    status = "blocked_missing_item" if missing else "blocked_funding" if short else "computed"
    return {**result, "statementStatus": status, "opening": opening, "periods": rows, "funding": funding}
