#!/usr/bin/env python3
"""#1578: write the route comparison that /federations prints, from the merged document.

    python3 ci/federation_route_comparison.py            # write contracts/v1/federation-route-comparison.json
    python3 ci/federation_route_comparison.py --check    # exit 1 when the committed file differs from the document

The document platform/docs/federation-route-comparison.md stays the only source. This script copies its status
line, its comparison table, the paragraphs around it and its table of enforced cases into JSON, word for word,
with markdown emphasis and code marks removed. It decides nothing and measures nothing. The record sits in
contracts/v1 because the web image copies that folder whole and copies docs/ file by file.
"""
from __future__ import annotations

import hashlib
import json
import re
import sys
from pathlib import Path

PLATFORM = Path(__file__).resolve().parents[1]
DOCUMENT = PLATFORM / "docs/federation-route-comparison.md"
RECORD = PLATFORM / "contracts/v1/federation-route-comparison.json"
TESTS = PLATFORM / "packages/db/tests"
SCHEMA = "gefi.federation-route-comparison.v1"


class DocumentError(ValueError):
    """The document no longer has the shape this script copies."""


def plain(text: str) -> str:
    return text.replace("**", "").replace("`", "").strip()


def cells(line: str) -> list[str]:
    return [plain(cell) for cell in line.strip().strip("|").split("|")]


def section(lines: list[str], heading: str) -> list[str]:
    """The lines under a `## ` heading, up to the next one."""
    try:
        start = lines.index(heading) + 1
    except ValueError as error:
        raise DocumentError(f"heading not found: {heading}") from error
    end = next((index for index in range(start, len(lines)) if lines[index].startswith("## ")), len(lines))
    return lines[start:end]


def split(body: list[str]) -> tuple[list[list[str]], list[str], list[str]]:
    """Table rows (header and rule line dropped), bullet items and paragraphs of one section."""
    table = [cells(line) for line in body if line.startswith("|")]
    bullets = [plain(line[2:]) for line in body if line.startswith("- ")]
    paragraphs = [plain(line) for line in body if line.strip() and not line.startswith(("|", "- "))]
    return (table[:1] + table[2:] if table else []), bullets, paragraphs


def enforced_tests(cell: str, previous: dict | None) -> dict:
    """`file: title…; title` or `the same`. Each title is part of a test title in that file; one ending in … was cut short."""
    if cell == "the same":
        if previous is None:
            raise DocumentError("'the same' has no row above it")
        return {"testFile": previous["testFile"], "tests": previous["tests"], "sameAsAbove": True}
    match = re.fullmatch(r"(\S+\.test\.ts): (.+)", cell)
    if not match:
        raise DocumentError(f"unreadable test cell: {cell}")
    tests = [{"titlePart": title.rstrip("…").strip(), "shortened": title.endswith("…")} for title in match.group(2).split("; ")]
    return {"testFile": match.group(1), "tests": tests, "sameAsAbove": False}


def build(markdown: str) -> dict:
    lines = markdown.split("\n")
    if not lines[0].startswith("# "):
        raise DocumentError("the document has no title")
    status = next((line for line in lines if line.startswith("Status: ")), None)
    if status is None:
        raise DocumentError("the document has no status line")

    table, _, after = split(section(lines, "## Start with the simplest route that answers the question"))
    if len(table) < 2 or table[0][0] != "" or len(table[0]) != 4 or any(len(row) != 4 for row in table):
        raise DocumentError("the comparison table is not one label column and three routes")
    _, supply, payment = split(section(lines, "## What the person proposing a use case has to supply"))
    cases, _, enforced_text = split(section(lines, "## What is enforced, and which test shows it"))
    if not cases or cases[0] != ["Case", "Behaviour", "Test in packages/db/tests"]:
        raise DocumentError("the table of enforced cases changed its columns")
    _, not_shown, _ = split(section(lines, "## What these tests do not show"))

    enforced: list[dict] = []
    for case, behaviour, test in cases[1:]:
        enforced.append({"case": case, "behaviour": behaviour, **enforced_tests(test, enforced[-1] if enforced else None)})
    return {
        "schema": SCHEMA,
        "source": {"document": "platform/docs/federation-route-comparison.md", "sha256": hashlib.sha256(markdown.encode("utf-8")).hexdigest()},
        "title": plain(lines[0][2:]),
        "status": plain(status[len("Status: "):]),
        "routes": table[0][1:],
        "rows": [{"label": row[0], "cells": row[1:]} for row in table[1:]],
        "afterTable": after,
        "supply": supply,
        "payment": payment,
        "enforcedIntro": enforced_text[0],
        "enforcedRetention": enforced_text[1:],
        "enforced": enforced,
        "notShown": not_shown,
    }


def missing_tests(record: dict, tests: Path = TESTS) -> list[str]:
    """Every named title must be part of a test title in the named file. Returns what is not found."""
    missing = []
    for row in record["enforced"]:
        path = tests / row["testFile"]
        source = path.read_text(encoding="utf-8") if path.is_file() else None
        for test in row["tests"]:
            if source is None or not re.search(r"\b(?:it|test)(?:\.\w+)*\(\s*(['\"`])(?:(?!\1).)*?" + re.escape(test["titlePart"]), source):
                missing.append(f"{row['testFile']}: {test['titlePart']}")
    return sorted(set(missing))


def render(record: dict) -> str:
    return json.dumps(record, indent=2, ensure_ascii=False) + "\n"


def main(argv: list[str]) -> int:
    text = render(build(DOCUMENT.read_text(encoding="utf-8")))
    if argv == ["--check"]:
        if not RECORD.is_file() or RECORD.read_text(encoding="utf-8") != text:
            print("contracts/v1/federation-route-comparison.json differs from the document; run ci/federation_route_comparison.py", file=sys.stderr)
            return 1
        return 0
    if argv:
        print(__doc__, file=sys.stderr)
        return 2
    RECORD.write_text(text, encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
