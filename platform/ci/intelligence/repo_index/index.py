"""Commit-pinned file and symbol index, schema `gefi.repo-index/v1` (#1630).

An index is a pure function of (repository objects at one full commit id, include/exclude selection, size limit,
extractor version). It holds no timestamps, hostnames or absolute paths, so building it twice gives the same bytes,
and the digest names the content. Every symbol carries a locator (commit, path, blob, line range, span digest) that
`verify_locator` can check against any later commit: a locator whose blob has changed is reported `stale_blob`,
never silently re-pointed at different text.

    python3 -m intelligence.repo_index.index build --repo . --commit <40-hex> [--include platform/] --out index.json
    python3 -m intelligence.repo_index.index verify --repo . --index index.json
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import posixpath
import re
import sys

from .source import FULL_COMMIT, MAX_BLOB_BYTES, GitTree, SourceError, _git
from . import symbols as S

SCHEMA = "gefi.repo-index/v1"
DEFAULT_EXCLUDE = ("node_modules/*", "*/node_modules/*", "*/vendor/*", "vendor/*", "*/target/*", "*/dist/*",
                   "*.min.js", "*.lock", "*/pnpm-lock.yaml")


def canonical_bytes(value) -> bytes:
    return (json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False) + "\n").encode()


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def language_of(path: str) -> str | None:
    return S.LANGUAGES.get(posixpath.splitext(path)[1].lower())


def line_count(text: str) -> int:
    return text.count("\n") + (1 if text and not text.endswith("\n") else 0)


def symbol_id(path: str, symbol: dict) -> str:
    suffix = f"~{symbol['ordinal']}" if symbol["ordinal"] > 1 else ""
    return f"{path}#{symbol['qualname']}@{symbol['kind']}{suffix}"


def file_record(path: str, mode: str, blob: str, data: bytes | None, max_bytes: int = MAX_BLOB_BYTES,
                skipped: str | None = None) -> dict:
    """The record for one file. Depends only on its arguments and EXTRACTOR_VERSION, so it can be cached by
    (path, blob, extractor version, max_bytes) — the incremental indexer (#1634) relies on that."""
    language = language_of(path)
    record = {"path": path, "mode": mode, "blob": blob, "language": language, "status": "ok", "parser": None,
              "limitations": [], "lineCount": None, "symbols": []}
    if skipped:
        record["status"] = f"skipped:{skipped}"
        return record
    if language is None:
        record["status"] = "not_indexed:language"
        return record
    if data is None or len(data) > max_bytes:
        record["status"] = "skipped:too_large"
        return record
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError:
        record["status"] = "skipped:not_utf8"
        return record
    if text.startswith("\ufeff"):
        text = text[1:]
    text = text.replace("\r\n", "\n")
    record["lineCount"] = line_count(text)
    record["parser"] = {"python": "python-ast", "typescript": "ts-lexical-v1", "rust": "rust-lexical-v1",
                        "sql": "sql-statement-v1"}[language]
    record["limitations"] = list(S.LIMITATIONS[language])
    try:
        if language == "python" and "\r" in text:
            raise ValueError("a lone carriage return ends a line in Python but not in a locator")
        found = S.EXTRACTORS[language](text)
    except (SyntaxError, ValueError, RecursionError, MemoryError) as error:  # null bytes and very deep nesting too
        record["status"] = "parse_error"
        record["error"] = f"line {error.lineno}: {error.msg}" if isinstance(error, SyntaxError) else type(error).__name__
        return record
    record["symbols"] = [{"id": symbol_id(path, s), **{k: s[k] for k in sorted(s) if k != "ordinal"}}
                         for s in found]
    return record


def config_of(include, exclude, max_bytes) -> dict:
    config = {"include": sorted(include), "exclude": sorted(exclude), "maxBlobBytes": max_bytes,
              "extractor": S.EXTRACTOR_VERSION, "languages": dict(sorted(S.LANGUAGES.items()))}
    config["digest"] = sha256(canonical_bytes(config))
    return config


def seal(index: dict) -> dict:
    body = {k: v for k, v in index.items() if k != "digest"}
    return {**body, "digest": sha256(canonical_bytes(body))}


def assemble(commit: str, tree: str, config: dict, records: list[dict]) -> dict:
    records = sorted(records, key=lambda r: r["path"])
    counts: dict[str, int] = {}
    for r in records:
        counts[r["status"]] = counts.get(r["status"], 0) + 1
    return seal({"schema": SCHEMA, "commit": commit, "tree": tree, "config": config,
                 "summary": {"files": len(records), "symbols": sum(len(r["symbols"]) for r in records),
                             "byStatus": dict(sorted(counts.items()))},
                 "files": records})


def record_cache_key(path: str, mode: str, blob: str, extractor: str, max_bytes: int) -> tuple:
    return path, mode, blob, extractor, max_bytes


def build_index(repo: str, commit: str, include=("",), exclude=DEFAULT_EXCLUDE, max_bytes: int = MAX_BLOB_BYTES,
                cache: dict | None = None) -> dict:
    """Full build. `cache` (optional) maps (path, mode, blob, extractor, max_bytes) -> record and is filled as it goes;
    a cached record is reused without reading its blob, which is what makes an update incremental (#1634)."""
    tree = GitTree(repo, commit, tuple(include), tuple(exclude))
    config = config_of(include, exclude, max_bytes)
    records = []
    keys = {p: record_cache_key(p, entry.mode, entry.blob, S.EXTRACTOR_VERSION, max_bytes)
            for p, entry in tree.entries.items()}
    wanted = [p for p in tree.paths() if language_of(p) is not None
              and (cache is None or keys[p] not in cache)]
    sizes = _sizes(tree, wanted)
    readable = [p for p in wanted if sizes[p] <= max_bytes]
    data = tree.read_many(readable) if readable else {}
    for path in tree.paths():
        entry = tree.entries[path]
        key = keys[path]
        if cache is not None and key in cache:
            records.append(cache[key])
            continue
        record = file_record(path, entry.mode, entry.blob, data.get(path), max_bytes)
        if cache is not None:
            cache[key] = record
        records.append(record)
    for path, reason in tree.skipped.items():
        records.append(file_record(path, "", "", None, max_bytes, skipped=reason))
    return assemble(commit, tree.tree, config, records)


def _sizes(tree: GitTree, paths: list[str]) -> dict[str, int]:
    if not paths:
        return {}
    request = b"".join(tree.entries[p].blob.encode() + b"\n" for p in paths)
    out = _git(tree.repo, "cat-file", "--batch-check", data=request).decode().splitlines()
    return {p: int(line.split(" ")[2]) for p, line in zip(paths, out)}


def iter_symbols(index: dict):
    for record in index["files"]:
        for symbol in record["symbols"]:
            yield record, symbol


def locator(index: dict, record: dict, symbol: dict) -> dict:
    return {"commit": index["commit"], "path": record["path"], "blob": record["blob"],
            "startLine": symbol["startLine"], "endLine": symbol["endLine"], "digest": symbol["digest"],
            "symbol": symbol["id"]}


def find(index: dict, name: str) -> list[dict]:
    """Locators of every symbol whose name or qualified name equals `name`. An empty list means not found."""
    return [locator(index, r, s) for r, s in iter_symbols(index) if name in (s["name"], s["qualname"])]


def verify_locator(repo: str, loc: dict, at_commit: str | None = None) -> dict:
    """Check that `loc` still names the same text at `at_commit` (default: its own commit).

    Statuses: ok, invalid_locator, missing_path, stale_blob, out_of_range, span_mismatch
    (the blob matches but the recorded span digest does not — the locator itself is wrong)."""
    path = loc.get("path") if isinstance(loc, dict) else None
    origin = loc.get("commit") if isinstance(loc, dict) else None
    commit = at_commit if at_commit is not None else origin
    if not isinstance(path, str) or not path or not isinstance(origin, str) or not FULL_COMMIT.fullmatch(origin):
        return {"status": "invalid_locator", "commit": commit, "path": path}
    return verify_at_tree(GitTree(repo, commit, (path,)), loc)


def verify_at_tree(tree: GitTree, loc: dict) -> dict:
    """Verify a locator against an already pinned tree, sharing its verified blob reads."""
    loc = loc if isinstance(loc, dict) else {}
    path, origin, expected, span = (loc.get(key) for key in ("path", "commit", "blob", "digest"))
    first, last = loc.get("startLine"), loc.get("endLine")
    result = {"status": "ok", "commit": tree.commit, "path": path, "expectedBlob": expected, "actualBlob": None}
    if (not isinstance(path, str) or not path or not isinstance(origin, str) or not FULL_COMMIT.fullmatch(origin)
            or not isinstance(expected, str) or not FULL_COMMIT.fullmatch(expected)
            or not isinstance(span, str) or not re.fullmatch(r"[0-9a-f]{64}", span)
            or type(first) is not int or type(last) is not int):
        result["status"] = "invalid_locator"
        return result
    blob = tree.blob_at(loc["path"])
    result["actualBlob"] = blob
    if blob is None:
        result["status"] = "missing_path"
        return result
    if blob != expected:
        result["status"] = "stale_blob"
        return result
    try:
        text = tree.read(path).decode("utf-8").lstrip("\ufeff").replace("\r\n", "\n")
    except UnicodeDecodeError:
        result["status"] = "invalid_locator"
        return result
    lines = text.split("\n")
    if not 1 <= first <= last <= line_count(text):
        result["status"] = "out_of_range"
        return result
    if S.span_digest(lines, first, last) != span:
        result["status"] = "span_mismatch"
    return result


def verify_index(repo: str, index: dict) -> dict:
    """Rebuild from the recorded commit and configuration and compare digests."""
    problems = []
    if index.get("schema") != SCHEMA:
        problems.append("schema")
    if seal(index)["digest"] != index.get("digest"):
        problems.append("digest_does_not_match_content")
    config = index["config"]
    if config.get("extractor") != S.EXTRACTOR_VERSION:
        problems.append("extractor_version_differs")
    rebuilt = build_index(repo, index["commit"], tuple(config["include"]), tuple(config["exclude"]),
                          config["maxBlobBytes"])
    if rebuilt["digest"] != index.get("digest"):
        problems.append("rebuild_differs")
    return {"status": "ok" if not problems else "failed", "problems": problems, "rebuiltDigest": rebuilt["digest"]}


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(prog="repo-index")
    sub = parser.add_subparsers(dest="command", required=True)
    b = sub.add_parser("build")
    b.add_argument("--repo", default=".")
    b.add_argument("--commit", required=True)
    b.add_argument("--include", action="append")
    b.add_argument("--exclude", action="append")
    b.add_argument("--out", required=True)
    v = sub.add_parser("verify")
    v.add_argument("--repo", default=".")
    v.add_argument("--index", required=True)
    args = parser.parse_args(argv)
    try:
        if args.command == "build":
            index = build_index(args.repo, args.commit, tuple(args.include or ("",)),
                                tuple(args.exclude) if args.exclude else DEFAULT_EXCLUDE)
            tmp = f"{args.out}.tmp-{os.getpid()}"
            with open(tmp, "wb") as handle:
                handle.write(canonical_bytes(index))
                handle.flush()
                os.fsync(handle.fileno())
            os.replace(tmp, args.out)
            print(json.dumps({"digest": index["digest"], **index["summary"]}, sort_keys=True))
            return 0
        with open(args.index, "rb") as handle:
            result = verify_index(args.repo, json.load(handle))
        print(json.dumps(result, sort_keys=True))
        return 0 if result["status"] == "ok" else 1
    except SourceError as error:
        print(json.dumps({"status": "refused", "code": error.code, "detail": error.detail}), file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
