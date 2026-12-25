#!/usr/bin/env python3
"""#1576: reconcile a synthetic pilot invoice with accepted work. No payment provider, price or bank detail is involved.

    python3 evaluation/pilot_invoice_reference.py CASE.json     # print the reconciliation; exit 2 if refused

The charging rule, prices, limits and approver come from an approved package. None has a default here, because the
owner has approved none. All amounts are whole minor units of the package's currency.
"""
from __future__ import annotations

import hashlib
import json
import re
import sys
from collections import defaultdict
from datetime import date
from fractions import Fraction
from pathlib import Path

PACKAGE = {"packageId", "revision", "approvedBy", "approvedOn", "currency", "from", "to", "allowanceJobs", "seats", "apiCallsPerDay",
           "tenantCapMinor", "projectCapsMinor", "addOns", "unitPriceMinor", "chargingRule", "recordsAfterDowngrade"}
ADD_ON = {"id", "licence", "minimumMinor"}
RULE = {"succeeded", "failed", "cancelled"}  # each "charge" or "no_charge"; one job is one unit however many attempts it took
EVENT = {"id", "job", "project", "sequence", "kind", "on", "approvedBy"}
KINDS = ("reserved", "started", "succeeded", "failed", "retry", "cancelled", "unconfirmed")
# What may follow what. A failed job starts again only through an approved retry.
NEXT = {None: {"reserved"}, "reserved": {"started", "cancelled"}, "started": {"succeeded", "failed", "cancelled", "unconfirmed"},
        "failed": {"retry"}, "retry": {"started", "cancelled"}, "unconfirmed": {"succeeded", "failed", "cancelled"}, "succeeded": set(), "cancelled": set()}
DISPUTE = {"id", "job", "raisedOn", "reason", "status", "creditMinor", "decidedBy", "decidedOn"}
COST = {"kind", "amountMinor", "basis"}
COST_KINDS = ("attempts", "data_minimum", "support", "validation", "onboarding")
STAGES = ("enrollment", "reservation", "execution", "download")


class InvoiceError(ValueError):
    pass


def _need(ok: bool, where: str, text: str) -> None:
    if not ok:
        raise InvoiceError(f"{where}: {text}")


def _fields(value: object, fields: set, where: str) -> dict:
    _need(isinstance(value, dict) and set(value) == fields, where, f"needs exactly {', '.join(sorted(fields))}")
    return value


def _text(value: object) -> bool:
    return isinstance(value, str) and bool(value.strip())


def _whole(value: object) -> bool:
    return type(value) is int and value >= 0


