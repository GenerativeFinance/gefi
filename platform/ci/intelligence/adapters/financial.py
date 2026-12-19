#!/usr/bin/env python3
"""Financial-conformance evidence adapter (#1611).

Reads the directory `ci/financial-conformance.mts` writes (`ci-results/financial-conformance/`) into
`gefi-ci-evidence/v1`, bound to the commit the caller expects. It reads, and never rewrites:

- `summary.json`: `status`, `sourceRevision`, `sourceDigest`, `environmentDigest`, `suites` (typescript, python),
  `gfmExperiments[]` (experimentId, status), `gfmReplays[]` (experimentId, classification, mode, status) and
  `gfmAdmissions[]` (experimentId, file, sha256, bytes, modelVersionId, resultId); a failed summary's `stage`
  and `message`;
- `not-run.json`: `stage`, `message`, `sourceRevision`, written when the run stopped before a summary (#967);
- each admission bundle `gfmAdmissions[].file`, whose bytes must match the summary's digest and size.

Items keep the producer's words. A GF-M experiment that failed, or a replay that is `inconclusive`, inside a passed
conformance run is recorded as such: it is admitted evidence of a failing or inconclusive result, not a CI failure,
and it is never shown as passed. `modelVersionId` is copied as pinned; amounts are never read.

| Situation | State | Reason |
|---|---|---|
| summary passed, bound, consistent, every admission present and identical | passed | |
| summary of another commit, or not-run of another commit | rejected | revision_mismatch |
| passed summary without both 64-hex digests, or without both suites | rejected | summary_unbound |
| summary and not-run.json both present | rejected | contradictory_evidence |
| admission bytes or size differ, or its path is unsafe | rejected | admission_mismatch:<id>, admission_path_invalid:<id> |
| unreadable or malformed JSON, symlink | rejected | summary_malformed, not_run_malformed |
| failed summary | failed | conformance_failed:<stage> |
| passed summary with a suite that failed, skipped or counted nothing | failed | suite_incomplete:<name> |
| only not-run.json | evidence_missing | not_run:<stage> |
| neither file | evidence_missing | summary_missing |
| an admission file absent | evidence_missing | admission_missing:<id> |
| passed summary without `gfmExperiments`, `gfmReplays` or `gfmAdmissions` | evidence_missing | summary_field_absent:<field> |
| passed summary with no admitted experiment | evidence_missing | experiments_empty |
| an admitted experiment with no replay or no admission entry | evidence_missing | replay_entry_missing:<id>, admission_entry_missing:<id> |
| a replay or admission of an experiment the summary did not admit | rejected | summary_inconsistent:<kind>:<id> |

Usage, from platform/:

    python ci/intelligence/adapters/financial.py --dir ci-results/financial-conformance --sha <40-hex> \\
        --repository R --run-id N --run-attempt N --job financial [--out evidence.json]
"""
import argparse
import hashlib
import json
from pathlib import Path
import re
import sys

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from intelligence import assertions, manifest  # noqa: E402
from intelligence.adapters import common  # noqa: E402

ADAPTER, VERSION = "financial-conformance", 1
LANE, GROUP = "financial", "financial-conformance"
PRODUCER = "platform/ci/financial-conformance.mts"
SUITES = ("typescript", "python")
_HEX64 = re.compile(r"[0-9a-f]{64}")
_EXPERIMENT = re.compile(r"GF-M[0-9]{1,4}")
COUNTS = ("collected", "passed", "failed", "skipped")


def _item(kind, name, outcome, **detail):
    return {"id": assertions.identity(LANE, GROUP, PRODUCER, [kind, name]), "kind": kind, "name": name,
            "outcome": outcome, **detail}


def _suite(name, value):
    """(item, complete) for one suite count block; complete means collected > 0 and everything passed."""
    if not isinstance(value, dict) or any(type(value.get(k)) is not int or value[k] < 0 for k in COUNTS):
        return _item("suite", name, "missing"), False
    counts = {k: value[k] for k in COUNTS}
    complete = (counts["collected"] == counts["passed"] + counts["failed"] + counts["skipped"] and counts["collected"] > 0
                and counts["failed"] == 0 and counts["skipped"] == 0)
    outcome = "passed" if complete else "failed" if counts["failed"] else "incomplete"
    return _item("suite", name, outcome, counts=counts), complete


