"""Synthetic contractual inputs and hand-computed equations; no model imports."""
from copy import deepcopy


def base():
    return {
        "currency": "USD", "minorDigits": 2, "asOfDate": "2028-02-28", "horizonEndExclusive": "2028-03-04",
        "settlementOrder": "inflows_before_outflows", "outagePolicy": "defer_receipts_keep_obligations",
        "commitmentReservePolicy": "reserve_unscheduled_and_after_horizon_calls", "proposalPolicy": "input_order_all_scenarios",
        "counterparties": [{"id": "bank", "maxExposureMinor": "10000"}, {"id": "manager", "maxExposureMinor": "10000"}],
        "accounts": [{"id": "cash", "counterpartyId": "bank", "openingFreeMinor": "100", "openingRestrictedMinor": "0"}],
        "commitments": [{"id": "fund", "uncalledMinor": "60", "sourceId": "synthetic-contract-v1"}],
        "calls": [{"id": "call-a", "commitmentId": "fund", "accountId": "cash", "dueDate": "2028-02-29", "amountMinor": "60", "sourceId": "call-notice-v1"}],
        "distributions": [],
        "instruments": [{"id": "bill", "counterpartyId": "manager", "eligible": True, "settlementLagDays": 0,
                         "maturityDate": "2028-03-02", "maturityMultiplier": "1.1", "minSubscriptionMinor": "1", "maxSubscriptionMinor": "1000", "sourceId": "fixed-payoff-contract-v1"}],
        "positions": [], "cashFloors": [{"effectiveDate": "2028-02-28", "minimumAvailableMinor": "20"}],
        "proposals": [{"id": "sweep-20", "instrumentId": "bill", "accountId": "cash", "tradeDate": "2028-02-28", "amountMinor": "20"}],
        "scenarios": [{"id": "supplied-base", "ownerId": "treasury-analyst", "sourceId": "deterministic-schedule-v1", "effectiveDate": "2028-02-28", "weight": "1",
                       "distributionMultiplier": "1", "distributionDelayDays": 0, "callDateOverrides": [], "outages": []}],
        "requestedAssurance": "none",
    }


