#!/usr/bin/env python3
"""Checks a GeFi exit package without GeFi: python3 -I read_exit_package.py <folder> [--sha256 <digest of exit.json>]

Python 3.10 or later, standard library only. It reads the folder and prints one JSON report.
Exit status: 0 every check passed, 1 a check failed, 2 usage.
The cash calculation below is written from the published rules, not taken from the engine that produced the results.
"""
import datetime as dt
import hashlib
import json
import os
import sys

SCHEMA = "gefi.tenant-exit/v1"
START = "0" * 64
RECORDED = {
    "governance_events": ("id", "organizationId", "reviewId", "actorId", "kind", "reason", "payload", "createdAt"),
    "domain_cash_review_decisions": ("id", "organizationId", "projectId", "reviewId", "actorId", "decision", "reason", "createdAt"),
}


class Refused(Exception):
    """A check that failed, with the item it failed on."""


class Number(str):
    """A number exactly as the package has it. Reading it as a float could change it."""


def require(condition, code):
    if not condition:
        raise Refused(code)


def load(text):
    def unique(pairs):
        row = dict(pairs)
        require(len(row) == len(pairs), "json_repeated_name")
        return row
    return json.loads(text, parse_int=Number, parse_float=Number, parse_constant=Number, object_pairs_hook=unique)


def sha256(data):
    return hashlib.sha256(data if isinstance(data, bytes) else data.encode("utf-8")).hexdigest()


def javascript_number(text):
    """The same number as JavaScript writes it, which is what the audit hashes were made from."""
    value = float(text)
    if value == 0:
        return "0"
    mantissa, exponent = f"{value!r}e0".split("e")[:2] if "e" not in repr(value) else repr(value).split("e")
    sign, mantissa = ("-", mantissa[1:]) if mantissa.startswith("-") else ("", mantissa)
    whole, _, part = mantissa.partition(".")
    part = "" if part == "0" else part
    digits, point = whole + part, len(whole) + int(exponent)
    stripped = digits.lstrip("0")
    point -= len(digits) - len(stripped)
    digits = stripped.rstrip("0")
    if len(digits) <= point <= 21:
        return sign + digits + "0" * (point - len(digits))
    if 0 < point <= 21:
        return f"{sign}{digits[:point]}.{digits[point:]}"
    if -6 < point <= 0:
        return f"{sign}0.{'0' * -point}{digits}"
    power = point - 1
    return f"{sign}{digits[0]}{'.' + digits[1:] if len(digits) > 1 else ''}e{'+' if power > 0 else '-'}{abs(power)}"


def text(value):
    return json.dumps(value, ensure_ascii=False)


def canonical(value):
    """JSON with sorted names and no spaces."""
    if isinstance(value, Number):
        return javascript_number(value)
    if isinstance(value, dict):
        return "{" + ",".join(f"{text(key)}:{canonical(value[key])}" for key in sorted(value, key=lambda key: key.encode("utf-16-be"))) + "}"
    if isinstance(value, list):
        return "[" + ",".join(map(canonical, value)) + "]"
    return text(value)


def postgres_json(value):
    """JSON as PostgreSQL prints a jsonb value: names in stored order, a space after each comma and colon."""
    if isinstance(value, Number):
        return str(value)
    if isinstance(value, dict):
        return "{" + ", ".join(f"{text(key)}: {postgres_json(item)}" for key, item in value.items()) + "}"
    if isinstance(value, list):
        return "[" + ", ".join(map(postgres_json, value)) + "]"
    return text(value)


def moment(value):
    parsed = dt.datetime.fromisoformat(value)
    require(parsed.utcoffset() == dt.timedelta(0), "time_not_utc")
    return parsed


def stamp(value, digits=None):
    """UTC with milliseconds, or with microseconds when the stored time has them."""
    parsed = moment(value)
    micro = f"{parsed.microsecond:06d}"
    return parsed.strftime("%Y-%m-%dT%H:%M:%S.") + (micro if digits == 6 or micro[3:] != "000" else micro[:3]) + "Z"


def camel(name):
    head, *rest = name.split("_")
    return head + "".join(part.capitalize() for part in rest)


def record_digest(table, row):
    fields = {camel(key): value for key, value in row.items()}
    fields["createdAt"] = stamp(row["created_at"])
    return sha256(canonical({key: fields.get(key) for key in RECORDED[table]}))


