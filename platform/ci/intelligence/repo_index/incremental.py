"""Incremental update and revision-aware invalidation (#1634).

An update builds the generation for a new commit from the previous generation.

- **Index.** A file record depends only on (path, mode, blob, extractor version, size limit), so unchanged entries
  are reused without reading the blob. Only added and changed blobs are read and parsed. A rename is a deletion plus an
  addition, so the renamed file is re-read and its symbol ids change with its path.
- **Graph.** Edge resolution depends on the whole tree: an added file can resolve an import or shadow a Python root,
  and a deleted one can break it. Resolution is therefore recomputed for the whole selection at every generation.
  Parse products (masked text, Python ASTs) are shared by text digest through `memo`.

The result must equal a full rebuild of the new commit byte for byte. The tests check this after renames, deletions,
changed interfaces and additions.

**Claims.** Claims are statements derived from a generation and backed by locators. After an update a claim is:

- `stale_blob` or `missing_path` if its own evidence changed or is gone;
- `dependency_unanalysed` if its dependency closure reaches a file whose own dependencies were not analysed, because it
  is outside the selection, too large or does not parse. A change behind that file cannot be ruled out;
- `dependency_changed` if either generation's dependency closure has a changed file or a changed resolution;
- `analysis_changed` if the index selection or graph resolver configuration changed;
- `evidence_missing` or `invalid_evidence_origin` when the original generation cannot establish the justification;
- otherwise `valid`.

A claim is never silently carried forward.
"""
from __future__ import annotations

from .graph import RESOLVER_VERSION, build_graph, verify_graph_identity
from .index import DEFAULT_EXCLUDE, build_index, language_of, record_cache_key, seal, verify_at_tree
from .source import FULL_COMMIT, GitTree, SourceError, _git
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
    return {record_cache_key(r["path"], r["mode"], r["blob"], extractor, max_bytes): r
            for r in index["files"] if r["blob"]}


def _usable_previous(repo: str, previous: dict) -> bool:
    try:
        index = previous["index"]
        commit = previous["commit"]
        if (not isinstance(commit, str) or not FULL_COMMIT.fullmatch(commit)
                or index["commit"] != commit or seal(index)["digest"] != index["digest"]):
            return False
        tree = _git(repo, "rev-parse", "--verify", f"{commit}^{{tree}}").decode().strip()
        if index["tree"] != tree:
            return False
        verify_graph_identity(previous["graph"], commit, tree, index)
    except (AttributeError, KeyError, TypeError, ValueError, SourceError):
        return False
    return True


def build_generation(repo: str, commit: str, include=("",), exclude=DEFAULT_EXCLUDE, previous: dict | None = None,
                     memo: dict | None = None) -> dict:
    """The index and graph of `commit`. With `previous` (a generation of an earlier commit with the same
    configuration) unchanged blobs are not re-read. The returned `stats` say what was reused."""
    reason = None
    if previous is not None and not _usable_previous(repo, previous):
        reason = "previous_generation_unverified"
    elif previous is not None:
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
    def was_reused(record):
        return before.get(record_cache_key(record["path"], record["mode"], record["blob"], S.EXTRACTOR_VERSION,
                                           index["config"]["maxBlobBytes"])) is record

    reused = sum(1 for r in index["files"] if r["blob"] and was_reused(r))
    parsed = sum(1 for r in index["files"] if r["language"] and r["blob"] and r["status"] != "skipped:too_large"
                 and not was_reused(r))
    graph = build_graph(repo, commit, include, exclude, index=index, memo=memo)
    source_commit = previous["index"]["commit"] if previous is not None and reason != "previous_generation_unverified" else None
    stats = {"mode": "incremental" if previous is not None and reason is None else "full",
             "fullRebuildReason": reason if previous is not None else "no_previous_generation",
             "from": source_commit,
             "filesReused": reused, "filesParsed": parsed}
    if previous is not None and reason is None:
        stats["changes"] = changes(repo, previous["index"]["commit"], commit)
    return {"commit": commit, "index": index, "graph": graph, "stats": stats}


def _dependency_maps(graph: dict) -> tuple[dict[str, set[str]], dict[str, set[tuple]]]:
    out: dict[str, set[str]] = {}
    facts: dict[str, set[tuple]] = {}
    for e in graph["edges"]:
        if e["kind"] not in CLAIM_EDGE_KINDS:
            continue
        source = e["from"]
        facts.setdefault(source, set()).add(tuple(e.get(k) for k in
            ("kind", "specifier", "status", "to", "toSymbol", "via", "reason")))
        if e["status"] == "resolved":
            out.setdefault(source, set()).add(e["to"])
            if e.get("toSymbol"):
                out[source].add(e["toSymbol"].split("#", 1)[0])
    return out, facts