def _entries(summary, field, reasons):
    value = summary.get(field, [])
    if not isinstance(value, list) or not all(isinstance(e, dict) and isinstance(e.get("experimentId"), str)
                                               and _EXPERIMENT.fullmatch(e["experimentId"]) for e in value):
        reasons.append(f"rejected|summary_malformed:{field}")
        return []
    ids = [e["experimentId"] for e in value]
    if len(set(ids)) != len(ids):
        reasons.append(f"rejected|summary_malformed:{field}_duplicate")
    return value


def _word(value):
    return value if isinstance(value, str) and re.fullmatch(r"[a-z][a-z_-]{0,63}", value) else None


def adapt(directory, attribution):
    problem = manifest.attribution_error(attribution)
    if problem:
        raise manifest.AttributionError(problem)
    directory = Path(directory)
    reasons, items = [], []
    summary, s_sha, s_bytes, s_error = common.read_json(directory / "summary.json")
    not_run, n_sha, n_bytes, n_error = common.read_json(directory / "not-run.json")
    expected = attribution["sha"]
    source = {"summary": None if s_error == "absent" else {"path": "summary.json", "sha256": s_sha, "bytes": s_bytes},
              "not_run": None if n_error == "absent" else {"path": "not-run.json", "sha256": n_sha, "bytes": n_bytes},
              "admissions": []}
    binding = {"revision": None, "source_digest": None, "environment_digest": None}
    if s_error not in (None, "absent"):
        reasons.append(f"rejected|summary_malformed:{s_error}")
    if n_error not in (None, "absent"):
        reasons.append(f"rejected|not_run_malformed:{n_error}")
    if s_error is None and n_error is None:
        reasons.append("rejected|contradictory_evidence")
    if s_error == "absent" and n_error == "absent":
        reasons.append("evidence_missing|summary_missing")
    if n_error is None:
        if not isinstance(not_run, dict) or not isinstance(not_run.get("stage"), str):
            reasons.append("rejected|not_run_malformed:shape")
        else:
            binding["revision"] = not_run.get("sourceRevision")
            if not_run.get("sourceRevision") != expected:
                reasons.append("rejected|revision_mismatch")
            reasons.append(f"evidence_missing|not_run:{_word(not_run['stage']) or 'unknown'}")
    if s_error is None:
        if not isinstance(summary, dict) or summary.get("status") not in ("passed", "failed"):
            reasons.append("rejected|summary_malformed:status")
        else:
            _summary(summary, expected, directory, reasons, items, binding, source)
    return common.document(ADAPTER, VERSION, attribution, source, binding, items, reasons)


def _summary(summary, expected, directory, reasons, items, binding, source):
    binding.update(revision=summary.get("sourceRevision"), source_digest=summary.get("sourceDigest"),
                   environment_digest=summary.get("environmentDigest"))
    if summary.get("sourceRevision") != expected:
        reasons.append("rejected|revision_mismatch")
    suites = summary.get("suites") if isinstance(summary.get("suites"), dict) else {}
    for name in SUITES:
        item, complete = _suite(name, suites.get(name))
        items.append(item)
        if summary["status"] == "passed" and item["outcome"] == "missing":
            reasons.append("rejected|summary_unbound")
        elif summary["status"] == "passed" and not complete:
            reasons.append(f"failed|suite_incomplete:{name}")
    if summary["status"] == "failed":
        stage = _word(summary.get("stage")) or "unknown"
        reasons.append(f"failed|conformance_failed:{stage}")
        return
    if not all(isinstance(summary.get(k), str) and _HEX64.fullmatch(summary[k]) for k in ("sourceDigest", "environmentDigest")):
        reasons.append("rejected|summary_unbound")
    for field in ADMITTED_FIELDS:
        if field not in summary:
            # The producer always writes these lists; without one, the evidence it carries is not here.
            reasons.append(f"evidence_missing|summary_field_absent:{field}")
    before = len(reasons)
    experiments = _entries(summary, "gfmExperiments", reasons)
    experiments_read = "gfmExperiments" in summary and len(reasons) == before
    replays = _entries(summary, "gfmReplays", reasons)
    admissions = _entries(summary, "gfmAdmissions", reasons)
    for entry in experiments:
        items.append(_item("experiment", entry["experimentId"], _word(entry.get("status")) or "unknown",
                           result_id=entry.get("id") if isinstance(entry.get("id"), str) else None))
    for entry in replays:
        items.append(_item("replay", entry["experimentId"], _word(entry.get("status")) or "unknown",
                           classification=_word(entry.get("classification")), mode=_word(entry.get("mode"))))
    for entry in admissions:
        items.append(_admission(entry, directory, reasons, source))
    if experiments_read:
        _coverage(experiments, replays, admissions, reasons)


