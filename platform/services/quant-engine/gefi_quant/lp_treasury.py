"""Bounded deterministic LP treasury; proposed subscriptions never execute transfers."""
from copy import deepcopy
from datetime import timedelta
from fractions import Fraction

from .reference_common import (
    NumericalError, blocked, checked, day, decimal, fields, format_money,
    identity, integer, metadata, nonnegative, posted, ratio,
)


def _items(value, limit, field):
    if not isinstance(value, list) or len(value) > limit:
        raise NumericalError("ITEM_LIMIT", field)
    return value


def _shift(value, count, field):
    try:
        return value + timedelta(days=count)
    except OverflowError as error:
        raise NumericalError("DATE_RANGE", field) from error


def _context(c):
    fields(c, "currency minorDigits asOfDate horizonEndExclusive settlementOrder outagePolicy commitmentReservePolicy proposalPolicy counterparties accounts commitments calls distributions instruments positions cashFloors proposals scenarios requestedAssurance", "treasury")
    format_money("0", c["currency"], c["minorDigits"])
    start, end = day(c["asOfDate"], "asOfDate"), day(c["horizonEndExclusive"], "horizonEndExclusive")
    if not 1 <= (end - start).days <= 366:
        raise NumericalError("HORIZON_RANGE", "horizonEndExclusive")
    if c["settlementOrder"] not in ("inflows_before_outflows", "outflows_before_inflows"):
        raise NumericalError("SETTLEMENT_POLICY", "settlementOrder")
    for key, required in (("outagePolicy", "defer_receipts_keep_obligations"),
                          ("commitmentReservePolicy", "reserve_unscheduled_and_after_horizon_calls"),
                          ("proposalPolicy", "input_order_all_scenarios")):
        if c[key] != required:
            raise NumericalError("UNSUPPORTED_POLICY", key)
    ctx = {"start": start, "end": end, "order": c["settlementOrder"]}
    ids = set()

    def unique(row):
        key = identity(row["id"])
        if key in ids:
            raise NumericalError("DUPLICATE_ID", key)
        ids.add(key)
        return key

    cps = {}
    for row in _items(c["counterparties"], 32, "counterparties"):
        fields(row, "id maxExposureMinor", "counterparties")
        cps[unique(row)] = nonnegative(row["maxExposureMinor"], "maxExposureMinor")
    accounts = {}
    for row in _items(c["accounts"], 16, "accounts"):
        fields(row, "id counterpartyId openingFreeMinor openingRestrictedMinor", "accounts")
        key = unique(row)
        if identity(row["counterpartyId"], "counterpartyId") not in cps:
            raise NumericalError("UNKNOWN_COUNTERPARTY", "accounts.counterpartyId")
        accounts[key] = {"cp": row["counterpartyId"], "free": nonnegative(row["openingFreeMinor"], "openingFreeMinor"),
                         "restricted": nonnegative(row["openingRestrictedMinor"], "openingRestrictedMinor"), "reserved": 0}
    if not accounts:
        raise NumericalError("EMPTY_ACCOUNTS", "accounts")
    commitments = {}
    for row in _items(c["commitments"], 64, "commitments"):
        fields(row, "id uncalledMinor sourceId", "commitments")
        identity(row["sourceId"], "sourceId")
        commitments[unique(row)] = nonnegative(row["uncalledMinor"], "uncalledMinor")
    calls, distributions = [], []
    scheduled = {key: 0 for key in commitments}
    for key, rows, target, date_key in (("calls", c["calls"], calls, "dueDate"),
                                         ("distributions", c["distributions"], distributions, "settlementDate")):
        for row in _items(rows, 256, key):
            fields(row, "id commitmentId accountId " + date_key + " amountMinor sourceId", key)
            unique(row)
            identity(row["sourceId"], "sourceId")
            if identity(row["commitmentId"], "commitmentId") not in commitments or identity(row["accountId"], "accountId") not in accounts:
                raise NumericalError("UNKNOWN_FLOW_CONTEXT", key)
            when = day(row[date_key], date_key)
            if when < start:
                raise NumericalError("FLOW_BEFORE_START", date_key)
            value = nonnegative(row["amountMinor"], "amountMinor")
            target.append({**deepcopy(row), "when": when, "amount": value})
            if key == "calls":
                scheduled[row["commitmentId"]] = checked(scheduled[row["commitmentId"]] + value)
    if any(scheduled[key] > value for key, value in commitments.items()):
        raise NumericalError("CALLS_EXCEED_COMMITMENT", "calls")
    instruments = {}
    for row in _items(c["instruments"], 32, "instruments"):
        fields(row, "id counterpartyId eligible settlementLagDays maturityDate maturityMultiplier minSubscriptionMinor maxSubscriptionMinor sourceId", "instruments")
        key = unique(row)
        identity(row["sourceId"], "sourceId")
        if identity(row["counterpartyId"], "counterpartyId") not in cps or type(row["eligible"]) is not bool:
            raise NumericalError("INSTRUMENT_CONTEXT", key)
        multiplier = decimal(row["maturityMultiplier"], "maturityMultiplier")
        minimum, maximum = nonnegative(row["minSubscriptionMinor"], "minSubscriptionMinor"), nonnegative(row["maxSubscriptionMinor"], "maxSubscriptionMinor")
        if not 0 <= multiplier <= 2 or minimum > maximum:
            raise NumericalError("INSTRUMENT_TERMS", key)
        instruments[key] = {**deepcopy(row), "maturity": day(row["maturityDate"], "maturityDate"), "multiplier": multiplier,
                            "lag": integer(row["settlementLagDays"], 0, 366, "settlementLagDays"), "minimum": minimum, "maximum": maximum}
    positions = []
    for row in _items(c["positions"], 64, "positions"):
        fields(row, "id instrumentId accountId principalMinor", "positions")
        unique(row)
        if identity(row["instrumentId"], "instrumentId") not in instruments or identity(row["accountId"], "accountId") not in accounts:
            raise NumericalError("POSITION_CONTEXT", "positions")
        if instruments[row["instrumentId"]]["maturity"] < start:
            raise NumericalError("MATURED_OPENING_POSITION", "positions")
        positions.append({**deepcopy(row), "principal": nonnegative(row["principalMinor"], "principalMinor")})
    floors = []
    for row in _items(c["cashFloors"], 366, "cashFloors"):
        fields(row, "effectiveDate minimumAvailableMinor", "cashFloors")
        when = day(row["effectiveDate"], "effectiveDate")
        if not start <= when < end or any(when == prior[0] for prior in floors):
            raise NumericalError("FLOOR_CALENDAR", "cashFloors")
        floors.append((when, nonnegative(row["minimumAvailableMinor"], "minimumAvailableMinor")))
    floors.sort()
    if not floors or floors[0][0] != start:
        raise NumericalError("OPENING_FLOOR_REQUIRED", "cashFloors")
    proposals = []
    for row in _items(c["proposals"], 16, "proposals"):
        fields(row, "id instrumentId accountId tradeDate amountMinor", "proposals")
        unique(row)
        if identity(row["instrumentId"], "instrumentId") not in instruments or identity(row["accountId"], "accountId") not in accounts:
            raise NumericalError("PROPOSAL_CONTEXT", "proposals")
        proposals.append({**deepcopy(row), "trade": day(row["tradeDate"], "tradeDate"), "amount": nonnegative(row["amountMinor"], "amountMinor")})
    scenarios, scenario_ids = [], set()
    total_weight = Fraction(0)
    for row in _items(c["scenarios"], 8, "scenarios"):
        fields(row, "id ownerId sourceId effectiveDate weight distributionMultiplier distributionDelayDays callDateOverrides outages", "scenarios")
        for field in ("id", "ownerId", "sourceId"):
            identity(row[field], field)
        if row["id"] in scenario_ids or day(row["effectiveDate"], "effectiveDate") > start:
            raise NumericalError("SCENARIO_ID_OR_CUTOFF", "scenarios")
        scenario_ids.add(row["id"])
        weight, multiplier = decimal(row["weight"], "weight"), decimal(row["distributionMultiplier"], "distributionMultiplier")
        if not 0 <= weight <= 1 or not 0 <= multiplier <= 1:
            raise NumericalError("SCENARIO_COEFFICIENT", "scenarios")
        total_weight += weight
        overrides = {}
        for entry in _items(row["callDateOverrides"], 256, "callDateOverrides"):
            fields(entry, "callId dueDate", "callDateOverrides")
            when = day(entry["dueDate"], "dueDate")
            call_id = identity(entry["callId"], "callId")
            if call_id in overrides or call_id not in {call["id"] for call in calls} or when < start:
                raise NumericalError("CALL_OVERRIDE", "callDateOverrides")
            overrides[entry["callId"]] = when
        outages = []
        for entry in _items(row["outages"], 64, "outages"):
            fields(entry, "counterpartyId startDate endDateExclusive", "outages")
            left, right = day(entry["startDate"], "startDate"), day(entry["endDateExclusive"], "endDateExclusive")
            cp = identity(entry["counterpartyId"], "counterpartyId")
            if cp not in cps or left >= right or any(cp == old_cp and left < old_right and old_left < right for old_cp, old_left, old_right in outages):
                raise NumericalError("OUTAGE_CONTEXT", "outages")
            outages.append((cp, left, right))
        scenarios.append({"input": deepcopy(row), "weight": weight, "multiplier": multiplier,
                          "delay": integer(row["distributionDelayDays"], 0, 366, "distributionDelayDays"),
                          "overrides": overrides, "outages": outages})
    if not scenarios or total_weight != 1:
        raise NumericalError("SCENARIO_WEIGHTS", "scenarios")
    work = len(scenarios) * (len(proposals) + 1) * (end - start).days * (len(calls) + 1) * (len(accounts) + len(positions) + len(proposals) + len(cps) + 1)
    if work > 5_000_000:
        raise NumericalError("WORK_LIMIT", "treasury")
    return {**ctx, "cps": cps, "accounts": accounts, "commitments": commitments, "calls": calls,
            "distributions": distributions, "instruments": instruments, "positions": positions,
            "floors": floors, "proposals": proposals, "scenarios": scenarios}


