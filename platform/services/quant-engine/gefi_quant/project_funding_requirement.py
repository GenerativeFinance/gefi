"""Dated funding requirement with one proposed draw, recalculated through its costs. Refs #1560.

A synthetic reference over `project_draw_availability` (what a facility may lend) and `project_funding_gap` (dated
balances). It posts no cash, requests no draw and decides nothing.
"""
from datetime import timedelta
from fractions import Fraction
import hashlib
import json

from .cash import NumericalError, checked, day, format_money, integer
from .debt import _fields, _nonnegative
from .discounting import ratio
from .project_draw_availability import project_draw_availability
from .project_funding_gap import _entry, _id, _ladder, _ordered

VERSION = "project-funding-requirement-1.0.0"
CONFIG_FIELDS = {"projectId", "scenarioId", "currency", "minorDigits", "asOfDate", "endExclusive",
                 "openingSettledCashMinor", "openingCashEvidenceId", "floorMinor", "events", "proposedDraw",
                 "covenantTests", "indications"}
DRAW_FIELDS = {"facility", "requestDate", "settlementDelayDays", "settlementOrder", "annualRatePpm", "interestPayments",
               "repayment"}
EVENT_FIELDS = {"id", "date", "order", "kind", "state", "restriction", "instrument", "amountMinor", "sourceRef"}
COVENANT_FIELDS = {"id", "testDate", "cfadsMinor", "scheduledDebtServiceMinor", "minimumPpm", "termsEvidenceId"}
INDICATIONS = ("saved_opportunity", "introduction", "conditional_indication")
YEAR_PPM = 360 * 1_000_000
MAX_PRINCIPAL = 2**63 - 1


def _event(identifier, when, order, kind, amount, source):
    return {"id": identifier, "date": when.isoformat(), "order": order, "kind": kind,
            "state": "settled" if kind == "receipt" else "due", "restriction": "unrestricted", "instrument": "credit",
            "amountMinor": str(amount), "sourceRef": source}


def _deficits(ladder, opening, floor, start):
    """Every balance below the floor as it stands, and the runs of consecutive ones."""
    rows = [{"date": start.isoformat(), "order": 0, "eventId": None, "outstandingMinor": floor - opening}]
    rows += [{"date": s["date"], "order": s["order"], "eventId": s["id"], "outstandingMinor": floor - int(s["closingMinor"])}
             for s in ladder["eventReconciliation"]]
    episodes, below = [], False
    for row in rows:
        short = row["outstandingMinor"] > 0
        if short and not below:
            episodes.append({"from": row["date"], "curedOn": None, "peakMinor": 0, "observations": 0})
        if short:
            episodes[-1]["peakMinor"] = max(episodes[-1]["peakMinor"], row["outstandingMinor"])
            episodes[-1]["observations"] += 1
        elif below:
            episodes[-1]["curedOn"] = row["date"]
        below = short
    return [row for row in rows if row["outstandingMinor"] > 0], [{**episode, "peakMinor": str(episode["peakMinor"])} for episode in episodes]


