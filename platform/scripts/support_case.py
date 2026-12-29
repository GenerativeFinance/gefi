#!/usr/bin/env python3
"""Support cases for a pilot (#2334): a redacted diagnostic, and a rehearsal of how cases are handled, on synthetic records.

    python3 scripts/support_case.py diagnose RECORD.json     # print the few fields that may leave the platform, for a person to read
    python3 scripts/support_case.py rehearse BOOK.json       # replay a case book and print the report; exit 2 if the book is invalid

It works offline. It opens no channel, sends nothing, changes no result and grants no access. The lists are in
docs/operations/support-case.json and the rules in docs/operations/support-cases.md.
"""
from __future__ import annotations

import hashlib
import json
import re
import sys
from datetime import datetime
from pathlib import Path

CONTRACT = json.loads((Path(__file__).resolve().parents[1] / "docs/operations/support-case.json").read_text(encoding="utf-8"))
# A run id is a UUID or a SHA-256 digest, and neither says anything about the run.
REFERENCE, COMMIT, DIGEST = re.compile(r"[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|[0-9a-f]{64}"), re.compile(r"[0-9a-f]{40}"), re.compile(r"[0-9a-f]{64}")
NAME, TIME = re.compile(r"[a-z0-9][a-z0-9_-]{0,63}"), re.compile(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,6})?Z")
DIAGNOSTIC = ("schema", "reference", "commit", "modelVersion", "stage", "code", "at", "fieldsLeftOut")
BOOK = {"schema", "synthetic", "people", "organizations", "evidence", "events"}
EVENTS = {
    "report": {"requestKey", "organization", "project", "reporter", "topic", "reference", "detectedAt"},
    "assess": {"case", "by", "severity"},
    "approve": {"case", "by", "textSha256"},
    "deliver": {"case", "by", "purpose", "to", "result"},
    "classify": {"case", "by", "finding", "evidenceSha256"},
    "correct": {"case", "by", "approvedBy", "original", "corrected"},
    "recover": {"case", "by"},
    "resolve": {"case", "by"},
    "confirm": {"case", "reporter"},
    "reopen": {"case", "reporter"},
}
PURPOSES = ("acknowledgement", "update", "resolution", "escalation")
RESULTS = ("confirmed", "failed", "unknown")


class CaseError(ValueError):
    pass


def need(ok: bool, where: str, text: str) -> None:
    if not ok:
        raise CaseError(f"{where}: {text}")


def match(pattern: re.Pattern, value: object) -> bool:
    return isinstance(value, str) and pattern.fullmatch(value) is not None


def instant(value: object, where: str) -> datetime:
    need(match(TIME, value), where, "must be a UTC time such as 2026-12-28T09:00:00Z")
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        raise CaseError(f"{where}: is not a real time") from None


