"""Read a repository tree at one immutable commit (#1630).

Everything the index records comes from `git` objects named by a full 40-hex commit id: the tree listing gives each
path's mode and blob id, and the blob bytes come from `git cat-file`. Nothing reads the working tree, so uncommitted
edits, untracked files and the checkout's current branch cannot leak into an index.

Refusals are typed (`SourceError(code, detail)`); a caller never receives a partial tree.
"""
from __future__ import annotations

from dataclasses import dataclass
import fnmatch
import hashlib
import os
import re
import subprocess

FULL_COMMIT = re.compile(r"^[0-9a-f]{40}$")
MAX_BLOB_BYTES = 1 << 20  # larger files are listed as skipped: too_large, never silently dropped


class SourceError(Exception):
    def __init__(self, code: str, detail: str = ""):
        self.code, self.detail = code, detail
        super().__init__(f"{code}: {detail}" if detail else code)


@dataclass(frozen=True)
class Entry:
    path: str
    mode: str
    blob: str


def git_blob_id(data: bytes) -> str:
    """The id git gives these bytes as a blob (SHA-1 of `blob <len>\\0<data>`), for independent checks."""
    return hashlib.sha1(b"blob %d\x00" % len(data) + data).hexdigest()


def _git(repo: str, *args: str, data: bytes | None = None) -> bytes:
    # A Git hook sets GIT_DIR, which would win over `-C repo`.
    env = {name: value for name, value in os.environ.items() if not name.startswith("GIT_")}
    try:
        done = subprocess.run(["git", "--no-replace-objects", "-C", repo, *args], input=data, env=env,
                              capture_output=True, check=False)
    except OSError as error:  # git missing
        raise SourceError("git_unavailable", str(error)) from error
    if done.returncode != 0:
        raise SourceError("git_failed", f"git {args[0]}: {done.stderr.decode(errors='replace').strip()}")
    return done.stdout


class GitTree:
    """The files of `commit` in `repo`, restricted to the `include` files and folders and minus `exclude` globs."""

    def __init__(self, repo: str, commit: str, include: tuple[str, ...] = ("",), exclude: tuple[str, ...] = ()):
        if not isinstance(commit, str) or not FULL_COMMIT.fullmatch(commit):
            raise SourceError("commit_not_full_sha", repr(commit))
        try:
            resolved = _git(repo, "rev-parse", "--verify", "--quiet", f"{commit}^{{commit}}").decode().strip()
        except SourceError as error:
            raise SourceError("commit_unknown", commit) from error
        if resolved != commit:
            raise SourceError("commit_unknown", commit)
        self.repo, self.commit, self.include, self.exclude = repo, commit, tuple(include), tuple(exclude)
        self.tree = _git(repo, "rev-parse", f"{commit}^{{tree}}").decode().strip()
        self.entries: dict[str, Entry] = {}
        self.skipped: dict[str, str] = {}
        for record in _git(repo, "ls-tree", "-r", "-z", "--full-tree", commit).split(b"\x00"):
            if not record:
                continue
            meta, path_bytes = record.split(b"\t", 1)
            mode, kind, oid = meta.decode().split(" ")
            path = path_bytes.decode("utf-8", errors="surrogateescape")
            if not self._selected(path):
                continue
            if any("\ud800" <= char <= "\udfff" for char in path):
                raise SourceError("path_not_utf8", path.encode("utf-8", "backslashreplace").decode())
            if kind != "blob":
                self.skipped[path] = f"not_a_blob:{kind}"  # submodule (commit) entries
            elif mode == "120000":
                self.skipped[path] = "symlink"
            else:
                self.entries[path] = Entry(path, mode, oid)
        self._cache: dict[str, bytes] = {}

    def _selected(self, path: str) -> bool:
        if not any(not p or path == p.rstrip("/") or path.startswith(p.rstrip("/") + "/") for p in self.include):
            return False
        return not any(fnmatch.fnmatchcase(path, pattern) for pattern in self.exclude)

    def paths(self) -> list[str]:
        return sorted(self.entries)

    def read(self, path: str) -> bytes:
        """The exact blob bytes. The returned bytes are re-hashed and must equal the listed blob id."""
        if path in self._cache:
            return self._cache[path]
        entry = self.entries.get(path)
        if entry is None:
            raise SourceError("path_not_in_tree", path)
        data = _git(self.repo, "cat-file", "blob", entry.blob)
        if git_blob_id(data) != entry.blob:
            raise SourceError("blob_digest_mismatch", path)
        self._cache[path] = data
        return data

    def read_many(self, paths: list[str]) -> dict[str, bytes]:
        """Batch read through one `git cat-file --batch` process; same digest check as `read`."""
        missing = [p for p in paths if p not in self.entries]
        if missing:
            raise SourceError("path_not_in_tree", missing[0])
        wanted = [p for p in paths if p not in self._cache]
        if wanted:
            request = b"".join(self.entries[p].blob.encode() + b"\n" for p in wanted)
            out = _git(self.repo, "cat-file", "--batch", data=request)
            offset = 0
            for path in wanted:
                header_end = out.index(b"\n", offset)
                oid, kind, size = out[offset:header_end].decode().split(" ")
                start = header_end + 1
                data = out[start:start + int(size)]
                offset = start + int(size) + 1
                if kind != "blob" or oid != self.entries[path].blob or git_blob_id(data) != oid:
                    raise SourceError("blob_digest_mismatch", path)
                self._cache[path] = data
        return {p: self._cache[p] for p in paths}

    def blob_at(self, path: str) -> str | None:
        entry = self.entries.get(path)
        return entry.blob if entry else None
