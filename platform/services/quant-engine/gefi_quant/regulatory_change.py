"""GF-M17 regulatory source change detection, obligation mapping and summary scoring.

``regulatory_change`` compares a source snapshot with its predecessor passage by
passage and keeps publication, adoption and effective dates and the document
status as separate facts; none collapses into a single notification time. Event
keys are deterministic, so re-capturing the same change is suppressed as a
duplicate. Changed passages map through a versioned obligation catalogue to
review tasks whose applicability stays unconfirmed until a human confirms it.

``score_change_summary`` scores a candidate summariser (e.g. a language model)
against that deterministic reference: change-detection recall, exact-quote
citation precision, unsupported impact claims and missed effective-date events.
No summary text, impact judgement or legal applicability is produced here.
"""

from __future__ import annotations

from fractions import Fraction

from .cash import NumericalError, day
from .grounding import domain_digest, gid, text_digest
from .reference_common import blocked, fields, identity, metadata, ratio

VERSION = "regulatory-change-1.0.0"
STATUSES = ("consultation", "final", "withdrawn", "superseded")
DATE_FIELDS = ("publicationDate", "adoptionDate", "effectiveDate")


def _snapshot(s, name):
    fields(s, "snapshotId documentVersion retrievedAt status publicationDate adoptionDate effectiveDate passages", name)
    gid(s["snapshotId"], name + ".snapshotId")
    identity(s["documentVersion"], name + ".documentVersion")
    if s["status"] not in STATUSES:
        raise NumericalError("DOCUMENT_STATUS", name)
    retrieved = day(s["retrievedAt"], name + ".retrievedAt")
    dates = {k: None if s[k] is None else day(s[k], f"{name}.{k}") for k in DATE_FIELDS}
    if dates["publicationDate"] is None or dates["publicationDate"] > retrieved:
        raise NumericalError("PUBLICATION_AFTER_RETRIEVAL", name)
    if s["status"] == "consultation" and dates["adoptionDate"] is not None:
        raise NumericalError("CONSULTATION_HAS_NO_ADOPTION", name)
    if dates["adoptionDate"] is not None and dates["adoptionDate"] < dates["publicationDate"]:
        raise NumericalError("ADOPTION_BEFORE_PUBLICATION", name)
    findings = []
    if dates["effectiveDate"] is not None and dates["adoptionDate"] is not None and dates["effectiveDate"] < dates["adoptionDate"]:
        findings.append("effective_before_adoption")
    if s["status"] == "withdrawn" and dates["effectiveDate"] is not None:
        findings.append("withdrawn_with_effective_date")
    if s["status"] in ("final", "superseded") and dates["effectiveDate"] is None:
        findings.append("adopted_without_effective_date")
    if not isinstance(s["passages"], list) or not 1 <= len(s["passages"]) <= 2000:
        raise NumericalError("PASSAGE_LIMIT", name)
    passages = {}
    for p in s["passages"]:
        fields(p, "id text", "passage")
        pid = gid(p["id"], "passage.id")
        if pid in passages or not isinstance(p["text"], str) or not 1 <= len(p["text"]) <= 20000:
            raise NumericalError("PASSAGE_TERMS", pid)
        passages[pid] = p["text"]
    return {**s, "retrieved": retrieved, "dates": dates, "findings": findings, "passageText": passages}


