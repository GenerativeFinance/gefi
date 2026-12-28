"""GF-M43 coverage without the termination payment, read after any funding deficit.

`infrastructure-1.0.0` books termination compensation as revenue of the last period, so it counts as cash flow
available for debt service: it raises that period's DSCR and the LLCR of every earlier period that can see it. This
component runs the unchanged producer, takes the compensation out of both ratios and tests the same minimums again.
Cash, distributions and debt stay as the producer reported them, because the payment is cash.
"""
from fractions import Fraction

from .discounting import ratio
from .infrastructure import infrastructure

VERSION = "infrastructure-operating-coverage-1.0.0"


def _value(reported):
    return Fraction(int(reported["numerator"]), int(reported["denominator"])) if reported["status"] == "finite" else None


def _status(reported, dscr, llcr, minimums):
    """The producer's covenant order: a ratio under its minimum is a breach even when the other one is unavailable."""
    if reported == "not_tested_construction":
        return reported
    short = dscr is not None and dscr < minimums[0] or llcr is not None and llcr < minimums[1]
    return "breach" if short else reported


def infrastructure_operating_coverage(config: dict) -> dict:
    """Deficits first, then each period's reported and operating coverage, then whether coverage can be relied on."""
    source = infrastructure(config)
    project, terms = source["projectFinance"], config["project"]
    minimums = [Fraction(terms[key], 1_000_000) for key in ("dscrMinimumPpm", "llcrMinimumPpm")]
    growth = 1 + Fraction(terms["loanDiscountRatePpmPerPeriod"], 1_000_000)
    paid = int(source["operatingTimeline"][-1]["terminationCompensationMinor"])
    last = len(source["operatingTimeline"]) - 1
    deficits, rows = [], []
    for index, period in enumerate(project["periods"]):
        unpaid, reserve = int(period["debt"]["unpaidMandatoryMinor"]), int(period["reserveShortfallMinor"])
        if unpaid or reserve:
            deficits.append({"date": period["endExclusive"], "unpaidMandatoryMinor": str(unpaid), "reserveShortfallMinor": str(reserve)})
        dscr, llcr = _value(period["dscr"]), _value(period["llcr"])
        principal = sum(int(f["principalBeforePaymentMinor"]) for f in period["debt"]["facilities"])
        operating_dscr = dscr
        if dscr is not None and index == last:
            operating_dscr = dscr - Fraction(paid, int(period["debtServiceDueMinor"]))
        # A finite LLCR runs to the loan's maturity, which cannot fall after the last modelled period. The payment is
        # in it only when maturity is that period's end and that period operates: the ratio counts no construction cash.
        maturity = max((f["maturityDate"] for f in terms["facilities"]
                        if any(d["facilityId"] == f["id"] and int(d["principalBeforePaymentMinor"]) for d in period["debt"]["facilities"])), default=None)
        operating_llcr = llcr
        final = source["operatingTimeline"][-1]
        if llcr is not None and maturity == final["endExclusive"] and final["activeDays"]:
            operating_llcr = llcr - paid / growth ** (last - index + 1) / principal
        status = _status(period["covenantStatus"], operating_dscr, operating_llcr, minimums)
        rows.append({
            "endExclusive": period["endExclusive"], "phase": period["phase"],
            "reported": {"dscr": period["dscr"], "llcr": period["llcr"], "covenantStatus": period["covenantStatus"]},
            "operating": {"dscr": period["dscr"] if operating_dscr is None else {"status": "finite", **ratio(operating_dscr)},
                          "llcr": period["llcr"] if operating_llcr is None else {"status": "finite", **ratio(operating_llcr)},
                          "covenantStatus": status},
            "breachHiddenByCompensation": status == "breach" and period["covenantStatus"] != "breach",
        })
    reasons = []
    if deficits:
        reasons.append("funding_deficit")
    if int(project["debtTailMinor"]):
        reasons.append("debt_outstanding_at_concession_end")
    if len(rows) <= last:
        reasons.append("schedule_stopped_before_concession_end")
    if any(row["breachHiddenByCompensation"] for row in rows):
        reasons.append("covenant_breach_hidden_by_termination_compensation")
    if any(row["reported"]["covenantStatus"] == "unavailable" for row in rows):
        reasons.append("coverage_unavailable")
    return {
        "model": "GF-M43", "modelVersion": VERSION, "baseModelVersion": source["modelVersion"], "experimentStatus": "not_run",
        "currency": source["currency"], "minorDigits": source["minorDigits"], "computationStatus": source["computationStatus"],
        "fundingDeficits": deficits, "debtTailMinor": project["debtTailMinor"], "terminationCompensationMinor": str(paid),
        "coverage": {"decisionReady": not reasons, "notReadyReasons": reasons, "breachDates": project["breachDates"], "periods": rows},
        "limitations": ["Distributions and cash traps follow the reported covenant status, which counts the compensation.",
                        "Handback cost stays deducted from both ratios.",
                        "decisionReady means only that no listed reason applies. A reported breach is a result, not a missing one."],
    }
