"""GF-M77 engine-side facts for IC/credit memo grounding (no language generation).

Reconciles supplied statement lines exactly in minor units, keeps contradictory
documents side by side, excludes off-period documents with explicit markers and
evaluates supplied covenant definitions as exact ratios. Output feeds the
citation/review component as a GroundingPayload projection.
"""

from __future__ import annotations

from fractions import Fraction

from .cash import NumericalError, amount, format_money, integer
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
from .reference_common import blocked, decimal, fields, metadata

VERSION = "credit-memo-facts-1.0.0"
LIMITATIONS = [
    "Figures are supplied document values reconciled exactly; no figure is estimated.",
    "Covenant tests apply the supplied definitions only; legal covenant interpretation is professional review.",
    "Forecast and scenario values keep their basis and are never restated as historical facts.",
    "Contradictory documents are retained side by side; no source is silently preferred.",
    "No credit judgment, recommendation or memo language is produced by this engine.",
]


def _documents(c, reporting):
    docs, excluded, seen = [], [], set()
    if not isinstance(c["documents"], list) or not 1 <= len(c["documents"]) <= 32:
        raise NumericalError("DOCUMENT_LIMIT", "documents")
    for d in c["documents"]:
        fields(d, "id version role period basis lines", "document")
        ident = gid(d["id"], "document.id")
        if ident in seen:
            raise NumericalError("DUPLICATE_DOCUMENT", ident)
        seen.add(ident)
        gid(d["version"], "document.version")
        if d["role"] not in ("financials", "deal_file", "valuation", "risk"):
            raise NumericalError("DOCUMENT_ROLE", ident)
        if d["basis"] not in ("historical", "forecast", "scenario"):
            raise NumericalError("DOCUMENT_BASIS", ident)
        p = period(d["period"], "document.period")
        if not isinstance(d["lines"], list) or len(d["lines"]) > 64:
            raise NumericalError("LINE_LIMIT", ident)
        lines, metrics = {}, set()
        for line in d["lines"]:
            fields(line, "metric amountMinor", "line")
            metric = gid(line["metric"], "line.metric")
            if metric in metrics:
                raise NumericalError("DUPLICATE_LINE", f"{ident}.{metric}")
            metrics.add(metric)
            lines[metric] = amount(line["amountMinor"], f"{ident}.{metric}")
        row = {**d, "period": p, "lines": lines}
        (docs if p == reporting else excluded).append(row)
    return docs, excluded


