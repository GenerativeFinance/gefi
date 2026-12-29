#!/usr/bin/env python3
"""#2330: the term of one fixed-fee pilot, its private invoice references and the access people really have, on synthetic records.

    python3 evaluation/pilot_term_reference.py CASE.json 2027-02-01T09:00:00Z     # print the operator report; exit 2 if refused

A reference to test a later implementation against. It changes no access, contacts no payment provider and deletes nothing. The rules
and what the owner still has to confirm are in docs/commercial/pilot-term-contract.md. No amount is accepted: a fee, an invoice and a
receipt are references into the private store.
"""
from __future__ import annotations

import hashlib
import json
import re
import sys
from datetime import datetime
from pathlib import Path

CASE = {"organization", "revisions", "history", "invoices", "dataPermissions", "withdrawals", "snapshot"}
REVISION = {"agreement", "revision", "organization", "deployment", "workflow", "projects", "permissions", "approverRoles", "startsAt", "endsAt", "exportUntil", "dataClass", "fee"}
CHANGE = {"id", "sequence", "revision", "kind", "at", "by"}
PAYMENT = {"id", "revision", "kind", "at", "by", "invoice", "reference"}
PERMISSION = {"id", "revision", "from", "to", "gateReview", "by"}
SNAPSHOT = {"takenAt", "users", "projects", "memberships", "projectGrants", "jobs"}
ROWS = {"users": {"id", "disabledAt"}, "projects": {"id", "organizationId", "archivedAt"}, "memberships": {"organizationId", "userId", "role", "removedAt"},
        "projectGrants": {"id", "organizationId", "projectId", "userId", "permissions", "revokedAt", "expiresAt"},
        "jobs": {"id", "organizationId", "projectId", "startedAt", "state"}}
# A revision's state after each change. Time alone can end a term. Nothing but a new, approved revision can lengthen one.
NEXT = {None: {"drafted": "draft"}, "draft": {"approved": "approved", "withdrawn": "ended"}, "approved": {"activated": "active", "withdrawn": "ended"},
        "active": {"paused": "paused", "ended": "ended"}, "paused": {"resumed": "active", "ended": "ended"}, "ended": {}, "superseded": {}}
PAYMENTS = ("invoiced", "corrected", "received", "disputed", "settled", "confirmed")
DATA = ("fictional", "invented_by_partner", "confidential_financial")
HISTORY = {"runs:read", "evidence:read", "models:read", "replay:read"}
PRIVATE, NAME = re.compile(r"private:[A-Z]{1,4}-[0-9]{3,8}"), re.compile(r"[A-Za-z0-9][A-Za-z0-9:_./-]{0,99}")


class TermError(ValueError):
    pass


def _need(ok: bool, where: str, text: str) -> None:
    if not ok:
        raise TermError(f"{where}: {text}")


def _fields(value: object, fields: set, where: str) -> dict:
    _need(isinstance(value, dict) and set(value) == fields, where, f"needs exactly {', '.join(sorted(fields))}")
    return value


def _names(row: dict, fields: tuple, where: str) -> None:
    for field in fields:
        _need(isinstance(row[field], str) and NAME.fullmatch(row[field]) is not None, where, f"{field} must be an identifier")


def _private(value: object, where: str) -> None:
    _need(isinstance(value, str) and PRIVATE.fullmatch(value) is not None, where, "must be a private reference such as private:F-001")


def _list(value: object, where: str) -> list:
    _need(isinstance(value, list) and value != [] and all(isinstance(item, str) and NAME.fullmatch(item) for item in value) and len(set(value)) == len(value), where, "must be a list of different names")
    return value


def instant(value: object, where: str) -> datetime:
    _need(isinstance(value, str) and re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,6})?Z", value) is not None, where, "must be a UTC time such as 2027-01-04T09:00:00Z")
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        raise TermError(f"{where}: is not a real time") from None


def digest(value: object) -> str:
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()).hexdigest()


def once(rows: object, fields: set, where: str) -> list[dict]:
    """Each row once. The same id with the same content is a repeated delivery. With other content it is refused."""
    _need(isinstance(rows, list), where, "must be a list")
    kept: dict[str, dict] = {}
    for index, row in enumerate(rows):
        _names(_fields(row, fields, f"{where} {index}"), ("id",), f"{where} {index}")
        _need(kept.setdefault(row["id"], row) == row, row["id"], "was delivered twice with different content")
    return list(kept.values())


