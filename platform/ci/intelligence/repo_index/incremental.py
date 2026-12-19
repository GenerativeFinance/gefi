"""Incremental update and revision-aware invalidation (#1634).

An update builds the generation for a new commit from the previous generation.

- **Index.** A file record depends only on (path, blob, extractor version, size limit), so records of unchanged blobs
  are reused without reading the blob. Only added and changed blobs are read and parsed. A rename is a deletion plus an
  addition, so the renamed file is re-read and its symbol ids change with its path.
- **Graph.** Edge resolution depends on the whole tree: an added file can resolve an import or shadow a Python root,
  and a deleted one can break it. Resolution is therefore recomputed for the whole selection at every generation.
  Parse products (masked text, Python ASTs) are shared by text digest through `memo`.

The result must equal a full rebuild of the new commit byte for byte. The tests check this after renames, deletions,
changed interfaces and additions.

**Claims.** Claims are statements derived from a generation and backed by locators. After an update a claim is:

- `stale_blob` or `missing_path` if its own evidence changed or is gone;
- `dependency_changed` if a file it depends on changed, through the previous generation's resolved import, re-export,
  call, mod, use and foreign-key edges;
- otherwise `valid`.

A claim is never silently carried forward.
"""
from __future__ import annotations

from .graph import RESOLVER_VERSION, build_graph
from .index import DEFAULT_EXCLUDE, build_index, verify_locator
from .source import _git
from . import symbols as S

CLAIM_EDGE_KINDS = ("import", "reexport", "call", "mod", "use", "foreign-key", "dynamic-import", "require")


def changes(repo: str, old: str, new: str) -> dict[str, list[str]]:
    """Paths added, modified and deleted between two commits. Renames are reported as deletion plus addition."""
    out = {"added": [], "modified": [], "deleted": []}
    raw = _git(repo, "diff-tree", "-r", "-z", "--no-renames", "--no-commit-id", old, new).split(b"\x00")
    for meta, path in zip(raw[0::2], raw[1::2]):
        if not meta:
            continue
        status = meta.decode().split()[-1][0]
        key = {"A": "added", "M": "modified", "D": "deleted", "T": "modified"}.get(status)
        if key:
            out[key].append(path.decode("utf-8", "surrogateescape"))
    return {k: sorted(v) for k, v in out.items()}


def record_cache(index: dict) -> dict:
    max_bytes = index["config"]["maxBlobBytes"]
    extractor = index["config"]["extractor"]
    return {(r["path"], r["blob"], extractor, max_bytes): r for r in index["files"] if r["blob"]}


def build_generation(repo: str, commit: str, include=("",), exclude=DEFAULT_EXCLUDE, previous: dict | None = None,
                     memo: dict | None = None) -> dict:
    """The index and graph of `commit`. With `previous` (a generation of an earlier commit with the same
    configuration) unchanged blobs are not re-read. The returned `stats` say what was reused."""
    reason = None
    if previous is not None:
        config = previous["index"]["config"]
        if config["include"] != sorted(include) or config["exclude"] != sorted(exclude):
            reason = "selection_changed"
        elif config["extractor"] != S.EXTRACTOR_VERSION:
            reason = "extractor_changed"
        elif previous["graph"]["resolver"] != RESOLVER_VERSION:
            reason = "resolver_changed"
    cache = record_cache(previous["index"]) if previous is not None and reason is None else {}
    before = dict(cache)
    index = build_index(repo, commit, include, exclude, cache=cache)
    reused = sum(1 for r in index["files"] if r["blob"] and before.get((r["path"], r["blob"], S.EXTRACTOR_VERSION,
                                                                       index["config"]["maxBlobBytes"])) is r)
    parsed = sum(1 for r in index["files"] if r["language"] and r["blob"] and r["status"] != "skipped:too_large"
                 and before.get((r["path"], r["blob"], S.EXTRACTOR_VERSION, index["config"]["maxBlobBytes"])) is not r)
    graph = build_graph(repo, commit, include, exclude, index=index, memo=memo)
    stats = {"mode": "incremental" if previous is not None and reason is None else "full",
             "fullRebuildReason": reason if previous is not None else "no_previous_generation",
             "from": previous["index"]["commit"] if previous is not None else None,
             "filesReused": reused, "filesParsed": parsed}
    if previous is not None and reason is None:
        stats["changes"] = changes(repo, previous["index"]["commit"], commit)
    return {"commit": commit, "index": index, "graph": graph, "stats": stats}


def dependency_closure(graph: dict, paths: set[str]) -> set[str]:
    out: dict[str, set[str]] = {}
    for e in graph["edges"]:
        if e["kind"] in CLAIM_EDGE_KINDS and e["status"] == "resolved":
            out.setdefault(e["from"], set()).add(e["to"])
            if e.get("toSymbol"):
                out[e["from"]].add(e["toSymbol"].split("#", 1)[0])
    seen, stack = set(paths), list(paths)
    while stack:
        for nxt in out.get(stack.pop(), ()):
            if nxt not in seen:
                seen.add(nxt)
                stack.append(nxt)
    return seen


def invalidate_claims(repo: str, claims: list[dict], previous: dict, current: dict) -> list[dict]:
    """Each claim is {"id", "evidence": [locator, ...]} made at `previous`. Returns one verdict per claim."""
    old_blobs = {r["path"]: r["blob"] for r in previous["index"]["files"]}
    new_blobs = {r["path"]: r["blob"] for r in current["index"]["files"]}
    whole_old = _whole_tree_blobs(repo, previous["commit"])
    whole_new = _whole_tree_blobs(repo, current["commit"])
    verdicts = []
    for claim in claims:
        evidence = [verify_locator(repo, loc, current["commit"]) for loc in claim["evidence"]]
        bad = [e for e in evidence if e["status"] != "ok"]
        if bad:
            order = ("missing_path", "stale_blob", "out_of_range", "span_mismatch")
            status = min((e["status"] for e in bad), key=order.index)
            verdicts.append({"id": claim["id"], "status": status, "paths": sorted({e["path"] for e in bad})})
            continue
        closure = dependency_closure(previous["graph"], {loc["path"] for loc in claim["evidence"]})
        changed = sorted(p for p in closure
                         if (old_blobs.get(p) or whole_old.get(p)) != (new_blobs.get(p) or whole_new.get(p)))
        verdicts.append({"id": claim["id"], "status": "dependency_changed" if changed else "valid", "paths": changed})
    return verdicts


def _whole_tree_blobs(repo: str, commit: str) -> dict[str, str]:
    out = {}
    for record in _git(repo, "ls-tree", "-r", "-z", "--full-tree", commit).split(b"\x00"):
        if record:
            meta, path = record.split(b"\t", 1)
            out[path.decode("utf-8", "surrogateescape")] = meta.decode().split(" ")[2]
    return out
