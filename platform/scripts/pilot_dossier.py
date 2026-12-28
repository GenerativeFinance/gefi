#!/usr/bin/env python3
"""Join the evidence for the first venture pilot into one dossier, offline (#2335).

    python3 scripts/pilot_dossier.py --commit HEAD --evidence FILE --as-of 2026-12-28T00:00:00Z --out DIR

It reads the gate register, the plan and the named source files from one commit, and the evidence records from FILE. It writes
`dossier.json` and `gaps.md`, which are private, and `buyer-summary.md`, which holds no evidence, link or person. It opens no
network connection, changes nothing in the repository and records no decision. docs/operations/pilot-dossier.md explains it.
"""
import argparse
import hashlib
import json
import re
import subprocess
import sys
from datetime import datetime
from pathlib import Path

PLAN = "docs/commercial/pilot-dossier.json"
SNAPSHOT = "gefi.pilot-evidence.v1"
DOSSIER = "gefi.pilot-dossier.v1"
STATEMENT = "This dossier lists evidence and gaps. It is not a go decision, an approval, a certification or a promise to a customer."
NOT_RUN, PENDING, FAILED, EXPIRED, INCOMPATIBLE, VERIFIED = "not_run", "pending", "failed", "expired", "incompatible", "verified"
KINDS = {"rehearsal", "candidate_ci", "code_scan", "hosted", "independent_human", "owner", "counsel"}
# What a record must name, besides the commit, and what has to equal the candidate's.
BINDINGS = {"rehearsal": ("organization_fixture", "policy_revision"), "hosted": ("environment", "region", "artifacts", "policy_revision"),
            "independent_human": ("policy_revision",), "owner": ("policy_revision",), "counsel": ("policy_revision",)}
REVIEWERS = {"independent_human": ("independent reviewer", "external assessor"), "owner": ("owner",), "counsel": ("counsel",)}
CANDIDATE = {"commit", "artifacts", "environment", "region", "organization_fixture", "policy_revision"}
RECORD = {"id", "requirement", "kind", "commit", "result", "recorded_at", "expires_at", "restricted", "source", "bindings", "reviewer", "rights", "scan", "document"}
SHA, DIGEST = re.compile(r"[0-9a-f]{40}"), re.compile(r"(sha256:)?[0-9a-f]{64}")


class DossierError(ValueError):
    """The input cannot be used. Nothing is written."""


def need(condition, message):
    if not condition:
        raise DossierError(message)


def instant(value, where):
    try:
        moment = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except (AttributeError, ValueError):
        raise DossierError(f"{where}: not a date and time: {value!r}") from None
    need(moment.tzinfo is not None, f"{where}: no time zone: {value!r}")
    return moment


def digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()).hexdigest()


def check_snapshot(snapshot, requirements, rows):
    need(snapshot.get("schema") == SNAPSHOT, "evidence: unknown schema")
    need(set(snapshot) <= {"schema", "candidate", "records", "pull_requests"}, "evidence: unknown field")
    candidate = snapshot.get("candidate") or {}
    need(set(candidate) <= CANDIDATE, f"candidate: unknown field {sorted(set(candidate) - CANDIDATE)}")
    need(SHA.fullmatch(candidate.get("commit") or ""), "candidate: a full commit id is required")
    for name, value in (candidate.get("artifacts") or {}).items():
        need(DIGEST.fullmatch(str(value)), f"candidate: artifact {name} is not named by its digest")
    seen = set()
    for record in snapshot.get("records", []):
        rid = record.get("id")
        need(isinstance(rid, str) and rid and rid not in seen, f"record: missing or repeated id {rid!r}")
        seen.add(rid)
        need(set(record) <= RECORD, f"{rid}: unknown field {sorted(set(record) - RECORD)}")
        need(record.get("requirement") in requirements or record.get("requirement") in rows, f"{rid}: unknown requirement {record.get('requirement')!r}")
        need(isinstance(record.get("kind"), str), f"{rid}: no kind")
        need(record.get("result") in ("passed", "failed", "pending", "cancelled"), f"{rid}: unknown result {record.get('result')!r}")
        need(isinstance(record.get("restricted"), bool), f"{rid}: say whether it is restricted")
        instant(record.get("recorded_at"), rid)
        if record.get("expires_at") is not None:
            instant(record["expires_at"], rid)


