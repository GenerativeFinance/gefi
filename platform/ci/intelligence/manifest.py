#!/usr/bin/env python3
"""Closed artifact manifest and exact run attribution for one CI job's evidence directory (#1609).

A manifest lists every file a job uploads, with its SHA-256 and size, and names the exact repository, commit, run,
attempt and job that wrote it. Version 2 also names the workflow file; a v1 manifest is still read. "Closed" means the list is complete: a file in the directory that the manifest does not
list is a finding, as is a listed file that is absent or whose bytes differ. The manifest's own digest covers every
other field, so an edited manifest is detected too.

`verify` never returns success for absent evidence. It returns one of three verdicts:

- `verified`: the manifest is well formed, every listed file is present with its digest and size, no other file is
  present, and the attribution matches what the caller expected (and the lane report's own revision and producer);
- `evidence_missing`: nothing contradicts the manifest, but something it needs is not there (no manifest, a listed
  file absent, a lane report without a producer block). The run may be fine; this evidence cannot say so;
- `rejected`: something present contradicts the manifest or the expectation (malformed manifest, digest or size
  mismatch, unlisted or unsafe file, attribution mismatch). A rejected verdict outranks a missing one.

Every finding is listed with a stable code, whatever the verdict. Nothing here is read by `aggregate.py` or
`Platform / Required`.

Usage, from platform/:

    python ci/intelligence/manifest.py build --dir ci-results --lane python      # attribution from GITHUB_* env
    python ci/intelligence/manifest.py verify --dir ci-results --sha <40-hex> --repository OWNER/NAME [--run-id N --run-attempt N --job J]

Stdlib only.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import subprocess
import sys

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from intelligence import canonical  # noqa: E402

SCHEMA_V1 = "gefi-ci-artifact-manifest/v1"  # no workflow in the attribution; retained manifests stay verifiable
SCHEMA = "gefi-ci-artifact-manifest/v2"
MANIFEST_NAME = "artifact-manifest.json"
MAX_FILES = 4096
MAX_FILE_BYTES = 64 * 1024 * 1024
ROLES = ("lane-report", "first-failure", "evidence")
VERDICTS = ("verified", "evidence_missing", "rejected")

_SHA1 = re.compile(r"[0-9a-f]{40}")
_DIGITS = re.compile(r"[1-9][0-9]{0,19}")
_REPOSITORY = re.compile(r"[A-Za-z0-9][A-Za-z0-9-]{0,38}/[A-Za-z0-9._-]{1,100}")
_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,99}")
_WORKFLOW = re.compile(r"\.github/workflows/[A-Za-z0-9][A-Za-z0-9._-]{0,99}\.ya?ml")
_PATH_PART = re.compile(r"[A-Za-z0-9._@+-]{1,255}")

ATTRIBUTION_REQUIRED = ("repository", "sha", "run_id", "run_attempt", "job")
ATTRIBUTION_FIELDS = (*ATTRIBUTION_REQUIRED, "job_id", "workflow")
MANIFEST_FIELDS = ("schema", "lane", "attribution", "artifacts", "manifest_sha256")
ARTIFACT_FIELDS = ("path", "role", "sha256", "bytes")

# Finding codes. Codes in MISSING make a verdict evidence_missing; every other code makes it rejected.
MISSING = {"manifest_missing", "artifact_missing", "producer_missing", "lane_report_missing", "workflow_unrecorded"}


class AttributionError(ValueError):
    """The attribution is incomplete or malformed; no manifest is written."""


def attribution_error(value):
    """The first problem with an attribution object, or None. Field types are exact: no coercion."""
    if not isinstance(value, dict):
        return "attribution_not_object"
    extra = sorted(set(value) - set(ATTRIBUTION_FIELDS))
    if extra:
        return f"attribution_unknown_field:{extra[0]}"
    for field in ATTRIBUTION_REQUIRED:
        if field not in value:
            return f"attribution_field_missing:{field}"
    checks = {
        "repository": lambda v: isinstance(v, str) and _REPOSITORY.fullmatch(v),
        "sha": lambda v: isinstance(v, str) and _SHA1.fullmatch(v),
        "run_id": lambda v: isinstance(v, str) and _DIGITS.fullmatch(v),
        "run_attempt": lambda v: type(v) is int and 1 <= v <= 1000,
        "job": lambda v: isinstance(v, str) and _NAME.fullmatch(v),
        "job_id": lambda v: v is None or (isinstance(v, str) and _DIGITS.fullmatch(v)),
        "workflow": lambda v: isinstance(v, str) and _WORKFLOW.fullmatch(v),
    }
    for field, ok in checks.items():
        if field in value and not ok(value[field]):
            return f"attribution_field_invalid:{field}"
    return None


def attribution_from_env(env):
    """Attribution from the GitHub Actions environment. Any missing or malformed value raises AttributionError.

    `job_id` is the numeric check-run id, passed by the job as CI_CHECK_RUN_ID when it has it (as run.producer reads it).
    """
    names = {"repository": "GITHUB_REPOSITORY", "sha": "GITHUB_SHA", "run_id": "GITHUB_RUN_ID",
             "run_attempt": "GITHUB_RUN_ATTEMPT", "job": "GITHUB_JOB"}
    value = {}
    for field, name in names.items():
        raw = env.get(name)
        if not raw:
            raise AttributionError(f"attribution_field_missing:{field}")
        value[field] = raw
    attempt = value["run_attempt"]
    if not re.fullmatch(r"[1-9][0-9]{0,3}", attempt):
        raise AttributionError("attribution_field_invalid:run_attempt")
    value["run_attempt"] = int(attempt)
    value["job_id"] = env.get("CI_CHECK_RUN_ID") or None
    # OWNER/NAME/.github/workflows/file.yml@refs/...: the file that started the run, which must be this repository's.
    reference = env.get("GITHUB_WORKFLOW_REF")
    if not reference:
        raise AttributionError("attribution_field_missing:workflow")
    path, at, ref = reference.partition("@")
    prefix = f"{value['repository']}/"
    if not path.startswith(prefix) or not at or not ref:
        raise AttributionError("attribution_field_invalid:workflow")
    value["workflow"] = path[len(prefix):]
    problem = attribution_error(value)
    if problem:
        raise AttributionError(problem)
    return value


def safe_path(text):
    """True for a relative POSIX path of plain parts: no absolute path, `..`, `.`, empty part, backslash or control."""
    if not isinstance(text, str) or not text or text.startswith("/") or "\\" in text:
        return False
    parts = text.split("/")
    return all(part not in (".", "..") and _PATH_PART.fullmatch(part) for part in parts)


def role_of(path, lane):
    if path == f"{lane}.json":
        return "lane-report"
    if path in ("first-failure.json", f"first-failure/{lane}.json"):
        return "first-failure"
    return "evidence"


def _scan(directory):
    """(files, findings): every regular file under `directory` except the manifest, as sorted relative paths.

    Symbolic links, unsafe names and other non-regular entries are findings, never followed.
    """
    root = Path(directory)
    files, findings = [], []
    for current, dirs, names in os.walk(root, followlinks=False):
        here = Path(current)
        for name in sorted(dirs):
            if (here / name).is_symlink():
                findings.append({"code": "unsafe_entry", "path": (here / name).relative_to(root).as_posix()})
        dirs[:] = sorted(d for d in dirs if not (here / d).is_symlink())
        for name in sorted(names):
            path = here / name
            relative = path.relative_to(root).as_posix()
            if relative == MANIFEST_NAME:
                continue
            if path.is_symlink() or not path.is_file():
                findings.append({"code": "unsafe_entry", "path": relative})
            elif not safe_path(relative):
                findings.append({"code": "unsafe_path", "path": relative})
            else:
                files.append(relative)
    return sorted(files), findings


def _file_digest(path):
    size = path.stat().st_size
    if size > MAX_FILE_BYTES:
        return None, size
    return hashlib.sha256(path.read_bytes()).hexdigest(), size


def build(directory, lane, attribution):
    """The manifest for `directory`. Raises ValueError (or AttributionError) instead of writing a partial one.

    An attribution without a workflow gives a v1 manifest. `attribution_from_env` always names one."""
    problem = attribution_error(attribution)
    if problem:
        raise AttributionError(problem)
    if not isinstance(lane, str) or not _NAME.fullmatch(lane):
        raise ValueError("lane_invalid")
    files, findings = _scan(directory)
    if findings:
        raise ValueError(f"{findings[0]['code']}:{findings[0]['path']}")
    if not files:
        raise ValueError("directory_empty")
    if len(files) > MAX_FILES:
        raise ValueError("too_many_files")
    artifacts = []
    for relative in files:
        sha, size = _file_digest(Path(directory) / relative)
        if sha is None:
            raise ValueError(f"file_too_large:{relative}")
        artifacts.append({"path": relative, "role": role_of(relative, lane), "sha256": sha, "bytes": size})
    body = {"schema": SCHEMA if "workflow" in attribution else SCHEMA_V1, "lane": lane, "attribution": dict(attribution), "artifacts": artifacts}
    return {**body, "manifest_sha256": canonical.digest(body)}


def manifest_error(manifest):
    """The first structural problem with a parsed manifest, or None."""
    if not isinstance(manifest, dict):
        return "manifest_not_object"
    if sorted(manifest) != sorted(MANIFEST_FIELDS):
        missing = sorted(set(MANIFEST_FIELDS) - set(manifest))
        return f"manifest_field_missing:{missing[0]}" if missing else f"manifest_unknown_field:{sorted(set(manifest) - set(MANIFEST_FIELDS))[0]}"
    if manifest["schema"] not in (SCHEMA, SCHEMA_V1):
        return "schema_unsupported"
    if not isinstance(manifest["lane"], str) or not _NAME.fullmatch(manifest["lane"]):
        return "lane_invalid"
    problem = attribution_error(manifest["attribution"])
    if problem:
        return problem
    if ("workflow" in manifest["attribution"]) != (manifest["schema"] == SCHEMA):
        return ("attribution_field_missing:workflow" if manifest["schema"] == SCHEMA
                else "attribution_unknown_field:workflow")
    artifacts = manifest["artifacts"]
    if not isinstance(artifacts, list) or not artifacts or len(artifacts) > MAX_FILES:
        return "artifacts_invalid"
    paths = []
    for item in artifacts:
        if not isinstance(item, dict) or sorted(item) != sorted(ARTIFACT_FIELDS):
            return "artifact_entry_invalid"
        if not safe_path(item["path"]) or item["path"] == MANIFEST_NAME:
            return "artifact_path_invalid"
        if item["role"] not in ROLES or item["role"] != role_of(item["path"], manifest["lane"]):
            return "artifact_role_invalid"
        if not isinstance(item["sha256"], str) or not canonical.SHA256.fullmatch(item["sha256"]):
            return "artifact_digest_invalid"
        if type(item["bytes"]) is not int or not 0 <= item["bytes"] <= MAX_FILE_BYTES:
            return "artifact_bytes_invalid"
        paths.append(item["path"])
    if paths != sorted(paths) or len(set(paths)) != len(paths):
        return "artifacts_not_sorted_unique"
    if not isinstance(manifest["manifest_sha256"], str) or not canonical.SHA256.fullmatch(manifest["manifest_sha256"]):
        return "manifest_digest_invalid"
    return None


def _lane_report_findings(raw, manifest):
    """Findings from the lane report itself: it must be this lane's, of this commit, clean, and from this attempt."""
    attribution = manifest["attribution"]
    try:
        report = canonical.strict_loads(raw)
    except canonical.CanonicalError as error:
        return [{"code": "lane_report_malformed", "detail": str(error)}]
    if not isinstance(report, dict):
        return [{"code": "lane_report_malformed", "detail": "not_object"}]
    findings = []
    if report.get("lane") != manifest["lane"]:
        findings.append({"code": "lane_report_mismatch", "field": "lane"})
    if report.get("revision") != attribution["sha"]:
        findings.append({"code": "lane_report_mismatch", "field": "revision"})
    if report.get("dirty") is not False:
        findings.append({"code": "lane_report_mismatch", "field": "dirty"})
    producer = report.get("producer")
    if not isinstance(producer, dict) or not all(isinstance(producer.get(k), str) and producer[k] for k in ("run_id", "run_attempt", "job")):
        findings.append({"code": "producer_missing"})
    else:
        expected = {"run_id": attribution["run_id"], "run_attempt": str(attribution["run_attempt"]), "job": attribution["job"]}
        for field, value in expected.items():
            if producer[field] != value:
                findings.append({"code": "producer_mismatch", "field": field})
        if attribution.get("job_id") and producer.get("job_id") not in (None, attribution["job_id"]):
            findings.append({"code": "producer_mismatch", "field": "job_id"})
    return findings


