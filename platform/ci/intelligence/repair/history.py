"""Historical CI observations and repair receipts. Accept only scoped, structured evidence."""

from dataclasses import asdict, dataclass
from hashlib import sha256
from pathlib import Path
import re

from intelligence import canonical, fingerprints, manifest

OBSERVATION = "gefi.ci-intel.history-observation.v1"
SYMPTOM = "gefi.ci-intel.history-symptom.v1"
REPLAY = "gefi.ci-intel.regression-replay.v1"
REPAIR = "gefi.ci-intel.repair-receipt.v1"
SHA = re.compile(r"[0-9a-f]{40}")
DIGEST = re.compile(r"[0-9a-f]{64}")
KEY = re.compile(r"[a-zA-Z][a-zA-Z0-9_.:-]{0,95}")
CAUSAL_CATEGORIES = frozenset({"module_resolution", "fixture_mismatch", "configuration", "dependency", "timing", "data_contract"})
FAILURE_CODES = frozenset({"test_failed", "compile_error", "command_failed", "counts_invalid"})
ABSENT_PREFIXES = ("not_run", "preflight_failed", "tool_missing")
JOB_STATES = frozenset({"success", "failure", "cancelled", "skipped", "timed_out"})
REPLAY_COUNTS = frozenset({"collected", "passed", "failed", "skipped"})


def _require(test, reason):
    if not test:
        raise ValueError(reason)


def _matches(pattern, value):
    return isinstance(value, str) and pattern.fullmatch(value) is not None


def _seal(schema, body):
    value = {"schema": schema, **body}
    return {**value, "receipt_sha256": canonical.digest(value)}


def _open(receipt, schema, fields):
    _require(isinstance(receipt, dict) and set(receipt) == fields | {"schema", "receipt_sha256"}
             and receipt["schema"] == schema, "receipt_invalid")
    body = {key: value for key, value in receipt.items() if key not in ("receipt_sha256", "schema")}
    _require(receipt == _seal(schema, body), "receipt_digest_mismatch")
    return body


@dataclass(frozen=True)
class Target:
    """This catalog entry comes from the consumer, independently of the CI artifact."""

    lane: str
    check: str
    assertion: str
    path: str
    symbol: str

    def __post_init__(self):
        _require(all(_matches(KEY, key) for key in (self.lane, self.check, self.assertion, self.symbol))
                 and manifest.safe_path(self.path) and self.path.startswith("platform/"),
                 "target_invalid")


def _classify(check, conclusion):
    if check is None:
        return ("cancelled" if conclusion == "cancelled" else "evidence_missing"), None
    status = check["status"]
    if status == "cancelled":
        return "cancelled", None
    reason = check.get("reason")
    reason_code = reason.split(":", 1)[0] if isinstance(reason, str) else ""
    if status in {"blocked", "skipped", "not_run"} or reason_code in ABSENT_PREFIXES:
        return "evidence_missing", None
    if status == "passed":
        counts = check.get("counts")
        exit_code = check.get("exit_code", 0)
        return ("observed_pass" if type(exit_code) is int and exit_code == 0
                and counts and counts["passed"] > 0 and not counts["failed"] and not counts["skipped"]
                else "evidence_missing"), None
    if conclusion == "cancelled":  # a cancelled job stops its running check, which then reports a failure
        return "cancelled", None
    return "observed_failure", reason_code if reason_code in FAILURE_CODES else "unclassified"


def observe(directory, expected, target, *, conclusion):
    """Read one expected check from a closed manifest and emit a log-free, attributed observation."""
    _require(manifest.attribution_error(expected) is None and expected["job"] == target.lane
             and conclusion in JOB_STATES, "observation_context_invalid")
    result = manifest.verify(directory, expected)
    _require(result["verdict"] != "rejected", "bundle_rejected")
    check = None
    report_digest = None
    if result["verdict"] == "verified":
        _require(result["lane"] == target.lane, "bundle_lane_mismatch")
        filename = f"{target.lane}.json"
        entry = next(item for item in result["artifacts"] if item["path"] == filename)
        _require(entry["bytes"] <= 16 * 1024 * 1024, "lane_report_too_large")
        raw = (Path(directory) / filename).read_bytes()
        report_digest = sha256(raw).hexdigest()
        _require(report_digest == entry["sha256"], "lane_bytes_changed")
        try:
            report = fingerprints.parse_report(raw)
        except fingerprints.ReportInvalid as error:
            raise ValueError("lane_report_invalid") from error
        check = next((item for item in report["checks"] if item["name"] == target.check), None)
    state, signal = _classify(check, conclusion)
    subject = asdict(target)
    symptom = canonical.digest([SYMPTOM, expected["repository"], subject, signal]) if signal else None
    return _seal(OBSERVATION, {
        "target": subject,
        "attribution": dict(expected),
        "conclusion": conclusion,
        "state": state,
        "signal": signal,
        "symptom_sha256": symptom,
        "manifest_sha256": result["manifest_sha256"],
        "report_sha256": report_digest,
    })


