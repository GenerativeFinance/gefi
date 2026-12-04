"""GF-M78 board/LP report figures projected from the tested fund-performance engine.

The language layer supplies narrative only; every figure here comes from
``fund_performance`` (GF-M40) plus exact investor-allocation reconciliation.
Fact identities embed the mark snapshot, so a citation made against superseded
marks cannot resolve after regeneration.
"""

from __future__ import annotations

from fractions import Fraction

from .cash import NumericalError, checked, integer
from .debt import _nonnegative
from .fund_performance import fund_performance
from .grounding import (
    GROUNDING_VERSION,
    decimal_text,
    domain_digest,
    fact,
    gid,
    money_text,
    payload,
    period,
)
from .reference_common import blocked, fields, metadata

VERSION = "lp-report-facts-1.0.0"
LIMITATIONS = [
    "Figures come from fund-performance-1.0.0 records; no performance is estimated by the report layer.",
    "Realised values are cash distributions; unrealised values are carried marks, not realisations.",
    "Gross is before fund fees, expenses and carry; net is after all of them, as supplied.",
    "A standards label or disclaimer does not establish compliance or independent verification.",
    "The engine performs no report distribution.",
]
SPLIT = {  # metric -> realised/unrealised label used by the citation layer
    "distributed": "realised",
    "dpi": "realised",
    "residual_value": "unrealised",
    "rvpi": "unrealised",
}


def _ratio_fact(fid, metric, value, places, basis_q, extra, missing=None):
    if value is None:
        return fact(fid, metric, None, "multiple", None, "historical",
                    missing=missing, qualifiers=[basis_q] + extra)
    text, exact = decimal_text(value, places)
    return fact(fid, metric, text, "multiple", None, "historical",
                qualifiers=[basis_q] + extra + ([] if exact else [f"rounded_half_even_{places}dp"]))