def validate(case: object) -> dict:
    """Checks a case and returns it with repeats removed and the history in order."""
    c = _fields(case, CASE, "case")
    _names(c, ("organization",), "case")
    _need(isinstance(c["revisions"], list) and c["revisions"] != [], "revisions", "must be a list of at least one revision")
    for index, r in enumerate(c["revisions"], 1):
        where = f"revision {index}"
        _fields(r, REVISION, where)
        _need(type(r["revision"]) is int and r["revision"] == index, where, "revisions count from 1")
        _need(r["organization"] == c["organization"], where, "belongs to another organization")
        _names(r, ("deployment",), where)
        _need(r["workflow"] == "venture_round_pack", where, "names a workflow that is not in the pilot")
        for field in ("projects", "permissions", "approverRoles"):
            _list(r[field], f"{where} {field}")
        _private(r["agreement"], f"{where} agreement")
        _private(r["fee"], f"{where} fee")
        _need(r["agreement"] == c["revisions"][0]["agreement"], where, "belongs to another agreement")
        _need(r["dataClass"] in DATA, where, f"dataClass must be one of {', '.join(DATA)}")
        _need(instant(r["startsAt"], where) < instant(r["endsAt"], where) <= instant(r["exportUntil"], where), where, "must start before it ends, and the export window cannot close first")
    numbers = range(1, len(c["revisions"]) + 1)
    history = sorted(once(c["history"], CHANGE, "history"), key=lambda e: e["sequence"] if type(e["sequence"]) is int else -1)
    _need([e["sequence"] for e in history] == list(range(1, len(history) + 1)), "history", "a change is missing or numbered twice")
    _need(all(instant(a["at"], a["id"]) <= instant(b["at"], b["id"]) for a, b in zip(history, history[1:])), "history", "a later change has an earlier time")
    invoices = once(c["invoices"], PAYMENT, "invoices")
    permissions = once(c["dataPermissions"], PERMISSION, "dataPermissions")
    for row in (*history, *invoices, *permissions):
        _need(type(row["revision"]) is int and row["revision"] in numbers, row["id"], "names a revision that does not exist")
        _names(row, ("by",), row["id"])
    for row in invoices:
        instant(row["at"], row["id"])
        _need(row["kind"] in PAYMENTS, row["id"], "has an unknown kind")
        _private(row["invoice"], f"{row['id']} invoice")
        _need(row["kind"] not in ("invoiced", "corrected", "received") or row["reference"] is not None, row["id"], "needs a private reference")
        if row["reference"] is not None:
            _private(row["reference"], f"{row['id']} reference")
    for row in permissions:
        _need(instant(row["from"], row["id"]) < instant(row["to"], row["id"]), row["id"], "ends before it starts")
        _names(row, ("gateReview",), row["id"])
    for row in c["withdrawals"] if isinstance(c["withdrawals"], list) else [None]:
        instant(_fields(row, {"grant", "at"}, "withdrawal")["at"], "withdrawal")
        _names(row, ("grant",), "withdrawal")
    s = _fields(c["snapshot"], SNAPSHOT, "snapshot")
    instant(s["takenAt"], "snapshot takenAt")
    for table, fields in ROWS.items():
        _need(isinstance(s[table], list), table, "must be a list")
        for row in s[table]:
            _fields(row, fields, table)
            for field in ("disabledAt", "archivedAt", "removedAt", "revokedAt", "expiresAt", "startedAt"):
                if row.get(field) is not None:
                    instant(row[field], f"{table} {field}")
    return {**c, "history": history, "invoices": invoices, "dataPermissions": permissions}


def states(case: dict, at: datetime) -> dict[int, dict]:
    """The recorded state of every revision at `at`, with the periods in which it was active."""
    found = {r["revision"]: {"state": None, "periods": []} for r in case["revisions"]}

    def close(number: int, when: datetime) -> None:
        if found[number]["periods"] and found[number]["periods"][-1][1] is None:
            found[number]["periods"][-1][1] = when

    for e in case["history"]:
        when, number = instant(e["at"], e["id"]), e["revision"]
        if when > at:
            break
        row, term = found[number], case["revisions"][number - 1]
        _need(e["kind"] in NEXT[row["state"]], e["id"], f"{e['kind']} cannot follow {row['state'] or 'nothing'}")
        _need(e["kind"] != "approved" or e["by"] == "owner", e["id"], "only the owner approves a term")
        if e["kind"] in ("activated", "resumed"):
            _need(when < instant(term["endsAt"], "endsAt"), e["id"], "the term has already ended")
        if e["kind"] == "activated":
            for other, earlier in found.items():
                _need(other <= number or earlier["state"] not in ("active", "paused", "superseded"), e["id"], "a newer revision is already in force")
                if other < number and earlier["state"] not in (None, "ended"):
                    close(other, when)
                    earlier["state"] = "superseded"
        row["state"] = NEXT[row["state"]][e["kind"]]
        if row["state"] == "active":
            row["periods"].append([when, None])
        else:
            close(number, when)
    for number, row in found.items():
        term = case["revisions"][number - 1]
        starts, ends = instant(term["startsAt"], "startsAt"), instant(term["endsAt"], "endsAt")
        row["periods"] = [(max(a, starts), min(b or ends, ends)) for a, b in row["periods"] if max(a, starts) < min(b or ends, ends)]
        if at >= ends and row["state"] in ("active", "paused"):
            row["state"] = "ended"
    return found