ADMITTED_FIELDS = ("gfmExperiments", "gfmReplays", "gfmAdmissions")


def _coverage(experiments, replays, admissions, reasons):
    """financial-conformance.mts replays and writes one admission bundle for every admitted experiment, or fails its
    stage. A passed summary whose three lists do not cover the same experiments is missing evidence for the ones
    left out, and inconsistent for any replay or admission of an experiment it did not admit."""
    admitted = {e["experimentId"] for e in experiments}
    if not admitted:
        reasons.append("evidence_missing|experiments_empty")
    for field, entries in (("gfmReplays", replays), ("gfmAdmissions", admissions)):
        present = {e["experimentId"] for e in entries}
        kind = "replay" if field == "gfmReplays" else "admission"
        for name in sorted(admitted - present):
            reasons.append(f"evidence_missing|{kind}_entry_missing:{name}")
        for name in sorted(present - admitted):
            reasons.append(f"rejected|summary_inconsistent:{kind}:{name}")


def _admission(entry, directory, reasons, source):
    name = entry["experimentId"]
    detail = {"file": entry.get("file"), "sha256": entry.get("sha256"), "bytes": entry.get("bytes"),
              "model_version_id": entry.get("modelVersionId"), "result_id": entry.get("resultId")}
    if not manifest.safe_path(detail["file"]) or not isinstance(detail["sha256"], str) or not _HEX64.fullmatch(detail["sha256"]) \
            or type(detail["bytes"]) is not int:
        reasons.append(f"rejected|admission_path_invalid:{name}")
        return _item("admission", name, "rejected", **detail)
    path = directory / detail["file"]
    if path.is_symlink() or (path.exists() and not path.is_file()):
        reasons.append(f"rejected|admission_path_invalid:{name}")
        return _item("admission", name, "rejected", **detail)
    if not path.is_file():
        reasons.append(f"evidence_missing|admission_missing:{name}")
        return _item("admission", name, "missing", **detail)
    raw = path.read_bytes()
    source["admissions"].append({"path": detail["file"], "sha256": hashlib.sha256(raw).hexdigest(), "bytes": len(raw)})
    if hashlib.sha256(raw).hexdigest() != detail["sha256"] or len(raw) != detail["bytes"]:
        reasons.append(f"rejected|admission_mismatch:{name}")
        return _item("admission", name, "rejected", **detail)
    return _item("admission", name, "bound", **detail)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--dir", required=True)
    parser.add_argument("--sha", required=True)
    parser.add_argument("--repository", required=True)
    parser.add_argument("--run-id", required=True)
    parser.add_argument("--run-attempt", type=int, required=True)
    parser.add_argument("--job", required=True)
    parser.add_argument("--job-id")
    parser.add_argument("--out")
    args = parser.parse_args(argv)
    attribution = {"repository": args.repository, "sha": args.sha, "run_id": args.run_id,
                   "run_attempt": args.run_attempt, "job": args.job, "job_id": args.job_id}
    try:
        result = adapt(args.dir, attribution)
    except ValueError as error:
        print(json.dumps({"state": "rejected", "error": str(error)}))
        return 2
    text = json.dumps(result, indent=2, sort_keys=True) + "\n"
    Path(args.out).write_text(text) if args.out else sys.stdout.write(text)
    return {"passed": 0, "failed": 1, "evidence_missing": 3, "rejected": 4}[result["state"]]


if __name__ == "__main__":
    raise SystemExit(main())
