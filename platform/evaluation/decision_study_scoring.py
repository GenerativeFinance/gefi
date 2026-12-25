#!/usr/bin/env python3
"""#1531: score decision-study attempts by the rules in docs/research/decision-study-protocol.md.

    python3 evaluation/decision_study_scoring.py ATTEMPTS.json     # print aggregates; exit 2 if a record is invalid

Every rate is a numerator and a denominator. A zero denominator is "unavailable", never 0. The output holds no
session or participant id. Participant records are read from outside this repository; tests use synthetic ones.
"""
from __future__ import annotations

import json
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

TASKS = ("bounded-cash", "stale-draft", "interrupted-launch", "old-review", "redacted-export")
ROLES = ("analyst", "reviewer")
VARIANTS = ("a", "b")
ASSISTANCE = ("A0", "A1", "A2", "A3")
UNASSISTED = {"A0", "A1"}
OUTCOMES = ("correct", "incorrect", "abandoned", "not_run")
CRITICAL = ("wrong_version_approval", "unintended_disclosure", "destructive_overwrite", "duplicate_accepted_launch", "wrong_financial_decision")
MAX_TASKS = 4
FIELDS = {"session", "origin", "round", "role", "task", "variant", "revision", "outcome", "assistance", "claimedComplete",
          "interruptions", "recoveries", "filesGenerated", "filesMatched", "confidence", "criticalErrors", "reason"}


class StudyError(ValueError):
    pass


def _need(ok: bool, where: str, text: str) -> None:
    if not ok:
        raise StudyError(f"{where}: {text}")


def _count(value: object) -> bool:
    return type(value) is int and value >= 0


def validate(attempts: object) -> list[dict]:
    _need(isinstance(attempts, list), "attempts", "must be a list")
    seen: set[tuple] = set()
    sessions: dict[str, list[dict]] = defaultdict(list)
    for index, a in enumerate(attempts):
        at = f"attempt {index}"
        _need(isinstance(a, dict) and set(a) == FIELDS, at, "must have exactly the protocol's fields")
        _need(isinstance(a["session"], str) and re.fullmatch(r"S-\d{3}", a["session"]) is not None, at, "session must be a pseudonym such as S-001")
        for field, allowed in (("origin", ("synthetic", "participant")), ("role", ROLES), ("task", TASKS), ("variant", VARIANTS), ("outcome", OUTCOMES)):
            _need(isinstance(a[field], str) and a[field] in allowed, at, f"unknown {field}")
        _need(type(a["round"]) is int and a["round"] in (1, 2), at, "round must be 1 or 2")
        _need(isinstance(a["revision"], str) and re.fullmatch(r"[0-9a-f]{40}", a["revision"]) is not None, at, "revision must be a full commit id")
        for field in ("interruptions", "recoveries", "filesGenerated", "filesMatched"):
            _need(_count(a[field]), at, f"{field} must be a whole number of 0 or more")
        _need(a["recoveries"] <= a["interruptions"], at, "more recoveries than interruptions")
        _need(a["filesMatched"] <= a["filesGenerated"], at, "more matching files than generated files")
        _need(type(a["claimedComplete"]) is bool, at, "claimedComplete must be true or false")
        errors = a["criticalErrors"]
        _need(isinstance(errors, list) and all(isinstance(e, str) and e in CRITICAL for e in errors) and len(set(errors)) == len(errors), at, "unknown or repeated critical error")
        if a["outcome"] == "not_run":
            _need(isinstance(a["reason"], str) and bool(a["reason"].strip()), at, "a task that was not run needs a reason")
            _need(a["assistance"] is None and a["confidence"] is None and not a["claimedComplete"] and not errors
                  and not any(a[f] for f in ("interruptions", "filesGenerated")), at, "a task that was not run has no observations")
        else:
            _need(a["assistance"] in ASSISTANCE, at, "assistance must be A0 to A3")
            _need(a["confidence"] is None or (type(a["confidence"]) is int and 1 <= a["confidence"] <= 5), at, "confidence must be 1 to 5, or null if not given")
            _need(a["outcome"] != "correct" or not errors, at, "an attempt with a critical error is not correct")
            _need(a["outcome"] != "abandoned" or (not a["claimedComplete"] and a["confidence"] is None), at, "an abandoned attempt claims nothing and has no answer to rate")
        key = (a["session"], a["task"])
        _need(key not in seen, at, "the session already has this task")
        seen.add(key)
        sessions[a["session"]].append(a)
    for name, rows in sessions.items():
        _need(sum(r["outcome"] != "not_run" for r in rows) <= MAX_TASKS, name, f"more than {MAX_TASKS} tasks in one session")
        for field in ("role", "round", "origin", "revision"):
            _need(len({r[field] for r in rows}) == 1, name, f"one session has one {field}")
    _need(len({a["origin"] for a in attempts}) <= 1, "attempts", "synthetic and participant records cannot be scored together")
    return attempts