def check_audit(manifest, tables):
    events = tables["audit_events"]
    chain = sorted((row for row in events if row["sequence"] is not None), key=lambda row: int(row["sequence"]))
    before = sorted((row for row in events if row["sequence"] is None), key=lambda row: (moment(row["created_at"]), row["id"]))
    sealed = bool(chain) and chain[0]["kind"] == "audit.chain.sealed"
    require(sealed or not before, "audit_event_outside_chain")
    previous = START
    for index, row in enumerate(chain, 1):
        require(int(row["sequence"]) == index, f"audit_event_missing:{index}")
        body = {"schema": "gefi.audit-event/v1", "createdAt": stamp(row["created_at"]), "sequence": row["sequence"], "previousHash": row["previous_hash"]}
        body.update({camel(key): row[key] for key in ("id", "organization_id", "actor_id", "kind", "subject_type", "subject_id", "payload")})
        require(row["previous_hash"] == previous, f"audit_event_order:{index}")
        require(sha256(previous + canonical(body)) == row["hash"], f"audit_event_changed:{index}")
        previous = row["hash"]
        record = row["payload"].get("record")
        if record:
            found = [item for item in tables[record["table"]] if item["id"] == record["id"]]
            require(found, f"audit_record_missing:{index}")
            require(record_digest(record["table"], found[0]) == record["sha256"], f"audit_record_changed:{index}")
    if sealed:
        rows = (postgres_json([row[key] for key in ("id", "organization_id", "actor_id", "kind", "subject_type", "subject_id", "payload")]
                              + [stamp(row["created_at"], 6)]) for row in before)
        payload = chain[0]["payload"]
        require(int(payload["sealedEvents"]) == len(before) and payload["sealedDigest"] == sha256("".join(map(sha256, rows))), "audit_history_changed")
    head = manifest["auditHead"]
    require((int(head["sequence"]), head["hash"]) == (len(chain), previous) if head else not chain, "audit_head_differs")
    return {"events": len(chain), "eventsBeforeTheChain": len(before)}


def half_even(numerator, denominator):
    whole, rest = divmod(numerator, denominator)
    return whole + (2 * rest > denominator or (2 * rest == denominator and whole % 2 == 1))