def replay(*, target, revision, fixture_sha256, environment_sha256, evidence_sha256, executor, counts):
    """Record the result of a bounded, trusted replay executor. Logs do not enter the receipt."""
    _require(_matches(SHA, revision) and _matches(KEY, executor)
             and all(_matches(DIGEST, value) for value in (fixture_sha256, environment_sha256, evidence_sha256)),
             "replay_identity_invalid")
    _require(isinstance(counts, dict) and set(counts) == REPLAY_COUNTS and all(
        type(count) is int and count >= 0 for count in counts.values())
        and counts["collected"] == counts["passed"] + counts["failed"] + counts["skipped"], "replay_counts_invalid")
    state = "failed" if counts["failed"] else "passed" if counts["passed"] and not counts["skipped"] else "incomplete"
    return _seal(REPLAY, {"target": asdict(target), "revision": revision, "fixture_sha256": fixture_sha256,
                          "environment_sha256": environment_sha256, "evidence_sha256": evidence_sha256,
                          "executor": executor, "counts": dict(counts), "state": state})


def _replay_body(receipt):
    body = _open(receipt, REPLAY, {
        "target", "revision", "fixture_sha256", "environment_sha256", "evidence_sha256", "executor", "counts", "state",
    })
    data = dict(body)
    data.pop("state")
    target = data["target"]
    _require(isinstance(target, dict) and set(target) == {"lane", "check", "assertion", "path", "symbol"}, "target_invalid")
    data["target"] = Target(**target)
    _require(replay(**data) == receipt, "replay_state_invalid")
    return body


def repair(before, *, candidate_revision, author, after=None, merge=None, cause=None, reviewer=None):
    """Materialize a lifecycle state from structured evidence and trusted identity assertions."""
    failure = _replay_body(before)
    _require(failure["state"] == "failed", "before_failure_required")
    _require(_matches(SHA, candidate_revision) and candidate_revision != failure["revision"]
             and _matches(KEY, author), "candidate_invalid")
    available_revisions = {candidate_revision}
    if merge is not None:
        _require(isinstance(merge, dict) and set(merge) == {"pull_request", "revision", "record_sha256"}
                 and type(merge["pull_request"]) is int and merge["pull_request"] > 0
                 and _matches(SHA, merge["revision"]) and merge["revision"] != failure["revision"]
                 and _matches(DIGEST, merge["record_sha256"]), "merge_record_invalid")
        available_revisions.add(merge["revision"])

    state = "merged_fix" if merge else "proposed_fix"
    if after is not None:
        reproduced = _replay_body(after)
        _require(reproduced["revision"] in available_revisions, "fix_revision_mismatch")
        _require(all(failure[key] == reproduced[key] for key in ("target", "fixture_sha256", "environment_sha256")),
                 "replay_not_comparable")
        if reproduced["state"] == "failed":
            state = "unsuccessful_repair"
        elif (reproduced["state"] == "passed" and reviewer is not None
              and (merge is None or reproduced["revision"] == merge["revision"])
              and author.casefold() not in {failure["executor"].casefold(), reproduced["executor"].casefold()}):
            state = "independently_reproduced_correction"

    if reviewer is not None:
        _require(_matches(KEY, reviewer) and reviewer.casefold() != author.casefold(), "reviewer_not_independent")
    if cause is not None:
        _require(reviewer is not None and isinstance(cause, dict) and set(cause) == {"category", "evidence_sha256"}
                 and isinstance(cause["category"], str) and cause["category"] in CAUSAL_CATEGORIES
                 and _matches(DIGEST, cause["evidence_sha256"]), "reviewed_cause_required")
    return _seal(REPAIR, {"target": failure["target"], "candidate_revision": candidate_revision, "author": author,
                          "before": before, "after": after, "merge": merge, "cause": cause, "reviewer": reviewer,
                          "state": state})


def verify_repair(receipt):
    """Validate receipt structure, its component digests, and its derived lifecycle state."""
    body = _open(receipt, REPAIR, {"target", "candidate_revision", "author", "before", "after", "merge", "cause", "reviewer", "state"})
    args = {key: value for key, value in body.items() if key not in ("target", "state")}
    _require(repair(**args) == receipt, "repair_state_invalid")
    return body


def failing_revisions(body):
    """Revisions where this verified repair or observation saw its own target fail."""
    if "attribution" in body:
        return {body["attribution"]["sha"]} if body["state"] == "observed_failure" else set()
    return {run["revision"] for run in (body["before"], body["after"]) if run is not None and run["state"] == "failed"}


def verify_observation(receipt):
    """Verify a previously admitted observation before it is served from an offline catalog."""
    body = _open(receipt, OBSERVATION, {"target", "attribution", "conclusion", "state", "signal", "symptom_sha256",
                                        "manifest_sha256", "report_sha256"})
    target = body["target"]
    _require(isinstance(target, dict) and set(target) == {"lane", "check", "assertion", "path", "symbol"}, "target_invalid")
    Target(**target)
    identity = body["attribution"]
    state = body["state"]
    _require(manifest.attribution_error(identity) is None and identity["job"] == target["lane"]
             and isinstance(body["conclusion"], str) and body["conclusion"] in JOB_STATES
             and isinstance(state, str) and state in {"cancelled", "evidence_missing", "observed_pass", "observed_failure"},
             "observation_context_invalid")
    for field in ("manifest_sha256", "report_sha256"):
        value = body[field]
        _require(_matches(DIGEST, value) or (value is None and state in {"cancelled", "evidence_missing"}),
                 "observation_provenance_invalid")
    signal = body["signal"]
    if state == "observed_failure":
        _require(isinstance(signal, str) and signal in FAILURE_CODES | {"unclassified"}, "observation_signal_invalid")
        _require(body["symptom_sha256"] == canonical.digest([SYMPTOM, identity["repository"], target, signal]),
                 "observation_symptom_invalid")
    else:
        _require(signal is None and body["symptom_sha256"] is None, "observation_signal_invalid")
    return body
