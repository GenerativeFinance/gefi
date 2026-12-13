"""GF-M27 recapitalization-equity-rounds-1.0.0: post-transaction shares by financing round.

Composes the unchanged recapitalization-1.1.0 producer (``recapitalization_funding_priority``) with the unchanged
GF-M34 cap-table-1.0.0 ledger. Financing rounds are cap-table ``round`` events; the rounds dated on the
recapitalization closing date must raise exactly the recapitalization's ``equityInjectionMinor``. Shares, prices and
ownership come from the cap-table ledger; no share count, price or pool policy is inferred here.
"""

from copy import deepcopy

from .cap_table import cap_table
from .cash import NumericalError, checked, day
from .debt import _fields
from .recapitalization import recapitalization_funding_priority

VERSION = "recapitalization-equity-rounds-1.0.0"


def recapitalization_equity_rounds(c):
    _fields(c, {"recapitalization", "capTable"}, "recapitalizationEquityRounds")
    recap_input, ledger_input = c["recapitalization"], c["capTable"]
    # Each inner producer validates its own input completely before anything here reads it.
    recap = recapitalization_funding_priority(deepcopy(recap_input))
    ledger = cap_table(deepcopy(ledger_input))
    closing = day(recap_input["closingDate"], "closingDate")
    if (
        (ledger["currency"], ledger["minorDigits"]) != (recap["currency"], recap["minorDigits"])
        or not day(ledger_input["openingDate"], "openingDate") <= closing <= day(ledger_input["asOfDate"], "asOfDate")
    ):
        raise NumericalError("RECAP_CAP_TABLE_CONTEXT", "capTable")

    events = {e["id"]: e for e in ledger_input["events"]}
    rounds, at_closing = [], 0
    for row in ledger["trace"]:
        if row["status"] != "applied" or row["type"] != "round":
            continue
        payload = events[row["id"]]["payload"]
        investment = int(payload["investmentMinor"])
        on_closing = row["date"] == closing.isoformat()
        if on_closing:
            at_closing = checked(at_closing + investment)
        rounds.append({
            "eventId": row["id"],
            "date": row["date"],
            "atRecapitalizationClosing": on_closing,
            "investor": payload["investor"],
            "investmentMinor": str(investment),
            "preMoneyMinor": payload["preMoneyMinor"],
            "postMoneyMinor": row["postMoneyMinor"],
            "poolTopupShares": payload["poolTopupShares"],
            "poolTiming": row["poolTiming"],
            "priceExactMinorPerShare": row["priceExactMinorPerShare"],
            "newShares": row["newShares"],
            "outstandingSharesBefore": row["outstandingBefore"],
            "outstandingSharesAfter": row["outstandingAfter"],
            "knownFullyDilutedSharesBefore": row["knownFullyDilutedBefore"],
            "knownFullyDilutedSharesAfter": row["knownFullyDilutedAfter"],
        })
    injection = int(recap_input["equityInjectionMinor"])
    if at_closing != injection:
        raise NumericalError("EQUITY_ROUND_RECONCILIATION", "capTable.events")

    meta = {
        "model": "GF-M27",
        "modelVersion": VERSION,
        "experimentStatus": "not_run",
        "assurance": "unsupported_complete_workload",
        "currency": recap["currency"],
        "minorDigits": recap["minorDigits"],
        "recapitalization": recap,
        "closingDate": closing.isoformat(),
        "equityInjectionMinor": str(injection),
        "closingRoundsInvestmentMinor": str(at_closing),
        "equityReconciliationResidualMinor": "0",
    }
    if recap["computationStatus"] != "computed":
        return {**meta, "compositionStatus": "blocked_recapitalization", "rounds": None, "postTransaction": None}
    return {
        **meta,
        "compositionStatus": "computed",
        "rounds": rounds,
        "postTransaction": {
            "asOfDate": ledger_input["asOfDate"],
            "outstandingShares": ledger["outstandingShares"],
            "knownFullyDilutedShares": ledger["knownFullyDilutedShares"],
            "unallocatedPoolShares": ledger["unallocatedPoolShares"],
            "fullyDilutedStatus": ledger["fullyDilutedStatus"],
            "ownership": ledger["ownership"],
            "ownershipResidualShares": ledger["ownershipResidualShares"],
        },
    }
