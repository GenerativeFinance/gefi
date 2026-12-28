"""Serve admitted engineering lessons at an exact repository symbol and revision."""

from collections import Counter

from intelligence.repair.history import (DIGEST, OBSERVATION, REPAIR, SHA, Target, _matches, failing_revisions,
                                         verify_observation, verify_repair)
from intelligence.repo_index import index

RANK = {"independently_reproduced_correction": 0, "unsuccessful_repair": 1, "merged_fix": 2, "proposed_fix": 3,
        "observed_failure": 4, "cancelled": 5, "evidence_missing": 6, "observed_pass": 7}


def git_locator(repo, revision, target):
    """Resolve one registered symbol from the same commit-index contract as INT-06."""
    source = index.build_index(str(repo), revision, (target.path,))
    matches = [loc for loc in index.find(source, target.symbol) if loc["path"] == target.path]
    return matches[0] if len(matches) == 1 and matches[0]["commit"] == revision else None


def _components(body):
    """Every digest a repair receipt rests on. Revoking any of them revokes the lesson."""
    found = {(body["merge"] or {}).get("record_sha256"), (body["cause"] or {}).get("evidence_sha256")}
    for part in (body["before"], body["after"]):
        if part is not None:
            found |= {part["receipt_sha256"], part["evidence_sha256"], part["fixture_sha256"], part["environment_sha256"]}
    return found - {None}


def retrieve(lessons, *, target: Target, revision, admitted, revoked, locate, limit=10):
    """Return exact, admitted lessons and the strongest supported correction, when present.

    Admission and revocation sets come from the trusted catalog, outside artifact control.
    A stored lesson is anchored to the failure revision. The receipt records its fix revision separately.
    A correction is withheld as contested when another admitted lesson records the same fix revision failing,
    also when that attempt started from another revision.
    `omitted` counts applicable lessons past the limit; contested fixes are found before the limit is applied.
    """
    if not _matches(SHA, revision) or type(limit) is not int or not 1 <= limit <= 20:
        raise ValueError("query_invalid")
    if admitted is None or revoked is None:
        return {"state": "authority_unavailable", "items": [], "correction": None, "contested": [], "omitted": 0, "excluded": {}}
    revoked = frozenset(revoked)
    current = locate(revision, target)
    if current is None:
        return {"state": "context_unavailable", "items": [], "correction": None, "contested": [], "omitted": 0, "excluded": {}}
    items, excluded, seen, failed = [], Counter(), set(), set()
    for lesson in lessons:
        try:
            receipt = lesson["receipt"]
            digest = receipt["receipt_sha256"]
            if not _matches(DIGEST, digest):
                raise ValueError("receipt_invalid")
            if digest in revoked or digest not in admitted:
                excluded["revoked" if digest in revoked else "unadmitted"] += 1
                continue
            if receipt.get("schema") == REPAIR:
                body = verify_repair(receipt)
                if not revoked.isdisjoint(_components(body)):
                    excluded["revoked_evidence"] += 1
                    continue
                observed_revision = body["before"]["revision"]
            elif receipt.get("schema") == OBSERVATION:
                body = verify_observation(receipt)
                observed_revision = body["attribution"]["sha"]
            else:
                raise ValueError("receipt_invalid")
            if body["target"] == vars(target):
                failed |= failing_revisions(body)
            if observed_revision != revision or lesson["locator"] != current or body["target"] != vars(target):
                excluded["context_mismatch"] += 1
                continue
            if digest in seen:
                excluded["duplicate"] += 1
                continue
        except (AttributeError, KeyError, TypeError, ValueError):
            excluded["invalid"] += 1
            continue
        seen.add(digest)
        items.append({"state": body["state"], "receipt": receipt, "locator": current})
    items.sort(key=lambda item: (RANK[item["state"]], item["receipt"]["receipt_sha256"]))
    visible = items[:limit]
    corrections = [item["receipt"] for item in items if item["state"] == "independently_reproduced_correction"]
    contested = {receipt["receipt_sha256"] for receipt in corrections if receipt["after"]["revision"] in failed}
    correction = next((item["receipt"]["receipt_sha256"] for item in visible
                       if item["state"] == "independently_reproduced_correction"
                       and item["receipt"]["receipt_sha256"] not in contested), None)
    return {"state": "available", "items": visible, "correction": correction, "contested": sorted(contested),
            "omitted": len(items) - len(visible), "excluded": dict(sorted(excluded.items()))}