def current(case: dict, at: datetime) -> tuple[dict | None, dict]:
    """The one revision that governs access at `at`: the newest that was ever activated."""
    all_states = states(case, at)
    activated = {e["revision"] for e in case["history"] if e["kind"] == "activated" and instant(e["at"], e["id"]) <= at}
    number = max(activated, default=None)
    return (case["revisions"][number - 1] if number else None), all_states


def access(case: dict, at: datetime) -> str:
    """none, not_started, open, paused, export_only or closed. No payment and no usage is read here."""
    term, found = current(case, at)
    if term is None:
        return "none"
    state = found[term["revision"]]["state"]
    if state == "ended":
        return "export_only" if at < instant(term["exportUntil"], "exportUntil") else "closed"
    if at < instant(term["startsAt"], "startsAt"):
        return "not_started"
    return "open" if state == "active" else "paused"


def data_permitted(case: dict, at: datetime) -> bool:
    """Whether real figures may be used. Only a permission of its own, for this revision and with a gate review, says so."""
    term, _ = current(case, at)
    return term is not None and term["dataClass"] == "confidential_financial" and access(case, at) == "open" and any(
        p["revision"] == term["revision"] and instant(p["from"], p["id"]) <= at < instant(p["to"], p["id"]) for p in case["dataPermissions"])


def allowed(case: dict, step: str, at: datetime, started: datetime | None = None) -> bool:
    """start_run, finish_run (a run that began at `started`), read_history or export. An access grant is needed as well."""
    where = access(case, at)
    if step == "start_run":
        return where == "open"
    if step == "finish_run":
        return started is not None and started <= at and any(a <= started < b for row in states(case, at).values() for a, b in row["periods"])
    _need(step in ("read_history", "export"), "step", "is unknown")
    return where in ("open", "paused", "export_only")


def invoice_status(case: dict, at: datetime) -> list[dict]:
    """One line for each revision that was approved. The delivery order does not matter. Nothing here is an amount."""
    lines = []
    approved = {e["revision"] for e in case["history"] if e["kind"] == "approved" and instant(e["at"], e["id"]) <= at}
    for number in sorted(approved | {p["revision"] for p in case["invoices"] if instant(p["at"], p["id"]) <= at}):
        term, issues = case["revisions"][number - 1], []
        rows = sorted((p for p in case["invoices"] if p["revision"] == number and instant(p["at"], p["id"]) <= at), key=lambda p: (instant(p["at"], p["id"]), PAYMENTS.index(p["kind"]), p["id"]))
        issued = [p for p in rows if p["kind"] in ("invoiced", "corrected")]
        # A correction names the invoice it replaces and gives the new invoice as its reference.
        live = {p["invoice"] for p in issued if p["kind"] == "invoiced"}
        for p in issued:
            if p["kind"] == "corrected":
                issues += [] if p["invoice"] in live else ["correction_of_unknown_invoice"]
                live = live - {p["invoice"]} | {p["reference"]}
        if number not in approved and rows:
            issues.append("invoice_without_an_approved_term")
        if len(live) > 1:
            issues.append("more_than_one_invoice")
        if any(p["kind"] == "invoiced" and p["reference"] != term["fee"] for p in issued):
            issues.append("other_fee_than_the_term")
        received = [p for p in rows if p["kind"] == "received"]
        receipts = {p["reference"] for p in received}
        if len(received) > len(receipts):
            issues.append("same_receipt_reported_twice")
        if len(receipts) > 1:
            issues.append("more_than_one_receipt")
        if any(p["invoice"] not in live for p in received):
            issues.append("receipt_for_another_invoice")
        if any(instant(p["at"], p["id"]) >= instant(term["endsAt"], "endsAt") for p in received):
            issues.append("receipt_after_the_term")
        open_disputes = sum(p["kind"] == "disputed" for p in rows) - sum(p["kind"] == "settled" for p in rows)
        confirmations = [p for p in rows if p["kind"] == "confirmed" and p["by"] == "owner" and p["invoice"] in live]
        if any(p["kind"] == "confirmed" for p in rows) and not (confirmations and receipts):
            issues.append("confirmation_without_support")
        # A person's confirmation settles one receipt. Anything that arrives after it is open again.
        last = max((instant(p["at"], p["id"]) for p in confirmations), default=None)
        settled = last is not None and bool(receipts) and all(instant(p["at"], p["id"]) <= last for p in rows if p["kind"] != "confirmed")
        status = ("disputed" if open_disputes > 0 else "confirmed" if settled else "receipt_to_confirm" if receipts else "invoiced" if live else "not_invoiced")
        lines.append({"revision": number, "fixedFees": 1, "status": status, "issues": sorted(set(issues))})
    return lines