def verdict_of(findings):
    if any(f["code"] not in MISSING for f in findings):
        return "rejected"
    return "evidence_missing" if findings else "verified"


def verify(directory, expected=None):
    """Verify `directory`'s manifest against its files and the caller's `expected` attribution fields.

    `expected` is a dict of attribution fields the consumer knows independently: at least `repository` and `sha` (a
    fork runs the same commit); a field the caller does not pass is not compared. Returns {"verdict", "findings", "manifest_sha256", "attribution", "lane", "artifacts"};
    `artifacts` is the manifest's list once it parses (None before), for `bundle.bind`.
    """
    root = Path(directory)
    result = {"verdict": None, "findings": [], "manifest_sha256": None, "attribution": None, "lane": None, "artifacts": None}
    findings = result["findings"]
    expected = dict(expected or {})
    if not expected.get("sha"):
        findings.append({"code": "expectation_invalid", "detail": "sha is required"})
    elif not _SHA1.fullmatch(str(expected["sha"])):
        findings.append({"code": "expectation_invalid", "detail": "sha is not 40 lowercase hex"})
    # A fork's run builds the same commit, so a commit alone does not say whose evidence this is.
    if not expected.get("repository"):
        findings.append({"code": "expectation_invalid", "detail": "repository is required"})
    elif not isinstance(expected["repository"], str) or not _REPOSITORY.fullmatch(expected["repository"]):
        findings.append({"code": "expectation_invalid", "detail": "repository is not owner/name"})
    path = root / MANIFEST_NAME
    if path.is_symlink() or (path.exists() and not path.is_file()):
        findings.append({"code": "unsafe_entry", "path": MANIFEST_NAME})
        result["verdict"] = verdict_of(findings)
        return result
    if not path.is_file():
        findings.append({"code": "manifest_missing"})
        result["verdict"] = verdict_of(findings)
        return result
    try:
        manifest = canonical.strict_loads(path.read_bytes())
    except canonical.CanonicalError as error:
        findings.append({"code": "manifest_malformed", "detail": str(error)})
        result["verdict"] = verdict_of(findings)
        return result
    problem = manifest_error(manifest)
    if problem:
        findings.append({"code": "manifest_malformed", "detail": problem})
        result["verdict"] = verdict_of(findings)
        return result
    result.update(manifest_sha256=manifest["manifest_sha256"], attribution=manifest["attribution"], lane=manifest["lane"],
                  artifacts=manifest["artifacts"])
    body = {k: v for k, v in manifest.items() if k != "manifest_sha256"}
    if canonical.digest(body) != manifest["manifest_sha256"]:
        findings.append({"code": "manifest_digest_mismatch"})
    for field, value in sorted(expected.items()):
        if field not in ATTRIBUTION_FIELDS:
            findings.append({"code": "expectation_invalid", "detail": f"unknown field {field}"})
        elif field == "workflow" and field not in manifest["attribution"]:
            findings.append({"code": "workflow_unrecorded"})
        elif manifest["attribution"].get(field) != value:
            findings.append({"code": "attribution_mismatch", "field": field})
    present, scan_findings = _scan(root)
    findings.extend(scan_findings)
    listed = {item["path"]: item for item in manifest["artifacts"]}
    for relative in present:
        if relative not in listed:
            findings.append({"code": "unlisted_artifact", "path": relative})
    lane_report = None
    for relative, item in listed.items():
        if relative not in present:
            findings.append({"code": "artifact_missing", "path": relative})
            continue
        file = root / relative
        sha, size = _file_digest(file)
        if size != item["bytes"]:
            findings.append({"code": "size_mismatch", "path": relative})
        if sha != item["sha256"]:
            findings.append({"code": "digest_mismatch", "path": relative})
        elif item["role"] == "lane-report":
            lane_report = file.read_bytes()
    if f"{manifest['lane']}.json" not in listed:
        findings.append({"code": "lane_report_missing"})
    elif lane_report is not None:
        findings.extend(_lane_report_findings(lane_report, manifest))
    result["verdict"] = verdict_of(findings)
    return result


