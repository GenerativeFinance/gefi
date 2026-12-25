#!/usr/bin/env python3
"""#1290: lint design sources against the one claim-phrase list (ci/claim-phrases.json).

    python3 ci/design_claims.py                 # lint platform/docs/design/**; exit 1 on a new match or stale exception
    python3 ci/design_claims.py PATH...         # lint the given files or folders instead
    python3 ci/design_claims.py --stdin         # lint text from standard input (a Claude Design prompt or export)

Rules, as #1290 states them:
- Every entry with scope "design" or "both" applies. An entry's `unless` pattern, matched against 120
  characters either side of the hit on the same line, marks a negation or bounded statement.
- The only exceptions are listed lines in ci/design-claims-exceptions.json, keyed by file and the
  SHA-256 of the stripped line, each with a reason. The list can only shrink: an exception whose line
  no longer matches is reported as stale and fails, and test_design_claims.py pins the total.
  Exceptions are allowed only in the folders the file names; a new board folder has none.
- A percentage or currency amount is a traced figure, not a match, only when the whole table cell that
  holds it is listed for that board. A generated data file under platform/docs/design/g11-workbench/data/
  lists them as {"board": <file>, "cells": [<cell text>, ...]}, and its SHA-256 must be recorded in that
  folder's DIGESTS.sha256 and still match. A number alone traces nothing: "33.7% (100/297)" on one board
  does not excuse "33.7% uplift", or the same cell on another board. --stdin traces nothing. The same
  figure phrases inside the data files are the record itself, not a board claim.
- A design-tree line that starts a "Must not show" or "Must not appear" list, and the wrapped
  continuation lines of that list, quote prohibited phrases and are not claims. --stdin still
  reports the same quotations, because prompt text is checked by hand.
- Prompt text quotes the banned phrases in its "Must not appear" list. --stdin reports those quotations
  like any other match; such prompts stay checked by hand (#1259, #1260, #1261), and a match in a
  prompt is not evidence that the rendered board shows it, nor is a manual pass evidence that it does not.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from dataclasses import dataclass
from pathlib import Path

PLATFORM = Path(__file__).resolve().parents[1]
PHRASES = PLATFORM / "ci/claim-phrases.json"
EXCEPTIONS = PLATFORM / "ci/design-claims-exceptions.json"
DESIGN = PLATFORM / "docs/design"
TRACED_DATA = DESIGN / "g11-workbench/data"
WINDOW = 120
TEXT_SUFFIXES = {".md", ".json", ".txt", ".csv", ".yml", ".yaml"}
FIGURE_PHRASES = {"percentage-design", "price"}
# A prohibition list names the phrases a board must not show. Those quotations are not claims.
PROHIBITION = re.compile(r"^\s*(?:[-*]\s*)?Must not (?:show|appear)\b", re.I)


@dataclass(frozen=True)
class Phrase:
    id: str
    category: str
    pattern: re.Pattern
    unless: re.Pattern | None


@dataclass(frozen=True)
class Hit:
    file: str
    line: int
    phrase: str
    match: str
    digest: str


def load_phrases(path: Path = PHRASES) -> list[Phrase]:
    entries = json.loads(path.read_text(encoding="utf-8"))["phrases"]
    out = []
    for entry in entries:
        if entry["scope"] not in ("design", "both"):
            continue
        flags = re.IGNORECASE if "i" in entry["flags"] else 0
        unless = re.compile(entry["unless"], flags) if entry.get("unless") else None
        out.append(Phrase(entry["id"], entry["category"], re.compile(entry["pattern"], flags), unless))
    return out


def line_digest(line: str) -> str:
    return hashlib.sha256(line.strip().encode("utf-8")).hexdigest()


def traced_cells(folder: Path = TRACED_DATA) -> dict[str, set[str]]:
    """Board file -> table cells its digest-recorded data file lists; a mismatched digest traces nothing."""
    manifest = folder / "DIGESTS.sha256"
    if not manifest.is_file():
        return {}
    cells: dict[str, set[str]] = {}
    for raw in manifest.read_text(encoding="utf-8").splitlines():
        if not raw.strip() or raw.startswith("#"):
            continue
        recorded, name = raw.split(maxsplit=1)
        data = folder / name.strip()
        if not data.is_file() or hashlib.sha256(data.read_bytes()).hexdigest() != recorded:
            continue
        listed = json.loads(data.read_text(encoding="utf-8"))
        if isinstance(listed, dict) and isinstance(listed.get("cells"), list):
            cells.setdefault(listed["board"], set()).update(listed["cells"])
    return cells


def table_cell(line: str, start: int) -> str | None:
    """The whole markdown table cell around a position, or None outside a table row."""
    row = line.strip()
    if not (row.startswith("|") and row.endswith("|")):
        return None
    left, right = line.rfind("|", 0, start), line.find("|", start)
    return line[left + 1:right].strip() if left >= 0 and right >= 0 else None


def scan_text(text: str, file: str, phrases: list[Phrase], traced: dict[str, set[str]] | None = None,
              skip_prohibitions: bool = False) -> list[Hit]:
    hits = []
    cells = (traced or {}).get(file, set())
    in_prohibition = False
    for number, line in enumerate(text.splitlines(), start=1):
        if skip_prohibitions and PROHIBITION.search(line):
            in_prohibition = True
            continue
        if in_prohibition:
            # Wrapped markdown continuations of a "Must not show" item stay part of that list.
            if line.strip() and not re.match(r"^\s*(?:[-*]|#)", line):
                continue
            in_prohibition = False
        for phrase in phrases:
            for m in phrase.pattern.finditer(line):
                around = line[max(0, m.start() - WINDOW): m.end() + WINDOW]
                if phrase.unless and phrase.unless.search(around):
                    continue
                if phrase.id in FIGURE_PHRASES and (
                        table_cell(line, m.start()) in cells
                        or file.startswith("docs/design/g11-workbench/data/")):
                    continue
                hits.append(Hit(file, number, phrase.id, m.group(0), line_digest(line)))
    return hits


def design_files(paths: list[Path]) -> list[Path]:
    files = []
    for path in paths:
        if path.is_dir():
            files.extend(p for p in sorted(path.rglob("*")) if p.is_file() and p.suffix in TEXT_SUFFIXES and p.name != "DIGESTS.sha256")
        elif path.is_file():
            files.append(path)
    return files


def load_exceptions(path: Path = EXCEPTIONS) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def check(paths: list[Path], phrases: list[Phrase], exceptions: dict, traced: dict[str, set[str]]) -> tuple[list[Hit], list[dict]]:
    """Return (new hits not covered by an exception, stale exceptions that no longer match)."""
    texts = {p.resolve().relative_to(PLATFORM).as_posix(): p.read_text(encoding="utf-8") for p in design_files(paths)}
    return check_texts(texts, phrases, exceptions, traced)


def check_texts(texts: dict[str, str], phrases: list[Phrase], exceptions: dict, traced: dict[str, set[str]]) -> tuple[list[Hit], list[dict]]:
    """check() over {path relative to platform/: text}."""
    allowed_folders = tuple(exceptions["folders"])
    index = {(e["file"], e["sha256"]): e for e in exceptions["lines"]}
    used: set[tuple[str, str, str]] = set()
    new = []
    for rel, text in texts.items():
        for hit in scan_text(text, rel, phrases, traced, skip_prohibitions=True):
            entry = index.get((rel, hit.digest))
            if entry and hit.phrase in entry["phrases"] and rel.startswith(allowed_folders):
                used.add((rel, hit.digest, hit.phrase))
            else:
                new.append(hit)
    stale = []
    for entry in exceptions["lines"]:
        if entry["file"] not in texts:
            continue
        missing = [p for p in entry["phrases"] if (entry["file"], entry["sha256"], p) not in used]
        if missing:
            stale.append({**entry, "phrases": missing})
    return new, stale


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("paths", nargs="*", type=Path, help="files or folders; default platform/docs/design")
    parser.add_argument("--stdin", action="store_true", help="lint text from standard input; no exceptions apply")
    args = parser.parse_args(argv)
    phrases = load_phrases()
    if args.stdin:
        hits = scan_text(sys.stdin.read(), "<stdin>", phrases)
        for h in hits:
            print(f"<stdin>:{h.line}: [{h.phrase}] {h.match!r}")
        if hits:
            print(f"{len(hits)} claim phrase(s). A prompt that quotes its must-not-show list is checked by hand (#1290); "
                  "this output is not a compliance result.")
        return 1 if hits else 0
    new, stale = check(args.paths or [DESIGN], phrases, load_exceptions(), traced_cells())
    for h in new:
        print(f"{h.file}:{h.line}: [{h.phrase}] {h.match!r}")
    for e in stale:
        print(f"STALE exception {e['file']} {e['sha256'][:12]} {e['phrases']}: the line no longer matches; remove it")
    print(f"{len(new)} new claim phrase(s); {len(stale)} stale exception(s)")
    return 1 if new or stale else 0


if __name__ == "__main__":
    sys.exit(main())