def cases():
    rows = []

    def add(key, supplied, reference, *checks):
        rows.append({"id": key, "input": supplied, "reference": reference,
                     "checks": [{"path": path, "expected": expected} for path, expected in checks]})

    add("feasible-leap-sweep", base(), "100-20 subscription-60 call+22 maturity=42; wealth100-60+2=42. Call60 leavesuncalled0; cashfloor20 binds onleapdate.",
        ("acceptedProposalIds", ["sweep-20"]), ("scenarios.0.closingAssetsMinor", "42"),
        ("scenarios.0.periods.1.accounts.cash.freeMinor", "20"), ("scenarios.0.commitments.0.remainingUncalledMinor", "0"))
    c = base(); c["proposals"][0]["amountMinor"] = "40"
    add("floor-rejects-sweep", c, "40 subscribed leaves60; call60 would leave0<floor20, so proposalrejected andbaseline closes100-60=40.",
        ("acceptedProposalIds", []), ("proposalDecisions.0.accepted", False), ("scenarios.0.closingAssetsMinor", "40"))
    c = base(); c["instruments"][0]["settlementLagDays"] = 1
    add("reserved-before-settlement", c, "Trade reserves20: day0free80,reserved20; day1call60 usesfree only, settlement movesreserved20toinstrument. Maturity22 gives42.",
        ("scenarios.0.periods.0.accounts.cash.reservedMinor", "20"), ("scenarios.0.periods.1.accounts.cash.reservedMinor", "0"), ("scenarios.0.closingAssetsMinor", "42"))
    c = base(); c["proposals"].append({**c["proposals"][0], "id": "second", "amountMinor": "25"})
    add("no-double-allocation", c, "First20 remainsaccepted. Adding25 leaves55beforecall60, so secondtrial fails. Rejectingsecond doesnot alterfirst wealth42.",
        ("acceptedProposalIds", ["sweep-20"]), ("proposalDecisions.1.accepted", False), ("scenarios.0.closingAssetsMinor", "42"))
    c = base(); c["accounts"][0]["openingFreeMinor"] = "20"; c["cashFloors"][0]["minimumAvailableMinor"] = "0"; c["proposals"] = []
    c["distributions"] = [{"id": "distribution", "commitmentId": "fund", "accountId": "cash", "settlementDate": "2028-02-29", "amountMinor": "40", "sourceId": "distribution-notice-v1"}]
    c["scenarios"][0]["distributionDelayDays"] = 1
    add("delayed-distribution", c, "Leapdatecall60 has20available =>gap40. Nextdaydistribution40 allowslate60payment,closing0; missingdeadline remainsinfeasible.",
        ("scenarios.0.firstUnmetObligation.gapMinor", "40"), ("scenarios.0.maximumCallFundingGapMinor", "40"), ("scenarios.0.closingAssetsMinor", "0"), ("scenarios.0.feasible", False))
    c = base(); c["proposals"] = []; c["cashFloors"][0]["minimumAvailableMinor"] = "0"
    c["scenarios"][0]["outages"] = [{"counterpartyId": "bank", "startDate": "2028-02-29", "endDateExclusive": "2028-03-01"}]
    add("bank-outage-preserves-liability", c, "Bank100isretained butunavailable. Call60missesdate withgap60; recovery pays60late,closing40. Contractualuncalled0andpayable0afterlatepayment.",
        ("scenarios.0.firstUnmetObligation.gapMinor", "60"), ("scenarios.0.periods.1.counterpartyExposureMinor.bank", "100"),
        ("scenarios.0.closingAssetsMinor", "40"), ("scenarios.0.commitments.0.paidMinor", "60"))
    c = base(); c["proposals"] = []; c["accounts"][0]["openingFreeMinor"] = "20"; c["cashFloors"][0]["minimumAvailableMinor"] = "0"
    c["commitments"][0]["uncalledMinor"] = "50"; c["calls"][0]["amountMinor"] = "50"
    c["positions"] = [{"id": "holding", "instrumentId": "bill", "accountId": "cash", "principalMinor": "80"}]; c["instruments"][0]["maturityMultiplier"] = "1"
    add("locked-before-maturity", c, "20free+80locked cannotpay50onFeb29; gap30. MaturityMar2 permitslate50, finalwealth100-50=50; noearly-saleassumed.",
        ("scenarios.0.firstUnmetObligation.gapMinor", "30"), ("scenarios.0.closingAssetsMinor", "50"), ("scenarios.0.feasible", False))
    c["instruments"][0]["maturityDate"] = "2028-02-29"
    add("same-day-receipts-first", deepcopy(c), "20free+80same-daymaturity-50call=50; explicitreceipts-first meetsdeadline.",
        ("scenarios.0.firstUnmetObligation", None), ("scenarios.0.feasible", True), ("scenarios.0.closingAssetsMinor", "50"))
    c["settlementOrder"] = "outflows_before_inflows"
    add("same-day-calls-first", c, "Beforematurity50callhas20 =>gap30. Receiptarriveslaterinthesameday; laterpaymentdoesnoterase misseddeadline.",
        ("scenarios.0.firstUnmetObligation.gapMinor", "30"), ("scenarios.0.closingAssetsMinor", "50"), ("scenarios.0.feasible", False))
    c = base(); c["calls"] = []; c["commitments"][0]["uncalledMinor"] = "60"
    add("reserve-unscheduled-commitment", c, "Unscheduled60reservedagainstfreecash. Sweep20 leaves80free-60reserve=20floor. 22maturity =>102assets and60uncalledstillreserved.",
        ("acceptedProposalIds", ["sweep-20"]), ("scenarios.0.forecastCoverage.reservedForUnforecastCallsMinor", "60"), ("scenarios.0.closingAssetsMinor", "102"))
    c = base(); c["counterparties"][1]["maxExposureMinor"] = "15"
    add("counterparty-cap-rejects", c, "Newmanagerprincipal20exceedscap15; proposedsubscriptionrejected,baselinecash40remains.",
        ("acceptedProposalIds", []), ("proposalDecisions.0.reasons.0.codes", ["COUNTERPARTY_LIMIT"]), ("scenarios.0.closingAssetsMinor", "40"))
    c = base(); c["instruments"][0]["eligible"] = False
    add("ineligible-instrument", c, "Eligibilityfalsepreventsproposalirrespectiveofyield; nofundsreserved.",
        ("proposalDecisions.0.reasons.0.code", "INELIGIBLE_INSTRUMENT"), ("scenarios.0.closingAssetsMinor", "40"))
    c = base(); c["accounts"][0]["openingFreeMinor"] = "0"; c["accounts"][0]["openingRestrictedMinor"] = "100"; c["proposals"] = []; c["cashFloors"][0]["minimumAvailableMinor"] = "0"
    add("restricted-is-not-cash", c, "Restricted100cannotpaycall60: gap60,assets100retained,payable60,uncalled0.",
        ("scenarios.0.firstUnmetObligation.gapMinor", "60"), ("scenarios.0.commitments.0.payableMinor", "60"), ("scenarios.0.closingAssetsMinor", "100"))
    c = base(); c["instruments"][0]["maturityDate"] = "2028-03-05"
    add("proposal-forecast-truncated", c, "Subscriptionmaturityafterforecastisnotfullyvalidated; rejectwithoutassumingfutureliquidity.",
        ("proposalDecisions.0.reasons.0.code", "PROPOSAL_OUTSIDE_FULL_MATURITY_FORECAST"), ("acceptedProposalIds", []))
    c = base(); c["accounts"][0]["openingFreeMinor"] = "0"; c["commitments"] = []; c["calls"] = []; c["proposals"] = []; c["cashFloors"][0]["minimumAvailableMinor"] = "0"
    add("zero-cash-no-obligation", c, "Zeroassets,zerocommitmentsandzerofloorreconcileexactlywithnoimpliedcapital.",
        ("scenarios.0.closingAssetsMinor", "0"), ("scenarios.0.feasible", True), ("weightedScenarioShortfallShare", {"numerator": "0", "denominator": "1"}))
    c = base(); c["calls"][0]["amountMinor"] = "61"
    add("invalid-overcalled-commitment", c, "Opening uncalled commitment60 cannot support contractual calls61; reject before simulation.",
        ("errorCode", "CALLS_EXCEED_COMMITMENT"), ("field", "calls"))
    c = base(); c["calls"][0]["dueDate"] = "2028-02-30"
    add("invalid-calendar-date", c, "February30 is not an actual calendar date, including in a leap year.",
        ("errorCode", "INVALID_DATE"), ("field", "dueDate"))
    c = base(); c["accounts"][0]["openingFreeMinor"] = "9223372036854775807"; c["accounts"][0]["openingRestrictedMinor"] = "1"
    add("aggregate-money-overflow", c, "Each opening amount is valid individually; their sum exceeds signed64. Never silently widen a posted monetary total.",
        ("errorCode", "AMOUNT_RANGE"), ("field", "amountMinor"))
    c = base(); c["requestedAssurance"] = "proof_required"
    add("proof-required-blocked", c, "No supported complete treasury relation exists; a proof-required attempt remains blocked.",
        ("computationStatus", "blocked"), ("code", "UNSUPPORTED_CAPABILITY"))
    return rows
