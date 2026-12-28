#!/usr/bin/env python3
"""Say which commercial actions of the first pilot are still held, and by whose decision (#2329).

    python3 scripts/pilot_readiness.py --as-of 2026-12-28 [--record FILE] [--checklist FILE]
    python3 scripts/pilot_readiness.py --claims

It reads a readiness record, which stays in the private store, and compares it with the decision register and the gate reviews
in this repository. It opens no network connection and changes no record, setting or service. It never approves anything: its best
answer is that every needed decision is recorded. docs/operations/pilot-readiness.md explains it. It needs jsonschema.
"""
import argparse
import json
import re
import sys
from datetime import date
from pathlib import Path

import jsonschema

PLATFORM = Path(__file__).resolve().parents[1]
PLAN = "docs/commercial/pilot-readiness-plan.json"
SCHEMA = "docs/commercial/pilot-readiness.schema.json"
REGISTER = "docs/architecture/decisions.md"
GATE_REVIEWS = "docs/security/gate-reviews"
STATEMENT = "This lists decisions and gaps. It approves nothing and starts nothing."
EMPTY = {"schema": "gefi.pilot-readiness.v1", "revision": 1, "terms": {}, "marketplace_hold_start": None, "decisions": []}
OUTSTANDING = re.compile(r"(counsel|legal) review is outstanding|template review is `not_run`", re.IGNORECASE)


class ReadinessError(ValueError):
    """The record cannot be used."""


def read_text(path):
    return (PLATFORM / path).read_text(encoding="utf-8")


def register_rows(text):
    return {match[1]: match[0] for match in re.finditer(r"^\| \[(\d{4}-\d+[a-z]?)\]\(.*$", text, re.MULTILINE)}


def gate_says_go(folder=PLATFORM / GATE_REVIEWS):
    return any(path.read_text(encoding="utf-8").split("\n", 1)[0].strip() == "decision: go" for path in sorted(Path(folder).glob("*.md")))


def check(record, plan, as_of):
    error = next(iter(sorted(jsonschema.Draft202012Validator(json.loads(read_text(SCHEMA))).iter_errors(record), key=lambda e: list(map(str, e.absolute_path)))), None)
    if error:
        # The value itself may be private, so the message names only the place.
        raise ReadinessError(f"record: {'/'.join(map(str, error.absolute_path)) or 'top level'} does not fit the schema ({error.validator})")
    if "\\n" in json.dumps(record):
        raise ReadinessError("record: a value holds a line break")
    subjects = {row["id"]: set(row["reviewers"]) for row in plan["conditions"]} | {row["id"]: {row["approver"]} for row in plan["actions"]}
    ids, revisions = set(), set()
    for row in record["decisions"]:
        if row["reviewer"] not in subjects.get(row["subject"], ()):
            raise ReadinessError(f"{row['id']}: {row['reviewer']} does not decide {row['subject']}")
        key = (row["subject"], row["reviewer"], row["revision"])
        if row["id"] in ids or key in revisions:
            raise ReadinessError(f"{row['id']}: repeated id or revision")
        ids.add(row["id"])
        revisions.add(key)
        try:
            days = {name: date.fromisoformat(row[name]) for name in ("decided_on", "effective_from", "expires_on") if name in row}
        except ValueError:
            raise ReadinessError(f"{row['id']}: not a calendar date") from None
        if days["decided_on"] > as_of:
            raise ReadinessError(f"{row['id']}: decided after the date of this check")
        if "expires_on" in days and days["expires_on"] <= days.get("effective_from", days["decided_on"]):
            raise ReadinessError(f"{row['id']}: it ends before it starts")


def why_not(record, subject, reviewer, action, fields, as_of):
    """Every reason why this reviewer's decision does not cover this action today. Empty means that it does."""
    rows = [row for row in record["decisions"] if (row["subject"], row["reviewer"]) == (subject, reviewer)]
    if not rows:
        return ["unknown"]
    # A row without a scope, such as a refusal, speaks for every action.
    covering = [row for row in rows if action in row.get("scope", [action])]
    if not covering:
        return ["not_for_this_action"]
    row = max(covering, key=lambda r: r["revision"])
    if row["state"] != "approved":
        return [row["state"]]
    reasons = []
    if date.fromisoformat(row["expires_on"]) <= as_of:
        reasons.append("expired")
    if date.fromisoformat(row["effective_from"]) > as_of:
        reasons.append("not_yet_effective")
    for field in fields:
        if field not in record["terms"]:
            reasons.append(f"term_missing:{field}")
        elif row["terms"].get(field) != record["terms"][field]:
            reasons.append(f"changed_after_review:{field}" if field in row["terms"] else f"not_reviewed:{field}")
    return reasons