def _closure(out: dict[str, set[str]], paths: set[str]) -> set[str]:
    seen, stack = set(paths), list(paths)
    while stack:
        for nxt in out.get(stack.pop(), ()):
            if nxt not in seen:
                seen.add(nxt)
                stack.append(nxt)
    return seen


def dependency_closure(graph: dict, paths: set[str]) -> set[str]:
    return _closure(_dependency_maps(graph)[0], paths)


def invalidate_claims(repo: str, claims: list[dict], previous: dict, current: dict) -> list[dict]:
    """Each claim is {"id", "evidence": [locator, ...]} made at `previous`. Returns one verdict per claim."""
    old_tree, new_tree = (GitTree(repo, generation["commit"]) for generation in (previous, current))
    for generation, tree in ((previous, old_tree), (current, new_tree)):
        index = generation["index"]
        if (index["commit"], index["tree"], index["digest"]) != (tree.commit, tree.tree, seal(index)["digest"]):
            raise ValueError("generation index is not bound to its Git tree")
        verify_graph_identity(generation["graph"], tree.commit, tree.tree, index)
    whole_old = _whole_tree_entries(repo, previous["commit"])
    whole_new = _whole_tree_entries(repo, current["commit"])
    old_dependencies, old_facts = _dependency_maps(previous["graph"])
    new_dependencies, new_facts = _dependency_maps(current["graph"])
    unknown_old, unknown_new = (_unanalysed(generation["index"], entries) for generation, entries in
                                ((previous, whole_old), (current, whole_new)))
    analysis_changed = previous["index"]["config"] != current["index"]["config"] or any(
        previous["graph"].get(field) != current["graph"].get(field) for field in ("resolver", "pythonRoots"))
    verdicts = []
    for claim in claims:
        locators = claim.get("evidence")
        if not locators:
            verdicts.append({"id": claim["id"], "status": "evidence_missing", "paths": []})
            continue
        if any(not isinstance(loc, dict) or loc.get("commit") != old_tree.commit
               or verify_at_tree(old_tree, loc)["status"] != "ok" for loc in locators):
            verdicts.append({"id": claim["id"], "status": "invalid_evidence_origin", "paths": []})
            continue
        evidence = [verify_at_tree(new_tree, loc) for loc in locators]
        bad = [e for e in evidence if e["status"] != "ok"]
        if bad:
            order = ("missing_path", "stale_blob", "out_of_range", "span_mismatch", "invalid_locator")
            status = min((e["status"] for e in bad), key=order.index)
            verdicts.append({"id": claim["id"], "status": status, "paths": sorted({e["path"] for e in bad})})
            continue
        roots = {loc["path"] for loc in locators}
        if analysis_changed:
            verdicts.append({"id": claim["id"], "status": "analysis_changed", "paths": sorted(roots)})
            continue
        closure = _closure(old_dependencies, roots) | _closure(new_dependencies, roots)
        changed = sorted(p for p in closure if whole_old.get(p) != whole_new.get(p)
                         or old_facts.get(p) != new_facts.get(p))
        if not changed:
            unanalysed = sorted(p for p in closure if p in unknown_old or p in unknown_new)
            verdicts.append({"id": claim["id"], "status": "dependency_unanalysed" if unanalysed else "valid",
                             "paths": unanalysed})
            continue
        verdicts.append({"id": claim["id"], "status": "dependency_changed", "paths": changed})
    return verdicts


def _unanalysed(index: dict, entries: dict[str, str]) -> set[str]:
    """Source files of the tree whose dependencies are not in this generation's graph."""
    analysed = {r["path"] for r in index["files"] if r["status"] == "ok"}
    return {path for path in entries if language_of(path) and path not in analysed}


def _whole_tree_entries(repo: str, commit: str) -> dict[str, str]:
    out = {}
    for record in _git(repo, "ls-tree", "-r", "-z", "--full-tree", commit).split(b"\x00"):
        if record:
            meta, path = record.split(b"\t", 1)
            out[path.decode("utf-8", "surrogateescape")] = meta.decode()
    return out