def judge(record, kind, candidate, as_of, languages):
    """The status of one record for one requirement, with every reason why it does not count."""
    wrong = []
    if record["kind"] != kind:
        wrong.append(f"kind:{record['kind']}_is_not_{kind}")
    if record.get("commit") != candidate["commit"]:
        wrong.append("other_commit")
    bindings = record.get("bindings") or {}
    for name in BINDINGS.get(kind, ()):
        if not candidate.get(name):
            wrong.append(f"candidate_has_no_{name}")
        elif bindings.get(name) != candidate[name]:
            wrong.append(f"other_{name}" if bindings.get(name) else f"names_no_{name}")
    if kind in REVIEWERS:
        reviewer = record.get("reviewer") or {}
        if reviewer.get("human") is not True or reviewer.get("role") not in REVIEWERS[kind]:
            wrong.append("reviewer_missing")
        elif kind == "independent_human" and reviewer.get("independent") is not True:
            wrong.append("reviewer_not_independent")
    if record.get("rights", "active") != "active":
        wrong.append("rights_withdrawn")
    document = record.get("document")
    if document is not None and not (document.get("verified") is True and DIGEST.fullmatch(str(document.get("sha256")))):
        wrong.append("document_unverified")
    if wrong:
        return INCOMPATIBLE, wrong
    if instant(record["recorded_at"], record["id"]) > as_of:
        return INCOMPATIBLE, ["recorded_after_this_dossier"]
    if record.get("expires_at") and instant(record["expires_at"], record["id"]) <= as_of:
        return EXPIRED, ["expired"]
    if record["result"] == "failed":
        return FAILED, ["failed"]
    if kind == "code_scan":
        scan = record.get("scan") or {}
        gaps = [f"scan:{language}={scan.get(language, 'absent')}" for language in languages if scan.get(language) != "success"]
        if gaps:
            return (FAILED if any(gap.endswith("=failure") for gap in gaps) else PENDING), gaps
    if record["result"] != "passed":
        return PENDING, [record["result"]]
    return VERIFIED, []


def combine(judged):
    """The newest record that belongs to this candidate decides. Others are listed and decide only when there is none.
    A withdrawal is final: an older pass does not outlive it."""
    if any("rights_withdrawn" in entry["reasons"] and "other_commit" not in entry["reasons"] for entry in judged):
        return INCOMPATIBLE
    own = [entry for entry in judged if entry["status"] != INCOMPATIBLE]
    if own:
        newest = max(entry["recorded_at"] for entry in own)
        latest = [entry["status"] for entry in own if entry["recorded_at"] == newest]
        return next(status for status in (FAILED, EXPIRED, PENDING, VERIFIED) if status in latest)
    return INCOMPATIBLE if judged else NOT_RUN


