"""Atomic generation store with rollback (#1634).

Layout under a store root, which is local disk only:

    generations/<commit>-<digest12>/   index.json, graph.json, MANIFEST.json (written last)
    tmp/                                generations being written
    CURRENT                             name of the served generation
    HISTORY                             published names, oldest first (append-only)

Publishing a generation takes these steps:

1. Write every file into `tmp/<name>.<pid>` and fsync it.
2. Write `MANIFEST.json`, which holds the SHA-256 of each file, and fsync it.
3. Rename the directory into `generations/`. A rename within one filesystem is atomic.
4. Write `CURRENT.tmp`, fsync it, and `os.replace` it onto `CURRENT`.
5. Append the name to `HISTORY`.

A crash before step 4 leaves `CURRENT` naming the previous generation, which is still complete. A crash between steps
4 and 5 leaves a valid `CURRENT` whose name is missing from `HISTORY`; `recover()` appends it.

`read_current()` checks the manifest against the files before it returns anything. A generation that does not verify
is refused as `generation_corrupt` and is never served.

`rollback()` re-points `CURRENT` to an earlier verified generation by the same atomic replace. It deletes nothing.
"""
from __future__ import annotations

import hashlib
import json
import os
import shutil

from .index import canonical_bytes

STORE_SCHEMA = "gefi.repo-index-store/v1"
FILES = ("index.json", "graph.json")
CRASH_POINTS = ("after_files", "after_manifest", "after_rename", "after_current_tmp", "after_current")


class StoreError(Exception):
    def __init__(self, code: str, detail: str = ""):
        self.code, self.detail = code, detail
        super().__init__(f"{code}: {detail}" if detail else code)


class SimulatedCrash(Exception):
    """Raised at a named crash point by tests; the store must stay consistent."""


