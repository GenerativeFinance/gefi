"""GF-M25 spin-off-1.2.0: test each entity's cash on the separation date, not only at period closes.

spin-off-1.0.0 and 1.1.0 accept a negative opening balance and look for a funding gap only at each period
close. An entity that starts short and recovers inside the first period is therefore reported as computed with
a zero gap. This version returns the 1.1.0 output unchanged under ``spinOffPerimeter`` and adds the opening
gap, the largest gap over every tested date and a status that blocks on either, or on an unmapped balance.
"""

from .cash import day
from .spin_off_perimeter import spin_off_perimeter

VERSION = "spin-off-1.2.0"


def _entity(opening, separation_date, periods, side):
    balances = [(separation_date, int(opening))]
    balances += [(p["endExclusive"], int(p[f"{side}ClosingCashMinor"])) for p in periods]
    gaps = [(when, max(0, -balance)) for when, balance in balances]
    return {
        "openingCashMinor": str(balances[0][1]),
        "openingFundingGapMinor": str(gaps[0][1]),
        "maximumFundingGapMinor": str(max(gap for _, gap in gaps)),
        "firstFundingGapDate": next((when for when, gap in gaps if gap), None),
    }


def spin_off_separation_funding(c):
    perimeter = spin_off_perimeter(c)  # every 1.1.0 and 1.0.0 refusal keeps its precedence
    base = perimeter["spinOff"]
    separation = c["separation"]
    when = day(separation["historicalPeriodEndExclusive"], "historicalPeriodEndExclusive").isoformat()
    parent, spin = (_entity(separation[f"{side}OpeningCashMinor"], when, base["periods"], side)
                    for side in ("parent", "spin"))
    opening_gap = any(int(entity["openingFundingGapMinor"]) for entity in (parent, spin))
    status = "blocked_separation_funding" if opening_gap else base["computationStatus"]
    if status == "computed" and perimeter["perimeterStatus"] == "blocked_unmapped_balance":
        status = "blocked_unmapped_balance"
    return {
        "model": "GF-M25",
        "modelVersion": VERSION,
        "experimentStatus": "not_run",
        "assurance": "unsupported_complete_workload",
        "currency": base["currency"],
        "minorDigits": base["minorDigits"],
        "computationStatus": status,
        "separationFunding": {
            "separationDate": when,
            # Only a complete 1.1.0 perimeter ties the opening cash to a balance sheet.
            "openingCashBasis": ("reconciled_to_perimeter" if perimeter["perimeterStatus"] == "computed"
                                 else "supplied_not_reconciled"),
            "parent": parent,
            "spin": spin,
        },
        "spinOffPerimeter": perimeter,
    }