def build(read, snapshot, as_of, stack=None):
    """`read(path)` returns the text of a file under platform/ at the candidate commit, or None."""
    def load(path):
        text = read(path)
        need(text is not None, f"{path} is not in the candidate commit")
        return json.loads(text)

    plan = load(PLAN)
    register = load(plan["register"])
    p0 = [row for row in register["rows"] if row["priority"] == "P0"]
    need(len(p0) == plan["p0_rows"], f"the register has {len(p0)} P0 rows, the plan expects {plan['p0_rows']}")
    requirements = {row["id"]: row for row in plan["requirements"]}
    need(len(requirements) == len(plan["requirements"]) and all(row["kind"] in KINDS for row in plan["requirements"]), "plan: repeated id or unknown kind")
    named = [name for part in plan["journey"] for name in part["requirements"]] + [name for action in plan["actions"] for name in action["needs"]]
    need(set(named) <= set(requirements), "plan: a step or action names an unknown requirement")
    check_snapshot(snapshot, requirements, {row["id"] for row in p0})
    candidate, now = snapshot["candidate"], instant(as_of, "as-of")

    def judged(name, kind):
        entries = []
        for record in sorted((r for r in snapshot.get("records", []) if r["requirement"] == name), key=lambda r: r["id"]):
            status, reasons = judge(record, kind, candidate, now, plan["code_scan_languages"])
            entries.append({"record": record["id"], "status": status, "reasons": reasons, "restricted": record["restricted"], "source": record.get("source"),
                            "recorded_at": instant(record["recorded_at"], record["id"]).isoformat(), "digest": digest(record)})
        return entries

    def file_digest(path):
        text = read(path)
        return None if text is None else hashlib.sha256(text.encode()).hexdigest()

    claims = []
    for name, row in requirements.items():
        entries = judged(name, row["kind"])
        tests = {path: file_digest(path) for path in row["tests"]}
        absent = [path for path, found in tests.items() if found is None]
        status = combine(entries)
        if absent and status == VERIFIED:
            status = INCOMPATIBLE
        claims.append({"id": name, "title": row["title"], "kind": row["kind"], "owner": row["owner"], "issues": row["issues"], "status": status, "tests_absent": absent, "records": entries,
                       "inputs": {"candidate": {field: candidate.get(field) for field in ("commit", *BINDINGS.get(row["kind"], ()))}, "tests": tests, "records": [entry["digest"] for entry in entries]}})
    gates = []
    for row in p0:
        # The register alone holds a gate's result. A record can explain it here, but never raise it.
        entries = judged(row["id"], "independent_human")
        supported = combine(entries) == VERIFIED
        status = {"passed": VERIFIED if supported else PENDING, "failed": FAILED, "not_run": NOT_RUN}.get(row["result"], PENDING)
        gates.append({"id": row["id"], "title": row["title"], "owner": row["owner"], "issues": row["issues"], "register_result": row["result"], "status": status,
                      "reason": "the register says passed, but no independent record for this candidate supports it" if row["result"] == "passed" and not supported else None,
                      "register_evidence": len(row["evidence"]), "records": entries, "inputs": {"register_row": digest(row), "candidate": {"commit": candidate["commit"], "policy_revision": candidate.get("policy_revision")}, "records": [entry["digest"] for entry in entries]}})
    status_of = {row["id"]: row["status"] for row in claims + gates}
    actions = []
    for action in plan["actions"]:
        needs = action["needs"] + ([row["id"] for row in gates] if action["p0"] else [])
        missing = [name for name in needs if status_of[name] != VERIFIED]
        actions.append({"id": action["id"], "title": action["title"], "state": "held" if missing else "evidence_complete_needs_a_decision", "needs": len(needs), "missing": missing})
    facts = []
    for part in plan["buyer_summary"]:
        for fact in part["facts"]:
            text = read(fact["source"])
            facts.append({"section": part["section"], "text": fact["text"], "source": fact["source"], "confirmed": bool(text and fact["quote"] in re.sub(r"\s*\n\s*", " ", text)),
                          "inputs": {"source": file_digest(fact["source"]), "text": digest(fact)}})
    pulls = []
    for pull in snapshot.get("pull_requests", []):
        found = next((row for row in (stack or {}).get("prs", []) if row["pr"] == pull["number"]), None)
        same = found and found["head"]["sha"] == pull.get("head") and (stack["main"]["start"] == candidate["commit"] == stack["main"]["end"])
        pulls.append({"number": pull["number"], "head": pull.get("head"), "base": pull.get("base"), "in_candidate": found["on_main"] if same else "unknown"})
    return {"schema": DOSSIER, "statement": STATEMENT, "as_of": now.isoformat(), "candidate": {field: candidate.get(field) for field in sorted(CANDIDATE)},
            "plan": file_digest(PLAN), "gates": gates, "claims": claims, "actions": actions, "facts": facts,
            "journey": [{"step": part["step"], "requirements": [{"id": name, "kind": requirements[name]["kind"], "status": status_of[name]} for name in part["requirements"]]} for part in plan["journey"]],
            "pending_sections": [{"section": part["section"], "requirement": part["pending"], "status": status_of[part["pending"]]} for part in plan["buyer_summary"] if part.get("pending")],
            "sections": [part["section"] for part in plan["buyer_summary"]], "pull_requests": pulls}