def _fsync_dir(path: str):
    fd = os.open(path, os.O_RDONLY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def _write(path: str, data: bytes):
    with open(path, "wb") as handle:
        handle.write(data)
        handle.flush()
        os.fsync(handle.fileno())


class Store:
    def __init__(self, root: str):
        self.root = root
        for sub in ("generations", "tmp"):
            os.makedirs(os.path.join(root, sub), exist_ok=True)

    def path(self, *parts) -> str:
        return os.path.join(self.root, *parts)

    @staticmethod
    def name_of(generation: dict) -> str:
        return f"{generation['commit']}-{generation['index']['digest'][:12]}"

    def publish(self, generation: dict, crash_at: str | None = None) -> str:
        """Write and atomically switch to `generation`. Publishing a name that already exists re-points to it."""
        if crash_at is not None and crash_at not in CRASH_POINTS:
            raise ValueError(crash_at)

        def crash(point):
            if crash_at == point:
                raise SimulatedCrash(point)

        name = self.name_of(generation)
        final = self.path("generations", name)
        if not os.path.isdir(final):
            work = self.path("tmp", f"{name}.{os.getpid()}")
            shutil.rmtree(work, ignore_errors=True)
            os.makedirs(work)
            payload = {"index.json": canonical_bytes(generation["index"]), "graph.json": canonical_bytes(generation["graph"])}
            for file, data in payload.items():
                _write(os.path.join(work, file), data)
            crash("after_files")
            manifest = {"schema": STORE_SCHEMA, "name": name, "commit": generation["commit"],
                        "indexDigest": generation["index"]["digest"], "graphDigest": generation["graph"]["digest"],
                        "stats": generation.get("stats"),
                        "files": {f: hashlib.sha256(d).hexdigest() for f, d in sorted(payload.items())}}
            _write(os.path.join(work, "MANIFEST.json"), canonical_bytes(manifest))
            _fsync_dir(work)
            crash("after_manifest")
            os.rename(work, final)
            _fsync_dir(self.path("generations"))
            crash("after_rename")
        self.verify(name)
        self._point(name, crash)
        crash("after_current")
        self._append_history(name)
        return name

    def _point(self, name: str, crash=lambda point: None):
        tmp = self.path("CURRENT.tmp")
        _write(tmp, (name + "\n").encode())
        crash("after_current_tmp")
        os.replace(tmp, self.path("CURRENT"))
        _fsync_dir(self.root)

    def _append_history(self, name: str):
        history = self.history()
        if not history or history[-1] != name:
            with open(self.path("HISTORY"), "a") as handle:
                handle.write(name + "\n")
                handle.flush()
                os.fsync(handle.fileno())

    def history(self) -> list[str]:
        try:
            with open(self.path("HISTORY")) as handle:
                return [line.strip() for line in handle if line.strip()]
        except FileNotFoundError:
            return []

    def current_name(self) -> str | None:
        try:
            with open(self.path("CURRENT")) as handle:
                return handle.read().strip() or None
        except FileNotFoundError:
            return None

    def verify(self, name: str) -> dict:
        folder = self.path("generations", name)
        try:
            with open(os.path.join(folder, "MANIFEST.json"), "rb") as handle:
                manifest = json.loads(handle.read())
        except (FileNotFoundError, ValueError) as error:
            raise StoreError("generation_corrupt", f"{name}: manifest unreadable ({type(error).__name__})") from error
        if manifest.get("name") != name or sorted(manifest.get("files", {})) != sorted(FILES):
            raise StoreError("generation_corrupt", f"{name}: manifest does not describe this generation")
        for file, digest in manifest["files"].items():
            try:
                with open(os.path.join(folder, file), "rb") as handle:
                    actual = hashlib.sha256(handle.read()).hexdigest()
            except FileNotFoundError as error:
                raise StoreError("generation_corrupt", f"{name}: {file} missing") from error
            if actual != digest:
                raise StoreError("generation_corrupt", f"{name}: {file} digest mismatch")
        return manifest

    def load(self, name: str) -> dict:
        manifest = self.verify(name)
        folder = self.path("generations", name)
        with open(os.path.join(folder, "index.json"), "rb") as handle:
            index = json.loads(handle.read())
        with open(os.path.join(folder, "graph.json"), "rb") as handle:
            graph = json.loads(handle.read())
        if index["digest"] != manifest["indexDigest"] or graph["digest"] != manifest["graphDigest"]:
            raise StoreError("generation_corrupt", f"{name}: content digest differs from manifest")
        return {"commit": manifest["commit"], "index": index, "graph": graph, "stats": manifest.get("stats"), "name": name}

    def read_current(self) -> dict:
        name = self.current_name()
        if name is None:
            raise StoreError("no_current_generation")
        return self.load(name)

    def rollback(self, to: str | None = None) -> str:
        """Point CURRENT at `to`, or at the newest earlier generation in HISTORY that verifies."""
        current = self.current_name()
        if to is None:
            history = self.history()
            last = max((i for i, n in enumerate(history) if n == current), default=None)
            earlier = history[:last] if last is not None else history
            for name in reversed(earlier):
                if name == current:
                    continue
                try:
                    self.verify(name)
                except StoreError:
                    continue
                to = name
                break
            if to is None:
                raise StoreError("no_earlier_generation")
        self.verify(to)
        self._point(to)
        return to

    def recover(self) -> dict:
        """Remove unfinished writes; record a CURRENT missing from HISTORY; report a CURRENT that does not verify
        (it is not changed here: rolling back is an explicit decision)."""
        removed = sorted(os.listdir(self.path("tmp")))
        for entry in removed:
            shutil.rmtree(self.path("tmp", entry), ignore_errors=True)
        if os.path.exists(self.path("CURRENT.tmp")):
            os.remove(self.path("CURRENT.tmp"))
            removed.append("CURRENT.tmp")
        current, status = self.current_name(), "ok"
        if current is None:
            status = "no_current_generation"
        else:
            try:
                self.verify(current)
                self._append_history(current)
            except StoreError:
                status = "current_generation_corrupt"
        return {"status": status, "current": current, "removed": removed}

    def prune(self, keep: int = 3) -> list[str]:
        """Delete verified-or-not generations beyond the newest `keep` in HISTORY, never the current one."""
        current = self.current_name()
        history = self.history()
        keepers = set(history[-keep:] if keep > 0 else []) | {current}  # history[-0:] would keep everything
        removed = []
        for name in sorted(os.listdir(self.path("generations"))):
            if name not in keepers:
                shutil.rmtree(self.path("generations", name))
                removed.append(name)
        return removed