def _simulate(ctx, scenario, proposals):
    accounts, positions = deepcopy(ctx["accounts"]), deepcopy(ctx["positions"])
    called = {key: 0 for key in ctx["commitments"]}
    paid = {key: 0 for key in ctx["commitments"]}
    arrears, reservations, receivables, violations, periods = {}, {}, [], {}, []
    instruments = ctx["instruments"]
    dated_calls = [{**call, "when": scenario["overrides"].get(call["id"], call["when"])} for call in ctx["calls"]]
    due_within = checked(sum(call["amount"] for call in dated_calls if call["when"] < ctx["end"]))
    reserve = checked(sum(ctx["commitments"].values()) - due_within)
    distributions = [{**row, "when": _shift(row["when"], scenario["delay"], "distributionDelayDays"),
                      "amount": posted(row["amount"] * scenario["multiplier"])} for row in ctx["distributions"]]
    received, settled_proposals = set(), set()
    first_unmet, peak_unpaid, max_floor_gap, max_call_gap = None, 0, 0, 0
    floor_index, active_floor = 0, ctx["floors"][0][1]

    def unavailable(cp, when):
        return any(cp == key and left <= when < right for key, left, right in scenario["outages"])

    def wealth():
        return checked(sum(a["free"] + a["restricted"] + a["reserved"] for a in accounts.values())
                       + sum(p["principal"] for p in positions) + sum(p["proceeds"] for p in receivables))

    def note(code, when, phase, subject, severity=0):
        key = (code, when, subject)
        if key not in violations:
            violations[key] = {"code": code, "date": when.isoformat(), "phase": phase, "subjectId": subject, "severityMinor": str(severity)}
        elif severity > int(violations[key]["severityMinor"]):
            violations[key]["severityMinor"] = str(severity)

    def inspect(when, phase):
        nonlocal max_floor_gap
        available = checked(sum(a["free"] for a in accounts.values() if not unavailable(a["cp"], when)))
        unpaid = checked(sum(call["remaining"] for call in arrears.values()))
        net = checked(available - reserve - unpaid)
        floor = active_floor
        gap = max(0, checked(floor - net))
        if gap:
            note("CASH_FLOOR", when, phase, "all_accounts", gap)
            max_floor_gap = max(max_floor_gap, gap)
        exposures = {cp: 0 for cp in ctx["cps"]}
        for a in accounts.values():
            exposures[a["cp"]] = checked(exposures[a["cp"]] + a["free"] + a["restricted"] + a["reserved"])
        for p in positions:
            cp = instruments[p["instrumentId"]]["counterpartyId"]
            exposures[cp] = checked(exposures[cp] + p["principal"])
        for p in receivables:
            exposures[p["cp"]] = checked(exposures[p["cp"]] + p["proceeds"])
        for cp, exposure in exposures.items():
            if exposure > ctx["cps"][cp]:
                note("COUNTERPARTY_LIMIT", when, phase, cp, exposure - ctx["cps"][cp])
        return available, net, floor, exposures

    when = ctx["start"]
    while when < ctx["end"]:
        while floor_index + 1 < len(ctx["floors"]) and ctx["floors"][floor_index + 1][0] <= when:
            floor_index += 1
        active_floor = ctx["floors"][floor_index][1]
        opening = wealth()
        incoming = outgoing = yield_posted = 0
        trace = []
        inspect(when, "opening")
        for call in sorted(dated_calls, key=lambda x: (x["when"], x["id"])):
            if call["when"] == when:
                called[call["commitmentId"]] = checked(called[call["commitmentId"]] + call["amount"])
                arrears[call["id"]] = {**call, "remaining": call["amount"]}

        def inflows():
            nonlocal incoming, yield_posted
            for row in sorted(distributions, key=lambda x: (x["when"], x["id"])):
                account = accounts[row["accountId"]]
                if row["id"] not in received and row["when"] <= when and not unavailable(account["cp"], when):
                    account["free"] = checked(account["free"] + row["amount"])
                    incoming = checked(incoming + row["amount"])
                    received.add(row["id"]); trace.append({"kind": "distribution", "id": row["id"], "amountMinor": str(row["amount"])})
                    inspect(when, "distribution")
            for p in list(positions):
                instrument = instruments[p["instrumentId"]]
                if instrument["maturity"] <= when:
                    raw = p["principal"] * instrument["multiplier"]
                    proceeds = posted(raw)
                    yield_posted = checked(yield_posted + proceeds - p["principal"])
                    receivables.append({**p, "cp": instrument["counterpartyId"], "proceeds": proceeds,
                                        "rawProceedsMinor": ratio(raw), "roundingAdjustmentMinor": ratio(Fraction(proceeds) - raw)})
                    positions.remove(p)
            for p in list(receivables):
                account = accounts[p["accountId"]]
                if not unavailable(p["cp"], when) and not unavailable(account["cp"], when):
                    account["free"] = checked(account["free"] + p["proceeds"])
                    receivables.remove(p)
                    trace.append({"kind": "maturity", "id": p["id"], "amountMinor": str(p["proceeds"]),
                                  "rawProceedsMinor": p["rawProceedsMinor"], "roundingAdjustmentMinor": p["roundingAdjustmentMinor"]})
                    inspect(when, "maturity")

        def outflows():
            nonlocal outgoing, first_unmet, peak_unpaid, max_call_gap
            for call in sorted(list(arrears.values()), key=lambda x: (x["when"], x["id"])):
                account = accounts[call["accountId"]]
                available = 0 if unavailable(account["cp"], when) else account["free"]
                if call["remaining"] <= available:
                    value = call["remaining"]
                    account["free"] = checked(account["free"] - value)
                    outgoing = checked(outgoing + value)
                    paid[call["commitmentId"]] = checked(paid[call["commitmentId"]] + value)
                    del arrears[call["id"]]
                    trace.append({"kind": "call_paid", "id": call["id"], "amountMinor": str(value), "late": call["when"] < when})
                elif call["when"] == when:
                    gap = call["remaining"] - available
                    note("MISSED_CALL", when, "calls", call["id"], gap)
                    if first_unmet is None:
                        first_unmet = {"id": call["id"], "date": when.isoformat(), "accountId": call["accountId"],
                                       "requiredMinor": str(call["remaining"]), "availableMinor": str(available), "gapMinor": str(gap)}
                inspect(when, "calls")
            peak_unpaid = max(peak_unpaid, checked(sum(x["remaining"] for x in arrears.values())))
            funding_gap = 0
            for key, account in accounts.items():
                owed = checked(sum(x["remaining"] for x in arrears.values() if x["accountId"] == key))
                available = 0 if unavailable(account["cp"], when) else account["free"]
                funding_gap = checked(funding_gap + max(0, owed - available))
            max_call_gap = max(max_call_gap, funding_gap)
            for proposal in proposals:
                if proposal["trade"] == when:
                    account = accounts[proposal["accountId"]]
                    value = proposal["amount"]
                    if unavailable(account["cp"], when) or value > account["free"]:
                        note("SUBSCRIPTION_CASH_UNAVAILABLE", when, "trade", proposal["id"], max(0, value - account["free"]))
                        continue
                    account["free"] = checked(account["free"] - value)
                    account["reserved"] = checked(account["reserved"] + value)
                    reservations[proposal["id"]] = proposal
                    trace.append({"kind": "subscription_reserved", "id": proposal["id"], "amountMinor": str(value)})
                    inspect(when, "trade")
            for key, proposal in list(reservations.items()):
                instrument = instruments[proposal["instrumentId"]]
                if _shift(proposal["trade"], instrument["lag"], "settlementLagDays") == when:
                    account = accounts[proposal["accountId"]]
                    if unavailable(account["cp"], when) or unavailable(instrument["counterpartyId"], when):
                        note("SUBSCRIPTION_SETTLEMENT_UNAVAILABLE", when, "settlement", key)
                        continue
                    account["reserved"] = checked(account["reserved"] - proposal["amount"])
                    positions.append({"id": key, "instrumentId": proposal["instrumentId"], "accountId": proposal["accountId"], "principal": proposal["amount"]})
                    del reservations[key]; settled_proposals.add(key)
                    trace.append({"kind": "subscription_settled", "id": key, "amountMinor": str(proposal["amount"])})
                    inspect(when, "settlement")

        phases = (inflows, outflows) if ctx["order"] == "inflows_before_outflows" else (outflows, inflows)
        for phase in phases:
            phase()
        available, net, floor, exposures = inspect(when, "closing")
        closing = wealth()
        residual = checked(opening + incoming + yield_posted - outgoing - closing)
        if residual:
            raise ArithmeticError("treasury wealth identity")
        balances = {key: {"freeMinor": str(a["free"]), "restrictedMinor": str(a["restricted"]), "reservedMinor": str(a["reserved"])} for key, a in accounts.items()}
        periods.append({"date": when.isoformat(), "openingAssetsMinor": str(opening), "distributionsReceivedMinor": str(incoming),
                        "maturityYieldMinor": str(yield_posted), "callsPaidMinor": str(outgoing), "closingAssetsMinor": str(closing),
                        "assetReconciliationResidualMinor": str(residual), "availableFreeMinor": str(available),
                        "commitmentReserveMinor": str(reserve), "unpaidCallsMinor": str(checked(sum(x["remaining"] for x in arrears.values()))),
                        "availableAfterReservesMinor": str(net), "cashFloorMinor": str(floor), "accounts": balances,
                        "counterpartyExposureMinor": {k: str(v) for k, v in exposures.items()}, "events": trace})
        when += timedelta(days=1)
    commitment_rows = []
    for key, opening in ctx["commitments"].items():
        remaining, payable = checked(opening - called[key]), checked(called[key] - paid[key])
        assert opening == remaining + called[key] and called[key] == paid[key] + payable
        commitment_rows.append({"id": key, "openingUncalledMinor": str(opening), "calledMinor": str(called[key]),
                                "paidMinor": str(paid[key]), "remainingUncalledMinor": str(remaining), "payableMinor": str(payable), "residualMinor": "0"})
    maturity = [{"id": p["id"], "instrumentId": p["instrumentId"], "counterpartyId": instruments[p["instrumentId"]]["counterpartyId"],
                 "maturityDate": instruments[p["instrumentId"]]["maturityDate"], "principalMinor": str(p["principal"]), "state": "locked_until_maturity"} for p in positions]
    maturity += [{"id": p["id"], "instrumentId": p["instrumentId"], "counterpartyId": p["cp"],
                  "maturityDate": instruments[p["instrumentId"]]["maturityDate"], "proceedsMinor": str(p["proceeds"]),
                  "rawProceedsMinor": p["rawProceedsMinor"], "roundingAdjustmentMinor": p["roundingAdjustmentMinor"], "state": "matured_receivable_unavailable"} for p in receivables]
    return {"scenario": deepcopy(scenario["input"]), "feasible": not violations, "periods": periods,
            "violations": list(violations.values()), "firstUnmetObligation": first_unmet,
            "peakUnpaidCallsMinor": str(peak_unpaid), "maximumCallFundingGapMinor": str(max_call_gap), "maximumCashFloorGapMinor": str(max_floor_gap),
            "commitments": commitment_rows, "closingAssetsMinor": str(wealth()), "maturityExposure": maturity,
            "forecastCoverage": {"calendarDays": (ctx["end"] - ctx["start"]).days,
                                 "scheduledCallsAfterHorizonMinor": str(checked(sum(x["amount"] for x in dated_calls if x["when"] >= ctx["end"]))),
                                 "unscheduledCommitmentsMinor": str(checked(sum(ctx["commitments"].values()) - sum(x["amount"] for x in dated_calls))),
                                 "reservedForUnforecastCallsMinor": str(reserve)},
            "pendingCalls": [{"id": row["id"], "dueDate": row["when"].isoformat(), "amountMinor": str(row["amount"])} for row in dated_calls if row["when"] >= ctx["end"]],
            "unpaidCalls": [{"id": row["id"], "dueDate": row["when"].isoformat(), "accountId": row["accountId"], "amountMinor": str(row["remaining"])} for row in arrears.values()],
            "pendingDistributions": [{"id": row["id"], "cashDate": row["when"].isoformat(), "amountMinor": str(row["amount"])} for row in distributions if row["id"] not in received],
            "unsettledProposalIds": list(reservations), "settledProposalIds": sorted(settled_proposals)}