def rate(numerator: int, denominator: int) -> dict:
    if denominator == 0:
        return {"status": "unavailable", "numerator": numerator, "denominator": 0}
    return {"status": "measured", "numerator": numerator, "denominator": denominator}


def measures(rows: list[dict]) -> dict:
    """All rows given are eligible: the task was offered and started. Abandoned and assisted attempts stay in."""
    claimed = [r for r in rows if r["claimedComplete"]]
    rated = [r for r in rows if r["confidence"] is not None]
    return {
        "correctUnassisted": rate(sum(r["outcome"] == "correct" and r["assistance"] in UNASSISTED for r in rows), len(rows)),
        "falseCompletion": rate(sum(r["outcome"] != "correct" for r in claimed), len(claimed)),
        "recovery": rate(sum(r["recoveries"] for r in rows), sum(r["interruptions"] for r in rows)),
        "matchedFiles": rate(sum(r["filesMatched"] for r in rows), sum(r["filesGenerated"] for r in rows)),
        "confidentlyWrong": rate(sum(r["outcome"] == "incorrect" and r["confidence"] >= 4 for r in rated), len(rated)),
    }


def balanced(rows: list[dict]) -> bool | None:
    """Whether variants a and b were used about equally. None when nothing was started."""
    counts = Counter(r["variant"] for r in rows)
    return abs(counts["a"] - counts["b"]) <= 1 if rows else None


def score(attempts: object) -> dict:
    records = validate(attempts)
    tasks = {}
    for task in TASKS:
        offered = [r for r in records if r["task"] == task]
        started = [r for r in offered if r["outcome"] != "not_run"]
        # A stop stays in the totals even after a clean retest; the decision owner reads the retest and lifts it.
        errors = Counter(e for r in started for e in r["criticalErrors"])
        cells = {str(n): {role: [r for r in started if r["round"] == n and r["role"] == role] for role in ROLES} for n in (1, 2)}
        tasks[task] = {
            "status": "stopped" if errors else "tested" if started else "untested",
            "notRun": dict(sorted(Counter(r["reason"].strip() for r in offered if r["outcome"] == "not_run").items())),
            "offered": len(offered),
            "criticalErrors": dict(sorted(errors.items())),
            # Per round and role, as the rates are: a balanced total can hide one variant per role.
            "variantsBalanced": {n: {role: balanced(rows) for role, rows in roles.items()} for n, roles in cells.items()},
            "byRound": {n: {role: measures(rows) for role, rows in roles.items()} for n, roles in cells.items()},
        }
    return {
        "origin": records[0]["origin"] if records else None,
        "revisions": sorted({r["revision"] for r in records}),
        "tasks": tasks,
        "decision": None,
        "decisionNote": "The named decision owner records revise, hold or proceed. This tool does not.",
    }


def main(argv: list[str]) -> int:
    if len(argv) != 1:
        print(__doc__, file=sys.stderr)
        return 2
    try:
        result = score(json.loads(Path(argv[0]).read_text(encoding="utf-8")))
    except (OSError, ValueError) as error:
        print(f"Not scored. {error}", file=sys.stderr)
        return 2
    print(json.dumps(result, indent=1))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