def evaluate(record, as_of, plan=None, register=None, gate_go=None):
    plan = plan or json.loads(read_text(PLAN))
    rows = register_rows(read_text(REGISTER) if register is None else register)
    gate_go = gate_says_go() if gate_go is None else gate_go
    check(record, plan, as_of)
    conditions = {row["id"]: row for row in plan["conditions"]}
    actions = []
    for action in plan["actions"]:
        gaps, fields = [], sorted({field for name in action["needs"] for field in conditions[name]["terms"]})
        for name in action["needs"]:
            need = conditions[name]
            for reviewer in need["reviewers"]:
                reasons = why_not(record, name, reviewer, action["id"], need["terms"], as_of)
                if reviewer == "counsel" and not reasons:
                    # The register is the index of decisions. A record that says more than the register waits for it.
                    reasons = [f"register_says_review_outstanding:{key}" for key in need["register"] if key not in rows or OUTSTANDING.search(rows[key])]
                if name == "security-gate" and not gate_go:
                    reasons.append("no_gate_record_says_go")
                if reasons:
                    gaps.append({"subject": name, "reviewer": reviewer, "reasons": reasons})
        reasons = why_not(record, action["id"], action["approver"], action["id"], fields, as_of)
        if record["terms"].get("data_class") not in action["data_class"]:
            reasons.append("data_class_not_allowed" if "data_class" in record["terms"] else "term_missing:data_class")
        if reasons:
            gaps.append({"subject": action["id"], "reviewer": action["approver"], "reasons": reasons})
        actions.append({"id": action["id"], "title": action["title"], "state": "held" if gaps else "all_decisions_recorded", "gaps": gaps})
    start = record["marketplace_hold_start"]
    try:
        begun = date.fromisoformat(start) if start else None
    except ValueError:
        raise ReadinessError("marketplace_hold_start: not a calendar date") from None
    # The hold starts on the owner's date. 29 February ends on 1 March.
    ends = None if begun is None else date(begun.year + 1, 3, 1) if (begun.month, begun.day) == (2, 29) else begun.replace(year=begun.year + 1)
    return {"schema": "gefi.pilot-readiness-result.v1", "statement": STATEMENT, "authorizes": False, "as_of": as_of.isoformat(), "record_revision": record["revision"], "actions": actions,
            "marketplace": {"open": False, "hold_ends_on": ends and ends.isoformat(), "note": "The owner decides after that date. It never opens by itself." if ends else "The owner has not dated the hold, so no end is computed."}}


WHY = {"unknown": "no decision is recorded", "pending": "the decision is pending", "refused": "it was refused", "expired": "the decision has expired", "not_yet_effective": "the decision does not apply yet",
       "not_for_this_action": "the decision covers other actions only", "data_class_not_allowed": "this class of data is not allowed here", "no_gate_record_says_go": "no gate review record says go"}


def explain(reason, plan):
    name, _, detail = reason.partition(":")
    term = plan["terms"].get(detail, detail)
    term = term[:1].lower() + term[1:]
    return WHY.get(name) or {"term_missing": f"not stated: {term}", "changed_after_review": f"changed after the review: {term}", "not_reviewed": f"the reviewer did not see: {term}",
                             "register_says_review_outstanding": f"decision register row {detail} says that the review is outstanding"}[name]


