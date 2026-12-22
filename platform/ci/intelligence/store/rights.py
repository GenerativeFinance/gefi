"""Rights policy for intelligence artifacts (GEFI-INT-04.04, #1623).

Six rights are decided separately: storage, index, rag, commercial, training and redistribution. Granting one never
implies another. Some uses need more than one right, because each depends on an earlier stage:

    storage          : storage
    index            : storage, index
    rag              : storage, index, rag
    commercial       : storage, commercial
    training         : storage, training
    redistribution   : storage, redistribution

Admission is deny-by-default. A use is allowed only when every right it needs is recorded as `granted`. An `unknown`
decision, an absent row and a `denied` decision all deny, each with its own reason code. Every change is kept in
`rights_history` (migration 0002), and a rights row cannot be deleted.
"""
from __future__ import annotations

from dataclasses import dataclass

from .metadata import RIGHTS, ProjectStore, StoreError, Writer

REQUIRES = {
    "storage": ("storage",),
    "index": ("storage", "index"),
    "rag": ("storage", "index", "rag"),
    "commercial": ("storage", "commercial"),
    "training": ("storage", "training"),
    "redistribution": ("storage", "redistribution"),
}
assert set(REQUIRES) == set(RIGHTS)


@dataclass(frozen=True)
class Admission:
    use: str
    allowed: bool
    reasons: tuple[str, ...]  # empty only when allowed


def decide(writer: Writer, artifact_id: str, kind: str, decision: str, *, basis: str, decided_by: str) -> None:
    """Records or changes one right. The previous decision stays in `rights_history`."""
    if kind not in RIGHTS:
        raise StoreError("value_invalid", f"right {kind}")
    if not basis.strip() or not decided_by.strip():
        raise StoreError("value_invalid", "a rights decision needs a basis and a decider")
    changed = writer.execute(
        "UPDATE rights SET decision = ?, basis = ?, decided_by = ?, decided_at = ? "
        "WHERE project_id = ? AND artifact_id = ? AND right_kind = ?",
        (decision, basis, decided_by, writer._now, writer.project_id, artifact_id, kind))
    if not changed:
        writer.right(artifact_id, kind, decision, basis, decided_by)


def admission(store: ProjectStore, artifact_id: str, use: str) -> Admission:
    if use not in REQUIRES:
        raise StoreError("value_invalid", f"use {use}")
    if store.artifact(artifact_id) is None:
        return Admission(use, False, ("artifact_missing",))
    recorded = store.rights(artifact_id)
    reasons = []
    for kind in REQUIRES[use]:
        decision = recorded.get(kind)
        if decision is None:
            reasons.append(f"right_absent:{kind}")
        elif decision == "unknown":
            reasons.append(f"right_unknown:{kind}")
        elif decision == "denied":
            reasons.append(f"right_denied:{kind}")
    return Admission(use, not reasons, tuple(reasons))


def history(store: ProjectStore, artifact_id: str, kind: str) -> list[tuple[int, str, str, str]]:
    return store._conn.execute(
        "SELECT seq, decision, basis, decided_by FROM rights_history WHERE project_id = ? AND artifact_id = ? "
        "AND right_kind = ? ORDER BY seq", (store.project_id, artifact_id, kind)).fetchall()