def _shown(rows):
    """Deficits with the caller's own event order (see the doubling in `project_funding_requirement`)."""
    return [{**row, "order": row["order"] // 2, "outstandingMinor": str(row["outstandingMinor"])} for row in rows]


class _Draw:
    """One proposed draw's dated cash. Cumulative interest is rounded up once per payment date, so no unit is lost."""

    def __init__(self, draw, as_of, end):
        _fields(draw, DRAW_FIELDS, "proposedDraw")
        self.facility = draw["facility"]
        if not isinstance(self.facility, dict):
            raise NumericalError("INPUT_FIELDS", "proposedDraw.facility")
        self.requested = day(draw["requestDate"], "requestDate")
        delay = integer(draw["settlementDelayDays"], 0, 366, "settlementDelayDays")
        try:
            self.settles = self.requested + timedelta(days=delay)
        except OverflowError as error:
            raise NumericalError("DRAW_OUTSIDE_HORIZON", "proposedDraw") from error
        if not as_of <= self.requested <= self.settles < end:
            raise NumericalError("DRAW_OUTSIDE_HORIZON", "proposedDraw")
        self.order = integer(draw["settlementOrder"], 1, 4_999, "settlementOrder")
        self.rate = integer(draw["annualRatePpm"], 0, 1_000_000, "annualRatePpm")
        if not isinstance(draw["interestPayments"], list) or len(draw["interestPayments"]) > 120:
            raise NumericalError("INTEREST_PAYMENT_LIMIT", "interestPayments")
        self.repayment = self._slot(draw["repayment"], end, "repayment") if draw["repayment"] is not None else None
        self.interest = [self._slot(row, end, "interestPayments") for row in draw["interestPayments"]]
        slots = [(self.settles, self.order), *self.interest]
        if any(b <= a for a, b in zip(slots, slots[1:])) or (self.repayment and self.repayment <= slots[-1]):
            raise NumericalError("DRAW_PAYMENT_ORDER", "proposedDraw")
        # Interest that accrues past the last payment would otherwise be left out of the requirement in silence.
        if self.rate and self.repayment and (not self.interest or self.interest[-1][0] != self.repayment[0]):
            raise NumericalError("REPAYMENT_WITHOUT_FINAL_INTEREST", "interestPayments")
        # Above this, one more unit of principal could cost more than it brings, and no least principal is defined.
        if self.interest and self._factor(self.interest[-1][0]) > YEAR_PPM:
            raise NumericalError("INTEREST_EXCEEDS_PRINCIPAL", "annualRatePpm")

    @staticmethod
    def _slot(row, end, field):
        _fields(row, {"date", "order"}, field)
        when = day(row["date"], field)
        if when >= end:
            raise NumericalError("DRAW_OUTSIDE_HORIZON", field)
        return when, integer(row["order"], 1, 4_999, field)

    def _factor(self, when):
        return self.rate * (when - self.settles).days

    def _accrued(self, principal, when):
        return -(-principal * self._factor(when) // YEAR_PPM)

    def unpaid_interest(self, principal, end):
        """Interest accrued by the horizon end that no payment covers. A repaid draw has settled all of it."""
        return 0 if self.repayment else checked(self._accrued(principal, end) - sum(due for _, _, due in self.costs(principal)))

    def costs(self, principal):
        """(date, order, amount) of each interest payment, ACT/360 simple."""
        paid, rows = 0, []
        for when, order in self.interest:
            due = self._accrued(principal, when)
            rows.append((when, order, due - paid))
            paid = due
        return rows

    def events(self, principal):
        if not principal:
            return []
        source = str(self.facility.get("termsEvidenceId"))
        fee = _nonnegative(self.facility.get("fixedDrawFeeMinor"), "fixedDrawFeeMinor")
        rows = [_event("draw:principal", self.settles, 2 * self.order, "receipt", principal, source)]
        if fee:
            rows.append(_event("draw:fee", self.settles, 2 * self.order + 1, "payment", fee, source))
        rows += [_event(f"draw:interest:{i}", when, 2 * order, "payment", due, source)
                 for i, (when, order, due) in enumerate(self.costs(principal)) if due]
        if self.repayment:
            rows.append(_event("draw:repayment", self.repayment[0], 2 * self.repayment[1], "payment", principal, source))
        return rows


def _covenants(tests, draw, principal, as_of, end):
    """Each test with the draw's own interest and principal repaid since the previous test in its debt service."""
    if not isinstance(tests, list) or len(tests) > 120:
        raise NumericalError("COVENANT_LIMIT", "covenantTests")
    rows, previous, seen = [], None, set()
    for test in tests:
        _fields(test, COVENANT_FIELDS, "covenantTest")
        identifier = _id(test["id"], "covenantTest.id")
        when = day(test["testDate"], "testDate")
        if identifier in seen or not as_of <= when < end or (previous is not None and when <= previous):
            raise NumericalError("COVENANT_TEST_ORDER", identifier)
        seen.add(identifier)
        cfads = _nonnegative(test["cfadsMinor"], "cfadsMinor")

        def in_window(paid):
            return (previous is None or paid > previous) and paid <= when
        added = sum(due for paid, _, due in draw.costs(principal) if in_window(paid))
        repaid = principal if draw.repayment and in_window(draw.repayment[0]) else 0
        service = checked(_nonnegative(test["scheduledDebtServiceMinor"], "scheduledDebtServiceMinor") + added + repaid)
        minimum = Fraction(integer(test["minimumPpm"], 0, 10_000_000, "minimumPpm"), 1_000_000)
        coverage = Fraction(cfads, service) if service else None
        rows.append({"id": identifier, "testDate": when.isoformat(), "termsEvidenceId": _id(test["termsEvidenceId"], "termsEvidenceId"),
                     "cfadsMinor": str(cfads), "debtServiceMinor": str(service), "drawInterestMinor": str(added), "drawPrincipalMinor": str(repaid),
                     "coverage": ratio(coverage) if service else None, "minimumPpm": test["minimumPpm"],
                     "status": "no_debt_service" if coverage is None else "breach" if coverage < minimum else "met"})
        previous = when
    return rows


def _replay(base, opening, floor, start, draw, principal):
    ladder = _ladder(_ordered([*base, *(_entry(e, start, day("9999-12-31", "end")) for e in draw.events(principal))]), opening, floor, start)
    deficits, episodes = _deficits(ladder, opening, floor, start)
    return ladder, deficits, episodes


def _least_principal(base, opening, floor, start, draw):
    """The least principal with no deficit from settlement until repayment, or why none exists.

    In that window each balance is non-decreasing in principal, so bisection is exact. After repayment only the costs
    remain and more principal cannot help, so a deficit left there is reported instead of being sized away.
    """
    settled = (draw.settles.isoformat(), 2 * draw.order + 1)
    repaid = (draw.repayment[0].isoformat(), 2 * draw.repayment[1]) if draw.repayment else ("9999-12-31", 0)

    def short(principal):
        return _replay(base, opening, floor, start, draw, principal)[1]
    at_zero = short(0)
    if not at_zero:
        return 0, None
    if any((row["date"], row["order"]) < (settled[0], settled[1] - 1) for row in at_zero):
        return None, "deficit_before_draw_settles"

    def held(principal):
        return not any(settled <= (row["date"], row["order"]) < repaid for row in short(principal))
    low, high = 0, max(row["outstandingMinor"] for row in at_zero)
    while not held(high):
        low, high = high, high * 2
        if high > MAX_PRINCIPAL // 4:
            return None, "no_principal_covers_costs"
    while high - low > 1:
        middle = (low + high) // 2
        low, high = (low, middle) if held(middle) else (middle, high)
    return (high, None) if not short(high) else (None, "deficit_after_repayment")


def project_funding_requirement(config: dict) -> dict:
    """The dated requirement without funding, the least draw that clears it, and what stops that draw."""
    _fields(config, CONFIG_FIELDS, "fundingRequirement")
    format_money("0", config["currency"], config["minorDigits"])
    project, scenario = _id(config["projectId"], "projectId"), _id(config["scenarioId"], "scenarioId")
    start, end = day(config["asOfDate"], "asOfDate"), day(config["endExclusive"], "endExclusive")
    if not 0 < (end - start).days <= 3_660:
        raise NumericalError("DATE_RANGE", "endExclusive")
    opening = _nonnegative(config["openingSettledCashMinor"], "openingSettledCashMinor")
    floor = _nonnegative(config["floorMinor"], "floorMinor")
    events = config["events"]
    if not isinstance(events, list) or len(events) > 2_000:
        raise NumericalError("EVENT_LIMIT", "events")
    # Caller orders are doubled, which leaves a slot for the draw fee directly after its principal.
    base = []
    for event in events:
        _fields(event, EVENT_FIELDS, "event")
        if not all(isinstance(event[key], str) for key in ("kind", "state", "restriction", "instrument")):
            raise NumericalError("INVALID_EVENT_CLASSIFICATION", "event")
        row = _entry(event, start, end)
        if row["id"].startswith("draw:"):
            raise NumericalError("RESERVED_EVENT_ID", row["id"])
        if row["kind"] == "receipt" and row["state"] == "settled":
            raise NumericalError("SETTLED_RECEIPT_AFTER_SNAPSHOT", row["id"])
        base.append({**row, "order": 2 * row["order"]})
    base = _ordered(base)
    draw = _Draw(config["proposedDraw"], start, end)

    unfunded, deficits, episodes = _replay(base, opening, floor, start, draw, 0)
    peak = max((row["outstandingMinor"] for row in deficits), default=0)
    least, reason = _least_principal(base, opening, floor, start, draw)
    principal = least or 0

    facility = project_draw_availability({
        "currency": config["currency"], "minorDigits": config["minorDigits"], "asOfDate": draw.requested.isoformat(),
        "requestedSettlementDate": draw.settles.isoformat(), "facilities": [{**draw.facility, "requestedDrawMinor": str(principal)}],
    })["facilities"][0]
    covenants = _covenants(config["covenantTests"], draw, principal, start, end)
    unresolved = []
    if reason:
        unresolved.append({"code": reason, "evidenceId": None})
    unresolved += [{"code": code, "evidenceId": facility["termsEvidenceId"]} for code in facility["drawBlockers"]]
    if int(facility["requestedDrawShortfallMinor"]):
        unresolved.append({"code": "draw_limit", "evidenceId": facility["termsEvidenceId"]})
    # The schedule shows no payment for either of these, so its balances alone would look complete.
    if principal and day(facility["maturityDate"], "maturityDate") < (draw.repayment[0] if draw.repayment else end):
        unresolved.append({"code": "draw_outstanding_past_maturity", "evidenceId": facility["termsEvidenceId"]})
    owed = draw.unpaid_interest(principal, end)
    if owed:
        unresolved.append({"code": "interest_unpaid_at_horizon_end", "evidenceId": facility["termsEvidenceId"]})
    for row in covenants:
        if row["status"] == "breach":
            before = day(row["testDate"], "testDate") <= draw.settles
            unresolved.append({"code": "covenant_breach_blocks_draw" if before else "covenant_breach_after_draw",
                               "evidenceId": row["termsEvidenceId"]})
    indications = _indications(config["indications"])

    dated, funded = _shown(deficits), None
    if least:
        after, left, _ = _replay(base, opening, floor, start, draw, least)
        _, short, _ = _replay(base, opening, floor, start, draw, least - 1)
        funded = {"principalMinor": str(least), "financingCostsMinor": str(sum(
                      int(e["amountMinor"]) for e in after["eventReconciliation"] if e["id"].startswith(("draw:fee", "draw:interest")))),
                  "accruedUnpaidInterestMinor": str(owed), "minimumBalanceMinor": after["minimum"]["balanceMinor"], "closingMinor": after["closingMinor"],
                  "deficits": _shown(left), "oneUnitLess": {"principalMinor": str(least - 1), "firstDeficit": _shown(short)[0]},
                  "settledCashMinor": "0"}
    cash_evidence = _id(config["openingCashEvidenceId"], "openingCashEvidenceId")
    evidence = {cash_evidence, facility["termsEvidenceId"], facility["conditionsEvidenceId"],
                (facility["collateral"] or {}).get("certificateEvidenceId"), *(row["sourceRef"] for row in base),
                *(row["termsEvidenceId"] for row in covenants), *(row["evidenceId"] for row in indications)}
    result = {
        "calculationVersion": VERSION, "experimentStatus": "not_run", "projectId": project, "scenarioId": scenario,
        "currency": config["currency"], "minorDigits": config["minorDigits"],
        "asOfDate": start.isoformat(), "endExclusive": end.isoformat(),
        "authorizedCash": {"openingSettledMinor": str(opening), "evidenceId": cash_evidence, "floorMinor": str(floor)},
        "unfunded": {"firstDeficit": dated[0] if dated else None, "deficits": dated, "episodes": episodes,
                     "peakOutstandingMinor": str(peak), "closingMinor": unfunded["closingMinor"]},
        "leastDraw": {"principalMinor": None if least is None else str(least), "unavailableReason": reason},
        "conditionalBorrowing": {**facility, "requestDate": draw.requested.isoformat(), "settlementDate": draw.settles.isoformat()},
        "hypotheticalFundedSchedule": funded, "covenantTests": covenants, "indications": indications,
        "unresolvedConditions": unresolved, "evidenceIds": sorted(filter(None, evidence)), "settledCashAddedMinor": "0",
        "status": "no_requirement" if not peak else "requirement_unresolved" if unresolved else "requirement_conditional",
    }
    return {**result, "calculationSha256": _digest(result)}


def _indications(rows):
    if not isinstance(rows, list) or len(rows) > 100:
        raise NumericalError("INDICATION_LIMIT", "indications")
    result, seen = [], set()
    for row in rows:
        _fields(row, {"id", "kind", "indicatedMinor", "evidenceId"}, "indication")
        identifier = _id(row["id"], "indication.id")
        if row["kind"] not in INDICATIONS or identifier in seen:
            raise NumericalError("INVALID_INDICATION", identifier)
        seen.add(identifier)
        result.append({"id": identifier, "kind": row["kind"], "indicatedMinor": str(_nonnegative(row["indicatedMinor"], "indicatedMinor")),
                       "evidenceId": _id(row["evidenceId"], "indication.evidenceId"), "settledCashMinor": "0"})
    return result


def _digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


ASSUMPTIONS = (
    "Amounts are exact minor units; interest is simple ACT/360 on the drawn principal, cumulatively rounded up.",
    "The draw settles whole on one date or not at all; settlement delay is in calendar days.",
    "Conditional, hypothetical, unawarded and restricted receipts are listed and add no cash.",
    "A breached covenant is reported; acceleration, waiver and cure terms are not modelled.",
)


def draft_brief(result: dict) -> dict:
    """The requirement as a draft: the first deficit leads and coverage follows it. It submits and records nothing."""
    body = {key: value for key, value in result.items() if key != "calculationSha256"}
    if result.get("calculationVersion") != VERSION or _digest(body) != result.get("calculationSha256"):
        raise NumericalError("REQUIREMENT_DIGEST_MISMATCH", "calculationSha256")
    unfunded = result["unfunded"]
    return {
        "document": "project-funding-brief", "state": "draft", "submitted": False,
        "projectId": result["projectId"], "scenarioId": result["scenarioId"], "currency": result["currency"], "minorDigits": result["minorDigits"],
        "asOfDate": result["asOfDate"], "endExclusive": result["endExclusive"],
        "firstDeficit": unfunded["firstDeficit"], "peakOutstandingMinor": unfunded["peakOutstandingMinor"],
        "requirement": {"status": result["status"], **result["leastDraw"], "neededBy": (unfunded["firstDeficit"] or {}).get("date"),
                        "datedDeficits": unfunded["deficits"]},
        "coverage": {"decisionReady": not unfunded["deficits"] and all(row["status"] != "breach" for row in result["covenantTests"]),
                     "tests": result["covenantTests"]},
        "cash": {"authorizedSettledMinor": result["authorizedCash"]["openingSettledMinor"],
                 "conditionalBorrowingMinor": result["conditionalBorrowing"]["drawablePrincipalMinor"],
                 "indicativeSettledMinor": "0", "indications": result["indications"]},
        "assumptions": list(ASSUMPTIONS), "unresolvedConditions": result["unresolvedConditions"],
        "evidenceIds": result["evidenceIds"], "sourceCalculationSha256": result["calculationSha256"],
    }
