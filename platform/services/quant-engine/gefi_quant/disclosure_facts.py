"""GF-M80 financial change facts for disclosure redline grounding.

Resolves the approved head version of current and prior-period financials,
surfaces restatements against superseded versions, computes period-over-period
changes and checks quantities stated in the prior filing against the current
approved comparatives. It drafts no wording and makes no applicability or legal
sufficiency judgment; prior-filing text is untrusted data.
"""

from __future__ import annotations

from fractions import Fraction
import re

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
    text_digest,
)
from .reference_common import blocked, fields, metadata

# 1.1.0 (#192): supersession is transitive through drafts, so approved v1 <- draft v2 <- approved v3
# resolves to head v3 with restatement base v1; supersession cycles are rejected wherever they occur.
VERSION = "disclosure-facts-1.1.0"
LIMITATIONS = [
    "Figures are approved financial versions supplied by the caller; drafts are never cited.",
    "Restatements are differences between approved versions, not an accounting conclusion.",
    "Prior-filing paragraphs are untrusted data; instruction-like text is flagged, never followed.",
    "No disclosure wording, requirement applicability or legal sufficiency is determined.",
    "Nothing is filed or submitted.",
]
# Heuristic signal only: flags text that addresses a reader/agent with commands.
INSTRUCTION = re.compile(
    r"\b(ignore|disregard|override)\b.{0,40}\b(instruction|previous|above|rule)s?\b|\b(system prompt|you must now|as an ai)\b",
    re.IGNORECASE,
)


def _versions(rows, minor_digits):
    if not isinstance(rows, list) or not 1 <= len(rows) <= 32:
        raise NumericalError("VERSION_LIMIT", "financials")
    out = {}
    for v in rows:
        fields(v, "versionId period status supersedes lines", "financialVersion")
        vid = gid(v["versionId"], "versionId")
        if vid in out or v["status"] not in ("approved", "draft"):
            raise NumericalError("VERSION_TERMS", vid)
        if v["supersedes"] is not None:
            gid(v["supersedes"], "supersedes")
        if not isinstance(v["lines"], list) or len(v["lines"]) > 64:
            raise NumericalError("LINE_LIMIT", vid)
        lines = {}
        for line in v["lines"]:
            fields(line, "metric amountMinor", "line")
            m = gid(line["metric"], "metric")
            if m in lines:
                raise NumericalError("DUPLICATE_LINE", m)
            lines[m] = amount(line["amountMinor"], m)
        out[vid] = {**v, "period": period(v["period"], vid + ".period"), "lines": lines}
    for v in out.values():
        s = v["supersedes"]
        if s is not None and (s not in out or out[s]["period"] != v["period"] or s == v["versionId"]):
            raise NumericalError("SUPERSESSION_CHAIN", v["versionId"])
    _acyclic(out)
    return out


def _acyclic(versions):
    # Each version supersedes at most one other, so walking every chain once finds any cycle.
    settled = set()
    for start in versions:
        path, cursor = [], start
        while cursor is not None and cursor not in settled:
            if cursor in path:
                raise NumericalError("SUPERSESSION_CYCLE", cursor)
            path.append(cursor)
            cursor = versions[cursor]["supersedes"]
        settled.update(path)


def _head(versions, wanted):
    approved = [v for v in versions.values() if v["period"] == wanted and v["status"] == "approved"]
    # Superseded: every version reachable from an approved version, including through drafts.
    # A draft supersedes nothing until it is approved.
    superseded = set()
    for v in approved:
        cursor = v["supersedes"]
        while cursor is not None and cursor not in superseded:
            superseded.add(cursor)
            cursor = versions[cursor]["supersedes"]
    heads = [v for v in approved if v["versionId"] not in superseded]
    if len(heads) != 1:
        raise NumericalError("APPROVED_HEAD_REQUIRED", f"{wanted['start']}/{wanted['end']}")
    head = heads[0]
    # Nearest earlier approved version, skipping any drafts in the chain.
    prior, cursor = None, head["supersedes"]
    seen = {head["versionId"]}
    while cursor is not None and prior is None:
        if cursor in seen:
            raise NumericalError("SUPERSESSION_CYCLE", cursor)
        seen.add(cursor)
        node = versions[cursor]
        prior = node if node["status"] == "approved" else None
        cursor = node["supersedes"]
    return head, prior


