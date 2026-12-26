#!/usr/bin/env python3
"""#1531, #1532: check a supplied register of product studies or learning content before anything uses it.

    python3 evaluation/content_register.py                                   # what is still missing
    python3 evaluation/content_register.py REGISTER.json [--previous OLD.json]  # exit 2 and the reason if refused

No register is in this repository. The owner supplies each one; this file never fills in a study, lesson or lab.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from collections import Counter
from pathlib import Path

PLATFORM = Path(__file__).resolve().parents[1]
CATALOGUE = PLATFORM / "packages/schemas/src/domain/catalogue.v1.json"
REGISTERS = PLATFORM / "docs/research/registers"
# The counts that #1531 and #1532 state. A register with another count is a change for the owner, not for this check.
COUNTS = {"studies": {"P0": 10, "P1": 9, "P2": 5}, "learning": {"common_lesson": 12, "specialist_lab": 29}}
GROUP = {"studies": "priority", "learning": "type"}
STUDY_IDS = [f"PD{n:02d}" for n in range(1, 25)]
TOP = {"schemaVersion", "kind", "origin", "revision", "previousSha256", "source", "entries"}
SOURCE = {"title", "locator", "sha256", "rights", "suppliedBy", "receivedOn"}
STUDY = {"id", "priority", "hypothesis", "task", "fixture", "dependency", "passRule", "criticalError", "decisionOwner", "status", "reason"}
CONTENT = {"id", "type", "title", "objective", "modelFamilies", "prerequisites", "environment", "reviewer", "status", "release", "runLink"}
RELEASE = {"version", "approvedBy", "approvedRevision"}


class RegisterError(ValueError):
    pass


def _need(ok: bool, where: str, text: str) -> None:
    if not ok:
        raise RegisterError(f"{where}: {text}")


def _text(value: object) -> bool:
    return isinstance(value, str) and bool(value.strip())


def _one_of(value: object, allowed) -> bool:
    return isinstance(value, str) and value in allowed


def digest(register: dict) -> str:
    """SHA-256 of the register's content, so spacing and key order do not change it."""
    return hashlib.sha256(json.dumps(register, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()).hexdigest()


def families() -> set[str]:
    return {model["family"] for model in json.loads(CATALOGUE.read_text(encoding="utf-8"))}


def _study(entry: dict, at: str) -> None:
    for field in STUDY - {"id", "priority", "status", "reason"}:
        _need(_text(entry[field]), at, f"{field} is missing")
    _need(_one_of(entry["status"], ("untested", "tested")), at, "status must be untested or tested")
    if entry["status"] == "untested":
        _need(_text(entry["reason"]), at, "an untested study needs a reason")
    else:
        _need(entry["reason"] is None, at, "a tested study has no reason for being untested")


def _content(entry: dict, at: str, known: set[str]) -> None:
    for field in ("title", "objective", "environment"):
        _need(_text(entry[field]), at, f"{field} is missing")
    for field in ("modelFamilies", "prerequisites"):
        value = entry[field]
        _need(isinstance(value, list) and all(_text(item) for item in value) and len(set(value)) == len(value), at, f"{field} must be a list without repeats")
    unknown = sorted(set(entry["modelFamilies"]) - known)
    _need(not unknown, at, f"not a catalogue model family: {', '.join(unknown)}")
    _need(entry["type"] != "specialist_lab" or bool(entry["modelFamilies"]), at, "a specialist lab names its model families")
    _need(_one_of(entry["status"], ("proposed", "released", "withdrawn")), at, "status must be proposed, released or withdrawn")
    release = entry["release"]
    if entry["status"] == "proposed":
        _need(release is None and entry["runLink"] is None, at, "proposed content has no release and no run link")
        return
    _need(isinstance(release, dict) and set(release) == RELEASE and all(_text(value) for value in release.values()), at, f"{entry['status']} content needs its release record")
    _need(re.fullmatch(r"\d+\.\d+\.\d+", release["version"]) is not None, at, "a release version looks like 1.0.0")
    _need(re.fullmatch(r"[0-9a-f]{40}", release["approvedRevision"]) is not None, at, "approvedRevision must be a full commit id")
    _need(_text(entry["reviewer"]) and release["approvedBy"] == entry["reviewer"], at, "the named reviewer approves a release")
    if entry["status"] == "withdrawn":
        _need(entry["runLink"] is None, at, "withdrawn content has no run link")
    else:
        _need(entry["runLink"] is None or (_text(entry["runLink"]) and re.fullmatch(r"/[a-z0-9/-]+", entry["runLink"]) is not None), at, "runLink must be a path on this site, or null")


def _prerequisites(entries: list[dict]) -> None:
    """Every prerequisite is in the register, and none leads back to its own lesson."""
    needs = {entry["id"]: entry["prerequisites"] for entry in entries}
    for name, before in needs.items():
        missing = sorted(set(before) - set(needs))
        _need(not missing, name, f"unknown prerequisite: {', '.join(missing)}")
    while needs:
        ready = [name for name, before in needs.items() if not set(before) & set(needs)]
        _need(bool(ready), ", ".join(sorted(needs)), "prerequisites form a loop")
        for name in ready:
            del needs[name]


def _follows(register: dict, previous: dict) -> None:
    """Nothing disappears between revisions, and released content changes only with a new version."""
    _need(register["kind"] == previous["kind"] and register["origin"] == previous["origin"], "register", "the previous register is of another kind or origin")
    _need(register["revision"] == previous["revision"] + 1, "register", f"the revision after {previous['revision']} is {previous['revision'] + 1}")
    _need(register["previousSha256"] == digest(previous), "register", "previousSha256 is not the digest of the previous register")
    now = {entry["id"]: entry for entry in register["entries"]}
    for old in previous["entries"]:
        new = now.get(old["id"])
        _need(new is not None, old["id"], "is in the previous register; withdraw it, do not remove it")
        if register["kind"] == "studies":
            _need(old["status"] == "untested" or new["status"] == "tested", old["id"], "a tested study cannot become untested")
        elif old["release"] is not None:
            _need(new["release"] is not None, old["id"], "released content cannot become proposed; withdraw it")
            _need(old["status"] != "withdrawn" or new["status"] == "withdrawn" or new["release"] != old["release"], old["id"], "a withdrawn version cannot return; release a new one")
            fixed = CONTENT - {"status", "runLink"}
            if new["release"]["version"] == old["release"]["version"]:
                _need(all(new[field] == old[field] for field in fixed), old["id"], "released content changed without a new version")
            else:
                order = [tuple(map(int, entry["release"]["version"].split("."))) for entry in (old, new)]
                _need(order[1] > order[0], old["id"], "a new release version must be higher")


def check(register: object, previous: object = None) -> dict:
    """The register's digest and counts. Raises RegisterError with the first problem."""
    _need(isinstance(register, dict) and set(register) == TOP, "register", f"must have exactly these fields: {', '.join(sorted(TOP))}")
    _need(register["schemaVersion"] == 1 and type(register["schemaVersion"]) is int, "register", "schemaVersion must be 1")
    kind = register["kind"]
    _need(_one_of(kind, COUNTS), "register", "kind must be studies or learning")
    _need(_one_of(register["origin"], ("synthetic", "authoritative")), "register", "origin must be synthetic or authoritative")
    _need(type(register["revision"]) is int and register["revision"] >= 1, "register", "revision must be a whole number from 1")
    source = register["source"]
    _need(isinstance(source, dict) and set(source) == SOURCE and all(_text(value) for value in source.values()), "source", f"needs {', '.join(sorted(SOURCE))}")
    _need(re.fullmatch(r"[0-9a-f]{64}", source["sha256"]) is not None, "source", "sha256 must be the digest of the supplied file")
    _need(re.fullmatch(r"\d{4}-\d{2}-\d{2}", source["receivedOn"]) is not None, "source", "receivedOn must be a date")

    entries, fields, known = register["entries"], STUDY if kind == "studies" else CONTENT, families()
    _need(isinstance(entries, list), "entries", "must be a list")
    seen: set[str] = set()
    for index, entry in enumerate(entries):
        at = str(entry.get("id") or f"entry {index}") if isinstance(entry, dict) else f"entry {index}"
        _need(isinstance(entry, dict) and set(entry) == fields and _text(entry["id"]), at, "must have exactly the register's fields")
        _need(entry["id"] not in seen, at, "is listed twice")
        seen.add(entry["id"])
        _need(_one_of(entry[GROUP[kind]], COUNTS[kind]), at, f"unknown {GROUP[kind]}")
        if kind == "studies":
            _study(entry, at)
        else:
            _content(entry, at, known)
    counts = Counter(entry[GROUP[kind]] for entry in entries)
    _need(counts == COUNTS[kind], "entries", f"expected {COUNTS[kind]}, found {dict(sorted(counts.items()))}")
    if kind == "studies":
        _need(sorted(seen) == STUDY_IDS, "entries", "study ids must be PD01 to PD24")
    else:
        _prerequisites(entries)

    if previous is None:
        _need(register["revision"] == 1 and register["previousSha256"] is None, "register", "a later revision needs --previous")
    else:
        _need(isinstance(previous, dict) and set(previous) == TOP and type(previous["revision"]) is int, "previous", "is not a register")
        _follows(register, previous)
    return {"kind": kind, "origin": register["origin"], "revision": register["revision"], "sha256": digest(register),
            "groups": dict(sorted(counts.items())), "status": dict(sorted(Counter(entry["status"] for entry in entries).items()))}


def missing(directory: Path = REGISTERS) -> dict:
    """What the owner still has to supply. A synthetic file never fills a gap."""
    state = {}
    for kind, groups in COUNTS.items():
        path = directory / f"{kind}.json"
        if not path.is_file():
            state[kind] = {"state": "source register missing", "needed": groups}
            continue
        register = json.loads(path.read_text(encoding="utf-8"))
        # Earlier revisions are kept beside the current one: studies.1.json, studies.2.json.
        older = directory / f"{kind}.{register['revision'] - 1}.json" if isinstance(register, dict) and type(register.get("revision")) is int and register["revision"] > 1 else None
        result = check(register, json.loads(older.read_text(encoding="utf-8")) if older else None)
        _need(result["origin"] == "authoritative", str(path.name), "is synthetic and cannot stand in for the owner's register")
        state[kind] = {"state": "supplied", **result}
    return state


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("register", nargs="?", type=Path)
    parser.add_argument("--previous", type=Path)
    options = parser.parse_args(argv)
    if options.previous and not options.register:
        parser.error("--previous needs a register")
    try:
        read = lambda path: json.loads(path.read_text(encoding="utf-8")) if path else None  # noqa: E731
        result = check(read(options.register), read(options.previous)) if options.register else missing()
    except (OSError, ValueError) as error:
        print(f"Refused. {error}", file=sys.stderr)
        return 2
    print(json.dumps(result, indent=1))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