def lp_report_facts(c: dict) -> dict:
    fields(
        c,
        "requestedAssurance reportingPeriod investorScope markSnapshot performance investors ratioPlaces",
        "lpReportFacts",
    )
    meta = metadata(c, "GF-M78", VERSION)
    if c["requestedAssurance"] == "proof_required":
        return blocked(meta)
    reporting = period(c["reportingPeriod"], "reportingPeriod")
    places = integer(c["ratioPlaces"], 0, 12, "ratioPlaces")
    scope = gid(c["investorScope"], "investorScope")
    fields(c["markSnapshot"], "id supersededId supersededNetResidualValueMinor", "markSnapshot")
    snap = gid(c["markSnapshot"]["id"], "markSnapshot.id")
    superseded = c["markSnapshot"]["supersededId"]
    if (superseded is None) != (c["markSnapshot"]["supersededNetResidualValueMinor"] is None):
        raise NumericalError("MARK_CORRECTION_TERMS", "markSnapshot")
    if superseded is not None and gid(superseded, "markSnapshot.supersededId") == snap:
        raise NumericalError("MARK_CORRECTION_TERMS", "markSnapshot")

    perf = fund_performance(c["performance"])
    if perf["asOfDate"] != reporting["end"]:
        raise NumericalError("REPORT_PERIOD_MISMATCH", "performance.asOfDate")
    currency, digits = perf["currency"], perf["minorDigits"]

    # Investor allocations must reconcile exactly to the net fund series.
    if not isinstance(c["investors"], list) or not 1 <= len(c["investors"]) <= 1000:
        raise NumericalError("INVESTOR_LIMIT", "investors")
    totals = {"paidIn": 0, "distributed": 0, "residualValue": 0}
    rows, seen = {}, set()
    for inv in c["investors"]:
        fields(inv, "id paidInMinor distributedMinor residualValueMinor", "investor")
        ident = gid(inv["id"], "investor.id")
        if ident in seen or ident == "fund":
            raise NumericalError("DUPLICATE_INVESTOR", ident)
        seen.add(ident)
        row = {k: _nonnegative(inv[k + "Minor"], f"{ident}.{k}") for k in totals}
        for k in totals:
            totals[k] = checked(totals[k] + row[k])
        rows[ident] = row
    net = perf["net"]
    residuals = {
        "paidIn": totals["paidIn"] - int(net["paidInMinor"]),
        "distributed": totals["distributed"] - int(net["distributedMinor"]),
        "residualValue": totals["residualValue"] - int(net["residualValueMinor"]),
    }
    absolute = sum(abs(v) for v in residuals.values())
    if scope != "fund" and scope not in rows:
        raise NumericalError("INVESTOR_SCOPE_UNKNOWN", scope)

    facts = []

    def series(name, values, qual):
        paid = values["paidIn"]
        for metric, key in (("paid_in", "paidIn"), ("distributed", "distributed"),
                            ("residual_value", "residualValue")):
            extra = ["performance_metric", SPLIT[metric]] if metric in SPLIT else []
            facts.append(fact(f"{metric}-{name}-{snap}", metric, money_text(values[key], digits),
                              "currency_amount", currency, "historical",
                              qualifiers=[qual] + extra))
        for metric, num in (("dpi", values["distributed"]), ("rvpi", values["residualValue"]),
                            ("tvpi", values["distributed"] + values["residualValue"])):
            extra = ["performance_metric", SPLIT[metric]] if metric in SPLIT else ["realised_plus_unrealised"]
            facts.append(_ratio_fact(f"{metric}-{name}-{snap}", metric,
                                     Fraction(num, paid) if paid else None, places, qual, extra,
                                     None if paid else "zero_paid_in"))

    for basis_name in ("gross", "net"):
        s = perf[basis_name]
        values = {"paidIn": int(s["paidInMinor"]), "distributed": int(s["distributedMinor"]),
                  "residualValue": int(s["residualValueMinor"])}
        if scope == "fund":
            series(f"fund-{basis_name}", values, basis_name)
        irr = s["irr"]
        fid = f"irr-fund-{basis_name}-{snap}"
        if irr.get("status") == "unique":
            mid = (Fraction(irr["lowerAnnualRate"]) + Fraction(irr["upperAnnualRate"])) / 2
            text, _ = decimal_text(mid, places)
            facts.append(fact(fid, "irr", text, "annual_rate_decimal", None, "historical",
                              qualifiers=[basis_name, "realised_plus_unrealised", "act365f",
                                          "bracketed_root_midpoint", f"rounded_half_even_{places}dp"]))
        else:
            facts.append(fact(fid, "irr", None, "annual_rate_decimal", None, "historical",
                              missing=f"irr_{irr.get('status', 'unavailable')}",
                              qualifiers=[basis_name, "realised_plus_unrealised"]))
        if s["markFreshness"]["status"] == "stale":
            facts.append(fact(f"mark-age-{basis_name}-{snap}", "mark_age_days",
                              str(s["markFreshness"]["ageDays"]), "days", None, "historical",
                              severity="critical", qualifiers=[basis_name, "stale_mark"]))
    if scope != "fund":
        series(f"{scope}-net", rows[scope], "net")

    facts.append(fact(f"reconciliation-residual-{snap}", "reconciliation_residual",
                      money_text(absolute, digits), "currency_amount", currency, "historical",
                      severity="normal" if absolute == 0 else "critical",
                      qualifiers=["investor_allocations_vs_net_fund"]
                      + ([] if absolute == 0 else ["adverse", "reconciliation_failed"])))
    correction = None
    if superseded is not None:
        old = _nonnegative(c["markSnapshot"]["supersededNetResidualValueMinor"], "superseded")
        correction = int(net["residualValueMinor"]) - old
        facts.append(fact(f"mark-correction-{snap}", "mark_correction",
                          money_text(correction, digits), "currency_amount", currency,
                          "historical", severity="critical",
                          qualifiers=["corrected_mark", "net", "unrealised", f"supersedes_{superseded}"[:128]]))

    grounding = payload(reporting, facts, [], LIMITATIONS)
    return {
        **meta,
        "projectionVersion": GROUNDING_VERSION,
        "computationStatus": "computed",
        "performanceModelVersion": perf["modelVersion"],
        "currency": currency,
        "minorDigits": digits,
        "investorScope": scope,
        "markSnapshotId": snap,
        "supersededMarkSnapshotId": superseded,
        "markCorrectionMinor": None if correction is None else str(correction),
        "allocationResidualsMinor": {k: str(v) for k, v in residuals.items()},
        "reconciliationStatus": "engine_reconciled" if absolute == 0 else "failed",
        "periodAlignment": perf["periodAlignment"],
        "groundingPayload": grounding,
        "groundingPayloadSha256": domain_digest("grounding-payload", grounding),
        "distribution": "not_performed",
        "standardsCertification": "not_established",
    }
