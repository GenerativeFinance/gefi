"""GF-M26 carve-out-1.2.0: carry the dated intercompany settlement through the standalone cash paths.

carve-out-intercompany-1.0.0 reports the settlement beside the forecast, and carve-out-1.1.0 starts its monthly
cash from the supplied opening balance. Neither shows a month that the settlement leaves short. This version
returns both outputs unchanged, starts every path from cash after the settlement, and tests the separation date
as well as each period close.
"""

from .carve_out_bridge import carve_out_monthly_bridge
from .carve_out_intercompany import BASE_KEYS, carve_out_intercompany
from .cash import checked, day
from .debt import _fields

VERSION = "carve-out-1.2.0"


def _path(opening, separation_date, closes):
    points = [(separation_date, opening), *closes]
    gaps = [(when, max(0, -balance)) for when, balance in points]
    return {
        "openingCashAfterSettlementMinor": str(opening),
        "closingCash": [{"endExclusive": when, "closingCashMinor": str(balance), "fundingGapMinor": str(max(0, -balance))}
                        for when, balance in closes],
        "openingFundingGapMinor": str(gaps[0][1]),
        "maximumFundingGapMinor": str(max(gap for _, gap in gaps)),
        "firstFundingGapDate": next((when for when, gap in gaps if gap), None),
    }


def carve_out_settlement_path(c):
    _fields(c, set(BASE_KEYS) | {"monthlyBridge", "intercompany"}, "carveOut")
    base = {k: c[k] for k in BASE_KEYS}
    # Every 1.0.0 refusal, then every bridge refusal, then every intercompany refusal keeps its precedence.
    bridge = carve_out_monthly_bridge({**base, "monthlyBridge": c["monthlyBridge"]})
    settled = None if c["intercompany"] is None else carve_out_intercompany({**base, "intercompany": c["intercompany"]})
    original = bridge["carveOut"]
    result = {
        "model": "GF-M26",
        "modelVersion": VERSION,
        "experimentStatus": "not_run",
        "assurance": "unsupported_complete_workload",
        "currency": bridge["currency"],
        "minorDigits": bridge["minorDigits"],
        "computationStatus": original["computationStatus"],
        "settlementStatus": "not_supplied" if settled is None else settled["eliminationStatus"],
        "unresolvedBalanceIds": [] if settled is None else settled["unresolvedBalanceIds"],
        "cashBasisStatus": bridge["bridgeStatus"],
        "separationDate": None,
        "accrualBasis": None,
        "cashBasisSpin": None,
        "monthlyBridge": bridge,
        "intercompany": settled,
    }
    if original["computationStatus"] == "blocked_unmapped_ledger":
        return result

    separation = c["separation"]
    periods = original["separation"]["periods"]
    # carve-out-intercompany-1.0.0 settles on the first forecast day; without a settlement the same day is used.
    when = day(separation["periods"][0]["startDate"], "startDate").isoformat()
    change = {p: 0 if settled is None else int(settled["atSeparation"][p]["cashChangeMinor"]) for p in ("parent", "spin")}
    accrual = {}
    for side in ("parent", "spin"):
        opening = checked(int(separation[f"{side}OpeningCashMinor"]) + change[side], "openingCashAfterSettlementMinor")
        accrual[side] = _path(opening, when, [
            (p["endExclusive"], checked(int(p[f"{side}ClosingCashMinor"]) + change[side], "closingCashMinor"))
            for p in periods])
    paths = [accrual["parent"], accrual["spin"]]
    if bridge["months"]:  # a bridge stopped by a missing balance keeps only its computed months
        paths.append(_path(int(accrual["spin"]["openingCashAfterSettlementMinor"]), when, [
            (m["endExclusive"], checked(int(m["cashBasisClosingCashMinor"]) + change["spin"], "closingCashMinor"))
            for m in bridge["months"]]))
        result["cashBasisSpin"] = paths[-1]

    if any(path["openingFundingGapMinor"] != "0" for path in paths):
        status = "blocked_separation_funding"
    elif any(path["maximumFundingGapMinor"] != "0" for path in paths):
        status = "blocked_funding"
    elif bridge["bridgeStatus"] == "blocked_missing_balance":
        status = "blocked_missing_balance"  # the months after the missing balance were never tested
    elif original["unresolvedDependencyIds"]:
        status = "computed_with_diligence_gaps"
    else:
        status = "computed_with_unresolved_intercompany" if result["unresolvedBalanceIds"] else "computed"
    return {**result, "computationStatus": status, "separationDate": when, "accrualBasis": accrual}