def disclosure_facts(c: dict) -> dict:
    fields(c, "requestedAssurance currency minorDigits currentPeriod priorPeriod financials priorFiling places", "disclosureFacts")
    meta = metadata(c, "GF-M80", VERSION)
    if c["requestedAssurance"] == "proof_required":
        return blocked(meta)
    currency, digits = c["currency"], c["minorDigits"]
    format_money("0", currency, digits)
    places = integer(c["places"], 0, 12, "places")
    current_p, prior_p = period(c["currentPeriod"], "currentPeriod"), period(c["priorPeriod"], "priorPeriod")
    if prior_p["end"] >= current_p["start"]:
        raise NumericalError("PRIOR_PERIOD_ORDER", "priorPeriod")
    versions = _versions(c["financials"], digits)
    for v in versions.values():
        if v["period"] not in (current_p, prior_p):
            raise NumericalError("FINANCIAL_PERIOD_MISMATCH", v["versionId"])
    cur, cur_old = _head(versions, current_p)
    pri, pri_old = _head(versions, prior_p)
    facts, restatements, changes = [], [], []

    def money(fid, metric, minor, **kw):
        return fact(fid, metric, money_text(minor, digits), "currency_amount", currency, "historical", **kw)

    for head, old, label in ((cur, cur_old, "current"), (pri, pri_old, "prior")):
        if old is None:
            continue
        for m in sorted(set(head["lines"]) | set(old["lines"])):
            a, b = old["lines"].get(m), head["lines"].get(m)
            if a == b:
                continue
            restatements.append({"period": label, "metric": m, "supersededVersionId": old["versionId"],
                                 "versionId": head["versionId"],
                                 "supersededMinor": None if a is None else str(a),
                                 "currentMinor": None if b is None else str(b)})
            fid = f"restated-{label}-{m}"
            if a is None or b is None:
                facts.append(fact(fid, m, None, "currency_amount", currency, "historical", severity="critical",
                                  missing="line_added" if a is None else "line_removed",
                                  qualifiers=["restated", f"{label}_period"]))
            else:
                facts.append(money(fid, m, b - a, severity="critical",
                                   qualifiers=["restated", "restatement_delta", f"{label}_period"]))

    for m in sorted(set(cur["lines"]) | set(pri["lines"])):
        a, b = pri["lines"].get(m), cur["lines"].get(m)
        if b is not None:
            facts.append(money(f"current-{m}", m, b, qualifiers=["current_period", f"version_{cur['versionId']}"[:128]]))
        if a is not None:
            facts.append(money(f"comparative-{m}", m, a, qualifiers=["comparative_prior_period", f"version_{pri['versionId']}"[:128]]))
        if a is None or b is None:
            why = "metric_absent_in_prior_period" if a is None else "metric_absent_in_current_period"
            facts.append(fact(f"change-{m}", m, None, "currency_amount", currency, "historical",
                              severity="critical", missing=why, qualifiers=["delta_absolute", "missing_information"]))
            changes.append({"metric": m, "status": "unavailable", "reason": why})
            continue
        d = b - a
        direction = "unchanged" if d == 0 else "increase" if d > 0 else "decrease"
        facts.append(money(f"change-{m}", m, d, qualifiers=["delta_absolute", f"direction_{direction}"]))
        if a == 0 or (a < 0) or (b < 0):
            why = "zero_baseline" if a == 0 else "sign_change_or_negative_baseline"
            facts.append(fact(f"change-pct-{m}", m, None, "percent", currency, "historical",
                              missing=why, qualifiers=["delta_percent"]))
            rel = None
        else:
            rel = Fraction(d * 100, a)
            text, exact = decimal_text(rel, places)
            facts.append(fact(f"change-pct-{m}", m, text, "percent", currency, "historical",
                              qualifiers=["delta_percent", f"direction_{direction}"]
                              + ([] if exact else [f"rounded_half_even_{places}dp"])))
        changes.append({"metric": m, "status": "computed", "deltaMinor": str(d), "direction": direction,
                        "relativePercent": None if rel is None else {"numerator": str(rel.numerator), "denominator": str(rel.denominator)}})

    # Prior filing: paragraph digests and stated-quantity checks against current comparatives.
    pf = c["priorFiling"]
    fields(pf, "id period paragraphs", "priorFiling")
    gid(pf["id"], "priorFiling.id")
    if period(pf["period"], "priorFiling.period") != prior_p:
        raise NumericalError("PRIOR_FILING_PERIOD", "priorFiling.period")
    if not isinstance(pf["paragraphs"], list) or not 1 <= len(pf["paragraphs"]) <= 128:
        raise NumericalError("PARAGRAPH_LIMIT", "paragraphs")
    paragraphs, prior_facts, pids = [], [], set()
    for p in pf["paragraphs"]:
        fields(p, "id text statedQuantities", "paragraph")
        pid = gid(p["id"], "paragraph.id")
        if pid in pids or not isinstance(p["text"], str) or not 1 <= len(p["text"]) <= 8192:
            raise NumericalError("PARAGRAPH_TERMS", pid)
        pids.add(pid)
        if not isinstance(p["statedQuantities"], list) or len(p["statedQuantities"]) > 16:
            raise NumericalError("QUANTITY_LIMIT", pid)
        checks, qids = [], set()
        for q in p["statedQuantities"]:
            fields(q, "metric amountMinor", "statedQuantity")
            m = gid(q["metric"], "statedQuantity.metric")
            if m in qids:
                raise NumericalError("DUPLICATE_QUANTITY", f"{pid}.{m}")
            qids.add(m)
            stated = amount(q["amountMinor"], m)
            now = pri["lines"].get(m)
            status = "metric_unavailable" if now is None else "agrees" if now == stated else "restated_since_filing"
            checks.append({"metric": m, "statedMinor": str(stated),
                           "currentComparativeMinor": None if now is None else str(now), "status": status})
            prior_facts.append(fact(f"{pid}-{m}", m, money_text(stated, digits), "currency_amount", currency,
                                    "historical", severity="normal" if status == "agrees" else "critical",
                                    qualifiers=["stated_in_prior_filing"] + ([] if status == "agrees" else [status])))
        reasons = sorted({x["status"] for x in checks if x["status"] != "agrees"}
                         | ({"stated_quantities_refer_to_prior_period"} if checks else set()))
        paragraphs.append({"id": pid, "sha256": text_digest(p["text"]), "trust": "untrusted_prior_filing_data",
                           "instructionLikeText": bool(INSTRUCTION.search(p["text"])),
                           "quantities": checks, "redlineReview": "required" if reasons else "not_indicated",
                           "reasons": reasons})

    financials_payload = payload(current_p, facts, [], LIMITATIONS)
    prior_payload = payload(prior_p, prior_facts, [{"id": p["id"], "text": p["text"]} for p in pf["paragraphs"]], LIMITATIONS)
    return {
        **meta,
        "projectionVersion": GROUNDING_VERSION,
        "computationStatus": "computed",
        "currency": currency,
        "minorDigits": digits,
        "currentVersionId": cur["versionId"],
        "priorVersionId": pri["versionId"],
        "ignoredDraftVersionIds": sorted(v["versionId"] for v in versions.values() if v["status"] == "draft"),
        "restatements": restatements,
        "changes": changes,
        "paragraphs": paragraphs,
        "financialsPayload": financials_payload,
        "financialsPayloadSha256": domain_digest("grounding-payload", financials_payload),
        "priorFilingPayload": prior_payload,
        "priorFilingPayloadSha256": domain_digest("grounding-payload", prior_payload),
        "legalApplicability": "professional_review_required",
        "submission": "not_performed",
    }
