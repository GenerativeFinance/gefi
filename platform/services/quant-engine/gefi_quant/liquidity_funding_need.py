"""GF-M07 smallest added opening free cash that meets every dated obligation.

liquidity-stress-1.0.0 stops at the first unmet obligation. This runs the same
ladder with enough added cash to finish, then reads the lowest free balance to
find the exact need. Restricted cash is never topped up.
"""

from .cash import NumericalError, checked, day
from .liquidity_stress import liquidity_stress
from .reference_common import blocked, decimal, fields, metadata, nonnegative, posted

VERSION = "liquidity-funding-need-1.0.0"


def minimum_funding_need(config):
    fields(config, "ladder requestedAssurance", "fundingNeed")
    meta = metadata(config, "GF-M07", VERSION)
    if config["requestedAssurance"] == "proof_required":
        return blocked(meta)
    ladder = config["ladder"]
    if not isinstance(ladder, dict) or ladder.get("requestedAssurance") != "none":
        raise NumericalError("ASSURANCE_POLICY", "ladder.requestedAssurance")
    supplied = liquidity_stress(ladder)  # every ladder refusal keeps its precedence
    opening = nonnegative(ladder["openingCashMinor"], "openingCashMinor")
    factor = decimal(ladder["scenario"]["outflowMultiplier"], "outflowMultiplier")
    end = day(ladder["horizonEndExclusive"], "horizonEndExclusive")
    # The sum of all free obligations in the horizon is always enough.
    enough = sum(posted(nonnegative(flow["amountMinor"], "amountMinor") * factor) for flow in ladder["flows"]
                 if flow["kind"] == "outflow" and flow["account"] == "free" and day(flow["settlementDate"], "settlementDate") < end)
    funded = liquidity_stress({**ladder, "openingCashMinor": str(checked(opening + enough, "openingCashMinor"))})
    common = {**meta, "comparedModelVersion": supplied["modelVersion"], "currency": ladder["currency"],
              "minorDigits": ladder["minorDigits"], "scenario": supplied["scenario"], "settlementOrder": ladder["settlementOrder"],
              "openingCashMinor": str(opening), "firstUnmetWithoutAddedCash": supplied["firstUnmetObligation"],
              "regulatory": supplied["regulatory"],
              "limitations": ["added cash is assumed free, available on the as-of date and costless; no funding source is implied",
                              "the need is for this one supplied scenario, not a probability-weighted buffer"]}
    if funded["firstUnmetObligation"] is not None:
        # Only a restricted-account obligation can still fail here.
        return {**common, "computationStatus": "not_fundable_with_free_cash", "blockingObligation": funded["firstUnmetObligation"],
                "minimumAddedFreeCashMinor": None, "bindingDate": None, "path": None}
    outflows_first = ladder["settlementOrder"] == "outflows_before_inflows"
    path, lowest = [], None
    for period in funded["periods"]:
        free = period["free"]
        close = int(free["closingMinor"]) - enough
        # Outflows-first pays before the day's receipts; otherwise the close is the day's low after payments.
        low = int(free["openingMinor"]) - enough - int(free["paidOutflowsMinor"]) if outflows_first else close
        if int(free["paidOutflowsMinor"]) and (lowest is None or low < lowest[0]):
            lowest = (low, period["date"])
        path.append({"date": period["date"], "lowestFreeMinor": str(low), "closingFreeMinor": str(close),
                     "shortfallMinor": str(max(0, -low))})
    need = max(0, -lowest[0]) if lowest else 0
    first = next((row["date"] for row in path if row["shortfallMinor"] != "0"), None)
    return {**common, "computationStatus": "computed_provisional", "blockingObligation": None,
            "minimumAddedFreeCashMinor": str(need), "bindingDate": lowest[1] if need else None,
            "firstShortfallDate": first,
            "daysFromStartToBindingDate": (day(lowest[1], "date") - day(ladder["asOfDate"], "asOfDate")).days if need else None,
            "path": path}