def regulatory_change(c: dict) -> dict:
    fields(c, "requestedAssurance sourceId jurisdiction asOfDate predecessor current obligationCatalogue emittedEventKeys", "regulatoryChange")
    meta = metadata(c, "GF-M17", VERSION)
    if c["requestedAssurance"] == "proof_required":
        return blocked(meta)
    source, jurisdiction = gid(c["sourceId"], "sourceId"), gid(c["jurisdiction"], "jurisdiction")
    asof = day(c["asOfDate"], "asOfDate")
    cur = _snapshot(c["current"], "current")
    prev = None if c["predecessor"] is None else _snapshot(c["predecessor"], "predecessor")
    if cur["retrieved"] > asof:
        raise NumericalError("SNAPSHOT_AFTER_ASOF", "current.retrievedAt")
    if prev is not None:
        if prev["retrieved"] > cur["retrieved"] or prev["snapshotId"] == cur["snapshotId"]:
            raise NumericalError("SNAPSHOT_ORDER", "predecessor")
        if prev["status"] in ("withdrawn", "superseded") and cur["status"] == "consultation":
            raise NumericalError("STATUS_REGRESSION", "current.status")

    cat = c["obligationCatalogue"]
    fields(cat, "version entries", "obligationCatalogue")
    identity(cat["version"], "obligationCatalogue.version")
    mapping = {}
    for e in cat["entries"]:
        fields(e, "obligationId passageId policyId policyOwner", "obligation")
        for k in ("obligationId", "passageId", "policyId", "policyOwner"):
            gid(e[k], f"obligation.{k}")
        mapping.setdefault(e["passageId"], []).append(e)
    emitted = set(c["emittedEventKeys"]) if isinstance(c["emittedEventKeys"], list) else None
    if emitted is None or len(emitted) != len(c["emittedEventKeys"]):
        raise NumericalError("EMITTED_KEYS", "emittedEventKeys")

    events = []

    def event(kind, subject, before, after, **extra):
        key = domain_digest("regulatory-change-event", [source, kind, subject, before, after])
        events.append({"eventKey": key, "kind": kind, "subject": subject, "before": before, "after": after, **extra})

    old = prev["passageText"] if prev else {}
    new = cur["passageText"]
    removed = {p: t for p, t in old.items() if p not in new}
    added = {p: t for p, t in new.items() if p not in old}
    # Same text under a new identifier is a renumbering, not a substantive change.
    by_text = {}
    for p, t in removed.items():
        by_text.setdefault(t, []).append(p)
    renumbered = {}
    for p, t in sorted(added.items()):
        if by_text.get(t):
            renumbered[p] = by_text[t].pop(0)
    for p in sorted(set(old) | set(new)):
        if p in renumbered or p in renumbered.values():
            continue
        if p in added:
            event("passage_added", p, None, text_digest(new[p]), passageId=p, afterText=new[p])
        elif p in removed:
            event("passage_removed", p, text_digest(old[p]), None, passageId=p, beforeText=old[p])
        elif old[p] != new[p]:
            event("passage_modified", p, text_digest(old[p]), text_digest(new[p]), passageId=p,
                  beforeText=old[p], afterText=new[p])
    for p, q in sorted(renumbered.items()):
        event("passage_renumbered", p, q, p, passageId=p, previousPassageId=q, substantive=False)
    if prev is not None and prev["status"] != cur["status"]:
        event("status_changed", "status", prev["status"], cur["status"])
    for k in DATE_FIELDS:
        before = None if prev is None else prev[k]
        if prev is not None and before != cur[k]:
            event(f"{k[:-4]}_date_changed", k, before, cur[k], critical=k == "effectiveDate")

    fresh = [e for e in events if e["eventKey"] not in emitted]
    suppressed = [e["eventKey"] for e in events if e["eventKey"] in emitted]
    tasks = []
    status = cur["status"]
    for e in fresh:
        if e["kind"] not in ("passage_added", "passage_removed", "passage_modified"):
            continue
        if status == "withdrawn":
            e["policyAction"] = "no_policy_update_required_withdrawn"
            continue
        entries = mapping.get(e["passageId"], [])
        if not entries:
            tasks.append({"kind": "map_change_to_obligations", "assignee": "obligation_catalogue_owner",
                          "eventKey": e["eventKey"], "passageId": e["passageId"], "applicability": "unassessed"})
            continue
        for entry in entries:
            tasks.append({"kind": "monitor_consultation" if status == "consultation" else "policy_review",
                          "assignee": entry["policyOwner"], "policyId": entry["policyId"],
                          "obligationId": entry["obligationId"], "eventKey": e["eventKey"],
                          "passageId": e["passageId"], "applicability": "unconfirmed_human_review_required"})
    effective = cur["dates"]["effectiveDate"]
    return {
        **meta,
        "computationStatus": "computed",
        "sourceId": source,
        "jurisdiction": jurisdiction,
        "documentVersion": cur["documentVersion"],
        "status": status,
        "dates": {k: cur[k] for k in DATE_FIELDS},
        "dateFindings": cur["findings"],
        "daysUntilEffective": None if effective is None else (effective - asof).days,
        "comparison": "initial_capture" if prev is None else "predecessor_compared",
        "obligationCatalogueVersion": cat["version"],
        "events": fresh,
        "suppressedDuplicateEventKeys": suppressed,
        "reviewTasks": tasks,
        "summaryText": "not_generated",
        "legalApplicability": "human_confirmation_required",
    }