def invalidated(previous, current):
    """Every claim, gate and fact of an earlier dossier whose inputs have changed, with the inputs that did."""
    def items(dossier):
        return {("claim", row["id"]): row for row in dossier["claims"]} | {("gate", row["id"]): row for row in dossier["gates"]} | {("fact", row["text"]): row for row in dossier["facts"]}

    def flat(value, path=""):
        if isinstance(value, dict):
            return {key: leaf for name, inner in value.items() for key, leaf in flat(inner, f"{path}.{name}" if path else name).items()}
        return {path: value}

    need(previous.get("schema") == DOSSIER, "previous: not a dossier")
    old, new, changed = items(previous), items(current), []
    for key, row in old.items():
        if key not in new:
            changed.append({"kind": key[0], "id": key[1], "changed": ["removed"]})
            continue
        before, after = flat(row["inputs"]), flat(new[key]["inputs"])
        fields = sorted(name for name in before.keys() | after.keys() if before.get(name) != after.get(name))
        if fields:
            changed.append({"kind": key[0], "id": key[1], "changed": fields})
    return changed


LABEL = {NOT_RUN: "not run", PENDING: "pending", FAILED: "failed", EXPIRED: "expired", INCOMPATIBLE: "does not apply to this candidate", VERIFIED: "verified"}
KIND_LABEL = {"rehearsal": "internal rehearsal", "candidate_ci": "checks on the commit", "code_scan": "code scan", "hosted": "hosted deployment",
              "independent_human": "independent person", "owner": "owner", "counsel": "counsel"}


def _why(row):
    reasons = sorted({reason for entry in row["records"] if entry["status"] != VERIFIED for reason in entry["reasons"]} | {f"test_absent:{path}" for path in row.get("tests_absent", [])})
    return ", ".join(([row["reason"]] if row.get("reason") else []) + [f"`{reason}`" for reason in reasons]) or "–"


def gaps_markdown(dossier, changes=None):
    c = dossier["candidate"]
    refs = lambda row: ", ".join(f"#{number}" for number in row["issues"])
    lines = ["# Pilot dossier: evidence and gaps", "", "**Private.** Do not send this file to a partner. " + dossier["statement"], "",
             f"- Commit: `{c['commit']}`", f"- As of: {dossier['as_of']}", f"- Environment: {c['environment'] or 'none'}. Region: {c['region'] or 'none'}. Policy revision: {c['policy_revision'] or 'none'}",
             "- Artifacts: " + (", ".join(f"{name} `{value}`" for name, value in sorted((c["artifacts"] or {}).items())) or "none"), "",
             "## What is held", "", "| Action | State | Missing |", "|---|---|---|"]
    lines += [f"| {row['title']} | {'held' if row['missing'] else 'evidence complete; a person still has to decide'} | {len(row['missing'])} of {row['needs']} |" for row in dossier["actions"]]
    lines += ["", "## Security gates (P0)", "", "The result comes from the gate register only.", "", "| Gate | Status | Owner | Issues | Note |", "|---|---|---|---|---|"]
    lines += [f"| {row['title']} | {LABEL[row['status']]} | {row['owner']} | {refs(row)} | {_why(row)} |" for row in dossier["gates"]]
    lines += ["", "## Requirements", "", "| Requirement | Evidence needed | Status | Owner | Issues | Why it does not count |", "|---|---|---|---|---|---|"]
    lines += [f"| {row['title']} | {KIND_LABEL[row['kind']]} | {LABEL[row['status']]} | {row['owner']} | {refs(row)} | {_why(row)} |" for row in dossier["claims"]]
    lines += ["", "## The journey", ""]
    lines += [f"{index}. {part['step']}: " + "; ".join(f"{KIND_LABEL[need_['kind']]} {LABEL[need_['status']]}" for need_ in part["requirements"]) for index, part in enumerate(dossier["journey"], 1)]
    if dossier["pull_requests"]:
        lines += ["", "## Contributing pull requests", "", "| Pull request | Head | Base | In this commit |", "|---|---|---|---|"]
        lines += [f"| #{row['number']} | `{row['head']}` | `{row['base']}` | {row['in_candidate']} |" for row in dossier["pull_requests"]]
    lost = [row for row in dossier["facts"] if not row["confirmed"]]
    if lost:
        lines += ["", "## Statements without a source", "", "Their text is no longer in the named file, so the buyer summary leaves them out.", ""] + [f"- {row['text']} (`{row['source']}`)" for row in lost]
    if changes is not None:
        lines += ["", "## Changed since the earlier dossier", ""] + ([f"- {row['kind']} `{row['id']}`: {', '.join(row['changed'])}" for row in changes] or ["Nothing."])
    return "\n".join(lines) + "\n"