def lp_treasury(c):
    """Validate caller-sized sweeps sequentially against every supplied scenario."""
    if not isinstance(c, dict):
        raise NumericalError("INPUT_FIELDS", "treasury")
    meta = metadata(c, "GF-M90", "lp-treasury-1.0.0")
    if c.get("requestedAssurance") == "proof_required":
        return blocked(meta)
    ctx = _context(c)
    baseline = [_simulate(ctx, scenario, []) for scenario in ctx["scenarios"]]
    accepted, decisions, final = [], [], baseline
    for proposal in ctx["proposals"]:
        instrument = ctx["instruments"][proposal["instrumentId"]]
        settlement = _shift(proposal["trade"], instrument["lag"], "settlementLagDays")
        reason = None
        if not instrument["eligible"]:
            reason = "INELIGIBLE_INSTRUMENT"
        elif not proposal["amount"] or not instrument["minimum"] <= proposal["amount"] <= instrument["maximum"]:
            reason = "SUBSCRIPTION_SIZE"
        elif not ctx["start"] <= proposal["trade"] <= settlement < instrument["maturity"] < ctx["end"]:
            reason = "PROPOSAL_OUTSIDE_FULL_MATURITY_FORECAST"
        if reason:
            decisions.append({"id": proposal["id"], "accepted": False, "reasons": [{"code": reason}]})
            continue
        trial = [_simulate(ctx, scenario, [*accepted, proposal]) for scenario in ctx["scenarios"]]
        failures = [{"scenarioId": result["scenario"]["id"], "codes": sorted({v["code"] for v in result["violations"]}),
                     "firstViolation": result["violations"][0], "firstUnmetObligation": result["firstUnmetObligation"],
                     "maximumCashFloorGapMinor": result["maximumCashFloorGapMinor"]} for result in trial if not result["feasible"]]
        decisions.append({"id": proposal["id"], "accepted": not failures, "reasons": failures})
        if not failures:
            accepted.append(proposal); final = trial
    weighted_share = sum((s["weight"] for s, result in zip(ctx["scenarios"], final)
                          if result["firstUnmetObligation"] is not None or int(result["maximumCashFloorGapMinor"]) > 0), Fraction(0))
    weighted_violations = sum((s["weight"] for s, result in zip(ctx["scenarios"], final) if not result["feasible"]), Fraction(0))
    return {**meta, "currency": c["currency"], "minorDigits": c["minorDigits"],
            "computationStatus": "computed_provisional" if all(row["feasible"] for row in final) else "infeasible_scenario_constraints",
            "proposalPolicy": c["proposalPolicy"], "settlementOrder": c["settlementOrder"],
            "phasePolicy": "opening_floor_then_receipts_or_calls_then_subscriptions; lexicographic_flow_ids; maturity_positions_in_input_order",
            "commitmentReservePolicy": c["commitmentReservePolicy"], "outagePolicy": c["outagePolicy"],
            "roundingPolicy": "half_even_supplied_distribution_shocks_and_maturity_payoffs",
            "transferExecution": "not_executed_proposals_only", "acceptedProposalIds": [p["id"] for p in accepted],
            "proposalDecisions": decisions, "baseline": baseline, "scenarios": final,
            "weightedScenarioShortfallShare": ratio(weighted_share), "weightedScenarioConstraintViolationShare": ratio(weighted_violations),
            "allSuppliedScenariosRequired": True, "probabilityStatus": "supplied_scenario_weights_not_calibrated",
            "opportunityCostMinor": None, "opportunityCostReason": "no_comparable_reinvestment_benchmark_supplied",
            "callCorrelationSensitivity": None, "callCorrelationReason": "no_calibrated_joint_call_model",
            "search": {"policy": "caller_sized_input_order_feasibility_no_global_optimality_claim", "proposalLimit": 16, "scenarioLimit": 8, "dayLimit": 366, "estimatedWorkLimit": 5_000_000}}