def score_change_summary(c: dict) -> dict:
    """Score a candidate's claimed changes against the deterministic reference."""
    fields(c, "comparison candidate", "scoreChangeSummary")
    ref = regulatory_change(c["comparison"])
    if ref["computationStatus"] != "computed":
        return ref
    cand = c["candidate"]
    fields(cand, "summarizerId claims", "candidate")
    gid(cand["summarizerId"], "summarizerId")
    cur, prev = c["comparison"]["current"], c["comparison"]["predecessor"]
    texts = {p["id"]: p["text"] for p in cur["passages"]}
    old_texts = {p["id"]: p["text"] for p in prev["passages"]} if prev else {}
    gold = {e["passageId"] for e in ref["events"] if e["kind"] in ("passage_added", "passage_removed", "passage_modified")}
    mapped = {}
    for e in c["comparison"]["obligationCatalogue"]["entries"]:
        mapped.setdefault(e["passageId"], set()).add(e["policyId"])
    claimed, quotes, exact, unsupported, impacts, eff_claims = set(), 0, 0, [], 0, set()
    if not isinstance(cand["claims"], list) or len(cand["claims"]) > 2000:
        raise NumericalError("CLAIM_LIMIT", "claims")
    for k in cand["claims"]:
        fields(k, "passageId quote impactPolicyIds effectiveDate", "claim")
        pid = gid(k["passageId"], "claim.passageId")
        claimed.add(pid)
        if k["quote"] is not None:
            quotes += 1
            source = texts.get(pid) if pid in texts else old_texts.get(pid)
            if isinstance(k["quote"], str) and k["quote"] and source is not None and k["quote"] in source:
                exact += 1
        for policy in k["impactPolicyIds"]:
            impacts += 1
            if policy not in mapped.get(pid, set()):
                unsupported.append({"passageId": pid, "policyId": policy})
        if k["effectiveDate"] is not None:
            eff_claims.add(day(k["effectiveDate"], "claim.effectiveDate").isoformat())
    effective_events = [e for e in ref["events"] if e["kind"] == "effective_date_changed" and e["after"] is not None]
    missed = [e["after"] for e in effective_events if e["after"] not in eff_claims]
    return {
        "model": "GF-M17",
        "scorerVersion": VERSION,
        "summarizerId": cand["summarizerId"],
        "referenceEventCount": len(ref["events"]),
        "changeDetectionRecall": ratio(Fraction(len(gold & claimed), len(gold))) if gold else None,
        "missedChangedPassages": sorted(gold - claimed),
        "claimsOnUnchangedPassages": sorted(claimed - gold),
        "citationPrecision": ratio(Fraction(exact, quotes)) if quotes else None,
        "unsupportedImpactClaims": unsupported,
        "unsupportedImpactClaimRate": ratio(Fraction(len(unsupported), impacts)) if impacts else None,
        "missedEffectiveDateEvents": missed,
        "experimentStatus": "not_run",
        "scope": "per-comparison scoring; reviewer acceptance by topic needs reviewer records",
    }