def _day(value: object, where: str) -> date:
    _need(isinstance(value, str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", value) is not None, where, "must be a date such as 2026-12-24")
    try:
        return date.fromisoformat(value)
    except ValueError:
        raise InvoiceError(f"{where}: is not a calendar date") from None


def digest(value: object) -> str:
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()).hexdigest()


def approved(package: object) -> dict:
    """The package, once every term is present and a person has approved it. Nothing is priced before that."""
    p = _fields(package, PACKAGE, "package")
    _need(_text(p["approvedBy"]) and p["approvedOn"] is not None, "package", "has no approved offer, so no price or invoice is shown")
    _day(p["approvedOn"], "package approvedOn")
    _need(_text(p["packageId"]) and _whole(p["revision"]) and p["revision"] >= 1, "package", "needs an id and a revision from 1")
    _need(isinstance(p["currency"], str) and re.fullmatch(r"[A-Z]{3}", p["currency"]) is not None, "package", "currency must be a code such as USD")
    _need(_day(p["from"], "package from") <= _day(p["to"], "package to"), "package", "the period ends before it starts")
    for field in ("allowanceJobs", "seats", "apiCallsPerDay", "tenantCapMinor", "unitPriceMinor"):
        _need(_whole(p[field]), "package", f"{field} must be a whole number")
    _need(isinstance(p["projectCapsMinor"], dict) and all(map(_whole, p["projectCapsMinor"].values())), "package", "projectCapsMinor must map projects to whole amounts")
    _need(isinstance(p["addOns"], list), "package", "addOns must be a list")
    for item in p["addOns"]:
        _fields(item, ADD_ON, "add-on")
        _need(_text(item["id"]) and _text(item["licence"]) and _whole(item["minimumMinor"]), "add-on", "needs an id, a licence and a whole minimum")
    rule = _fields(p["chargingRule"], RULE, "chargingRule")
    _need(all(value in ("charge", "no_charge") for value in rule.values()), "chargingRule", "each outcome is charge or no_charge")
    _need(p["recordsAfterDowngrade"] in ("keep", "refuse"), "package", "recordsAfterDowngrade must be keep or refuse")
    return p


def deliveries(events: object) -> tuple[dict[str, list[dict]], int]:
    """Events by job in sequence order, and how many repeats were dropped. Delivery order does not matter."""
    _need(isinstance(events, list), "events", "must be a list")
    kept: dict[str, dict] = {}
    repeats = 0
    for index, event in enumerate(events):
        e = _fields(event, EVENT, f"event {index}")
        _need(all(_text(e[f]) for f in ("id", "job", "project")) and _whole(e["sequence"]) and e["kind"] in KINDS, f"event {index}", "has an invalid field")
        _day(e["on"], f"event {index} on")
        if e["id"] in kept:
            _need(kept[e["id"]] == e, e["id"], "was delivered twice with different content")
            repeats += 1
        kept[e["id"]] = e
    jobs = defaultdict(list)
    for e in kept.values():
        jobs[e["job"]].append(e)
    return {job: sorted(rows, key=lambda e: e["sequence"]) for job, rows in sorted(jobs.items())}, repeats


def settle(rows: list[dict], package: dict) -> tuple[str, str | None]:
    """A job's outcome, and why it needs a person if its events do not prove one."""
    if [e["sequence"] for e in rows] != list(range(1, len(rows) + 1)):
        return "exception", "an event is missing or numbered twice"
    if len({e["project"] for e in rows}) != 1:
        return "exception", "its events name two projects"
    before, day = None, None
    for e in rows:
        if e["kind"] not in NEXT[before]:
            return "exception", f"{e['kind']} cannot follow {before or 'nothing'}"
        if e["kind"] == "retry" and not _text(e["approvedBy"]):
            return "exception", "a retry was not approved"
        if day is not None and e["on"] < day:
            return "exception", "its dates run backwards"
        if not package["from"] <= e["on"] <= package["to"]:
            return "exception", "it falls outside the period"
        before, day = e["kind"], e["on"]
    if before in ("succeeded", "cancelled", "failed"):
        return before, None
    if before == "reserved":
        return "reserved", None
    return "exception", "its effect is not confirmed"


def reconcile(package: object, events: object, disputes: object = ()) -> dict:
    """One line per job. A job is charged at most once, and an unproven one is never charged."""
    p = approved(package)
    jobs, repeats = deliveries(events)
    lines, allowance = [], p["allowanceJobs"]
    order = sorted(jobs, key=lambda job: (jobs[job][-1]["on"], job))
    for job in order:
        rows = jobs[job]
        state, why = settle(rows, p)
        charge = p["chargingRule"].get(state) == "charge"
        free = charge and allowance > 0
        allowance -= free
        lines.append({"job": job, "project": rows[0]["project"], "state": state, "attempts": sum(e["kind"] == "started" for e in rows), "events": [e["id"] for e in rows],
                      "fromAllowance": free, "amountMinor": p["unitPriceMinor"] if charge and not free else 0, "exception": why})
    credits = _credits(disputes, {line["job"]: line for line in lines}, p)
    usage = sum(line["amountMinor"] for line in lines)
    minimums = sum(item["minimumMinor"] for item in p["addOns"])
    projects = defaultdict(int)
    for line in lines:
        projects[line["project"]] += line["amountMinor"]
    breaches = [f"project {name}" for name, amount in sorted(projects.items()) if amount > p["projectCapsMinor"].get(name, 0)]
    if usage + minimums > p["tenantCapMinor"]:
        breaches.append("tenant")
    states = {name: sum(line["state"] == name for line in lines) for name in ("succeeded", "failed", "cancelled", "reserved", "exception")}
    return {
        "package": {"id": p["packageId"], "revision": p["revision"], "sha256": digest(p)}, "currency": p["currency"], "period": [p["from"], p["to"]],
        "lines": lines, "jobs": states, "repeatedDeliveries": repeats,
        "allowance": {"granted": p["allowanceJobs"], "used": p["allowanceJobs"] - allowance, "left": allowance},
        "unusedReservations": [line["job"] for line in lines if line["state"] == "reserved"],
        "usageMinor": usage, "addOnMinimumsMinor": minimums, "creditsMinor": credits, "totalMinor": usage + minimums - credits,
        # A breach or an exception holds the invoice for a person. This tool never sends or collects anything.
        "capBreaches": breaches, "status": "held" if breaches or states["exception"] else "ready_for_review",
    }


def _credits(disputes: object, lines: dict, package: dict) -> int:
    _need(isinstance(disputes, (list, tuple)), "disputes", "must be a list")
    total, seen = 0, set()
    for item in disputes:
        d = _fields(item, DISPUTE, "dispute")
        at = f"dispute {d['id']}"
        _need(_text(d["id"]) and d["id"] not in seen, at, "needs its own id")
        seen.add(d["id"])
        _need(isinstance(d["job"], str) and d["job"] in lines and _text(d["reason"]), at, "names a job on this invoice and a reason")
        raised = _day(d["raisedOn"], f"{at} raisedOn")
        _need(d["status"] in ("open", "upheld", "rejected") and _whole(d["creditMinor"]), at, "status is open, upheld or rejected, with a whole credit")
        if d["status"] == "open":
            _need(d["creditMinor"] == 0 and d["decidedBy"] is None and d["decidedOn"] is None, at, "an open dispute has no credit or decision yet")
            continue
        _need(_text(d["decidedBy"]) and _day(d["decidedOn"], f"{at} decidedOn") >= raised, at, "a decision names who made it, on or after the day it was raised")
        _need((d["creditMinor"] > 0) == (d["status"] == "upheld"), at, "only an upheld dispute gives a credit")
        lines[d["job"]]["credited"] = lines[d["job"]].get("credited", 0) + d["creditMinor"]
        _need(lines[d["job"]]["credited"] <= lines[d["job"]]["amountMinor"], at, "credits more than the job was charged")
        total += d["creditMinor"]
    return total


def export(package: object, events: object, disputes: object = ()) -> dict:
    """The private usage export: the inputs beside the result, so a reader can work the invoice out again."""
    body = {"schema": "gefi.pilot-usage-export.v1", "origin": "synthetic", "package": package, "events": events, "disputes": list(disputes), "reconciliation": reconcile(package, events, disputes)}
    return body | {"sha256": digest(body)}


def verify(value: object) -> dict:
    """Refuses an export whose digest is wrong, or whose figures do not follow from its own events."""
    e = _fields(value, {"schema", "origin", "package", "events", "disputes", "reconciliation", "sha256"}, "export")
    body = {key: item for key, item in e.items() if key != "sha256"}
    _need(e["sha256"] == digest(body), "export", "its digest does not match its content")
    _need(digest(reconcile(e["package"], e["events"], e["disputes"])) == digest(e["reconciliation"]), "export", "its figures do not follow from its events")
    return e["reconciliation"]


def allowed(package: object, stage: str, **facts) -> tuple[bool, str]:
    """The answer a server must give at each stage. This is the expected table; the API does not implement it yet."""
    p = approved(package)
    _need(stage in STAGES, "stage", f"must be one of {', '.join(STAGES)}")
    if stage == "download":
        # A record made under an earlier package stays readable only if the approved policy says so.
        ok = facts["recordPackageRevision"] == p["revision"] or p["recordsAfterDowngrade"] == "keep"
        return ok, "ok" if ok else "record_not_kept_after_downgrade"
    if not p["from"] <= facts["on"] <= p["to"]:
        return False, "outside_package_period"
    if stage == "enrollment":
        return (True, "ok") if facts["seatsUsed"] < p["seats"] else (False, "seat_limit")
    if stage == "execution":
        return (True, "ok") if facts["reserved"] else (False, "not_reserved")
    if facts["callsToday"] >= p["apiCallsPerDay"]:
        return False, "api_limit"
    # Open reservations count as spent, or two at once could pass a cap together.
    price = 0 if facts["allowanceLeft"] > 0 else p["unitPriceMinor"]
    if facts["project"] not in p["projectCapsMinor"]:
        return False, "project_not_in_package"
    if facts["projectCommittedMinor"] + price > p["projectCapsMinor"][facts["project"]]:
        return False, "project_cap"
    if facts["tenantCommittedMinor"] + price > p["tenantCapMinor"]:
        return False, "tenant_cap"
    return True, "ok"


def workflow_cost(costs: object, reviewed: int) -> dict:
    """Cost per reviewed workflow, over every attempt. Says when any part of it is an estimate."""
    _need(isinstance(costs, list) and _whole(reviewed), "costs", "needs a list of costs and a whole count of reviewed workflows")
    for item in costs:
        c = _fields(item, COST, "cost")
        _need(c["kind"] in COST_KINDS and _whole(c["amountMinor"]) and c["basis"] in ("observed", "estimate"), "cost", "has an invalid field")
    missing = [kind for kind in COST_KINDS if kind not in {c["kind"] for c in costs}]
    total = sum(c["amountMinor"] for c in costs)
    estimated = sum(c["amountMinor"] for c in costs if c["basis"] == "estimate")
    known = reviewed > 0 and not missing
    return {"status": "unavailable" if not known else "estimate" if any(c["basis"] == "estimate" for c in costs) else "observed", "missing": missing,
            "totalMinor": total, "estimatedMinor": estimated, "reviewedWorkflows": reviewed, "perWorkflowMinor": str(Fraction(total, reviewed)) if known else None}


def main(argv: list[str]) -> int:
    if len(argv) != 1:
        print(__doc__, file=sys.stderr)
        return 2
    try:
        case = _fields(json.loads(Path(argv[0]).read_text(encoding="utf-8")), {"package", "events", "disputes"}, "case")
        result = export(case["package"], case["events"], case["disputes"])
    except (OSError, ValueError) as error:
        print(f"Refused. {error}", file=sys.stderr)
        return 2
    print(json.dumps(result, indent=1))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