def buyer_markdown(dossier):
    """For a partner, after the owner has read it. Only the plan's own sentences and counts: no record, link, digest or role."""
    lines = ["# Venture round pack: pilot summary", "", "Draft for the owner to read first. " + dossier["statement"], ""]
    pending = {row["section"]: row for row in dossier["pending_sections"]}
    for section in dossier["sections"]:
        facts = [row["text"] for row in dossier["facts"] if row["section"] == section and row["confirmed"]]
        lines += [f"## {section}", ""] + [f"- {text}" for text in facts] + (["Not decided yet."] if section in pending or not facts else []) + [""]
    gates = [row["status"] for row in dossier["gates"]]
    lines += ["## Readiness", "", f"- Security gates assessed: {sum(status in (VERIFIED, FAILED) for status in gates)} of {len(gates)}."]
    for row in dossier["actions"]:
        lines.append(f"- {row['title']}: " + (f"on hold, {len(row['missing'])} of {row['needs']} items open." if row["missing"] else "evidence complete, not decided."))
    return "\n".join(lines) + "\n"


def git_reader(repository, commit):
    def run(*args):
        return subprocess.run(["git", "-C", str(repository), *args], capture_output=True, check=False)
    found = run("rev-parse", "--verify", "--end-of-options", f"{commit}^{{commit}}")
    need(found.returncode == 0, f"{commit} is not a commit of this repository")
    sha, top = found.stdout.decode().strip(), run("rev-parse", "--show-toplevel").stdout.decode().strip()

    def read(path):
        shown = run("show", f"{sha}:platform/{path}")
        return shown.stdout.decode() if shown.returncode == 0 else None
    return sha, Path(top), read


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--commit", default="HEAD")
    parser.add_argument("--evidence", type=Path, help="records about this commit; without it every requirement is reported as not run")
    parser.add_argument("--as-of", required=True, help="date and time with a zone; expiry is judged against it")
    parser.add_argument("--stack", type=Path, help="JSON of scripts/pr_stack_report.py, to say which pull requests the commit holds")
    parser.add_argument("--previous", type=Path, help="an earlier dossier.json: list what changed")
    parser.add_argument("--out", type=Path, required=True, help="a folder outside the repository")
    args = parser.parse_args(argv)
    try:
        sha, top, read = git_reader(Path(__file__).resolve().parents[1], args.commit)
        out = args.out.resolve()
        need(out != top.resolve() and top.resolve() not in out.parents, "--out must be outside the repository: the dossier can hold private evidence")
        snapshot = json.loads(args.evidence.read_text()) if args.evidence else {"schema": SNAPSHOT, "candidate": {"commit": sha}, "records": []}
        need((snapshot.get("candidate") or {}).get("commit") == sha, f"the evidence is about another commit than {sha}")
        dossier = build(read, snapshot, args.as_of, json.loads(args.stack.read_text()) if args.stack else None)
        changes = invalidated(json.loads(args.previous.read_text()), dossier) if args.previous else None
    except (DossierError, json.JSONDecodeError, OSError) as error:
        print(f"pilot_dossier: {error}", file=sys.stderr)
        return 2
    out.mkdir(parents=True, exist_ok=True)
    (out / "dossier.json").write_text(json.dumps(dossier, indent=1, sort_keys=True, ensure_ascii=False) + "\n")
    (out / "gaps.md").write_text(gaps_markdown(dossier, changes))
    (out / "buyer-summary.md").write_text(buyer_markdown(dossier))
    held = sum(bool(row["missing"]) for row in dossier["actions"])
    print(f"{held} of {len(dossier['actions'])} actions held; {sum(row['status'] == NOT_RUN for row in dossier['gates'])} of {len(dossier['gates'])} P0 gates not run")
    return 0


if __name__ == "__main__":
    sys.exit(main())