def is_extension(older: list, newer: list) -> bool:
    """Whether `newer` only adds to `older`. History is never rewritten, and a shorter copy is an old one."""
    return newer[:len(older)] == older


def findings(case: dict, at: datetime) -> list[dict]:
    """Where the memberships and grants differ from the term. A person decides what to change."""
    term, _ = current(case, at)
    where, org, s = access(case, at), case["organization"], case["snapshot"]
    disabled = {u["id"] for u in s["users"] if u["disabledAt"] is not None}
    archived = {p["id"] for p in s["projects"] if p["archivedAt"] is not None or p["organizationId"] != org}
    members = {m["userId"]: m["role"] for m in s["memberships"] if m["organizationId"] == org and m["removedAt"] is None and m["userId"] not in disabled}
    withdrawn = {w["grant"] for w in case["withdrawals"] if instant(w["at"], "withdrawal") <= at}
    out = []
    for g in s["projectGrants"]:
        # The same rule as project-admission.ts: a member, an open project, and a grant that is neither revoked nor expired.
        if (g["organizationId"] != org or g["userId"] not in members or g["projectId"] in archived or g["revokedAt"] is not None
                or (g["expiresAt"] is not None and instant(g["expiresAt"], "expiresAt") <= at) or not g["permissions"]):
            continue
        problems = ["withdrawn_grant_is_active_again"] if g["id"] in withdrawn else []
        held = set(g["permissions"])
        if term is None:
            problems.append("no_active_term")
        else:
            if g["projectId"] not in term["projects"]:
                problems.append("project_not_in_the_term")
            if where in ("open", "paused", "not_started"):
                if held - set(term["permissions"]):
                    problems.append("permission_not_in_the_term")
                if held - HISTORY and (g["expiresAt"] is None or instant(g["expiresAt"], "expiresAt") > instant(term["endsAt"], "endsAt")):
                    problems.append("grant_outlives_the_term")
            if where == "closed" or (where != "open" and held - HISTORY):
                problems.append({"paused": "work_access_while_paused", "not_started": "work_access_before_the_start", "export_only": "work_access_after_the_end", "closed": "access_after_the_export_window"}[where])
        out += [{"finding": problem, "grant": g["id"], "user": g["userId"], "project": g["projectId"]} for problem in problems]
    if where == "open" and not set(term["approverRoles"]) & set(members.values()):
        out.append({"finding": "nobody_can_approve", "grant": None, "user": None, "project": None})
    return sorted(out, key=lambda row: (row["finding"], row["grant"] or ""))


def report(case: object, moment: str) -> dict:
    """The operator's view. It reads only, and each status is worked out from its own records."""
    c, at = validate(case), instant(moment, "moment")
    states(c, instant("9999-12-31T00:00:00Z", "end"))  # the whole history must be possible, also the part after `moment`
    _need(instant(c["snapshot"]["takenAt"], "takenAt") <= at, "snapshot", "was taken after the moment of this report")
    term, found = current(c, at)
    jobs = [j for j in c["snapshot"]["jobs"] if j["organizationId"] == c["organization"]]
    periods = [period for row in found.values() for period in row["periods"]]
    outside = [j["id"] for j in jobs if j["startedAt"] is not None and not any(a <= instant(j["startedAt"], "startedAt") < b for a, b in periods)]
    money = invoice_status(c, at)
    return {"schema": "gefi.pilot-term-report.v1", "at": moment, "organization": c["organization"], "historyDigest": digest(c["history"]),
            "commercial": [{"revision": number, "state": row["state"]} for number, row in found.items()], "revisionInForce": term and term["revision"],
            "access": access(c, at), "customerData": "permitted" if data_permitted(c, at) else "not_permitted", "invoices": money,
            "paymentQuestions": [{"revision": line["revision"], "status": line["status"], "issues": line["issues"]} for line in money if line["issues"] or line["status"] in ("disputed", "receipt_to_confirm")],
            "serviceFailures": sorted(j["id"] for j in jobs if j["state"] == "failed"), "runsOutsideTheTerm": sorted(outside),
            "usage": {"runs": len(jobs), "changesTheFee": False}, "accessFindings": findings(c, at),
            "atTheEnd": {"deletes": False, "exportUntil": term and term["exportUntil"], "next": "docs/operations/customer-exit.md"}}


def main(argv: list[str]) -> int:
    if len(argv) != 2:
        print(__doc__, file=sys.stderr)
        return 2
    try:
        print(json.dumps(report(json.loads(Path(argv[0]).read_text(encoding="utf-8")), argv[1]), indent=1))
    except (TermError, json.JSONDecodeError, OSError) as error:
        print(f"refused: {error}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