def digest(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()


def diagnose(record: object) -> dict:
    """The fields that may be shown to support. Each value has a fixed shape or comes from a fixed list; anything else is never copied.

    `record` is a run as the API returns it, or a failed operation. The person who asks for help reads the result and decides."""
    need(isinstance(record, dict), "record", "must be an object")
    used = set()

    def pick(names: tuple, ok, otherwise=None):
        name = next((n for n in names if n in record), None)
        if name is None or record[name] is None:
            return None
        if ok(record[name]):
            used.add(name)
            return record[name]
        return otherwise

    def time(value: object) -> bool:
        try:
            return instant(value, "at") is not None
        except CaseError:
            return False

    found = {"schema": "gefi.support-diagnostic/v1", "reference": pick(("runId", "requestId"), lambda v: match(REFERENCE, v)), "commit": pick(("commit",), lambda v: match(COMMIT, v)),
             "modelVersion": pick(("modelVersionId", "modelVersion"), lambda v: isinstance(v, str) and v in CONTRACT["modelVersions"], "other"),
             "stage": pick(("stage",), lambda v: isinstance(v, str) and v in CONTRACT["stages"], "other"),
             "code": pick(("error", "reason"), lambda v: isinstance(v, str) and v in CONTRACT["codes"], "other"), "at": pick(("at", "createdAt"), time)}
    # A count, not the names: a field name can be private too.
    return {**found, "fieldsLeftOut": len(record) - len(used)}


def validate(book: object) -> dict:
    need(isinstance(book, dict) and set(book) == BOOK, "book", f"needs exactly {', '.join(sorted(BOOK))}")
    need(book["schema"] == "gefi.support-case-book/v1" and book["synthetic"] is True, "book", "must be a synthetic gefi.support-case-book/v1")
    for name, person in book["people"].items():
        need(match(NAME, name) and set(person) == {"role", "topics", "away"} and person["role"] in ("primary", "backup", "approver"), f"person {name}", "needs a role, topics and away")
        need(set(person["topics"]) <= set(CONTRACT["topics"]), f"person {name}", "has an unknown topic")
        need("security" not in person["topics"] or person["topics"] == ["security"], f"person {name}", "handles security reports, so no ordinary support")
        for start, end in person["away"]:
            need(instant(start, name) < instant(end, name), f"person {name}", "is away for no time")
    for name, org in book["organizations"].items():
        need(match(NAME, name) and set(org) == {"projects", "members"}, f"organization {name}", "needs projects and members")
        need(all(match(REFERENCE, r) for refs in org["projects"].values() for r in refs), f"organization {name}", "references must be opaque ids")
        for member in org["members"].values():
            need(set(member) == {"projects", "endedAt"} and set(member["projects"]) <= set(org["projects"]), f"organization {name}", "has an invalid member")
    need(all(match(REFERENCE, k) and match(DIGEST, v) for k, v in book["evidence"].items()), "evidence", "must map references to SHA-256 digests")
    seen, last = set(), None
    for index, event in enumerate(book["events"]):
        where = f"event {index}"
        need(isinstance(event, dict) and event.get("kind") in EVENTS, where, "has an unknown kind")
        # No event has a field for text, so nobody's words can be stored or forwarded.
        need(set(event) == {"id", "kind", "at"} | EVENTS[event["kind"]], where, "has a missing or unknown field")
        need(match(NAME, event["id"]) and event["id"] not in seen, where, "needs an id of its own")
        seen.add(event["id"])
        when = instant(event["at"], where)
        need(last is None or last <= when, where, "is earlier than the one before it")
        last = when
        if event["kind"] == "report":
            need(event["topic"] in CONTRACT["topics"], where, "has an unknown topic")
            need(event["reference"] is None or match(REFERENCE, event["reference"]), where, "reference must be an opaque id")
            need(match(NAME, event["requestKey"]), where, "requestKey must be an identifier")
            if event["detectedAt"] is not None:
                need(instant(event["detectedAt"], where) <= when, where, "was detected after it was reported")
        for field, allowed in (("severity", CONTRACT["severities"]), ("finding", CONTRACT["findings"]), ("purpose", PURPOSES), ("result", RESULTS)):
            need(field not in event or event[field] in allowed, where, f"{field} must be one of {', '.join(allowed)}")
    return book


def draft(case: dict) -> dict:
    """The update a person may send. It has fixed sentences and holds no figure, name or reference."""
    text = CONTRACT["messages"]["resolved" if case["resolvedAt"] else case["finding"] or ("reopened" if case["reopened"] else "received")]
    return {"text": text, "textSha256": digest(text), "status": "approved" if digest(text) in case["approved"] else "needs_a_persons_approval"}


def replay(book: dict) -> tuple[list[dict], list[dict]]:
    """Every case, and the answer to every event. A refused event changes nothing."""
    cases: dict[str, dict] = {}
    requests: dict[tuple, tuple] = {}

    def available(name: str, at: datetime) -> bool:
        return name in book["people"] and not any(instant(a, name) <= at < instant(b, name) for a, b in book["people"][name]["away"])

    def assign(topic: str, at: datetime) -> str | None:
        for role in ("primary", "backup"):
            for name, person in sorted(book["people"].items()):
                if person["role"] == role and topic in person["topics"] and available(name, at):
                    return name
        return None

    def active(org: str, user: str, at: datetime) -> dict | None:
        member = book["organizations"].get(org, {}).get("members", {}).get(user)
        return member if member and (member["endedAt"] is None or at < instant(member["endedAt"], user)) else None

    def report(e: dict, at: datetime) -> dict:
        member = active(e["organization"], e["reporter"], at)
        # One answer for everything a person may not see: another organisation's reference reads like one that never existed.
        if member is None or e["project"] not in member["projects"]:
            return {"refused": "not_available"}
        if e["reference"] is not None and e["reference"] not in book["organizations"][e["organization"]]["projects"][e["project"]]:
            return {"refused": "not_available"}
        content = (e["project"], e["reporter"], e["topic"], e["reference"], e["detectedAt"])
        key = (e["organization"], e["requestKey"])
        if key in requests:
            return {"case": requests[key][1], "repeat": True} if requests[key][0] == content else {"refused": "request_key_reused"}
        same = next((c["id"] for c in cases.values() if e["reference"] is not None and c["resolvedAt"] is None and (c["organization"], c["project"], c["reference"], c["topic"]) == (e["organization"], e["project"], e["reference"], e["topic"])), None)
        if same:
            requests[key] = (content, same)
            cases[same]["reporters"] = sorted({*cases[same]["reporters"], e["reporter"]})
            return {"case": same, "repeat": True}
        name = f"case-{len(cases) + 1}"
        requests[key] = (content, name)
        cases[name] = {"id": name, "organization": e["organization"], "project": e["project"], "reference": e["reference"], "topic": e["topic"], "route": CONTRACT["topics"][e["topic"]],
                       "reporters": [e["reporter"]], "owner": assign(e["topic"], at), "severity": None, "detectedAt": e["detectedAt"], "reportedAt": e["at"], "acknowledgedAt": None,
                       "updatedAt": None, "escalatedAt": None, "escalatedTo": None, "finding": None, "correction": None, "recoveredAt": None, "resolvedAt": None, "confirmedAt": None,
                       "reopened": 0, "approved": set(), "undelivered": {}}
        return {"case": name, "repeat": False}

    def act(e: dict, at: datetime) -> dict:
        case = cases.get(e["case"])
        if case is None:
            return {"refused": "not_available"}
        kind = e["kind"]
        if kind in ("confirm", "reopen"):
            member = active(case["organization"], e["reporter"], at)
            if member is None or case["project"] not in member["projects"] or e["reporter"] not in case["reporters"]:
                return {"refused": "not_available"}
            if case["resolvedAt"] is None or (kind == "confirm" and case["confirmedAt"]):
                return {"refused": "not_resolved" if case["resolvedAt"] is None else "already_confirmed"}
            if kind == "confirm":
                case["confirmedAt"] = e["at"]
            else:
                case.update(resolvedAt=None, confirmedAt=None, recoveredAt=None, finding=None, correction=None, approved=set(), reopened=case["reopened"] + 1, owner=assign(case["topic"], at))
            return {"case": case["id"]}
        if not available(e["by"], at) or (kind != "approve" and case["topic"] not in book["people"][e["by"]]["topics"]):
            return {"refused": "person_not_available"}
        if case["resolvedAt"] is not None and kind not in ("approve", "deliver"):
            return {"refused": "already_resolved"}
        if kind == "assess":
            case.update(severity=e["severity"], owner=e["by"])
        elif kind == "approve":
            if book["people"][e["by"]]["role"] != "approver":
                return {"refused": "not_an_approver"}
            if e["textSha256"] != draft(case)["textSha256"]:
                return {"refused": "other_text"}
            case["approved"].add(e["textSha256"])
        elif kind == "deliver":
            purpose = e["purpose"]
            if purpose == "escalation":
                if e["to"] not in book["people"] or e["to"] == e["by"]:
                    return {"refused": "unknown_recipient"}
            else:
                if e["to"] not in case["reporters"] or active(case["organization"], e["to"], at) is None:
                    return {"refused": "recipient_has_no_access"}
                if draft(case)["status"] != "approved":
                    return {"refused": "not_approved"}
                if (purpose == "resolution") != (case["resolvedAt"] is not None):
                    return {"refused": "wrong_purpose"}
            if e["result"] != "confirmed":
                case["undelivered"][purpose] = e["result"]
                return {"case": case["id"], "delivered": False}
            case["undelivered"].pop(purpose, None)
            if purpose == "escalation":
                case.update(escalatedAt=e["at"], escalatedTo=e["to"])
            elif purpose == "acknowledgement":
                case["acknowledgedAt"] = case["acknowledgedAt"] or e["at"]
            case["updatedAt"] = e["at"] if purpose != "escalation" else case["updatedAt"]
            return {"case": case["id"], "delivered": True}
        elif kind == "classify":
            if case["reference"] not in book["evidence"] or e["evidenceSha256"] != book["evidence"][case["reference"]]:
                return {"refused": "evidence_changed_or_missing"}
            case.update(finding=e["finding"], correction=None)
        elif kind == "correct":
            if case["finding"] not in ("product_defect", "input_withdrawn"):
                return {"refused": "nothing_to_correct"}
            approver = book["people"].get(e["approvedBy"])
            if e["original"] != case["reference"] or e["corrected"] == e["original"] or e["corrected"] not in book["organizations"][case["organization"]]["projects"][case["project"]]:
                return {"refused": "not_linked_to_the_original"}
            if approver is None or approver["role"] != "approver" or e["approvedBy"] == e["by"]:
                return {"refused": "needs_a_second_person"}
            case["correction"] = {"original": e["original"], "corrected": e["corrected"], "approvedBy": e["approvedBy"]}
        elif kind == "recover":
            case["recoveredAt"] = e["at"]
        elif kind == "resolve":
            if case["topic"] == "calculation" and case["finding"] in (None, "inconclusive"):
                return {"refused": "no_finding"}
            if case["finding"] == "product_defect" and case["correction"] is None:
                return {"refused": "correction_missing"}
            if case["topic"] not in ("calculation", "commercial", "privacy") and case["recoveredAt"] is None:
                return {"refused": "not_recovered"}
            case["resolvedAt"] = e["at"]
        return {"case": case["id"]}

    answers = []
    for event in book["events"]:
        at = instant(event["at"], event["id"])
        answers.append({"event": event["id"], **(report(event, at) if event["kind"] == "report" else act(event, at))})
    return list(cases.values()), answers


def attention(case: dict) -> list[str]:
    """What a person has to look at. Silence is never read as success."""
    out = [f"{purpose}_{'not_delivered' if result == 'failed' else 'delivery_unknown'}" for purpose, result in case["undelivered"].items()]
    out += ["nobody_available"] if case["owner"] is None and case["resolvedAt"] is None else []
    out += ["not_acknowledged"] if case["acknowledgedAt"] is None else []
    out += ["no_severity"] if case["severity"] is None else []
    out += ["resolved_but_not_confirmed"] if case["resolvedAt"] and not case["confirmedAt"] else []
    return sorted(out)


def referral(case: dict, record: object = None) -> dict:
    """What another track receives: the route and the diagnostic. Nobody's words, names or organisation go with it."""
    found = diagnose(record or {})
    return {"case": case["id"], "route": case["route"], "reference": case["reference"], **{key: found[key] for key in ("commit", "modelVersion", "stage", "code", "at")}}


def rehearse(book: object) -> dict:
    b = validate(book)
    cases, answers = replay(b)

    def minutes(case: dict, start: str, end: str) -> float | None:
        return None if case[start] is None or case[end] is None else round((instant(case[end], end) - instant(case[start], start)).total_seconds() / 60, 1)

    rows = []
    for case in cases:
        rows.append({key: value for key, value in case.items() if key not in ("approved", "undelivered", "organization", "project", "reporters")} | {
            "state": "confirmed" if case["confirmedAt"] else "resolved" if case["resolvedAt"] else "open", "attention": attention(case), "draft": draft(case),
            "referral": None if case["route"] == "support" else referral(case), "next": "#1556" if case["finding"] == "product_defect" else CONTRACT["dataRightsGuide"] if case["finding"] == "input_withdrawn" else None,
            "minutes": {"toReport": minutes(case, "detectedAt", "reportedAt"), "toAcknowledge": minutes(case, "reportedAt", "acknowledgedAt"),
                        "toRecover": minutes(case, "reportedAt", "recoveredAt"), "toConfirm": minutes(case, "reportedAt", "confirmedAt")}})
    return {"schema": "gefi.support-rehearsal/v1", "synthetic": True, "cases": rows, "answers": answers, "accessGranted": False, "sent": False}


def main(argv: list[str]) -> int:
    if len(argv) != 2 or argv[0] not in ("diagnose", "rehearse"):
        print(__doc__, file=sys.stderr)
        return 2
    try:
        value = json.loads(Path(argv[1]).read_text(encoding="utf-8"))
        print(json.dumps(diagnose(value) if argv[0] == "diagnose" else rehearse(value), indent=1))
    except (CaseError, json.JSONDecodeError, OSError) as error:
        print(f"refused: {error}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