def cash_months(terms):
    """Opening, inflow, outflow and closing amount of each calendar month, and the receipts due after the last one."""
    start = dt.date.fromisoformat(terms["startDate"])
    require(start.day == 1, "cash_start_not_first_of_month")
    count = int(terms["horizonMonths"])

    def first(offset):
        months = start.year * 12 + start.month - 1 + offset
        return dt.date(months // 12, months % 12 + 1, 1)
    starts = [first(offset) for offset in range(count + 1)]
    into, out, later = [0] * count, [int(terms["monthlyPaymentsMinor"])] * count, 0

    def month_of(day):
        return (day.year - start.year) * 12 + day.month - start.month
    receipt = int(terms["monthlyReceiptsMinor"])
    for index in range(count):
        month = month_of(starts[index + 1] - dt.timedelta(days=1) + dt.timedelta(days=int(terms["collectionDelayDays"])))
        if month < count:
            into[month] += receipt
        else:
            later += receipt
        receipt = half_even(receipt * (1_000_000 + int(terms["growthPpm"])), 1_000_000)
    for event in terms["events"]:
        amount = int(event["amountMinor"])
        (into if amount >= 0 else out)[month_of(dt.date.fromisoformat(event["date"]))] += abs(amount)
    balance, rows = int(terms["openingCashMinor"]), []
    for index in range(count):
        closing = balance + into[index] - out[index]
        rows.append({"startDate": starts[index].isoformat(), "endExclusive": starts[index + 1].isoformat(), "openingMinor": str(balance),
                     "inflowsMinor": str(into[index]), "outflowsMinor": str(out[index]), "closingMinor": str(closing)})
        balance = closing
    return rows, str(later)


def checked_output(row):
    """Checks one stored output and lets go of its bytes, because all of them together may not fit in memory."""
    data = row.pop("bytes", None)
    if data is not None:  # PostgreSQL writes bytes as \\x and hexadecimal. The key ends in their digest.
        require(data.startswith("\\x") and sha256(bytes.fromhex(data[2:])) == row["key"][-64:], f"output_changed:{row['key']}")
    return {**row, "checked": data is not None}


def check_runs(tables):
    manifests = {row["id"]: row for row in tables["domain_run_manifests"]}
    outputs = {row["id"]: row for row in tables["domain_run_outputs"]}
    files = {row["id"]: row for row in tables["artifacts"]}
    for row in manifests.values():
        body = row["manifest"]["body"]
        domain = "manifest.v2" if body.get("manifestVersion") == "gefi.manifest.v2" else "manifest"
        require(sha256(f"gefi/domain/v1/{domain}\0{canonical(body)}") == row["manifest"]["manifestId"], f"run_manifest_changed:{row['id']}")
    contents = 0
    for row in files.values():
        if "content" in row:
            require(sha256(row["content"]) == row["sha256"], f"artifact_changed:{row['id']}")
            contents += 1
    contents += sum(row["checked"] for row in tables["domain_run_output_objects"])
    done, skipped = [], []
    for run in tables["domain_cash_runs"]:
        receipt = outputs[run["receipt_id"]]["receipt"] if run["receipt_id"] else None
        content = files[receipt["artifact"]["id"]].get("content") if receipt else None
        if content is None:
            skipped.append({"run": run["id"], "reason": "no result" if receipt is None else "result withheld"})
            continue
        require(sha256(content) == receipt["artifact"]["sha256"], f"cash_receipt_differs:{run['id']}")
        result, terms = load(content)["result"], manifests[run["manifest_id"]]["manifest"]["body"]["parameters"]["input"]
        months, later = cash_months(terms)
        require(result["periods"] == months and result["pendingReceiptsMinor"] == later, f"cash_result_differs:{run['id']}")
        done.append(run["id"])
    return {"manifests": len(manifests), "resultFiles": contents, "cashResultsRecalculated": done, "cashResultsNotRecalculated": skipped}


def read(folder, expected=None):
    with open(os.path.join(folder, "exit.json"), "rb") as handle:
        raw = handle.read()
    require(expected in (None, sha256(raw)), "exit_json_differs")
    manifest = load(raw)
    require(manifest["schema"] == SCHEMA, "exit_schema_unknown")
    listed = {row["name"]: row["sha256"] for row in manifest["files"]}
    listed.update({row["file"]: row["sha256"] for row in manifest["tables"] if row["file"]})
    present = {os.path.relpath(os.path.join(base, name), folder).replace(os.sep, "/") for base, _, names in os.walk(folder) for name in names}
    require(present == {*listed, "exit.json"}, f"files_differ:{','.join(sorted(present ^ {*listed, 'exit.json'}))}")
    held = {(row["table"], row["id"]): row["column"] for row in manifest["withheldValues"]}
    tables = {}
    for name, digest in listed.items():
        found = hashlib.sha256()
        with open(os.path.join(folder, name), "rb") as handle:
            while data := handle.read(1 << 20):
                found.update(data)
        require(found.hexdigest() == digest, f"file_changed:{name}")
    for table in manifest["tables"]:
        name = table["name"]
        if not table["file"]:
            require(table["withheld"] and table["withheld"]["reason"], f"withheld_without_reason:{name}")
            continue
        with open(os.path.join(folder, table["file"]), encoding="utf-8", newline="\n") as handle:
            rows = [checked_output(load(line)) if name == "domain_run_output_objects" else load(line) for line in handle]
        require(len(rows) == int(table["rows"]), f"row_count_differs:{name}")
        for row in rows:
            owner = row["id"] if name == "organizations" else row.get("organization_id", manifest["organizationId"])
            require(owner == manifest["organizationId"], f"row_of_another_organisation:{name}")
            require(not set(table["withheldColumns"]) & set(row), f"withheld_column_present:{name}")
            column = held.pop((name, row["key"] if name == "domain_run_output_objects" else row.get("id")), None)
            require(column is None or column not in row and not row.get("checked"), f"withheld_value_present:{name}")
        tables[name] = rows
    require(not held, "withheld_value_unknown")
    return {"ok": True, "organizationId": manifest["organizationId"], "cutoff": manifest["cutoff"], "exitJsonSha256": sha256(raw),
            "comparedWithSeparateDigest": expected is not None, "rows": sum(map(len, tables.values())),
            "audit": check_audit(manifest, tables), "runs": check_runs(tables),
            "withheldTables": [row["name"] for row in manifest["tables"] if not row["file"]], "withheldValues": len(manifest["withheldValues"])}


def main(arguments):
    if len(arguments) not in (1, 3) or (len(arguments) == 3 and arguments[1] != "--sha256"):
        print(__doc__, file=sys.stderr)
        return 2
    try:
        report = read(arguments[0], arguments[2] if len(arguments) == 3 else None)
    except Refused as error:
        report = {"ok": False, "error": str(error)}
    except (OSError, ValueError, KeyError, TypeError, IndexError, AttributeError, RecursionError) as error:
        report = {"ok": False, "error": f"package_unreadable:{type(error).__name__}:{error}"}
    print(json.dumps(report, indent=2))
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
