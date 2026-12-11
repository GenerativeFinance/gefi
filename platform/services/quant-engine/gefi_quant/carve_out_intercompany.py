"""GF-M26 carve-out-intercompany-1.0.0: dated elimination of supplied parent/spin intercompany balances.

The carve-out-1.0.0 output is returned unchanged under ``carveOut``. Up to ``eliminationDate`` the combined view
eliminates every supplied parent/spin balance; on that date each balance follows the caller-supplied treatment
(``settle_in_cash`` or ``retain_as_third_party``) or is listed as ``unresolved``. No accounting policy is inferred and
the cash settlement is reported beside, not fed into, the 1.0.0 standalone forecast.
"""

from .cash import NumericalError, checked, day
from .carve_out import carve_out
from .cap_table import _id
from .debt import _fields, _nonnegative

VERSION = "carve-out-intercompany-1.0.0"
PERIMETERS = ("parent", "spin")
TREATMENTS = ("settle_in_cash", "retain_as_third_party", "unresolved")
BASE_KEYS = ("separation", "ledgerLines", "dependencies", "unmappedPolicy")


def carve_out_intercompany(c):
    _fields(c, set(BASE_KEYS) | {"intercompany"}, "carveOut")
    base = carve_out({k: c[k] for k in BASE_KEYS})
    ic = _fields(c["intercompany"], {"eliminationDate", "balances"}, "intercompany")
    elimination = day(ic["eliminationDate"], "eliminationDate")
    periods = c["separation"]["periods"]
    if elimination != day(periods[0]["startDate"], "startDate"):
        raise NumericalError("INTERCOMPANY_ELIMINATION_DATE", "eliminationDate")
    rows = ic["balances"]
    if not isinstance(rows, list) or len(rows) > 1000:
        raise NumericalError("INTERCOMPANY_LIMIT", "balances")

    meta = {
        "model": "GF-M26",
        "modelVersion": VERSION,
        "experimentStatus": "not_run",
        "assurance": "unsupported_complete_workload",
        "currency": base["currency"],
        "minorDigits": base["minorDigits"],
        "carveOut": base,
        "eliminationDate": elimination.isoformat(),
    }

    seen, balances = set(), []
    owed = {(a, b): 0 for a in PERIMETERS for b in PERIMETERS if a != b}  # (creditor, debtor) -> amount
    post = {p: {"cashChangeMinor": 0, "thirdPartyReceivableMinor": 0, "thirdPartyPayableMinor": 0,
                "unresolvedReceivableMinor": 0, "unresolvedPayableMinor": 0} for p in PERIMETERS}
    unresolved = []
    for row in rows:
        _fields(row, {"id", "creditor", "debtor", "amountMinor", "originatedOn", "treatment"}, "intercompanyBalance")
        identity = _id(row["id"])
        if identity in seen:
            raise NumericalError("DUPLICATE_INTERCOMPANY_ID", "id")
        seen.add(identity)
        creditor, debtor = row["creditor"], row["debtor"]
        if creditor not in PERIMETERS or debtor not in PERIMETERS or creditor == debtor:
            raise NumericalError("INTERCOMPANY_COUNTERPARTY", "intercompanyBalance")
        if row["treatment"] not in TREATMENTS:
            raise NumericalError("INTERCOMPANY_TREATMENT", "treatment")
        value = _nonnegative(row["amountMinor"], "amountMinor")
        originated = day(row["originatedOn"], "originatedOn")
        if originated >= elimination:
            raise NumericalError("INTERCOMPANY_DATE_ORDER", "originatedOn")
        owed[(creditor, debtor)] = checked(owed[(creditor, debtor)] + value)
        treatment = row["treatment"]
        if treatment == "settle_in_cash":
            post[creditor]["cashChangeMinor"] = checked(post[creditor]["cashChangeMinor"] + value)
            post[debtor]["cashChangeMinor"] = checked(post[debtor]["cashChangeMinor"] - value)
        elif treatment == "retain_as_third_party":
            post[creditor]["thirdPartyReceivableMinor"] = checked(post[creditor]["thirdPartyReceivableMinor"] + value)
            post[debtor]["thirdPartyPayableMinor"] = checked(post[debtor]["thirdPartyPayableMinor"] + value)
        else:
            post[creditor]["unresolvedReceivableMinor"] = checked(post[creditor]["unresolvedReceivableMinor"] + value)
            post[debtor]["unresolvedPayableMinor"] = checked(post[debtor]["unresolvedPayableMinor"] + value)
            unresolved.append(identity)
        balances.append({"id": identity, "creditor": creditor, "debtor": debtor, "amountMinor": str(value),
                         "originatedOn": originated.isoformat(), "treatment": treatment})

    if base["computationStatus"] == "blocked_unmapped_ledger":
        return {**meta, "eliminationStatus": "blocked_carve_out", "balances": balances, "unresolvedBalanceIds": [],
                "combinedElimination": None, "atSeparation": None}

    combined = {}
    for p in PERIMETERS:
        other = "spin" if p == "parent" else "parent"
        combined[p] = {"receivableFromCounterpartyMinor": str(owed[(p, other)]),
                       "payableToCounterpartyMinor": str(owed[(other, p)])}
    eliminated = checked(owed[("parent", "spin")] + owed[("spin", "parent")])
    # Each perimeter's receivable is the other's payable; independently summed, they must cancel exactly.
    residual = checked(sum(int(combined[p]["receivableFromCounterpartyMinor"]) for p in PERIMETERS)
                       - sum(int(combined[p]["payableToCounterpartyMinor"]) for p in PERIMETERS))
    cash_residual = checked(sum(post[p]["cashChangeMinor"] for p in PERIMETERS))
    third_residual = checked(sum(post[p]["thirdPartyReceivableMinor"] - post[p]["thirdPartyPayableMinor"]
                                 for p in PERIMETERS))
    if residual or cash_residual or third_residual:
        raise NumericalError("INTERCOMPANY_RECONCILIATION", "balances")

    opening = {"parent": int(c["separation"]["parentOpeningCashMinor"]),
               "spin": int(c["separation"]["spinOpeningCashMinor"])}
    at_separation = {}
    for p in PERIMETERS:
        after = checked(opening[p] + post[p]["cashChangeMinor"])
        at_separation[p] = {
            "suppliedOpeningCashMinor": str(opening[p]),
            "cashChangeMinor": str(post[p]["cashChangeMinor"]),
            "openingCashAfterSettlementMinor": str(after),
            "settlementFundingGapMinor": str(max(0, -after)),
            "thirdPartyReceivableMinor": str(post[p]["thirdPartyReceivableMinor"]),
            "thirdPartyPayableMinor": str(post[p]["thirdPartyPayableMinor"]),
            "unresolvedReceivableMinor": str(post[p]["unresolvedReceivableMinor"]),
            "unresolvedPayableMinor": str(post[p]["unresolvedPayableMinor"]),
        }
    return {
        **meta,
        "eliminationStatus": "computed_with_unresolved_intercompany" if unresolved else "computed",
        "balances": balances,
        "unresolvedBalanceIds": sorted(unresolved),
        "combinedElimination": {
            "throughDateExclusive": elimination.isoformat(),
            "parent": combined["parent"],
            "spin": combined["spin"],
            "eliminatedMinor": str(eliminated),
            "eliminationResidualMinor": "0",
        },
        "atSeparation": {**at_separation, "cashResidualMinor": "0", "thirdPartyResidualMinor": "0"},
    }
