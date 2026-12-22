"""Version-aware deduplication with human decisions (GEFI-INT-04.04, #1623).

Three cases, from strongest to weakest:

1. **Identical bytes.** Content addressing already folds these into one artifact (#1621). Nothing is decided here.
2. **Same URL, different revision.** Both are kept as separate artifacts, each with an `artifact_sources` row. A
   `same_url_new_revision` candidate pairs them so a person can record which is newer.
3. **Similar content.** Word-shingle Jaccard similarity at or above a threshold proposes a `similar_content`
   candidate. Similarity is a hint, never a merge.

No candidate changes or removes an artifact, claim, evidence row or alias. A candidate is resolved only by a recorded
human decision (`same_work`, `distinct`, `newer_revision`), and that decision is final (trigger `dedup_decision_final`).

Contradictory claims are not a duplicate case. They stay as separate claims with their own evidence, and
`contradictions()` lists them for review.
"""
from __future__ import annotations

import re
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from .metadata import ProjectStore, StoreError, Writer

DECISIONS = ("same_work", "distinct", "newer_revision")
_TRACKING = re.compile(r"^(utm_[a-z]+|fbclid|gclid|mc_cid|mc_eid)$", re.IGNORECASE)
_WORD = re.compile(r"[0-9a-z]+")


def canonical_url(url: str) -> str:
    """Normalizes only what cannot change the resource: case of scheme and host, default ports, fragments,
    tracking parameters, query order and a trailing slash. Paths keep their case."""
    parts = urlsplit(url.strip())
    scheme = parts.scheme.lower()
    if scheme not in ("http", "https") or not parts.hostname:
        raise StoreError("url_unsupported", url)
    host = parts.hostname.lower()
    port = parts.port
    if port and not ((scheme == "http" and port == 80) or (scheme == "https" and port == 443)):
        host = f"{host}:{port}"
    query = urlencode(sorted((k, v) for k, v in parse_qsl(parts.query, keep_blank_values=True) if not _TRACKING.match(k)))
    path = parts.path or "/"
    if len(path) > 1 and path.endswith("/"):
        path = path.rstrip("/") or "/"
    return urlunsplit((scheme, host, path, query, ""))


def shingles(text: str, size: int = 3) -> set[tuple[str, ...]]:
    words = _WORD.findall(text.lower())
    if len(words) < size:
        return {tuple(words)} if words else set()
    return {tuple(words[i:i + size]) for i in range(len(words) - size + 1)}


def similarity(a: str, b: str) -> float:
    left, right = shingles(a), shingles(b)
    if not left and not right:
        return 0.0
    return len(left & right) / len(left | right)


def _pair(a: str, b: str) -> tuple[str, str]:
    if a == b:
        raise StoreError("value_invalid", "an artifact is not a duplicate of itself")
    return (a, b) if a < b else (b, a)


def _propose(writer: Writer, a: str, b: str, reason: str, score: float) -> bool:
    left, right = _pair(a, b)
    return writer.execute(
        "INSERT INTO dedup_candidates (project_id, left_id, right_id, reason, score, status) "
        "VALUES (?, ?, ?, ?, ?, 'pending') ON CONFLICT DO NOTHING",
        (writer.project_id, left, right, reason, round(score, 6))) == 1


def record_source(writer: Writer, artifact_id: str, url: str, revision: str) -> list[str]:
    """Records where an artifact came from, and proposes a candidate against every other revision of the same URL.
    Returns the artifact ids it was paired with."""
    url = canonical_url(url)
    writer.execute("INSERT INTO artifact_sources (project_id, artifact_id, canonical_url, revision) VALUES (?, ?, ?, ?)",
                   (writer.project_id, artifact_id, url, revision))
    others = [row[0] for row in writer._conn.execute(
        "SELECT artifact_id FROM artifact_sources WHERE project_id = ? AND canonical_url = ? AND artifact_id <> ? "
        "ORDER BY artifact_id", (writer.project_id, url, artifact_id))]
    for other in others:
        _propose(writer, artifact_id, other, "same_url_new_revision", 1.0)
    return others


def propose_similar(writer: Writer, artifact_id: str, text: str, others: dict[str, str], *,
                    threshold: float = 0.8) -> list[tuple[str, float]]:
    """Proposes `similar_content` candidates for texts at or above the threshold. Returns (id, score) proposed."""
    proposed = []
    for other_id, other_text in sorted(others.items()):
        if other_id == artifact_id:
            continue
        score = similarity(text, other_text)
        if score >= threshold and _propose(writer, artifact_id, other_id, "similar_content", score):
            proposed.append((other_id, round(score, 6)))
    return proposed


def resolve(writer: Writer, a: str, b: str, decision: str, *, decided_by: str) -> None:
    if decision not in DECISIONS:
        raise StoreError("value_invalid", f"decision {decision}")
    if not decided_by.strip():
        raise StoreError("value_invalid", "a dedup decision needs a person")
    left, right = _pair(a, b)
    changed = writer.execute(
        "UPDATE dedup_candidates SET status = ?, decided_by = ?, decided_at = ? "
        "WHERE project_id = ? AND left_id = ? AND right_id = ?",
        (decision, decided_by, writer._now, writer.project_id, left, right))
    if not changed:
        raise StoreError("candidate_missing", f"{left} / {right}")


def pending(store: ProjectStore) -> list[tuple[str, str, str, float]]:
    return store._conn.execute(
        "SELECT left_id, right_id, reason, score FROM dedup_candidates WHERE project_id = ? AND status = 'pending' "
        "ORDER BY left_id, right_id", (store.project_id,)).fetchall()


def contradictions(store: ProjectStore) -> list[tuple[str, int, int]]:
    """Claims that have both supporting and contradicting evidence: (claim_id, supports, contradicts)."""
    return store._conn.execute(
        "SELECT claim_id, sum(stance = 'supports'), sum(stance = 'contradicts') FROM evidence WHERE project_id = ? "
        "GROUP BY claim_id HAVING sum(stance = 'supports') > 0 AND sum(stance = 'contradicts') > 0 ORDER BY claim_id",
        (store.project_id,)).fetchall()