def credit_memo_facts(c: dict) -> dict:
    fields(
        c,
        "requestedAssurance currency minorDigits reportingPeriod documents identities covenants ratioPlaces",
        "creditMemoFacts",
    )
    meta = metadata(c, "GF-M77", VERSION)
    if c["requestedAssurance"] == "proof_required":
        return blocked(meta)
    currency, digits = c["currency"], c["minorDigits"]
    format_money("0", currency, digits)
    places = integer(c["ratioPlaces"], 0, 12, "ratioPlaces")
    reporting = period(c["reportingPeriod"], "reportingPeriod")
    docs, excluded = _documents(c, reporting)
    facts, contradictions = [], []

    for d in excluded:
        facts.append(
            fact(
                f"excluded-{d['id']}",
                "document_period_alignment",
                None,
                "document",
                None,
                d["basis"],
                severity="critical",
                missing=f"period_mismatch:{d['period']['start']}/{d['period']['end']}",
                qualifiers=["missing_information", "period_mismatch"],
            )
        )

    # Values per (basis, metric) across in-period documents.
    observed: dict[tuple[str, str], dict[str, int]] = {}
    for d in docs:
        for metric, value in d["lines"].items():
            observed.setdefault((d["basis"], metric), {})[d["id"]] = value
    resolved: dict[tuple[str, str], int | None] = {}
    for key, by_doc in observed.items():
        distinct = set(by_doc.values())
        resolved[key] = next(iter(distinct)) if len(distinct) == 1 else None
        if len(distinct) > 1:
            contradictions.append(
                {
                    "basis": key[0],
                    "metric": key[1],
                    "values": [
                        {"documentId": k, "amountMinor": str(v)}
                        for k, v in sorted(by_doc.items())
                    ],
                }
            )
    for d in docs:
        for metric, value in d["lines"].items():
            conflict = resolved[(d["basis"], metric)] is None
            facts.append(
                fact(
                    f"{d['id']}-{metric}",
                    metric,
                    money_text(value, digits),
                    "currency_amount",
                    currency,
                    d["basis"],
                    severity="critical" if conflict else "normal",
                    qualifiers=[f"role_{d['role']}"]
                    + (["contradictory_source_values"] if conflict else []),
                )
            )

    def value_of(basis, metric):
        if (basis, metric) not in resolved:
            return None, "metric_unavailable"
        v = resolved[(basis, metric)]
        return (v, None) if v is not None else (None, "contradictory_source_values")

    # Supplied identities: total = sum(sign * component), exact minor units.
    if not isinstance(c["identities"], list) or len(c["identities"]) > 32:
        raise NumericalError("IDENTITY_LIMIT", "identities")
    identities, absolute, unavailable, ids = [], 0, [], set()
    for ident in c["identities"]:
        fields(ident, "id basis total components", "identity")
        name = gid(ident["id"], "identity.id")
        if name in ids or ident["basis"] not in ("historical", "forecast", "scenario"):
            raise NumericalError("IDENTITY_TERMS", name)
        ids.add(name)
        if not isinstance(ident["components"], list) or not 1 <= len(ident["components"]) <= 32:
            raise NumericalError("IDENTITY_COMPONENTS", name)
        total, reason = value_of(ident["basis"], gid(ident["total"], "identity.total"))
        parts, missing = 0, [] if reason is None else [(ident["total"], reason)]
        for comp in ident["components"]:
            fields(comp, "metric sign", "identity.component")
            if comp["sign"] not in (1, -1):
                raise NumericalError("IDENTITY_SIGN", name)
            v, why = value_of(ident["basis"], gid(comp["metric"], "component.metric"))
            if why:
                missing.append((comp["metric"], why))
            else:
                parts += comp["sign"] * v
        if missing:
            unavailable.append(name)
            identities.append({"id": name, "status": "unavailable", "missing": [
                {"metric": m, "reason": r} for m, r in missing]})
            facts.append(fact(f"identity-{name}", "identity_residual", None, "currency_amount",
                              currency, ident["basis"], severity="critical",
                              missing="identity_inputs_unavailable",
                              qualifiers=["missing_information"]))
            continue
        residual = total - parts
        absolute += abs(residual)
        identities.append({"id": name, "status": "reconciled" if residual == 0 else "failed",
                           "residualMinor": str(residual)})
        facts.append(fact(f"identity-{name}", "identity_residual", money_text(residual, digits),
                          "currency_amount", currency, ident["basis"],
                          severity="normal" if residual == 0 else "critical",
                          qualifiers=[] if residual == 0 else ["adverse", "reconciliation_failed"]))
    facts.append(
        fact("reconciliation-residual", "reconciliation_residual",
             None if unavailable or not identities else money_text(absolute, digits),
             "currency_amount", currency, "historical",
             severity="normal" if identities and not unavailable and absolute == 0 else "critical",
             missing=("identity_inputs_unavailable" if unavailable else
                      "no_reconciliation_identities" if not identities else None),
             qualifiers=["sum_absolute_identity_residuals"])
    )

    # Covenants evaluated exactly; displayed ratio may be rounded.
    if not isinstance(c["covenants"], list) or len(c["covenants"]) > 32:
        raise NumericalError("COVENANT_LIMIT", "covenants")
    covenants, cids = [], set()
    for cov in c["covenants"]:
        fields(cov, "id basis numerator denominator comparison threshold", "covenant")
        name = gid(cov["id"], "covenant.id")
        if name in cids or cov["comparison"] not in ("max", "min") or cov["basis"] not in (
            "historical", "forecast", "scenario"):
            raise NumericalError("COVENANT_TERMS", name)
        cids.add(name)
        threshold = decimal(cov["threshold"], "covenant.threshold")
        num, why_n = value_of(cov["basis"], gid(cov["numerator"], "covenant.numerator"))
        den, why_d = value_of(cov["basis"], gid(cov["denominator"], "covenant.denominator"))
        why = why_n or why_d or (None if den > 0 else "nonpositive_denominator")
        if why:
            covenants.append({"id": name, "status": "undetermined", "reason": why})
            facts.append(fact(f"covenant-{name}", f"covenant_{name}", None, "ratio", None,
                              cov["basis"], severity="critical", missing=why,
                              qualifiers=["covenant_undetermined", "missing_information"]))
            continue
        value = Fraction(num, den)
        ok = value <= threshold if cov["comparison"] == "max" else value >= threshold
        headroom = threshold - value if cov["comparison"] == "max" else value - threshold
        text, exact = decimal_text(value, places)
        head_text, head_exact = decimal_text(headroom, places)
        covenants.append({"id": name, "status": "passed" if ok else "breached",
                          "ratio": {"numerator": str(value.numerator), "denominator": str(value.denominator)},
                          "threshold": cov["threshold"], "comparison": cov["comparison"],
                          "headroom": {"numerator": str(headroom.numerator), "denominator": str(headroom.denominator)}})
        rounding = [] if exact else [f"rounded_half_even_{places}dp"]
        flags = [] if ok else ["adverse", "covenant_breached"]
        facts.append(fact(f"covenant-{name}", f"covenant_{name}", text, "ratio", None, cov["basis"],
                          severity="normal" if ok else "critical",
                          qualifiers=rounding + flags + [f"limit_{cov['comparison']}"]))
        facts.append(fact(f"covenant-{name}-headroom", f"covenant_{name}_headroom", head_text,
                          "ratio", None, cov["basis"], severity="normal" if ok else "critical",
                          qualifiers=([] if head_exact else [f"rounded_half_even_{places}dp"]) + flags))

    grounding = payload(reporting, facts, [], LIMITATIONS)
    return {
        **meta,
        "projectionVersion": GROUNDING_VERSION,
        "computationStatus": "computed",
        "currency": currency,
        "minorDigits": digits,
        "documents": [{"id": d["id"], "version": d["version"], "role": d["role"],
                       "basis": d["basis"], "status": "in_period"} for d in docs]
        + [{"id": d["id"], "version": d["version"], "role": d["role"], "basis": d["basis"],
            "status": "excluded_period_mismatch", "period": d["period"]} for d in excluded],
        "contradictions": contradictions,
        "identities": identities,
        "reconciliationStatus": ("unavailable" if unavailable or not identities else
                                 "engine_reconciled" if absolute == 0 else "failed"),
        "covenants": covenants,
        "groundingPayload": grounding,
        "groundingPayloadSha256": domain_digest("grounding-payload", grounding),
        "judgment": "professional_review_required",
    }
