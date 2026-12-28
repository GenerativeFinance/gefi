#!/usr/bin/env python3
"""#1532: count what happened after a lesson, from pseudonymous records kept outside this repository.

    python3 evaluation/learning_follow_up.py RECORDS.json     # print aggregates; exit 2 if a record is invalid

Every rate is a numerator and a denominator. A person who does not come back stays in the follow-up denominator.
A result is not a grade or a credential, and this tool contacts nobody.
"""
from __future__ import annotations

import json
import re
import sys
from collections import Counter
from datetime import date, timedelta
from pathlib import Path

PARTS = ("inputs", "amount", "decision", "limit")
WAIT = timedelta(days=7)
TOP = {"schemaVersion", "origin", "asOf", "lesson", "learners"}
LEARNER = {"learner", "enrolledOn", "attempts", "followUp"}
ATTEMPT = {"case", "on", "parts", "critical", "hint", "second"}
SECOND = {"parts", "reconciled", "reason"}


class RecordError(ValueError):
    pass


def _need(ok: bool, where: str, text: str) -> None:
    if not ok:
        raise RecordError(f"{where}: {text}")


def _date(value: object, at: str) -> date:
    _need(isinstance(value, str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", value) is not None, at, "must be a date such as 2026-12-24")
    try:
        return date.fromisoformat(value)
    except ValueError:
        raise RecordError(f"{at}: is not a calendar date") from None


def _parts(value: object, at: str) -> dict:
    _need(isinstance(value, dict) and set(value) == set(PARTS) and all(type(v) is bool for v in value.values()), at, f"needs true or false for {', '.join(PARTS)}")
    return value


def _attempt(value: object, at: str, as_of: date) -> date:
    _need(isinstance(value, dict) and set(value) == ATTEMPT, at, "must have exactly the record's fields")
    _need(isinstance(value["case"], str) and bool(value["case"].strip()), at, "case is missing")
    _need(type(value["critical"]) is bool and type(value["hint"]) is bool, at, "critical and hint must be true or false")
    first, second = _parts(value["parts"], at), value["second"]
    if second is not None:
        _need(isinstance(second, dict) and set(second) == SECOND, at, "a second score needs parts, reconciled and reason")
        differs = _parts(second["parts"], at) != first
        if differs:
            _parts(second["reconciled"], f"{at}: the scorers differ, so reconciled")
            _need(isinstance(second["reason"], str) and bool(second["reason"].strip()), at, "a reconciled difference needs a reason")
        else:
            _need(second["reconciled"] is None and second["reason"] is None, at, "the scorers agree, so there is nothing to reconcile")
    on = _date(value["on"], f"{at}: on")
    _need(on <= as_of, at, "is after asOf")
    return on


def validate(records: object) -> date:
    _need(isinstance(records, dict) and set(records) == TOP and records["schemaVersion"] == 1, "records", f"must have exactly these fields: {', '.join(sorted(TOP))}")
    _need(records["origin"] in ("synthetic", "participant"), "records", "origin must be synthetic or participant")
    lesson = records["lesson"]
    _need(isinstance(lesson, dict) and set(lesson) == {"id", "version"} and all(isinstance(v, str) and v for v in lesson.values()), "lesson", "needs an id and a version")
    as_of, seen = _date(records["asOf"], "asOf"), set()
    _need(isinstance(records["learners"], list), "learners", "must be a list")
    for index, row in enumerate(records["learners"]):
        at = f"learner {index}"
        _need(isinstance(row, dict) and set(row) == LEARNER, at, "must have exactly the record's fields")
        _need(isinstance(row["learner"], str) and re.fullmatch(r"L-\d{3,}", row["learner"]) is not None, at, "learner must be a pseudonym such as L-001")
        _need(row["learner"] not in seen, at, "is listed twice")
        seen.add(row["learner"])
        previous = _date(row["enrolledOn"], f"{at}: enrolledOn")
        _need(previous <= as_of, at, "enrolled after asOf")
        _need(isinstance(row["attempts"], list), at, "attempts must be a list")
        for number, attempt in enumerate(row["attempts"]):
            on = _attempt(attempt, f"{at}, attempt {number}", as_of)
            _need(on >= previous, f"{at}, attempt {number}", "is out of order")
            previous = on
        if row["followUp"] is not None:
            _need(bool(row["attempts"]), at, "a follow-up needs an earlier attempt")
            on = _attempt(row["followUp"], f"{at}, follow-up", as_of)
            _need(on >= previous + WAIT, at, "a follow-up is at least seven days after the last attempt")
            _need(row["followUp"]["case"] not in {a["case"] for a in row["attempts"]}, at, "the follow-up must use another case")
    return as_of


def rate(numerator: int, denominator: int) -> dict:
    return {"status": "measured" if denominator else "unavailable", "numerator": numerator, "denominator": denominator}


def agreed(attempt: dict) -> dict:
    """The parts that count: the reconciled ones where two scorers differed."""
    second = attempt["second"]
    return second["reconciled"] if second and second["reconciled"] is not None else attempt["parts"]


def passed(attempt: dict) -> bool:
    return all(agreed(attempt).values()) and not attempt["critical"]


def outcome(attempts: list[dict]) -> str:
    """The same rule as the lesson page: a later success never turns earlier help into an independent one."""
    if not attempts:
        return "viewed"
    if not any(map(passed, attempts)):
        return "not_yet"
    return "independent" if passed(attempts[0]) and not attempts[0]["hint"] else "assisted"


def summary(records: object) -> dict:
    as_of = validate(records)
    learners = records["learners"]
    tried = [row for row in learners if row["attempts"]]
    # Due: seven days have passed since the last attempt, whether or not the person came back.
    due = [row for row in tried if as_of >= date.fromisoformat(row["attempts"][-1]["on"]) + WAIT]
    returned = [row for row in due if row["followUp"]]
    marked = [a for row in learners for a in [*row["attempts"], *([row["followUp"]] if row["followUp"] else [])]]
    twice = [a for a in marked if a["second"]]
    outcomes = Counter(outcome(row["attempts"]) for row in learners)
    return {
        "origin": records["origin"], "lesson": records["lesson"], "asOf": records["asOf"],
        "enrolled": len(learners), "attempted": len(tried), "attempts": sum(len(row["attempts"]) for row in learners),
        "outcomes": {name: outcomes[name] for name in ("viewed", "not_yet", "assisted", "independent")},
        "independentCompletion": rate(outcomes["independent"], len(learners)),
        "followUp": {
            "notYetDue": len(tried) - len(due), "didNotReturn": len(due) - len(returned),
            "returned": rate(len(returned), len(due)),
            "independent": rate(sum(passed(row["followUp"]) and not row["followUp"]["hint"] for row in returned), len(due)),
        },
        "secondScorer": {"sampled": rate(len(twice), len(marked)), "agreed": rate(sum(a["second"]["parts"] == a["parts"] for a in twice), len(twice)),
                         "differencesByPart": {part: sum(a["second"]["parts"][part] != a["parts"][part] for a in twice) for part in PARTS}},
    }


def main(argv: list[str]) -> int:
    if len(argv) != 1:
        print(__doc__, file=sys.stderr)
        return 2
    try:
        result = summary(json.loads(Path(argv[0]).read_text(encoding="utf-8")))
    except (OSError, ValueError) as error:
        print(f"Not counted. {error}", file=sys.stderr)
        return 2
    print(json.dumps(result, indent=1))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