def checklist(result, plan=None):
    """For the owner and counsel. It names each decision that is needed and holds no value from the record."""
    plan = plan or json.loads(read_text(PLAN))
    conditions = {row["id"]: row for row in plan["conditions"]}
    lines = ["# Pilot readiness checklist", "", STATEMENT, "", f"As of {result['as_of']}.", "", "| Action | State |", "|---|---|"]
    lines += [f"| {row['title']} | {'held' if row['gaps'] else 'every decision is recorded; a person still has to act'} |" for row in result["actions"]]
    wanted = {}
    for row in result["actions"]:
        for gap in row["gaps"]:
            if gap["subject"] in conditions:
                entry = wanted.setdefault((gap["reviewer"], gap["subject"]), {"actions": [], "reasons": []})
                entry["actions"].append(row["title"])
                entry["reasons"] += [reason for reason in gap["reasons"] if reason not in entry["reasons"]]
    for reviewer in ("owner", "counsel", "external security reviewer"):
        mine = [(conditions[subject], entry) for (who, subject), entry in wanted.items() if who == reviewer]
        if mine:
            lines += ["", f"## {reviewer[0].upper()}{reviewer[1:]}", ""]
        for need, entry in mine:
            sources = ", ".join([f"#{number}" for number in need["issues"]] + [f"register row {key}" for key in need["register"]])
            lines += [f"- [ ] **{need['title']}.** {need['ask']} ({sources})", f"  - Holds: {', '.join(entry['actions'])}", f"  - Now: {'; '.join(explain(reason, plan) for reason in entry['reasons'])}"]
    own = [(row, gap) for row in result["actions"] for gap in row["gaps"] if gap["subject"] == row["id"]]
    if own:
        lines += ["", "## The owner's decision for each action", ""] + [f"- [ ] {row['title']}: {'; '.join(explain(reason, plan) for reason in gap['reasons'])}" for row, gap in own]
    lines += ["", "## Marketplace", "", "Closed. " + (f"The hold ends on {result['marketplace']['hold_ends_on']}. " if result["marketplace"]["hold_ends_on"] else "") + result["marketplace"]["note"]]
    return "\n".join(lines) + "\n"


INLINE = re.compile(r"</?(?:b|strong|em|i|span|a|Link|SiteIcon)\b[^<>]*>")


def sentences(text, path):
    """Plain sentences of a page or document. A tag that starts a new block also ends a sentence."""
    if path.endswith((".tsx", ".ts")):
        text = re.sub(r"/\*.*?\*/|^[ \t]*//[^\n]*", "", text, flags=re.DOTALL | re.MULTILINE)
        text = re.sub(r"<[^<>]*>", "\n\n", INLINE.sub("", text.replace('{" "}', " ")))
        text = re.sub(r"\",?\n", "\n\n", text)
    text = re.sub(r"\n(?=\s*(?:[-*#|]|\d+\.)\s?)|\|", "\n\n", text)
    return [re.sub(r"[\s*`]+", " ", part).strip() for part in re.split(r"\n\s*\n|(?<=[.!?])\s+", text) if part.strip()]


def claims(read=read_text, plan=None):
    """Sentences on the public pages and in the partner documents that disagree with a recorded decision."""
    rules = (plan or json.loads(read_text(PLAN)))["claims"]
    found = []
    for path in rules["files"]:
        for text in sentences(read(path), path):
            for rule in rules["rules"]:
                if re.search(rule["pattern"], text, re.IGNORECASE) and not (rule.get("unless") and re.search(rule["unless"], text, re.IGNORECASE)):
                    found.append({"file": path, "rule": rule["id"], "level": rule["level"], "register": rule["register"], "says": rule["says"], "text": text[:200]})
    return found


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--record", type=Path, help="a readiness record; without it nothing is decided")
    parser.add_argument("--as-of", type=date.fromisoformat, help="the date to judge expiry against")
    parser.add_argument("--checklist", type=Path, help="write the checklist here, as a new file")
    parser.add_argument("--claims", action="store_true", help="compare the public pages and partner documents with the decisions")
    args = parser.parse_args(argv)
    if args.claims:
        found = claims()
        print(json.dumps(found, indent=1, ensure_ascii=False))
        return 1 if any(row["level"] == "conflict" for row in found) else 0
    if args.as_of is None:
        parser.error("--as-of is required")
    try:
        result = evaluate(json.loads(args.record.read_text(encoding="utf-8")) if args.record else EMPTY, args.as_of)
        if args.checklist:
            with args.checklist.open("x", encoding="utf-8") as file:
                file.write(checklist(result))
    except (ReadinessError, json.JSONDecodeError, OSError) as error:
        print(f"pilot_readiness: {error}", file=sys.stderr)
        return 2
    print(json.dumps(result, indent=1, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