def _head(directory):
    try:
        return subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=directory, text=True, stderr=subprocess.DEVNULL).strip()
    except (OSError, subprocess.CalledProcessError):
        return None


def main(argv=None, env=None):
    env = os.environ if env is None else env
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    sub = parser.add_subparsers(dest="command", required=True)
    make = sub.add_parser("build", help="write <dir>/artifact-manifest.json; attribution from GITHUB_* env")
    make.add_argument("--dir", required=True)
    make.add_argument("--lane", required=True)
    make.add_argument("--no-head-check", action="store_true", help="skip comparing GITHUB_SHA with git HEAD (fixtures only)")
    check = sub.add_parser("verify", help="verify <dir>/artifact-manifest.json; prints the result as JSON")
    check.add_argument("--dir", required=True)
    check.add_argument("--sha", required=True)
    check.add_argument("--repository", required=True)
    check.add_argument("--run-id")
    check.add_argument("--run-attempt", type=int)
    check.add_argument("--job")
    check.add_argument("--workflow", help="for example .github/workflows/platform-ci.yml; a v1 manifest cannot show it")
    args = parser.parse_args(argv)
    if args.command == "build":
        try:
            attribution = attribution_from_env(env)
            if not args.no_head_check and _head(args.dir) != attribution["sha"]:
                raise AttributionError("attribution_head_mismatch: GITHUB_SHA is not the checked-out commit")
            manifest = build(args.dir, args.lane, attribution)
        except ValueError as error:
            print(json.dumps({"written": False, "error": str(error)}))
            return 2
        Path(args.dir, MANIFEST_NAME).write_text(json.dumps(manifest, indent=2, sort_keys=True) + "\n")
        print(json.dumps({"written": True, "manifest_sha256": manifest["manifest_sha256"], "artifacts": len(manifest["artifacts"])}))
        return 0
    expected = {"sha": args.sha, "repository": args.repository}
    for field, value in (("run_id", args.run_id), ("run_attempt", args.run_attempt), ("job", args.job), ("workflow", args.workflow)):
        if value is not None:
            expected[field] = value
    result = verify(args.dir, expected)
    print(json.dumps(result, indent=2, sort_keys=True))
    return {"verified": 0, "evidence_missing": 3, "rejected": 1}[result["verdict"]]


if __name__ == "__main__":
    raise SystemExit(main())
