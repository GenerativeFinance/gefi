#!/usr/bin/env python3
"""Bind evidence and assertion documents to a verified artifact manifest (#1609, #1610, #1611).

`manifest.verify` proves which files one job uploaded and who uploaded them. The adapters (`gefi-ci-evidence/v1`)
and `assertions.extract` (`gefi-ci-assertions/v1`) each record the digest of the file they read and an attribution,
but nothing in them says that file is one the verified manifest lists. `bind` checks exactly that, so a document
read from a file outside the job's evidence, from a later edit, or attributed to another run is not counted as this
job's evidence:

- the manifest verification must be `verified` (an `evidence_missing` one gives `evidence_missing`, anything else
  `rejected`);
- the document's attribution must equal the manifest's for `repository`, `sha`, `run_id`, `run_attempt` and `job`,
  and for `job_id` and `workflow` when both name one;
- every file the document records must be listed in the manifest at `base/<path>` with the same SHA-256 and size;
- a document that records no file at all is `evidence_missing`;
- for the financial adapter, the lane report's own `summary_sha256` (#1223), when the manifest lists one, must be the
  digest of the summary the adapter read.

The verdict is `bound`, `evidence_missing` or `rejected` (rejected outranks missing). It says where the document came
from, not what it found: a bound document keeps its own `state` or outcomes. Nothing here is read by `aggregate.py`
or `Platform / Required`. Stdlib only.
"""
from pathlib import Path, PurePosixPath
import sys

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from intelligence import assertions, canonical, manifest  # noqa: E402
from intelligence.adapters import common  # noqa: E402

VERDICTS = ("bound", "evidence_missing", "rejected")
MISSING = {"manifest_evidence_missing", "source_absent"}
COMPARED = ("repository", "sha", "run_id", "run_attempt", "job")


def _files(document, source_path):
    """[(path, sha256, bytes)] the document says it read. Raises ValueError for a document this module does not know."""
    schema = document.get("schema") if isinstance(document, dict) else None
    source = document.get("source") if isinstance(document, dict) else None
    if schema == assertions.SCHEMA:
        if not isinstance(source, dict):
            return []
        if source_path is None:
            raise ValueError("source_path_required: an assertions document does not record its input path")
        return [(source_path, source.get("sha256"), source.get("bytes"))]
    if schema != common.SCHEMA:
        raise ValueError(f"document_schema_unsupported:{schema!r}")
    if source is None:
        return []
    if document.get("adapter") == "financial-conformance":
        refs = [source.get("summary"), source.get("not_run"), *(source.get("admissions") or [])]
    elif document.get("adapter") == "browser-journeys":
        refs = [source]
    else:
        raise ValueError(f"adapter_unsupported:{document.get('adapter')!r}")
    return [(ref.get("path"), ref.get("sha256"), ref.get("bytes")) for ref in refs if isinstance(ref, dict)]


def _join(base, path):
    if not isinstance(path, str) or not manifest.safe_path(path):
        return None
    joined = PurePosixPath(base) / path if base else PurePosixPath(path)
    text = joined.as_posix()
    return text if manifest.safe_path(text) else None


def bind(verification, document, base="", source_path=None, lane_report=None):
    """Bind `document` to `verification` (the result of `manifest.verify`).

    `base` is the directory, relative to the manifest's root, that the adapter read (for example
    `financial-conformance`); `source_path` is the manifest path of an assertions document's raw input. `lane_report`
    is the parsed lane report, to compare its `summary_sha256` with a financial document.
    """
    findings = []
    if base and not manifest.safe_path(base):
        raise ValueError("base_invalid")
    files = _files(document, source_path)
    state = verification.get("verdict") if isinstance(verification, dict) else None
    if state == "evidence_missing":
        findings.append({"code": "manifest_evidence_missing"})
    elif state != "verified":
        findings.append({"code": "manifest_not_verified"})
    listed = {}
    attribution = verification.get("attribution") if isinstance(verification, dict) else None
    if state in ("verified", "evidence_missing") and isinstance(attribution, dict):
        theirs = document.get("attribution") if isinstance(document.get("attribution"), dict) else {}
        for field in COMPARED:
            if theirs.get(field) != attribution.get(field):
                findings.append({"code": "attribution_mismatch", "field": field})
        for field in ("job_id", "workflow"):
            if theirs.get(field) and attribution.get(field) and theirs[field] != attribution[field]:
                findings.append({"code": "attribution_mismatch", "field": field})
        listed = {item["path"]: item for item in verification.get("artifacts") or []}
    if not files:
        findings.append({"code": "source_absent"})
    for path, sha, size in files:
        where = _join(base, path)
        if where is None:
            findings.append({"code": "source_path_invalid", "path": str(path)})
            continue
        if state != "verified":
            continue
        item = listed.get(where)
        if item is None:
            findings.append({"code": "source_unlisted", "path": where})
        elif item["sha256"] != sha or item["bytes"] != size:
            findings.append({"code": "source_digest_mismatch", "path": where})
    if document.get("adapter") == "financial-conformance" and lane_report is not None:
        summary = (document.get("source") or {}).get("summary")
        declared = lane_report.get("summary_sha256") if isinstance(lane_report, dict) else None
        if declared is not None and (not isinstance(summary, dict) or summary.get("sha256") != declared):
            findings.append({"code": "lane_report_summary_mismatch"})
    verdict = "rejected" if any(f["code"] not in MISSING for f in findings) else \
        "evidence_missing" if findings else "bound"
    return {"verdict": verdict, "findings": findings, "manifest_sha256": verification.get("manifest_sha256"),
            "document": {"schema": document.get("schema"), "adapter": document.get("adapter"),
                         "digest": canonical.digest(document)}}
